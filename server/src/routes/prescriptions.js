const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const time = require('../services/time');
const { extractPrescription } = require('../services/parser');
const { getPrescription, prepareItem, writeItems, patientView } = require('../services/prescriptions');
const { unresolved } = require('../services/parser/validate');
const { applyPrescriptionChecks } = require('../services/safety');
const { aiReview } = require('../services/safety/ai-review');
const history = require('../services/history');
const reminders = require('../services/reminders');
const { assignColors } = require('../services/colors');
const { validate, HttpError } = require('./util');

const router = express.Router();

const ItemInput = z.object({
  medicine_id: z.string().nullable().optional(),
  medicine_name: z.string().max(120).nullable().optional(),
  form: z.string().nullable().optional(),
  strength: z.string().max(40).nullable().optional(),
  dose_qty: z.union([z.number(), z.string(), z.null()]).optional(),
  dose_unit: z.enum(['tablet', 'capsule', 'ml', 'puff', 'drop', 'sachet', 'teaspoon']).nullable().optional(),
  frequency: z.string().max(20).nullable().optional(),
  slots: z.array(z.enum(['morning', 'afternoon', 'evening', 'night'])).optional(),
  timing: z.enum(['after_food', 'before_food', 'with_food', 'empty_stomach', 'bedtime']).nullable().optional(),
  duration_days: z.union([z.number(), z.string(), z.null()]).optional(),
  quantity: z.union([z.number(), z.null()]).optional(),
  instructions: z.string().max(300).nullable().optional(),
  raw_text: z.string().max(1000).nullable().optional(),
  confidence: z.number().nullable().optional(),
  flags: z.array(z.any()).optional(),
  confirmed: z.array(z.string()).optional(),
});
const RxInput = z.object({
  patientId: z.string(),
  diagnosis: z.string().max(200).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  transcript: z.string().max(5000).nullable().optional(),
  speechLang: z.string().max(10).nullable().optional(),
  engine: z.string().max(20).nullable().optional(),
  items: z.array(ItemInput).min(1, 'Add at least one medicine').max(20),
});

function loadPatient(id) {
  const p = getDb().prepare('SELECT * FROM patients WHERE id = ?').get(id);
  if (!p) throw new HttpError(404, 'Patient not found. Patients must be registered by hospital staff first.');
  return p;
}

// ---- speech -> structured (doctor) ------------------------------------------
router.post('/extract', requireRole('doctor'), async (req, res) => {
  const { patientId, transcript, speechConfidence } = validate(
    z.object({ patientId: z.string(), transcript: z.string().trim().max(5000), speechConfidence: z.number().min(0).max(1).optional() }),
    req.body,
  );
  const patient = loadPatient(patientId);
  if (!transcript || transcript.split(/\s+/).length < 2) {
    return res.json({ items: [], warnings: [], unclear: true, message: 'The dictation was too short or unclear. Please repeat.' });
  }
  const result = await extractPrescription(transcript, { patient, speechConfidence });
  applyPrescriptionChecks(result.items, patient);
  audit(req, 'prescription.extracted', 'patient', patientId, { engine: result.engine, items: result.items.length });
  res.json(result);
});

// ---- guardrails: re-run the rule checks on a draft (used live while the doctor edits) ----
const DraftInput = z.object({ patientId: z.string(), rxId: z.union([z.number(), z.string()]).nullable().optional(), items: z.array(ItemInput).max(20) });

function checkDraft(data) {
  const patient = loadPatient(data.patientId);
  const rxId = data.rxId ? Number(data.rxId) : null;
  const items = data.items.map((i) => prepareItem(i, null, patient));
  applyPrescriptionChecks(items, patient, rxId);
  return { patient, items };
}

router.post('/check', requireRole('doctor'), (req, res) => {
  const { items } = checkDraft(validate(DraftInput, req.body));
  res.json({ items: items.map((it) => ({ flags: it.flags, unresolved: unresolved(it) })) });
});

// ---- AI safety second opinion (LLM). Rules always run first; the model can only add warnings. ----
router.post('/ai-review', requireRole('doctor'), async (req, res) => {
  const { patient, items } = checkDraft(validate(DraftInput, req.body));
  // Clear earlier AI flags: this review replaces them.
  for (const it of items) it.flags = it.flags.filter((f) => f.source !== 'ai');
  const review = await aiReview(items, patient, history.reviewContext(patient.id));
  items.forEach((it, i) => {
    it.flags = [...it.flags, ...review.items[i]];
  });
  audit(req, 'prescription.ai_review', 'patient', patient.id, { status: review.status, concerns: review.concerns.length });
  res.json({ status: review.status, message: review.message || null, items: items.map((it) => ({ flags: it.flags, unresolved: unresolved(it) })) });
});

// ---- doctor work queue ----------------------------------------------------------
router.get('/queue', requireRole('doctor'), (req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT p.id, p.patient_id, p.status, p.diagnosis, p.updated_at, p.pharmacy_note, pt.name AS patient_name, pt.age, pt.gender,
        (SELECT COUNT(*) FROM prescription_items i WHERE i.prescription_id = p.id) AS item_count
       FROM prescriptions p JOIN patients pt ON pt.id = p.patient_id
       WHERE p.status IN ('pending_approval','clarification_requested') ORDER BY p.status = 'clarification_requested' DESC, p.updated_at DESC`,
    )
    .all();
  const recent = getDb()
    .prepare(
      `SELECT p.id, p.patient_id, p.status, p.diagnosis, p.updated_at, pt.name AS patient_name FROM prescriptions p JOIN patients pt ON pt.id = p.patient_id
       WHERE p.doctor_id = ? AND p.status NOT IN ('pending_approval','clarification_requested') ORDER BY p.updated_at DESC LIMIT 15`,
    )
    .all(req.user.id);
  res.json({ queue: rows, recent });
});

// ---- create (saved as PENDING until explicitly approved) -------------------------
router.post('/', requireRole('doctor'), (req, res) => {
  const data = validate(RxInput, req.body);
  const patient = loadPatient(data.patientId);
  const items = applyPrescriptionChecks(data.items.map((i) => prepareItem(i, null, patient)), patient);
  const db = getDb();
  const nowIso = time.iso(time.now());
  const id = db.transaction(() => {
    const r = db
      .prepare('INSERT INTO prescriptions (patient_id, doctor_id, status, diagnosis, notes, transcript, speech_lang, engine, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(patient.id, req.user.id, 'pending_approval', data.diagnosis || null, data.notes || null, data.transcript || null, data.speechLang || null, data.engine || 'manual', nowIso, nowIso);
    writeItems(r.lastInsertRowid, items);
    return r.lastInsertRowid;
  })();
  audit(req, 'prescription.saved_pending', 'prescription', id, { patientId: patient.id });
  res.status(201).json({ prescription: getPrescription(id) });
});

// ---- read (doctor any; pharmacist once approved; patient own dispensed) ------------
router.get('/:id', requireRole('doctor', 'pharmacist', 'patient'), (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx) throw new HttpError(404, 'Prescription not found');
  const role = req.user.role;
  if (role === 'pharmacist' && rx.status === 'pending_approval') throw new HttpError(403, 'Only doctor-approved prescriptions are visible to the pharmacy.');
  if (role === 'patient') {
    if (rx.patient_id !== req.user.patient_id || !['dispensed', 'completed'].includes(rx.status)) throw new HttpError(403, 'You do not have permission to access this.');
    return res.json({ prescription: patientView(rx, rx.preferred_language) });
  }
  audit(req, 'prescription.viewed', 'prescription', rx.id);
  res.json({ prescription: rx });
});

// ---- edit (only before approval, or when pharmacy asked for clarification) ----------
router.put('/:id', requireRole('doctor'), (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx) throw new HttpError(404, 'Prescription not found');
  if (!['pending_approval', 'clarification_requested'].includes(rx.status)) throw new HttpError(409, `A ${rx.status.replace('_', ' ')} prescription cannot be edited.`);
  const data = validate(RxInput.omit({ patientId: true }).partial({ transcript: true }), req.body);
  const patient = loadPatient(rx.patient_id);
  const items = applyPrescriptionChecks(data.items.map((i, idx) => prepareItem(i, rx.items[idx], patient)), patient, rx.id);
  const db = getDb();
  const wasClarification = rx.status === 'clarification_requested';
  db.transaction(() => {
    db.prepare("UPDATE prescriptions SET diagnosis = ?, notes = ?, status = 'pending_approval', revision = revision + ?, updated_at = ?, pharmacy_note = CASE WHEN ? THEN pharmacy_note ELSE NULL END WHERE id = ?").run(
      data.diagnosis ?? rx.diagnosis,
      data.notes ?? rx.notes,
      wasClarification ? 1 : 0,
      time.iso(time.now()),
      wasClarification ? 1 : 0,
      rx.id,
    );
    if (data.transcript) db.prepare('UPDATE prescriptions SET transcript = ? WHERE id = ?').run(data.transcript, rx.id);
    writeItems(rx.id, items);
  })();
  audit(req, wasClarification ? 'prescription.revised_after_clarification' : 'prescription.edited', 'prescription', rx.id);
  res.json({ prescription: getPrescription(rx.id) });
});

// ---- approve (explicit doctor action) ------------------------------------------
router.post('/:id/approve', requireRole('doctor'), (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx) throw new HttpError(404, 'Prescription not found');
  if (rx.status !== 'pending_approval') throw new HttpError(409, 'Only prescriptions pending approval can be approved.');
  const blocking = rx.items.flatMap((it) => unresolved(it).map((f) => ({ item: it.medicine_name || `Item ${it.position + 1}`, ...f })));
  if (blocking.length) {
    return res.status(422).json({ error: 'Resolve or confirm all highlighted fields before approving.', blocking });
  }
  const nowIso = time.iso(time.now());
  const db = getDb();
  db.transaction(() => {
    db.prepare("UPDATE prescriptions SET status = 'approved', approved_at = ?, approved_by = ?, updated_at = ? WHERE id = ?").run(nowIso, req.user.id, nowIso, rx.id);
    db.prepare("UPDATE prescription_items SET pharmacy_status = 'pending', pharmacy_note = NULL WHERE prescription_id = ?").run(rx.id);
    assignColors(rx.id);
  })();
  audit(req, 'prescription.approved', 'prescription', rx.id, { revision: rx.revision });
  res.json({ prescription: getPrescription(rx.id) });
});

// ---- cancel / stop --------------------------------------------------------------
router.post('/:id/cancel', requireRole('doctor'), (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx) throw new HttpError(404, 'Prescription not found');
  if (['completed', 'cancelled'].includes(rx.status)) throw new HttpError(409, 'Prescription is already closed.');
  const { reason } = validate(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), req.body);
  getDb().prepare("UPDATE prescriptions SET status = 'cancelled', notes = trim(coalesce(notes,'') || ' [Cancelled: ' || ? || ']'), updated_at = ? WHERE id = ?").run(reason, time.iso(time.now()), rx.id);
  const cancelled = reminders.cancelForPrescription(rx.id, 'prescription cancelled by doctor');
  audit(req, 'prescription.cancelled', 'prescription', rx.id, { remindersCancelled: cancelled });
  res.json({ prescription: getPrescription(rx.id) });
});

module.exports = router;
