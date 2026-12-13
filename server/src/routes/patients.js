const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { getDb, nextCounter, parseJson } = require('../db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const time = require('../services/time');
const languages = require('../services/languages');
const { similarity } = require('../services/formulary');
const history = require('../services/history');
const { validate, HttpError, maskMobile } = require('./util');

const router = express.Router();
const enabledLangs = languages.filter((l) => l.enabled).map((l) => l.code);

const Demographics = z.object({
  name: z.string().trim().min(2, 'Name is required').max(100),
  age: z.coerce.number().int().min(0).max(130),
  gender: z.enum(['female', 'male', 'other']),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'),
  address: z.string().trim().min(5, 'Address is required').max(300),
  preferred_language: z.string().refine((l) => enabledLangs.includes(l), 'Language not supported yet'),
});
const Registration = Demographics.extend({
  consent: z.literal(true, { message: 'Patient consent is required to register and receive reminder calls' }),
  confirmNotDuplicate: z.boolean().optional(),
  // Voice registration: why the patient came in today, and how the form was filled.
  visitReason: z.string().trim().max(500).optional(),
  channel: z.enum(['voice', 'typed']).optional(),
});

function newPatientId() {
  const year = time.localDate().slice(0, 4);
  const n = nextCounter(`patient-${year}`);
  return `MED-${year}-${String(n).padStart(5, '0')}`;
}

function newPin() {
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

function findDuplicates(name, mobile) {
  const db = getDb();
  const byMobile = db.prepare('SELECT id, name, age, gender, mobile, created_at FROM patients WHERE mobile = ?').all(mobile || '');
  const all = db.prepare('SELECT id, name, age, gender, mobile, created_at FROM patients').all();
  const byName = all.filter((p) => similarity(p.name, name || '') >= 0.82 && !byMobile.some((m) => m.id === p.id));
  return [...byMobile.map((p) => ({ ...p, reason: 'Same mobile number' })), ...byName.map((p) => ({ ...p, reason: 'Similar name' }))];
}

/** Doctor view hides direct contact details (not needed for prescribing). */
function forRole(p, role) {
  if (!p) return p;
  if (role === 'doctor') {
    const { address, ...rest } = p;
    void address;
    return { ...rest, mobile: maskMobile(p.mobile) };
  }
  return p;
}

// ---- search (staff + doctor) -------------------------------------------------
router.get('/', requireRole('staff', 'doctor'), (req, res) => {
  const q = String(req.query.q || '').trim();
  const db = getDb();
  let rows;
  if (!q) rows = db.prepare('SELECT * FROM patients ORDER BY updated_at DESC LIMIT 50').all();
  else {
    const like = `%${q.toLowerCase()}%`;
    const digits = q.replace(/\D/g, '');
    rows = digits.length >= 3
      ? db.prepare('SELECT * FROM patients WHERE lower(id) LIKE ? OR lower(name) LIKE ? OR mobile LIKE ? ORDER BY name LIMIT 50').all(like, like, `%${digits}%`)
      : db.prepare('SELECT * FROM patients WHERE lower(id) LIKE ? OR lower(name) LIKE ? ORDER BY name LIMIT 50').all(like, like);
  }
  audit(req, 'patient.search', 'patient', null, { q: q ? '[query]' : '' });
  res.json({ patients: rows.map((p) => forRole(p, req.user.role)) });
});

router.post('/check-duplicates', requireRole('staff'), (req, res) => {
  const { name, mobile } = req.body || {};
  res.json({ matches: findDuplicates(name, mobile) });
});

// ---- registration (staff only) ----------------------------------------------
router.post('/', requireRole('staff'), (req, res) => {
  const data = validate(Registration, req.body);
  const dups = findDuplicates(data.name, data.mobile);
  if (dups.length && !data.confirmNotDuplicate) {
    return res.status(409).json({ error: 'Possible existing record found. Review before creating a new registration.', matches: dups });
  }
  const db = getDb();
  const id = newPatientId();
  const pin = newPin();
  const nowIso = time.iso(time.now());
  db.transaction(() => {
    db.prepare(
      'INSERT INTO patients (id, name, age, gender, mobile, address, preferred_language, consent_given, consent_at, registered_by, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,1,?,?,?,?,?)',
    ).run(id, data.name, data.age, data.gender, data.mobile, data.address, data.preferred_language, nowIso, req.user.id, nowIso, nowIso, req.user.id);
    db.prepare("INSERT INTO users (username, password_hash, role, full_name, patient_id, created_at) VALUES (?,?,'patient',?,?,?)").run(id.toLowerCase(), bcrypt.hashSync(pin, 10), data.name, id, nowIso);
    const notes = [dups.length && 'Registered after duplicate review', data.channel === 'voice' && 'Details captured by voice'].filter(Boolean);
    db.prepare("INSERT INTO patient_history (patient_id, action, changes, changed_by, changed_at) VALUES (?, 'registered', ?, ?, ?)").run(
      id,
      notes.length ? JSON.stringify({ note: ['', notes.join('; ')] }) : null,
      req.user.id,
      nowIso,
    );
    if (data.visitReason && data.visitReason.length >= 3) {
      db.prepare('INSERT INTO visits (patient_id, reason, channel, recorded_by, created_at) VALUES (?,?,?,?,?)').run(id, data.visitReason, data.channel || 'typed', req.user.id, nowIso);
    }
  })();
  audit(req, 'patient.registered', 'patient', id, { duplicateOverride: dups.length > 0, channel: data.channel || 'typed' });
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(id);
  res.status(201).json({ patient, pin, message: 'Share the Patient ID and PIN with the patient. The PIN is shown only once.' });
});

// ---- registration history (staff) -------------------------------------------
router.get('/registrations/history', requireRole('staff'), (req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT h.*, p.name AS patient_name, u.full_name AS changed_by_name FROM patient_history h
       JOIN patients p ON p.id = h.patient_id LEFT JOIN users u ON u.id = h.changed_by
       ORDER BY h.changed_at DESC LIMIT 200`,
    )
    .all()
    .map((r) => parseJson(r, ['changes']));
  res.json({ history: rows });
});

// ---- profile ------------------------------------------------------------------
router.get('/:id', requireRole('staff', 'doctor'), (req, res) => {
  const db = getDb();
  const p = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
  if (!p) throw new HttpError(404, 'Patient not found');
  audit(req, 'patient.viewed', 'patient', p.id);
  const out = { patient: forRole(p, req.user.role) };
  out.visits = db
    .prepare('SELECT v.id, v.reason, v.channel, v.created_at, u.full_name AS recorded_by_name FROM visits v LEFT JOIN users u ON u.id = v.recorded_by WHERE v.patient_id = ? ORDER BY v.created_at DESC LIMIT 20')
    .all(p.id);

  if (req.user.role === 'staff') {
    out.history = db
      .prepare('SELECT h.*, u.full_name AS changed_by_name FROM patient_history h LEFT JOIN users u ON u.id = h.changed_by WHERE h.patient_id = ? ORDER BY h.changed_at DESC')
      .all(p.id)
      .map((r) => parseJson(r, ['changes']));
    out.flags = db.prepare('SELECT * FROM flags WHERE patient_id = ? ORDER BY created_at DESC').all(p.id);
    out.calls = db
      .prepare('SELECT id, slot, scheduled_at, status, attempt, kind, response, response_channel, responded_at FROM reminders WHERE patient_id = ? AND status != \'scheduled\' ORDER BY scheduled_at DESC LIMIT 30')
      .all(p.id);
    out.upcoming = db.prepare("SELECT id, slot, scheduled_at, kind FROM reminders WHERE patient_id = ? AND status = 'scheduled' ORDER BY scheduled_at LIMIT 5").all(p.id);
  }
  if (req.user.role === 'doctor') {
    const rx = db
      .prepare('SELECT p.*, u.full_name AS doctor_name FROM prescriptions p JOIN users u ON u.id = p.doctor_id WHERE p.patient_id = ? ORDER BY p.created_at DESC')
      .all(p.id);
    const items = db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY position');
    out.prescriptions = rx.map((r) => ({ ...r, items: items.all(r.id).map((i) => parseJson(i, ['slots', 'flags', 'confirmed'])) }));
    const adh = db.prepare("SELECT response, status, COUNT(*) c FROM reminders WHERE patient_id = ? AND status IN ('answered','missed') GROUP BY response, status").all(p.id);
    const sum = (pred) => adh.filter(pred).reduce((a, r) => a + r.c, 0);
    out.adherence = { taken: sum((r) => r.response === 'taken'), later: sum((r) => r.response === 'later'), help: sum((r) => r.response === 'help'), missed: sum((r) => r.status === 'missed') };
  }
  res.json(out);
});

// ---- visit reason (chief complaint), usually spoken by the patient -----------------
router.post('/:id/visits', requireRole('staff', 'doctor'), (req, res) => {
  const { reason, channel } = validate(
    z.object({ reason: z.string().trim().min(3, 'Say or type the reason for the visit').max(500), channel: z.enum(['voice', 'typed']).optional() }),
    req.body,
  );
  const db = getDb();
  if (!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(req.params.id)) throw new HttpError(404, 'Patient not found');
  const r = db.prepare('INSERT INTO visits (patient_id, reason, channel, recorded_by, created_at) VALUES (?,?,?,?,?)').run(req.params.id, reason, channel || 'typed', req.user.id, time.iso(time.now()));
  audit(req, 'visit.recorded', 'patient', req.params.id, { channel: channel || 'typed' });
  res.status(201).json({ visit: db.prepare('SELECT * FROM visits WHERE id = ?').get(r.lastInsertRowid) });
});

// ---- patient history summary for the doctor (rules + optional AI) ------------------
router.get('/:id/summary', requireRole('doctor'), async (req, res) => {
  const out = await history.summary(req.params.id, { ai: req.query.ai !== '0' });
  if (!out) throw new HttpError(404, 'Patient not found');
  audit(req, 'patient.summary_viewed', 'patient', req.params.id, { ai: out.ai.status });
  res.json(out);
});

// ---- edit demographics (staff only) -------------------------------------------
router.put('/:id', requireRole('staff'), (req, res) => {
  const db = getDb();
  const p = db.prepare('SELECT * FROM patients WHERE id = ?').get(req.params.id);
  if (!p) throw new HttpError(404, 'Patient not found');
  const data = validate(Demographics.partial(), req.body);
  const changes = {};
  for (const [k, val] of Object.entries(data)) if (val !== undefined && String(p[k]) !== String(val)) changes[k] = [p[k], val];
  if (!Object.keys(changes).length) return res.json({ patient: p, changed: false });
  const sets = Object.keys(changes).map((k) => `${k} = @${k}`).join(', ');
  const nowIso = time.iso(time.now());
  db.prepare(`UPDATE patients SET ${sets}, updated_at = @updated_at, updated_by = @updated_by WHERE id = @id`).run({ ...data, updated_at: nowIso, updated_by: req.user.id, id: p.id });
  if (changes.name) db.prepare("UPDATE users SET full_name = ? WHERE patient_id = ? AND role = 'patient'").run(data.name, p.id);
  db.prepare("INSERT INTO patient_history (patient_id, action, changes, changed_by, changed_at) VALUES (?, 'updated', ?, ?, ?)").run(p.id, JSON.stringify(changes), req.user.id, nowIso);
  audit(req, 'patient.updated', 'patient', p.id, { fields: Object.keys(changes) });
  res.json({ patient: db.prepare('SELECT * FROM patients WHERE id = ?').get(p.id), changed: true });
});

router.post('/:id/reset-pin', requireRole('staff'), (req, res) => {
  const db = getDb();
  const p = db.prepare('SELECT id FROM patients WHERE id = ?').get(req.params.id);
  if (!p) throw new HttpError(404, 'Patient not found');
  const pin = newPin();
  db.prepare("UPDATE users SET password_hash = ? WHERE patient_id = ? AND role = 'patient'").run(bcrypt.hashSync(pin, 10), p.id);
  db.prepare("INSERT INTO patient_history (patient_id, action, changes, changed_by, changed_at) VALUES (?, 'pin_reset', NULL, ?, ?)").run(p.id, req.user.id, time.iso(time.now()));
  audit(req, 'patient.pin_reset', 'patient', p.id);
  res.json({ pin });
});

// ---- clinical: allergies (doctor only) -----------------------------------------
router.put('/:id/allergies', requireRole('doctor'), (req, res) => {
  const { allergies } = validate(z.object({ allergies: z.string().max(300).nullable() }), req.body);
  const db = getDb();
  const r = db.prepare('UPDATE patients SET allergies = ? WHERE id = ?').run(allergies || null, req.params.id);
  if (!r.changes) throw new HttpError(404, 'Patient not found');
  audit(req, 'patient.allergies_updated', 'patient', req.params.id);
  res.json({ ok: true, allergies: allergies || null });
});

module.exports = router;
