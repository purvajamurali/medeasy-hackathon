/**
 * Understand what a doctor typed in the "Dose per time" box.
 *  - "50 mg", "0.5 g", "250 mg/5 ml"  -> that is the STRENGTH, not the dose.
 *  - "2 tablets", "1 tab", "5 ml"     -> dose quantity + unit.
 *  - "50 mg 1 tablet"                 -> both.
 *  - a bare number on a tablet/capsule larger than 4 ("50") -> nobody takes 50 tablets at once:
 *    it is the strength in mg (matched to a stocked strength when possible).
 * Returns { strength?, dose_qty?, dose_unit?, note? } or null if nothing usable.
 */
const UNIT_WORDS = [
  ['tablet', /^(tablets?|tabs?)$/],
  ['capsule', /^(capsules?|caps?)$/],
  ['ml', /^(ml|millilit(?:re|er)s?)$/],
  ['puff', /^puffs?$/],
  ['drop', /^drops?$/],
  ['sachet', /^sachets?$/],
];
const STRENGTH_RE = /(\d+(?:\.\d+)?)\s*(mg|mgs|milligrams?|mcg|micrograms?|g|grams?|iu)\b(?:\s*(?:\/|per|in)\s*(\d+(?:\.\d+)?)\s*ml)?/i;

function unitName(u) {
  u = u.toLowerCase();
  if (/^m(?:g|gs|illigrams?)$/.test(u)) return 'mg';
  if (/^(mcg|micrograms?)$/.test(u)) return 'mcg';
  if (/^(g|grams?)$/.test(u)) return 'g';
  return 'IU';
}

export function interpretDose(text, med) {
  let s = String(text || '').trim().toLowerCase();
  if (!s) return null;
  const out = {};
  const sm = s.match(STRENGTH_RE);
  if (sm) {
    out.strength = sm[3] ? `${sm[1]} ${unitName(sm[2])}/${sm[3]} ml` : `${sm[1]} ${unitName(sm[2])}`;
    s = s.replace(sm[0], ' ').trim();
  }
  const dm = s.match(/(\d+(?:\.\d+)?|half|one|two|three|four)\s*([a-z]+)?/);
  if (dm) {
    const words = { half: 0.5, one: 1, two: 2, three: 3, four: 4 };
    const n = words[dm[1]] ?? Number(dm[1]);
    const unit = dm[2] ? (UNIT_WORDS.find(([, re]) => re.test(dm[2])) || [null])[0] : null;
    const solid = med && (med.form === 'tablet' || med.form === 'capsule');
    if (!unit && !out.strength && solid && n > 4) {
      const known = (med.strengths || []).find((st) => parseFloat(st) === n);
      out.strength = known || `${n} mg`;
      out.note = `${n} is the strength (${out.strength}), not ${n} ${med.form}s — moved it to Strength. Enter how many ${med.form}s per time.`;
      return out;
    }
    out.dose_qty = n;
    if (unit) out.dose_unit = unit;
  }
  if (out.strength && out.dose_qty === undefined) out.note = `${out.strength} is the strength — moved it to Strength. Enter how many ${med ? `${med.form}s` : 'tablets'} per time.`;
  return Object.keys(out).length ? out : null;
}
