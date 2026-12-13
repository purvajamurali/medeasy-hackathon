/**
 * Prescription-level guardrails: duplicate therapy and well-known interactions,
 * checked across the new prescription AND the patient's other active medicines.
 */
const formulary = require('../formulary');

// Classes where two different drugs at once is almost always a mistake.
const DUPLICATE_CLASSES = new Set([
  'nsaid', 'proton pump inhibitor', 'h2 blocker', 'arb', 'ace inhibitor', 'sulfonylurea', 'beta blocker', 'statin',
  'antihistamine', 'calcium channel blocker', 'macrolide', 'fluoroquinolone', 'penicillin', 'cephalosporin', 'corticosteroid',
]);

const by = (ids = [], classes = []) => ({ ids, classes });
// Each rule: two sides; if one medicine matches each side, flag.
const RULES = [
  { a: by([], ['ace inhibitor']), b: by([], ['arb']), msg: 'ACE inhibitor + ARB (dual RAAS blockade): risk of high potassium and kidney injury.' },
  { a: by(['clopidogrel']), b: by(['omeprazole']), msg: 'Omeprazole reduces the effect of clopidogrel. Pantoprazole is preferred.' },
  { a: by(['aspirin', 'clopidogrel']), b: by(['ibuprofen', 'diclofenac']), msg: 'Antiplatelet + NSAID: higher bleeding risk. Consider gastro-protection or an alternative analgesic.' },
  { a: by(['prednisolone']), b: by(['ibuprofen', 'diclofenac', 'aspirin']), msg: 'Steroid + NSAID/aspirin: higher risk of stomach ulcer and bleeding.' },
  { a: by(['ciprofloxacin', 'doxycycline']), b: by(['calcium', 'zinc', 'ifa']), msg: 'Calcium, iron and zinc block absorption of this antibiotic. Tell the patient to take them at least 2 hours apart.' },
  { a: by(['levothyroxine']), b: by(['calcium', 'ifa']), msg: 'Calcium and iron reduce levothyroxine absorption — take them 4 hours apart.' },
  { a: by(['domperidone']), b: by(['azithromycin', 'ciprofloxacin', 'ondansetron']), msg: 'Both prolong the QT interval: risk of dangerous heart rhythm. Avoid the combination if possible.' },
  { a: by(['metronidazole']), b: by(['aspirin', 'clopidogrel']), msg: 'Metronidazole may add to bleeding risk with antiplatelets. Monitor.' },
  { a: by([], ['beta blocker']), b: by(['salbutamol']), msg: 'Beta blockers can worsen asthma and blunt salbutamol. Confirm the patient is not asthmatic.' },
];

const matches = (side, m) => side.ids.includes(m.medicine_id) || (m.drug_class && side.classes.includes(m.drug_class));

function enrich(item) {
  const med = item.medicine_id ? formulary.byId(item.medicine_id) : null;
  return { ...item, drug_class: med ? med.drug_class : null };
}

const flag = (level, code, message) => ({ field: 'interaction', level, code, message, source: 'safety' });

/**
 * @param items   the prescription being written (array of items)
 * @param active  the patient's other active medicines [{medicine_id, medicine_name, prescription_id}]
 * @returns array (same length as items) of extra flags for each item
 */
function checkInteractions(items, active = []) {
  const meds = items.map(enrich);
  const others = active.map(enrich);
  const out = items.map(() => []);

  meds.forEach((m, i) => {
    if (!m.medicine_name) return;
    // against earlier items of the same prescription
    for (let j = 0; j < i; j++) {
      const o = meds[j];
      if (!o.medicine_name) continue;
      if (m.medicine_id && m.medicine_id === o.medicine_id) {
        out[i].push(flag('warning', 'duplicate_medicine', `${m.medicine_name} is already on this prescription (item ${j + 1}).`));
      } else if (m.drug_class && m.drug_class === o.drug_class && DUPLICATE_CLASSES.has(m.drug_class)) {
        out[i].push(flag('warning', 'duplicate_therapy', `Duplicate therapy: ${m.medicine_name} and ${o.medicine_name} are both ${m.drug_class}s.`));
      }
      for (const r of RULES) {
        if ((matches(r.a, m) && matches(r.b, o)) || (matches(r.b, m) && matches(r.a, o))) {
          out[i].push(flag('warning', 'interaction', `Interaction with ${o.medicine_name}: ${r.msg}`));
        }
      }
    }
    // against medicines the patient is already taking
    for (const o of others) {
      if (m.medicine_id && m.medicine_id === o.medicine_id) {
        out[i].push(flag('warning', 'already_taking', `Patient is already taking ${o.medicine_name} (prescription #${o.prescription_id}). Stop the old one or confirm both.`));
      } else if (m.drug_class && m.drug_class === o.drug_class && DUPLICATE_CLASSES.has(m.drug_class)) {
        out[i].push(flag('warning', 'duplicate_therapy', `Duplicate therapy: patient already takes ${o.medicine_name} (${o.drug_class}, prescription #${o.prescription_id}).`));
      }
      for (const r of RULES) {
        if ((matches(r.a, m) && matches(r.b, o)) || (matches(r.b, m) && matches(r.a, o))) {
          out[i].push(flag('warning', 'interaction', `Interaction with current medicine ${o.medicine_name}: ${r.msg}`));
        }
      }
    }
  });
  return out;
}

module.exports = { checkInteractions };
