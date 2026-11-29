const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const time = require('../services/time');
const formulary = require('../services/formulary');
const { getPrescription } = require('../services/prescriptions');
const reminders = require('../services/reminders');
const { validate, HttpError } = require('./util');

const router = express.Router();
router.use(requireRole('pharmacist'));

function withStock(rx) {
  for (const it of rx.items) {
    it.stock = it.medicine_id && it.strength ? formulary.stockFor(it.medicine_id, it.strength) : null;
    it.inventory = it.medicine_id ? formulary.inventoryFor(it.medicine_id) : [];
  }
  // Pharmacist does not need contact details / allergies beyond what is on the Rx.
  return rx;
}

router.get('/queue', (req, res) => {
  const q = (statuses) =>
    getDb()
      .prepare(
        `SELECT p.id, p.patient_id, p.status, p.diagnosis, p.approved_at, p.updated_at, p.dispensed_at, p.revision, pt.name AS patient_name, pt.age, pt.gender, d.full_name AS doctor_name,
          (SELECT COUNT(*) FROM prescription_items i WHERE i.prescription_id = p.id) AS item_count
         FROM prescriptions p JOIN patients pt ON pt.id = p.patient_id JOIN users d ON d.id = p.doctor_id
         WHERE p.status IN (${statuses.map(() => '?').join(',')}) ORDER BY p.updated_at DESC LIMIT 50`,
      )
      .all(...statuses);
  res.json({ toVerify: q(['approved']), awaitingDoctor: q(['clarification_requested']), dispensed: q(['dispensed', 'completed']).slice(0, 20) });
});

router.get('/prescriptions/:id', (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx || rx.status === 'pending_approval') throw new HttpError(404, 'Prescription not found or not yet approved by a doctor.');
  audit(req, 'prescription.viewed', 'prescription', rx.id);
  res.json({ prescription: withStock(rx) });
});

const ItemStatus = z.object({
  status: z.enum(['verified', 'unavailable', 'clarification']),
  note: z.string().trim().max(300).optional(),
});

/** Pharmacist sets item status. Medicine, strength and dose can NOT be changed here. */
router.put('/items/:itemId', (req, res) => {
  const db = getDb();
  const item = db.prepare('SELECT * FROM prescription_items WHERE id = ?').get(req.params.itemId);
  if (!item) throw new HttpError(404, 'Item not found');
  const rx = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(item.prescription_id);
  if (rx.status !== 'approved') throw new HttpError(409, 'Items can only be verified on doctor-approved prescriptions.');
  const { status, note } = validate(ItemStatus, req.body);
  if (status !== 'verified' && !note) throw new HttpError(400, 'Add a note for the doctor explaining the issue.');
  if (status === 'verified') {
    const stock = item.medicine_id && item.strength ? formulary.stockFor(item.medicine_id, item.strength) : null;
    if (item.medicine_id && stock !== null && item.quantity && stock < item.quantity) {
      throw new HttpError(409, `Only ${stock} in stock but ${item.quantity} required. Mark as unavailable and flag for the doctor.`);
    }
    if (item.medicine_id && stock === null) throw new HttpError(409, 'This strength is not stocked. Mark as unavailable or needing clarification.');
  }
  db.prepare('UPDATE prescription_items SET pharmacy_status = ?, pharmacy_note = ? WHERE id = ?').run(status, note || null, item.id);
  db.prepare('UPDATE prescriptions SET updated_at = ? WHERE id = ?').run(time.iso(time.now()), rx.id);
  audit(req, `pharmacy.item_${status}`, 'prescription_item', item.id, { prescriptionId: rx.id });
  res.json({ prescription: withStock(getPrescription(rx.id)) });
});

router.post('/prescriptions/:id/request-clarification', (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx || rx.status !== 'approved') throw new HttpError(409, 'Only approved prescriptions awaiting verification can be flagged.');
  const issues = rx.items.filter((i) => ['unavailable', 'clarification'].includes(i.pharmacy_status));
  if (!issues.length) throw new HttpError(400, 'Mark at least one medicine as unavailable or needing clarification first.');
  const { note } = validate(z.object({ note: z.string().trim().max(500).optional() }), req.body || {});
  const summary = note || issues.map((i) => `${i.medicine_name} ${i.strength || ''}: ${i.pharmacy_note}`).join(' | ');
  getDb().prepare("UPDATE prescriptions SET status = 'clarification_requested', pharmacy_note = ?, updated_at = ? WHERE id = ?").run(summary, time.iso(time.now()), rx.id);
  audit(req, 'pharmacy.clarification_requested', 'prescription', rx.id, { items: issues.length });
  res.json({ prescription: withStock(getPrescription(rx.id)) });
});

const Dispense = z.object({
  items: z.array(z.object({ id: z.number().int(), dispensed_qty: z.number().int().min(1) })).min(1),
  note: z.string().trim().max(300).optional(),
});

router.post('/prescriptions/:id/dispense', (req, res) => {
  const rx = getPrescription(req.params.id);
  if (!rx) throw new HttpError(404, 'Prescription not found');
  if (rx.status !== 'approved') throw new HttpError(409, 'Only doctor-approved prescriptions can be dispensed.');
  const notVerified = rx.items.filter((i) => i.pharmacy_status !== 'verified');
  if (notVerified.length) throw new HttpError(409, `Verify every medicine before dispensing (${notVerified.map((i) => i.medicine_name).join(', ')}).`);
  const data = validate(Dispense, req.body);
  const byId = new Map(data.items.map((i) => [i.id, i.dispensed_qty]));
  const partial = [];
  for (const it of rx.items) {
    const q = byId.get(it.id);
    if (!q) throw new HttpError(400, `Enter the quantity dispensed for ${it.medicine_name}.`);
    if (it.quantity && q > it.quantity) throw new HttpError(400, `Cannot dispense more ${it.medicine_name} than prescribed (${it.quantity}).`);
    if (it.quantity && q < it.quantity) partial.push(`${it.medicine_name}: ${q} of ${it.quantity}`);
    const stock = it.medicine_id && it.strength ? formulary.stockFor(it.medicine_id, it.strength) : null;
    if (stock !== null && stock < q) throw new HttpError(409, `Insufficient stock for ${it.medicine_name} ${it.strength}.`);
  }
  if (partial.length && !data.note) throw new HttpError(400, 'Partial dispensing needs a note (e.g. remaining supply date).');

  const db = getDb();
  const nowIso = time.iso(time.now());
  db.transaction(() => {
    for (const it of rx.items) {
      const q = byId.get(it.id);
      db.prepare('UPDATE prescription_items SET dispensed_qty = ? WHERE id = ?').run(q, it.id);
      if (it.medicine_id && it.strength) db.prepare('UPDATE inventory SET stock_qty = stock_qty - ? WHERE medicine_id = ? AND strength = ?').run(q, it.medicine_id, it.strength);
    }
    db.prepare("UPDATE prescriptions SET status = 'dispensed', dispensed_at = ?, dispensed_by = ?, pharmacy_note = ?, updated_at = ? WHERE id = ?").run(nowIso, req.user.id, data.note || null, nowIso, rx.id);
  })();
  const count = reminders.generateForPrescription(rx.id);
  if (partial.length) {
    reminders.openFlag(rx.patient_id, 'partial_dispense', `Partially dispensed — ${partial.join('; ')}. ${data.note}`, { prescriptionId: rx.id });
  }
  audit(req, 'pharmacy.dispensed', 'prescription', rx.id, { reminders: count, partial: partial.length > 0 });
  res.json({ prescription: withStock(getPrescription(rx.id)), remindersScheduled: count });
});

router.get('/inventory', (req, res) => {
  const rows = getDb().prepare('SELECT m.id, m.name, m.form, i.strength, i.stock_qty FROM inventory i JOIN medicines m ON m.id = i.medicine_id ORDER BY m.name, i.strength').all();
  res.json({ inventory: rows });
});

module.exports = router;
