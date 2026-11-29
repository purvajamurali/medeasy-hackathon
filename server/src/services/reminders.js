/**
 * Reminder engine: builds the call schedule from a dispensed prescription,
 * rings calls when due, handles unanswered calls/retries, records responses and
 * raises follow-up flags for hospital staff.
 */
const config = require('../config');
const { getDb, parseJson } = require('../db');
const time = require('./time');
const { systemAudit } = require('./audit');
const { callScript, RESPONSE_KEYWORDS } = require('./messages');
const { SLOT_ORDER } = require('./parser/rules');
const telephony = require('./telephony');

const STALE_HOURS = 3;
const ANSWERED_CALL_MAX_MIN = 10;

function event(reminderId, ev, detail) {
  getDb().prepare('INSERT INTO call_events (reminder_id, event, detail, at) VALUES (?,?,?,?)').run(reminderId, ev, detail || null, time.iso(time.now()));
}

function loadItems(prescriptionId) {
  return getDb()
    .prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY position')
    .all(prescriptionId)
    .map((r) => parseJson(r, ['slots', 'flags', 'confirmed']));
}

/** Only called after pharmacist verification + dispensing. */
function generateForPrescription(prescriptionId, from = time.now()) {
  const db = getDb();
  const rx = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(prescriptionId);
  if (!rx || rx.status !== 'dispensed') throw new Error('Reminders can only be generated for dispensed prescriptions');
  const items = loadItems(prescriptionId).filter((i) => i.frequency !== 'SOS' && i.slots.length && i.duration_days);
  // Day 1 of the course is the dispensing day; slots already past are skipped.
  const startDate = time.localDate(rx.dispensed_at ? new Date(rx.dispensed_at) : from);
  const maxDays = Math.max(0, ...items.map((i) => i.duration_days));
  const insert = db.prepare(
    'INSERT INTO reminders (prescription_id, patient_id, slot, item_ids, scheduled_at, status, attempt, kind, created_at) VALUES (?,?,?,?,?,?,1,?,?)',
  );
  let count = 0;
  const tx = db.transaction(() => {
    for (let day = 0; day < maxDays; day++) {
      for (const slot of SLOT_ORDER) {
        const due = items.filter((i) => i.slots.includes(slot) && day < i.duration_days && (i.frequency !== 'WEEKLY' || day % 7 === 0));
        if (!due.length) continue;
        const at = time.atLocal(startDate, config.slotTimes[slot], day);
        if (at <= from) continue; // never schedule calls in the past
        insert.run(prescriptionId, rx.patient_id, slot, JSON.stringify(due.map((i) => i.id)), time.iso(at), 'scheduled', 'scheduled', time.iso(time.now()));
        count++;
      }
    }
  });
  tx();
  systemAudit('reminders.generated', 'prescription', prescriptionId, { count });
  return count;
}

function cancelForPrescription(prescriptionId, reason) {
  const db = getDb();
  const rows = db.prepare("SELECT id FROM reminders WHERE prescription_id = ? AND status IN ('scheduled','ringing')").all(prescriptionId);
  for (const r of rows) {
    db.prepare("UPDATE reminders SET status = 'cancelled' WHERE id = ?").run(r.id);
    event(r.id, 'cancelled', reason);
  }
  return rows.length;
}

function openFlag(patientId, type, details, extra = {}) {
  const db = getDb();
  const existing = db.prepare("SELECT id FROM flags WHERE patient_id = ? AND type = ? AND status != 'resolved'").get(patientId, type);
  if (existing && type === 'unanswered_calls') return existing.id; // one open flag per patient is enough
  const nowIso = time.iso(time.now());
  const r = db
    .prepare('INSERT INTO flags (patient_id, type, reminder_id, prescription_id, details, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(patientId, type, extra.reminderId || null, extra.prescriptionId || null, details, 'open', nowIso, nowIso);
  systemAudit('flag.opened', 'flag', r.lastInsertRowid, { type, patientId });
  return r.lastInsertRowid;
}

function checkConsecutiveMissed(patientId, reminder) {
  const n = config.reminders.unansweredFlagThreshold;
  const last = getDb()
    .prepare("SELECT status FROM reminders WHERE patient_id = ? AND status IN ('answered','missed') ORDER BY coalesce(call_started_at, scheduled_at) DESC, id DESC LIMIT ?")
    .all(patientId, n);
  if (last.length >= n && last.every((r) => r.status === 'missed')) {
    openFlag(patientId, 'unanswered_calls', `${n} consecutive reminder calls were not answered. Please contact the patient. Do not advise extra doses.`, {
      reminderId: reminder.id,
      prescriptionId: reminder.prescription_id,
    });
  }
}

/** Mark a ringing call as unanswered; retry or close it as missed. */
function markUnanswered(reminder, reason) {
  const db = getDb();
  db.prepare("UPDATE reminders SET status = 'unanswered' WHERE id = ?").run(reminder.id);
  event(reminder.id, 'unanswered', reason);
  if (reminder.attempt <= config.reminders.maxRetries) {
    const at = new Date(time.now().getTime() + config.reminders.retryMinutes * 60000);
    const r = db
      .prepare("INSERT INTO reminders (prescription_id, patient_id, slot, item_ids, scheduled_at, status, attempt, parent_id, kind, created_at) VALUES (?,?,?,?,?,'scheduled',?,?,'retry',?)")
      .run(reminder.prescription_id, reminder.patient_id, reminder.slot, typeof reminder.item_ids === 'string' ? reminder.item_ids : JSON.stringify(reminder.item_ids), time.iso(at), reminder.attempt + 1, reminder.id, time.iso(time.now()));
    event(reminder.id, 'retry_scheduled', `reminder ${r.lastInsertRowid} at ${time.iso(at)}`);
  } else {
    db.prepare("UPDATE reminders SET status = 'missed' WHERE id = ?").run(reminder.id);
    event(reminder.id, 'missed', 'no answer after retries');
    checkConsecutiveMissed(reminder.patient_id, reminder);
  }
}

async function ring(reminder) {
  const db = getDb();
  db.prepare("UPDATE reminders SET status = 'ringing', call_started_at = ? WHERE id = ?").run(time.iso(time.now()), reminder.id);
  event(reminder.id, 'ringing', `attempt ${reminder.attempt}`);
  try {
    const payload = callPayload(reminder.id);
    await telephony.getProvider().placeCall({ reminder, patient: payload.patient, script: payload.script });
  } catch (e) {
    event(reminder.id, 'provider_error', e.message);
  }
}

/** One scheduler pass. Safe to call repeatedly. */
async function tick() {
  const db = getDb();
  const nowD = time.now();
  const nowIso = time.iso(nowD);
  const staleIso = time.iso(new Date(nowD.getTime() - STALE_HOURS * 3600000));

  // Calls whose window passed while the system was offline: don't ring hours late.
  for (const r of db.prepare("SELECT * FROM reminders WHERE status = 'scheduled' AND scheduled_at < ?").all(staleIso)) {
    db.prepare("UPDATE reminders SET status = 'cancelled' WHERE id = ?").run(r.id);
    event(r.id, 'cancelled', 'call window passed');
  }
  for (const r of db.prepare("SELECT * FROM reminders WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at").all(nowIso)) {
    await ring(r);
  }
  const timeoutIso = time.iso(new Date(nowD.getTime() - config.reminders.ringTimeoutSeconds * 1000));
  // Not picked up within the ring timeout -> unanswered. A call that was picked up but
  // abandoned without any reply is closed after ANSWERED_CALL_MAX_MIN.
  const abandonedIso = time.iso(new Date(nowD.getTime() - ANSWERED_CALL_MAX_MIN * 60000));
  const overdue = db
    .prepare(
      `SELECT * FROM reminders r WHERE r.status = 'ringing' AND (
         (r.call_started_at <= ? AND NOT EXISTS (SELECT 1 FROM call_events e WHERE e.reminder_id = r.id AND e.event = 'answered'))
         OR r.call_started_at <= ?)`,
    )
    .all(timeoutIso, abandonedIso);
  for (const r of overdue) markUnanswered(r, 'no reply');
  // Complete prescriptions whose schedule is finished.
  const done = db
    .prepare(
      "SELECT p.id FROM prescriptions p WHERE p.status = 'dispensed' AND EXISTS (SELECT 1 FROM reminders r WHERE r.prescription_id = p.id) AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.prescription_id = p.id AND r.status IN ('scheduled','ringing'))",
    )
    .all();
  for (const p of done) {
    db.prepare("UPDATE prescriptions SET status = 'completed', updated_at = ? WHERE id = ?").run(nowIso, p.id);
    systemAudit('prescription.completed', 'prescription', p.id);
  }
}

let timer = null;
function start() {
  if (timer) return;
  timer = setInterval(() => tick().catch((e) => console.error('[reminders] tick failed', e)), config.reminders.tickSeconds * 1000);
  timer.unref();
}
function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

function getReminder(id) {
  return parseJson(getDb().prepare('SELECT * FROM reminders WHERE id = ?').get(id), ['item_ids']);
}

/** Call content. `lang` lets the patient switch language during a call (fallback flow). */
function callPayload(reminderId, lang) {
  const r = getReminder(reminderId);
  if (!r) return null;
  const patient = getDb().prepare('SELECT id, name, preferred_language FROM patients WHERE id = ?').get(r.patient_id);
  const items = loadItems(r.prescription_id).filter((i) => r.item_ids.includes(i.id));
  const speakAs = lang ? { ...patient, preferred_language: lang } : patient;
  return {
    reminder: r,
    patient,
    items: items.map((i) => ({ id: i.id, medicine_name: i.medicine_name, strength: i.strength, color_code: i.color_code })),
    script: callScript(speakAs, r.slot, items),
  };
}

/** Record the patient's answer (voice or keypad). */
function respond(reminderId, response, channel) {
  const db = getDb();
  const r = getReminder(reminderId);
  if (!r) throw Object.assign(new Error('Reminder not found'), { status: 404 });
  if (r.status !== 'ringing') throw Object.assign(new Error('This call is no longer active'), { status: 409 });
  const nowIso = time.iso(time.now());
  db.prepare("UPDATE reminders SET status = 'answered', response = ?, response_channel = ?, responded_at = ? WHERE id = ?").run(response, channel, nowIso, r.id);
  event(r.id, 'response', `${response} via ${channel}`);
  let rescheduledAt = null;
  if (response === 'later') {
    const at = new Date(time.now().getTime() + config.reminders.snoozeMinutes * 60000);
    rescheduledAt = time.iso(at);
    const ins = db
      .prepare("INSERT INTO reminders (prescription_id, patient_id, slot, item_ids, scheduled_at, status, attempt, parent_id, kind, created_at) VALUES (?,?,?,?,?,'scheduled',1,?,'snooze',?)")
      .run(r.prescription_id, r.patient_id, r.slot, JSON.stringify(r.item_ids), rescheduledAt, r.id, nowIso);
    event(r.id, 'rescheduled', `reminder ${ins.lastInsertRowid} at ${rescheduledAt}`);
  }
  if (response === 'help') {
    openFlag(r.patient_id, 'help_request', 'Patient pressed "I need help" during a reminder call.', { reminderId: r.id, prescriptionId: r.prescription_id });
  }
  return { status: 'answered', response, rescheduledAt };
}

/** Patient did not pick up (simulated decline). */
function decline(reminderId) {
  const r = getReminder(reminderId);
  if (!r || r.status !== 'ringing') throw Object.assign(new Error('This call is no longer active'), { status: 409 });
  markUnanswered(r, 'not answered');
  return getReminder(reminderId);
}

/** DEMO: ring the patient's next scheduled reminder right now. */
async function ringNow(patientId) {
  const db = getDb();
  const ringing = db.prepare("SELECT * FROM reminders WHERE patient_id = ? AND status = 'ringing' ORDER BY scheduled_at LIMIT 1").get(patientId);
  if (ringing) return getReminder(ringing.id);
  const next = db.prepare("SELECT * FROM reminders WHERE patient_id = ? AND status = 'scheduled' ORDER BY scheduled_at LIMIT 1").get(patientId);
  if (!next) return null;
  event(next.id, 'demo_fast_forward', `originally ${next.scheduled_at}`);
  db.prepare('UPDATE reminders SET scheduled_at = ? WHERE id = ?').run(time.iso(time.now()), next.id);
  await ring(next);
  return getReminder(next.id);
}

const EARLY_TAKE_MINUTES = 60;

/**
 * Patient taps "I've taken it" in the app for a dose that is due (from 1 hour
 * before the slot) or ringing. Records it and the call for that slot is not made.
 */
function markTakenInApp(reminderId, patientId) {
  const db = getDb();
  const r = getReminder(reminderId);
  if (!r || r.patient_id !== patientId) throw Object.assign(new Error('Reminder not found'), { status: 404 });
  if (!['scheduled', 'ringing'].includes(r.status)) throw Object.assign(new Error('This dose is already recorded.'), { status: 409 });
  const opensAt = new Date(new Date(r.scheduled_at).getTime() - EARLY_TAKE_MINUTES * 60000);
  if (r.status === 'scheduled' && time.now() < opensAt) throw Object.assign(new Error('It is not time for this dose yet.'), { status: 409 });
  db.prepare("UPDATE reminders SET status = 'answered', response = 'taken', response_channel = 'app', responded_at = ?, call_started_at = coalesce(call_started_at, ?) WHERE id = ?").run(time.iso(time.now()), time.iso(time.now()), r.id);
  event(r.id, 'taken_in_app', r.status === 'scheduled' ? 'call not needed' : 'answered in app during call');
  return getReminder(r.id);
}

/** Today's doses grouped by time slot, with the outcome of each. */
function todaySummary(patientId) {
  const db = getDb();
  const today = time.localDate();
  const from = time.iso(time.atLocal(today, '00:00'));
  const to = time.iso(time.atLocal(today, '00:00', 1));
  const rows = db
    .prepare("SELECT * FROM reminders WHERE patient_id = ? AND status != 'cancelled' AND ((scheduled_at >= ? AND scheduled_at < ?) OR (call_started_at >= ? AND call_started_at < ?)) ORDER BY id")
    .all(patientId, from, to, from, to)
    .map((r) => parseJson(r, ['item_ids']));
  const nameCache = new Map();
  const names = (r) => {
    if (!nameCache.has(r.prescription_id)) nameCache.set(r.prescription_id, loadItems(r.prescription_id));
    return nameCache
      .get(r.prescription_id)
      .filter((i) => r.item_ids.includes(i.id))
      .map((i) => ({ name: `${i.medicine_name} ${i.strength || ''}`.trim(), color_code: i.color_code }));
  };
  const nowMs = time.now().getTime();
  const slots = SLOT_ORDER.map((slot) => {
    const list = rows.filter((r) => r.slot === slot);
    if (!list.length) return null;
    const active = list.find((r) => ['scheduled', 'ringing'].includes(r.status));
    let status;
    if (list.some((r) => r.response === 'taken')) status = 'taken';
    else if (list.some((r) => r.response === 'help')) status = 'help';
    else if (active) status = active.status === 'ringing' ? 'ringing' : 'upcoming';
    else if (list.some((r) => r.status === 'missed')) status = 'missed';
    else status = 'pending';
    const ref = active || list[list.length - 1];
    return {
      slot,
      time: time.iso(time.atLocal(today, config.slotTimes[slot])),
      status,
      reminderId: active && status !== 'taken' ? active.id : null,
      canMarkTaken: !!active && status !== 'taken' && (active.status === 'ringing' || nowMs >= new Date(active.scheduled_at).getTime() - EARLY_TAKE_MINUTES * 60000),
      medicines: names(ref),
    };
  }).filter(Boolean);
  const next = db.prepare("SELECT * FROM reminders WHERE patient_id = ? AND status = 'scheduled' ORDER BY scheduled_at LIMIT 1").get(patientId);
  return {
    date: today,
    slots,
    next: next ? { id: next.id, slot: next.slot, scheduled_at: next.scheduled_at, medicines: names(parseJson(next, ['item_ids'])) } : null,
  };
}

const NEGATIONS = ['not', 'no', 'nahi', 'nahin', 'नहीं', 'illa', 'illai', 'இல்லை', 'இல்ல'];

/** Classify a spoken reply into taken / later / help, or null when unclear. */
function classifyVoice(transcript) {
  const text = ` ${String(transcript || '').toLowerCase().normalize('NFC').replace(/[.,!?।]/g, ' ')} `;
  const has = (k) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}\\p{N}])`, 'u').test(text);
  const hits = Object.entries(RESPONSE_KEYWORDS)
    .filter(([, words]) => words.some(has))
    .map(([k]) => k);
  if (hits.includes('help')) return 'help'; // safety first: any request for help is honoured
  if (hits.length === 1 && hits[0] === 'later') return 'later';
  if (hits.length === 1 && hits[0] === 'taken') {
    const negated = NEGATIONS.some(has);
    return negated ? null : 'taken';
  }
  return null;
}

module.exports = {
  generateForPrescription,
  cancelForPrescription,
  tick,
  start,
  stop,
  respond,
  decline,
  ringNow,
  callPayload,
  classifyVoice,
  markTakenInApp,
  todaySummary,
  openFlag,
  event,
};
