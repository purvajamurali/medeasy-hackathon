/**
 * Clinical safety guardrails. Deterministic rules are the source of truth and
 * always run; the optional LLM review (./ai-review) can only add warnings.
 */
const { getDb } = require('../../db');
const time = require('../time');
const { checkDose } = require('./dosing');
const { checkAllergy } = require('./allergy');
const { checkInteractions } = require('./interactions');

/** Flags that can never be "confirmed" away: the value itself must change. */
const HARD_STOP_CODES = new Set(['missing', 'invalid', 'overdose']);

function checkItem(item, patient) {
  return [...checkDose(item, patient), ...checkAllergy(item, patient)];
}

/**
 * Medicines the patient is currently on, from other prescriptions that were
 * approved or dispensed and whose course has not finished yet.
 */
function activeMedicines(patientId, excludeRxId = null) {
  if (!patientId) return [];
  const rows = getDb()
    .prepare(
      `SELECT i.medicine_id, i.medicine_name, i.strength, i.duration_days, p.id AS prescription_id, p.status, p.dispensed_at, p.approved_at
       FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id
       WHERE p.patient_id = ? AND p.status IN ('approved','dispensed') AND (? IS NULL OR p.id != ?)`,
    )
    .all(patientId, excludeRxId, excludeRxId);
  const now = time.now().getTime();
  return rows.filter((r) => {
    const start = Date.parse(r.dispensed_at || r.approved_at || '');
    if (!Number.isFinite(start) || !r.duration_days) return true;
    return start + r.duration_days * 86400000 > now;
  });
}

/** Add interaction / duplicate-therapy flags to a whole prescription (mutates items). */
function applyPrescriptionChecks(items, patient, excludeRxId = null) {
  const extra = checkInteractions(items, activeMedicines(patient && patient.id, excludeRxId));
  items.forEach((it, i) => {
    it.flags = [...(it.flags || []).filter((f) => f.field !== 'interaction'), ...extra[i]];
  });
  return items;
}

module.exports = { checkItem, activeMedicines, applyPrescriptionChecks, HARD_STOP_CODES };
