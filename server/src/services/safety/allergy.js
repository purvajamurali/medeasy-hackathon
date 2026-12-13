/**
 * Allergy guardrail: matches the patient's recorded allergies against the
 * prescribed medicine by name, brand alias and drug class, including known
 * cross-reactivity between classes (e.g. penicillin -> cephalosporins).
 */
const formulary = require('../formulary');

// allergy keyword -> { same: classes that are the same allergen, cross: classes with cross-reactivity }
const GROUPS = [
  { words: ['penicillin', 'amoxicillin', 'amoxycillin', 'ampicillin', 'augmentin', 'beta lactam', 'betalactam'], label: 'penicillin', same: ['penicillin'], cross: ['cephalosporin'] },
  { words: ['cephalosporin', 'cefixime', 'ceftriaxone', 'cephalexin', 'cefuroxime'], label: 'cephalosporin', same: ['cephalosporin'], cross: ['penicillin'] },
  { words: ['sulfa', 'sulpha', 'sulfonamide', 'sulphonamide', 'cotrimoxazole', 'septran', 'bactrim'], label: 'sulfonamide', same: [], cross: ['thiazide diuretic', 'loop diuretic', 'sulfonylurea'] },
  { words: ['nsaid', 'aspirin', 'ibuprofen', 'diclofenac', 'brufen', 'voveran', 'disprin', 'painkiller'], label: 'NSAID', same: ['nsaid'], cross: [] },
  { words: ['macrolide', 'erythromycin', 'azithromycin', 'clarithromycin'], label: 'macrolide', same: ['macrolide'], cross: [] },
  { words: ['quinolone', 'fluoroquinolone', 'ciprofloxacin', 'ofloxacin', 'levofloxacin', 'norfloxacin'], label: 'fluoroquinolone', same: ['fluoroquinolone'], cross: [] },
  { words: ['tetracycline', 'doxycycline', 'minocycline'], label: 'tetracycline', same: ['tetracycline'], cross: [] },
  { words: ['ace inhibitor', 'enalapril', 'ramipril', 'lisinopril', 'angioedema'], label: 'ACE inhibitor', same: ['ace inhibitor'], cross: ['arb'] },
  { words: ['statin', 'atorvastatin', 'rosuvastatin', 'simvastatin'], label: 'statin', same: ['statin'], cross: [] },
  { words: ['metronidazole', 'tinidazole', 'nitroimidazole'], label: 'nitroimidazole', same: ['nitroimidazole'], cross: [] },
];

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Split the free-text allergy field into individual terms. */
function allergyTerms(allergies) {
  return String(allergies || '')
    .split(/[,;/\n]+|\band\b/i)
    .map(norm)
    .filter((t) => t.length >= 3 && !/^(none|nil|no known|nkda|na)$/.test(t));
}

const flag = (level, code, message) => ({ field: 'allergy', level, code, message, source: 'safety' });

/** Allergy flags for one item. */
function checkAllergy(item, patient) {
  const terms = allergyTerms(patient && patient.allergies);
  if (!terms.length || !item.medicine_name) return [];
  const med = item.medicine_id ? formulary.byId(item.medicine_id) : null;
  const names = [item.medicine_name, med && med.name, ...((med && med.aliases) || [])].filter(Boolean).map(norm);
  const cls = norm(med && med.drug_class);

  for (const term of terms) {
    // 1. direct hit: allergy names this medicine, a brand of it, or its class
    if (names.some((n) => n.includes(term) || (n.length >= 4 && term.includes(n))) || (cls && (cls.includes(term) || term.includes(cls)))) {
      return [flag('error', 'allergy', `ALLERGY: patient is allergic to "${term}" and ${item.medicine_name} matches it. Do not give unless the allergy record is wrong.`)];
    }
    // 2. class-level / cross-reactive hit
    const g = GROUPS.find((x) => x.words.some((w) => term.includes(w) || w.includes(term)));
    if (g && cls) {
      if (g.same.includes(cls)) return [flag('error', 'allergy', `ALLERGY: ${item.medicine_name} is a ${cls}; patient has a recorded ${g.label} allergy ("${term}").`)];
      if (g.cross.includes(cls)) return [flag('warning', 'allergy_cross', `Possible cross-reactivity: ${item.medicine_name} (${cls}) with recorded ${g.label} allergy ("${term}"). Confirm it is safe.`)];
    }
  }
  return [];
}

module.exports = { checkAllergy, allergyTerms };
