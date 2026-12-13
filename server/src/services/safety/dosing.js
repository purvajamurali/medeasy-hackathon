/**
 * Deterministic dose guardrails (adult limits, oral route).
 *
 * usual  = usual maximum daily dose  -> exceeding it raises a WARNING the doctor must confirm.
 * hard   = absolute daily ceiling    -> exceeding it is an OVERDOSE error that cannot be confirmed
 *                                       away; the dose has to be changed before approval.
 * perDose = largest single dose that is normally given.
 *
 * Amounts are in mg unless `unit` says otherwise (mcg, IU). Sources: NLEM / BNF / product
 * labelling, rounded to conservative adult ceilings. Weight-based paediatric dosing is out of
 * scope, so children always get a "check weight-based dose" warning instead.
 */
const LIMITS = {
  paracetamol: { perDose: 1000, usual: 3000, hard: 4000 },
  'paracetamol-syrup': { perDose: 1000, usual: 3000, hard: 4000 },
  metformin: { perDose: 1000, usual: 2000, hard: 2550 },
  glimepiride: { perDose: 8, usual: 4, hard: 8, elderlyNote: 'Sulfonylureas cause prolonged hypoglycaemia in older adults — start low.' },
  gliclazide: { perDose: 160, usual: 240, hard: 320, elderlyNote: 'Sulfonylureas cause prolonged hypoglycaemia in older adults — start low.' },
  amlodipine: { perDose: 10, usual: 10, hard: 10 },
  atorvastatin: { perDose: 80, usual: 40, hard: 80 },
  telmisartan: { perDose: 80, usual: 80, hard: 80 },
  losartan: { perDose: 100, usual: 100, hard: 100 },
  enalapril: { perDose: 40, usual: 20, hard: 40 },
  ramipril: { perDose: 10, usual: 10, hard: 10 },
  hydrochlorothiazide: { perDose: 50, usual: 25, hard: 50 },
  furosemide: { perDose: 240, usual: 160, hard: 600 },
  metoprolol: { perDose: 200, usual: 200, hard: 400 },
  atenolol: { perDose: 100, usual: 100, hard: 100 },
  aspirin: { perDose: 1000, usual: 325, hard: 4000, usualNote: 'Above 325 mg/day is analgesic, not antiplatelet, dosing.' },
  clopidogrel: { perDose: 600, usual: 75, hard: 75, loadingOk: true },
  levothyroxine: { perDose: 300, usual: 200, hard: 300, unit: 'mcg' },
  pantoprazole: { perDose: 80, usual: 80, hard: 240 },
  omeprazole: { perDose: 40, usual: 40, hard: 120 },
  famotidine: { perDose: 40, usual: 40, hard: 160 },
  domperidone: { perDose: 10, usual: 30, hard: 30, usualNote: 'Domperidone is limited to 10 mg up to 3 times a day (QT risk).' },
  ondansetron: { perDose: 8, usual: 24, hard: 32 },
  amoxicillin: { perDose: 1000, usual: 3000, hard: 6000 },
  azithromycin: { perDose: 2000, usual: 500, hard: 2000 },
  ciprofloxacin: { perDose: 750, usual: 1500, hard: 1500 },
  doxycycline: { perDose: 200, usual: 200, hard: 200 },
  cefixime: { perDose: 400, usual: 400, hard: 800 },
  metronidazole: { perDose: 2000, usual: 1600, hard: 4000 },
  albendazole: { perDose: 400, usual: 800, hard: 800 },
  cetirizine: { perDose: 10, usual: 10, hard: 20 },
  montelukast: { perDose: 10, usual: 10, hard: 10 },
  salbutamol: { perDose: 200, usual: 800, hard: 1600, unit: 'mcg' },
  ibuprofen: { perDose: 800, usual: 1200, hard: 3200 },
  diclofenac: { perDose: 75, usual: 150, hard: 150 },
  prednisolone: { perDose: 60, usual: 60, hard: 100 },
  zinc: { perDose: 40, usual: 20, hard: 40 },
  calcium: { perDose: 1000, usual: 1500, hard: 2500 },
  'vitamin-d3': { perDose: 60000, usual: 4000, hard: 60000, unit: 'IU' },
};

const ELDERLY_NSAID = new Set(['ibuprofen', 'diclofenac']);
const NOT_IN_CHILDREN = { ciprofloxacin: 18, doxycycline: 8, aspirin: 16 };

const TO_MG = { mg: 1, g: 1000, mcg: 0.001, µg: 0.001, ug: 0.001 };

/**
 * Parse a strength string into { amount, unit, perMl }.
 *   "500 mg" -> { amount: 500, unit: 'mg' }
 *   "120 mg/5 ml" -> { amount: 24, unit: 'mg', perMl: true }
 */
function parseStrength(strength) {
  const m = String(strength || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*(mg|g|mcg|µg|ug|iu)\b(?:\s*\/\s*(\d+(?:\.\d+)?)?\s*ml)?/);
  if (!m) return null;
  let amount = parseFloat(m[1]);
  const unit = m[2] === 'iu' ? 'IU' : m[2];
  const perMl = m[3] !== undefined || /\/\s*ml/.test(strength);
  if (perMl) amount /= parseFloat(m[3] || '1');
  return { amount, unit, perMl };
}

/** Convert an amount to the unit a limit is expressed in. Returns null when not convertible. */
function convert(amount, from, to) {
  if (from === to) return amount;
  if (from === 'IU' || to === 'IU') return null;
  const mg = amount * (TO_MG[from] ?? NaN);
  const out = mg / (TO_MG[to] ?? NaN);
  return Number.isFinite(out) ? out : null;
}

/** Amount of drug in one dose, in the limit's unit, or null if it cannot be worked out. */
function perDoseAmount(item, limitUnit = 'mg') {
  const s = parseStrength(item.strength);
  const qty = Number(item.dose_qty);
  if (!s || !Number.isFinite(qty) || qty <= 0) return null;
  let units = qty;
  if (s.perMl) {
    if (item.dose_unit === 'ml') units = qty;
    else if (item.dose_unit === 'teaspoon') units = qty * 5;
    else return null;
  } else if (!['tablet', 'capsule', 'puff', 'sachet', 'drop'].includes(item.dose_unit)) {
    return null;
  }
  return convert(s.amount * units, s.unit, limitUnit);
}

const fmt = (n, unit) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))} ${unit}`;
const flag = (field, level, code, message) => ({ field, level, code, message, source: 'safety' });

/** Dose + age checks for one item. Returns flags. */
function checkDose(item, patient) {
  const out = [];
  const id = item.medicine_id;
  const age = patient && Number.isFinite(Number(patient.age)) ? Number(patient.age) : null;

  if (age !== null && id && NOT_IN_CHILDREN[id] && age < NOT_IN_CHILDREN[id]) {
    out.push(flag('safety', 'warning', 'age_contraindication', `${item.medicine_name} is normally avoided under ${NOT_IN_CHILDREN[id]} years (patient is ${age}).`));
  }
  if (age !== null && age >= 65 && id && ELDERLY_NSAID.has(id)) {
    out.push(flag('safety', 'warning', 'elderly_caution', `NSAIDs in patients over 65 raise the risk of GI bleeding and kidney injury. Confirm, and consider gastro-protection.`));
  }

  const lim = id && LIMITS[id];
  if (!lim) return out;
  const unit = lim.unit || 'mg';
  const perDose = perDoseAmount(item, unit);
  if (perDose === null) return out;

  if (age !== null && age < 12) {
    out.push(flag('dose_qty', 'warning', 'paediatric_dose', `Patient is ${age} — check the weight-based dose. Adult limits are shown only as a ceiling.`));
  }
  if (age !== null && age >= 65 && lim.elderlyNote) out.push(flag('safety', 'warning', 'elderly_caution', lim.elderlyNote));

  if (perDose > lim.perDose) {
    out.push(flag('dose_qty', 'error', 'overdose', `Single dose of ${fmt(perDose, unit)} exceeds the maximum single dose of ${fmt(lim.perDose, unit)} for ${item.medicine_name}. Reduce the dose.`));
  }

  // Daily total only makes sense for scheduled (not SOS / weekly) dosing.
  const scheduled = item.frequency !== 'SOS' && item.frequency !== 'WEEKLY' && Array.isArray(item.slots) && item.slots.length;
  if (!scheduled) return out;
  const daily = perDose * item.slots.length;
  const loading = lim.loadingOk && Number(item.duration_days) === 1;
  if (!loading && daily > lim.hard) {
    out.push(flag('dose_qty', 'error', 'overdose', `Overdose: ${fmt(daily, unit)} per day of ${item.medicine_name} exceeds the maximum of ${fmt(lim.hard, unit)}/day. Change the dose or frequency.`));
  } else if (!loading && daily > lim.usual) {
    out.push(flag('dose_qty', 'warning', 'high_daily_dose', `${fmt(daily, unit)} per day is above the usual maximum of ${fmt(lim.usual, unit)}/day.${lim.usualNote ? ` ${lim.usualNote}` : ''} Confirm.`));
  }
  return out;
}

module.exports = { LIMITS, parseStrength, perDoseAmount, checkDose };
