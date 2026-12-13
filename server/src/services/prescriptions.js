const { getDb, parseJson } = require('../db');
const formulary = require('./formulary');
const { validateItem, mergeFlags, unresolved } = require('./parser/validate');
const { quantityFor, slotsToFrequency, SLOT_ORDER } = require('./parser/rules');
const { medicineLine } = require('./messages');

const ITEM_JSON = ['slots', 'flags', 'confirmed'];

function getPrescription(id) {
  const db = getDb();
  const rx = db
    .prepare(
      `SELECT p.*, d.full_name AS doctor_name, ph.full_name AS dispensed_by_name, pt.name AS patient_name, pt.age AS patient_age,
              pt.gender AS patient_gender, pt.preferred_language, pt.allergies
       FROM prescriptions p JOIN users d ON d.id = p.doctor_id LEFT JOIN users ph ON ph.id = p.dispensed_by
       JOIN patients pt ON pt.id = p.patient_id WHERE p.id = ?`,
    )
    .get(id);
  if (!rx) return null;
  rx.items = db.prepare('SELECT * FROM prescription_items WHERE prescription_id = ? ORDER BY position').all(id).map((i) => parseJson(i, ITEM_JSON));
  for (const it of rx.items) {
    it.unresolved = unresolved(it);
    // Patient-language and English instruction lines (for printouts and labels)
    if (it.medicine_name && it.dose_qty && it.duration_days) {
      it.line_local = medicineLine(it, rx.preferred_language);
      it.line_en = medicineLine(it, 'en');
    }
  }
  return rx;
}

/** Normalise an item coming from the doctor's review form and re-run safety validation. */
function prepareItem(input, existing, patient) {
  const med = input.medicine_id ? formulary.byId(input.medicine_id) : null;
  const slots = SLOT_ORDER.filter((s) => (input.slots || []).includes(s));
  const frequency = input.frequency === 'SOS' || input.frequency === 'WEEKLY' ? input.frequency : slotsToFrequency(slots);
  const item = {
    medicine_id: med ? med.id : null,
    medicine_name: med ? med.name : (input.medicine_name || '').trim() || null,
    form: med ? med.form : input.form || null,
    strength: input.strength ? String(input.strength).trim() : null,
    dose_qty: input.dose_qty === '' || input.dose_qty === null || input.dose_qty === undefined ? null : Number(input.dose_qty),
    dose_unit: input.dose_unit || null,
    frequency,
    slots: frequency === 'SOS' ? [] : slots,
    timing: input.timing || null,
    duration_days: input.duration_days === '' || input.duration_days === null || input.duration_days === undefined ? null : Number(input.duration_days),
    instructions: input.instructions ? String(input.instructions).trim() : null,
    raw_text: input.raw_text || (existing && existing.raw_text) || null,
    confidence: typeof input.confidence === 'number' ? input.confidence : existing ? existing.confidence : 1,
    confirmed: Array.isArray(input.confirmed) ? [...new Set(input.confirmed)] : [],
  };
  item.quantity = quantityFor(item) ?? (input.quantity ? Number(input.quantity) : null);
  // Keep what the parser heard and what the AI review raised; every rule flag is recomputed.
  const parseFlags = Array.isArray(input.flags) ? input.flags.filter((f) => f && (f.source === 'parse' || f.source === 'ai')) : [];
  item.flags = mergeFlags(parseFlags, validateItem(item, patient));
  return item;
}

function writeItems(prescriptionId, items) {
  const db = getDb();
  db.prepare('DELETE FROM prescription_items WHERE prescription_id = ?').run(prescriptionId);
  const ins = db.prepare(
    `INSERT INTO prescription_items (prescription_id, position, medicine_id, medicine_name, form, strength, dose_qty, dose_unit, frequency, slots, timing,
      duration_days, quantity, instructions, raw_text, confidence, flags, confirmed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  items.forEach((it, i) =>
    ins.run(prescriptionId, i, it.medicine_id, it.medicine_name, it.form, it.strength, it.dose_qty, it.dose_unit, it.frequency, JSON.stringify(it.slots), it.timing, it.duration_days, it.quantity, it.instructions, it.raw_text, it.confidence, JSON.stringify(it.flags), JSON.stringify(it.confirmed)),
  );
}

/** Patient-friendly view: localized line + English line per item. */
function patientView(rx, lang) {
  return {
    id: rx.id,
    status: rx.status,
    diagnosis: rx.diagnosis,
    doctor_name: rx.doctor_name,
    dispensed_at: rx.dispensed_at,
    items: rx.items.map((it) => ({
      id: it.id,
      medicine_name: it.medicine_name,
      strength: it.strength,
      dose_qty: it.dose_qty,
      dose_unit: it.dose_unit,
      slots: it.slots,
      frequency: it.frequency,
      timing: it.timing,
      duration_days: it.duration_days,
      instructions: it.instructions,
      color_code: it.color_code,
      line: medicineLine(it, lang),
      line_en: medicineLine(it, 'en'),
    })),
  };
}

module.exports = { getPrescription, prepareItem, writeItems, patientView, ITEM_JSON };
