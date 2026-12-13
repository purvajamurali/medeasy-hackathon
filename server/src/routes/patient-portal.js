/** Routes for the signed-in patient. Every query is scoped to req.user.patient_id. */
const express = require('express');
const { z } = require('zod');
const config = require('../config');
const { getDb, parseJson } = require('../db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const time = require('../services/time');
const reminders = require('../services/reminders');
const { getPrescription, patientView } = require('../services/prescriptions');
const { validate, HttpError } = require('./util');

const router = express.Router();
router.use(requireRole('patient'));

const me = (req) => {
  const p = getDb().prepare('SELECT id, name, age, gender, preferred_language FROM patients WHERE id = ?').get(req.user.patient_id);
  if (!p) throw new HttpError(404, 'Patient record not found');
  return p;
};

/** A call that belongs to this patient — never someone else's. */
function ownReminder(req) {
  const r = getDb().prepare('SELECT * FROM reminders WHERE id = ?').get(req.params.id);
  if (!r || r.patient_id !== req.user.patient_id) throw new HttpError(404, 'Call not found');
  return r;
}

router.get('/', (req, res) => res.json({ patient: me(req), demoMode: config.demoMode }));

router.get('/medicines', (req, res) => {
  const patient = me(req);
  const db = getDb();
  const rxIds = db.prepare("SELECT id FROM prescriptions WHERE patient_id = ? AND status = 'dispensed' ORDER BY dispensed_at DESC").all(patient.id);
  const active = rxIds.map((r) => patientView(getPrescription(r.id), patient.preferred_language));
  const upcoming = db
    .prepare("SELECT id, slot, scheduled_at, kind FROM reminders WHERE patient_id = ? AND status = 'scheduled' ORDER BY scheduled_at LIMIT 6")
    .all(patient.id);
  const pendingCount = db.prepare("SELECT COUNT(*) c FROM prescriptions WHERE patient_id = ? AND status IN ('pending_approval','approved','clarification_requested')").get(patient.id).c;
  res.json({ patient, active, upcoming, pendingCount });
});

/**
 * The patient's own profile: who they are, their care team, active conditions and
 * a 7-day dose summary. Read-only — corrections go through the registration desk.
 */
router.get('/profile', (req, res) => {
  const db = getDb();
  const patient = db
    .prepare('SELECT id, name, age, gender, mobile, address, preferred_language, allergies, consent_given, consent_at, created_at FROM patients WHERE id = ?')
    .get(req.user.patient_id);
  if (!patient) throw new HttpError(404, 'Patient record not found');

  const careTeam = db
    .prepare(
      `SELECT u.full_name AS name, MAX(p.created_at) AS last_visit, COUNT(*) AS visits
         FROM prescriptions p JOIN users u ON u.id = p.doctor_id
        WHERE p.patient_id = ? AND p.status != 'cancelled'
        GROUP BY u.id ORDER BY last_visit DESC LIMIT 5`,
    )
    .all(patient.id);

  const conditions = db
    .prepare(
      `SELECT diagnosis, status, created_at FROM prescriptions
        WHERE patient_id = ? AND diagnosis IS NOT NULL AND diagnosis != '' AND status != 'cancelled'
        ORDER BY created_at DESC LIMIT 6`,
    )
    .all(patient.id)
    .map((r) => ({ diagnosis: r.diagnosis, active: r.status !== 'completed', since: r.created_at }));

  const activeMedicines = db
    .prepare(
      `SELECT COUNT(*) c FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id
        WHERE p.patient_id = ? AND p.status = 'dispensed'`,
    )
    .get(patient.id).c;

  // Last 7 local days: doses confirmed vs. reminders that have already happened.
  const today = time.localDate();
  const days = [];
  for (let k = 6; k >= 0; k -= 1) {
    const from = time.atLocal(today, '00:00', -k);
    const to = time.atLocal(today, '00:00', -k + 1);
    const rows = db
      .prepare(
        `SELECT slot, status, response FROM reminders
          WHERE patient_id = ? AND kind != 'demo' AND status != 'cancelled'
            AND scheduled_at >= ? AND scheduled_at < ?`,
      )
      .all(patient.id, time.iso(from), time.iso(to));
    const slots = new Map();
    for (const r of rows) {
      const s = slots.get(r.slot) || { taken: false, help: false, done: false };
      if (r.response === 'taken') s.taken = true;
      if (r.response === 'help') s.help = true;
      if (!['scheduled', 'ringing'].includes(r.status)) s.done = true;
      slots.set(r.slot, s);
    }
    const all = [...slots.values()];
    days.push({
      date: time.localDate(from),
      planned: all.length,
      taken: all.filter((s) => s.taken).length,
      due: all.filter((s) => s.done || s.taken).length,
      help: all.some((s) => s.help),
    });
  }

  const next = db
    .prepare("SELECT slot, scheduled_at FROM reminders WHERE patient_id = ? AND status = 'scheduled' ORDER BY scheduled_at LIMIT 1")
    .get(patient.id);

  res.json({
    patient,
    hospital: { name: config.hospitalName, address: config.hospitalAddress },
    careTeam,
    conditions,
    activeMedicines,
    week: days,
    nextReminder: next || null,
    slotTimes: config.slotTimes,
  });
});

router.get('/reminders', (req, res) => {
  const rows = getDb()
    .prepare("SELECT id, slot, scheduled_at, status, attempt, kind, response, response_channel, responded_at FROM reminders WHERE patient_id = ? AND status NOT IN ('scheduled') ORDER BY scheduled_at DESC LIMIT 60")
    .all(req.user.patient_id);
  res.json({ reminders: rows });
});

router.get('/today', (req, res) => res.json(reminders.todaySummary(req.user.patient_id)));

router.post('/reminders/:id/taken', (req, res) => {
  const r = reminders.markTakenInApp(Number(req.params.id), req.user.patient_id);
  audit(req, 'reminder.taken_in_app', 'reminder', r.id);
  res.json({ reminder: r });
});

router.get('/call', (req, res) => {
  const r = getDb().prepare("SELECT id FROM reminders WHERE patient_id = ? AND status = 'ringing' ORDER BY scheduled_at LIMIT 1").get(req.user.patient_id);
  const lang = ['en', 'hi', 'ta'].includes(req.query.lang) ? req.query.lang : undefined;
  res.json({ call: r ? reminders.callPayload(r.id, lang) : null });
});

router.post('/call/:id/respond', (req, res) => {
  ownReminder(req);
  const { response, channel } = validate(z.object({ response: z.enum(['taken', 'later', 'help']), channel: z.enum(['voice', 'keypad', 'app']) }), req.body);
  const out = reminders.respond(Number(req.params.id), response, channel);
  audit(req, 'reminder.responded', 'reminder', req.params.id, { response, channel });
  res.json(out);
});

/** Spoken answer: classified server-side. Unclear speech is never treated as "taken". */
router.post('/call/:id/voice', (req, res) => {
  ownReminder(req);
  const { transcript, confidence } = validate(z.object({ transcript: z.string().max(500), confidence: z.number().optional() }), req.body);
  const response = typeof confidence === 'number' && confidence < 0.4 ? null : reminders.classifyVoice(transcript);
  if (!response) {
    reminders.event(Number(req.params.id), 'unclear', transcript.slice(0, 80));
    return res.json({ understood: false });
  }
  const out = reminders.respond(Number(req.params.id), response, 'voice');
  audit(req, 'reminder.responded', 'reminder', req.params.id, { response, channel: 'voice' });
  res.json({ understood: true, ...out });
});

router.post('/call/:id/decline', (req, res) => {
  ownReminder(req);
  const r = reminders.decline(Number(req.params.id));
  audit(req, 'reminder.not_answered', 'reminder', req.params.id);
  res.json({ reminder: r });
});

router.post('/call/:id/event', (req, res) => {
  ownReminder(req);
  const { event } = validate(z.object({ event: z.enum(['answered', 'repeat', 'slow_playback', 'keypad_fallback', 'language_selected']) }), req.body);
  reminders.event(Number(req.params.id), event, req.body.detail ? String(req.body.detail).slice(0, 40) : null);
  res.json({ ok: true });
});

router.post('/help', (req, res) => {
  const { category, message } = validate(
    z.object({ category: z.enum(['side_effect', 'cannot_get_medicine', 'do_not_understand', 'missed_dose', 'other']), message: z.string().trim().max(500).optional() }),
    req.body,
  );
  const labels = {
    side_effect: 'Reported a problem / side effect with medicine',
    cannot_get_medicine: 'Cannot get or has run out of medicine',
    do_not_understand: 'Does not understand how to take the medicine',
    missed_dose: 'Missed a dose and needs advice (do NOT advise a double dose)',
    other: 'Requested assistance',
  };
  const type = category === 'side_effect' ? 'medication_problem' : 'help_request';
  const id = reminders.openFlag(req.user.patient_id, type, `${labels[category]}${message ? `: ${message}` : ''}`);
  audit(req, 'patient.help_requested', 'flag', id, { category });
  res.status(201).json({ ok: true, flagId: id });
});

/** Patients can see who accessed their record (role + action + time). */
router.get('/access-log', (req, res) => {
  const rows = getDb()
    .prepare("SELECT role, action, at FROM audit_logs WHERE entity_type = 'patient' AND entity_id = ? AND role != 'patient' ORDER BY at DESC LIMIT 30")
    .all(req.user.patient_id);
  res.json({ log: rows });
});

// Demo helper: bring the next scheduled reminder forward so a call rings now.
router.post('/ring-now', async (req, res) => {
  if (!config.demoMode) throw new HttpError(404, 'Not available');
  const r = await reminders.ringNow(req.user.patient_id);
  if (!r) throw new HttpError(404, 'No scheduled reminders. Reminders start only after the pharmacist dispenses a doctor-approved prescription.');
  audit(req, 'demo.ring_now', 'reminder', r.id);
  res.json({ call: reminders.callPayload(r.id) });
});

void parseJson;
void time;
module.exports = router;
