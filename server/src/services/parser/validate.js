/**
 * Safety validation applied to every prescription item, whatever produced it
 * (rule parser, Claude, or manual entry). Runs again on every save.
 */
const formulary = require('../formulary');

const REQUIRED = [
  ['medicine_name', 'medicine', 'Medicine name is required.'],
  ['strength', 'strength', 'Strength not dictated. Please enter it — the system will not assume a strength.'],
  ['dose_qty', 'dose_qty', 'Dose quantity not dictated (e.g. 1 tablet).'],
  ['dose_unit', 'dose_unit', 'Dose unit is required.'],
  ['frequency', 'frequency', 'Frequency / times of day not dictated.'],
  ['duration_days', 'duration_days', 'Duration not dictated (e.g. for 5 days).'],
];

const v = (field, level, code, message) => ({ field, level, code, message, source: 'validate' });

function validateItem(item, patient) {
  const flags = [];
  for (const [key, field, msg] of REQUIRED) {
    const val = item[key];
    if (val === null || val === undefined || val === '' || (typeof val === 'number' && Number.isNaN(val))) {
      flags.push(v(field, 'error', 'missing', msg));
    }
  }
  if (item.frequency && item.frequency !== 'SOS' && (!item.slots || !item.slots.length)) {
    flags.push(v('frequency', 'error', 'missing', 'Select at least one time of day.'));
  }
  if (typeof item.dose_qty === 'number' && item.dose_qty <= 0) flags.push(v('dose_qty', 'error', 'invalid', 'Dose must be greater than zero.'));
  if (typeof item.dose_qty === 'number' && ['tablet', 'capsule'].includes(item.dose_unit) && item.dose_qty > 4) {
    flags.push(v('dose_qty', 'warning', 'high_dose', `${item.dose_qty} ${item.dose_unit}s per dose is unusually high. Confirm.`));
  }
  if (typeof item.duration_days === 'number' && (item.duration_days <= 0 || !Number.isInteger(item.duration_days))) {
    flags.push(v('duration_days', 'error', 'invalid', 'Duration must be a whole number of days.'));
  }
  if (typeof item.duration_days === 'number' && item.duration_days > 180) {
    flags.push(v('duration_days', 'warning', 'long_duration', 'Duration longer than 6 months. Confirm.'));
  }

  const med = item.medicine_id ? formulary.byId(item.medicine_id) : null;
  if (item.medicine_name && !med) {
    flags.push(v('medicine', 'warning', 'not_in_formulary', 'Medicine is not in the hospital formulary; pharmacy may not stock it.'));
  }
  if (med && item.strength && med.strengths.length && !med.strengths.includes(item.strength)) {
    flags.push(v('strength', 'warning', 'non_standard_strength', `${item.strength} is not a stocked strength (stocked: ${med.strengths.join(', ')}).`));
  }

  const allergies = String((patient && patient.allergies) || '').toLowerCase();
  if (allergies && item.medicine_name) {
    const terms = allergies.split(/[,;/]+/).map((t) => t.trim()).filter((t) => t.length >= 3);
    const hay = [item.medicine_name, med && med.name, med && med.drug_class].filter(Boolean).join(' ').toLowerCase();
    const hit = terms.find((t) => hay.includes(t) || t.includes((med && med.name.toLowerCase()) || '\u0000'));
    if (hit) flags.push(v('allergy', 'error', 'allergy', `Recorded allergy: "${hit}". Confirm this medicine is safe for the patient.`));
  }
  return flags;
}

/** Combine persisted parse flags with fresh validation flags. */
function mergeFlags(existing, fresh) {
  const keep = (existing || []).filter((f) => f.source === 'parse');
  return [...keep, ...fresh];
}

/** Flags still blocking approval. Missing/invalid values can't be "confirmed" away. */
function unresolved(item) {
  const confirmed = new Set(item.confirmed || []);
  return (item.flags || []).filter((f) => {
    if (f.level === 'info') return false;
    if (f.source === 'validate' && (f.code === 'missing' || f.code === 'invalid')) return true;
    return !confirmed.has(f.field);
  });
}

module.exports = { validateItem, mergeFlags, unresolved };
