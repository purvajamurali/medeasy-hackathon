/**
 * Earlier consultations for the fictional demo patients, so the doctor's
 * "Previous consultations" and AI summary have something real to show:
 * visits over the past ~1.5 years, seen by three different doctors, with
 * diagnoses and the medicines given.
 *
 * Runs once per database (marker in `counters`) and only touches the demo
 * patients (MED-2026-00001..5 with their demo names), so databases seeded
 * before this feature existed get the history on the next start.
 */
const bcrypt = require('bcryptjs');
const time = require('../services/time');

const MARKER = 'demo-history-v1';

const DOCTORS = [
  { username: 'dr.kavitha', full_name: 'Dr. Kavitha Raman (General Medicine)' },
  { username: 'dr.anil', full_name: 'Dr. Anil Verma (Family Physician)' },
];

const SLOTS = { '1-0-0': ['morning'], '0-0-1': ['night'], '1-0-1': ['morning', 'night'], '1-1-1': ['morning', 'afternoon', 'night'] };
const FORM = { amoxicillin: 'capsule', omeprazole: 'capsule', doxycycline: 'capsule' };
const med = (id, name, strength, frequency, days, timing = 'after_food', extra = {}) => ({ id, name, strength, frequency, days, timing, ...extra });

// [patientId, demo name, daysAgo, doctor key, reason for visit, diagnosis, medicines]
const HISTORY = [
  ['MED-2026-00001', 'Lakshmi Subramanian', 520, 'kavitha', 'Itchy red rash all over the body after taking amoxicillin from a private clinic', 'Drug allergy (penicillin) — rash', [med('cetirizine', 'Cetirizine', '10 mg', '0-0-1', 5)]],
  ['MED-2026-00001', 'Lakshmi Subramanian', 400, 'kavitha', 'Burning while passing urine and mild fever for two days', 'Urinary tract infection', [med('ciprofloxacin', 'Ciprofloxacin', '500 mg', '1-0-1', 5), med('paracetamol', 'Paracetamol', '500 mg', '1-1-1', 3)]],
  ['MED-2026-00001', 'Lakshmi Subramanian', 300, 'anil', 'Pain in both knees, worse when climbing stairs', 'Osteoarthritis of both knees', [med('paracetamol', 'Paracetamol', '500 mg', '1-0-1', 10), med('calcium', 'Calcium', '500 mg', '0-0-1', 30)]],
  ['MED-2026-00001', 'Lakshmi Subramanian', 180, 'arun', 'Giddiness; BP 168/96 at the village health camp', 'Hypertension', [med('amlodipine', 'Amlodipine', '5 mg', '1-0-0', 30, null)]],
  ['MED-2026-00001', 'Lakshmi Subramanian', 120, 'arun', 'Fasting sugar 186 at the camp; BP follow-up', 'Type 2 diabetes mellitus; Hypertension (controlled)', [med('metformin', 'Metformin', '500 mg', '1-0-1', 30), med('amlodipine', 'Amlodipine', '5 mg', '1-0-0', 30, null)]],

  ['MED-2026-00002', 'Ramesh Kumar Yadav', 240, 'anil', 'Feeling very thirsty and passing urine often for a month', 'Type 2 diabetes mellitus (new)', [med('metformin', 'Metformin', '500 mg', '1-0-0', 30)]],
  ['MED-2026-00002', 'Ramesh Kumar Yadav', 150, 'anil', 'Sugar review — fasting 162', 'Type 2 diabetes mellitus', [med('metformin', 'Metformin', '500 mg', '1-0-1', 30)]],
  ['MED-2026-00002', 'Ramesh Kumar Yadav', 45, 'kavitha', 'Low back pain after lifting sacks', 'Acute low back strain', [med('diclofenac', 'Diclofenac', '50 mg', '1-0-1', 5), med('pantoprazole', 'Pantoprazole', '40 mg', '1-0-0', 5, 'empty_stomach')]],

  ['MED-2026-00003', 'Murugan Pandian', 260, 'kavitha', 'Chest heaviness on walking fast; ECG normal at rest', 'Suspected stable angina — referred to district hospital', [med('aspirin', 'Aspirin', '75 mg', '0-0-1', 30), med('atorvastatin', 'Atorvastatin', '20 mg', '0-0-1', 30)]],
  ['MED-2026-00003', 'Murugan Pandian', 95, 'arun', 'Cold, sneezing and blocked nose', 'Allergic rhinitis', [med('cetirizine', 'Cetirizine', '10 mg', '0-0-1', 5)]],

  ['MED-2026-00004', 'Fatima Begum', 160, 'anil', 'Burning in the chest and sour belching after meals', 'Gastritis / acid reflux', [med('pantoprazole', 'Pantoprazole', '40 mg', '1-0-0', 14, 'empty_stomach')]],
  ['MED-2026-00004', 'Fatima Begum', 70, 'arun', 'Headache, BP 158/98 on two readings', 'Hypertension (new)', [med('telmisartan', 'Telmisartan', '40 mg', '1-0-0', 30, 'before_food')]],

  ['MED-2026-00005', "John D'Souza", 210, 'kavitha', 'Twisted right ankle playing football, swelling', 'Right ankle sprain', [med('ibuprofen', 'Ibuprofen', '400 mg', '1-0-1', 5)]],
];

// Today's reasons for visit (same as a fresh seed) for databases seeded before visits existed.
const TODAY = [
  ['MED-2026-00001', 'Sore throat and fever since two days, also wants her sugar checked'],
  ['MED-2026-00002', 'Diabetes review — sugar readings above 250 at home, feeling tired'],
  ['MED-2026-00003', 'Routine check — cholesterol report from the camp was high'],
  ['MED-2026-00004', 'Headache and high BP reading at the pharmacy'],
  ['MED-2026-00005', 'Cough with fever for a week'],
];

function addDemoHistory(d) {
  if (d.prepare('SELECT value FROM counters WHERE name = ?').get(MARKER)) return { added: false };
  const staff = d.prepare("SELECT id FROM users WHERE role = 'staff' ORDER BY id LIMIT 1").get();
  const pharmacist = d.prepare("SELECT id FROM users WHERE role = 'pharmacist' ORDER BY id LIMIT 1").get();
  const arun = d.prepare("SELECT id FROM users WHERE role = 'doctor' ORDER BY id LIMIT 1").get();
  const isDemo = d.prepare('SELECT 1 FROM patients WHERE id = ? AND name = ?');
  if (!staff || !arun || !isDemo.get('MED-2026-00001', 'Lakshmi Subramanian')) {
    d.prepare('INSERT OR REPLACE INTO counters (name, value) VALUES (?, 1)').run(MARKER);
    return { added: false };
  }
  const ts = (daysAgo, hour = 10) => {
    const t = new Date(time.now().getTime() - daysAgo * 86400000);
    t.setUTCHours(hour - 5, 30, 0, 0); // ~10:00 IST clinic time
    return time.iso(t);
  };

  const tx = d.transaction(() => {
    const doctors = { arun: arun.id };
    for (const doc of DOCTORS) {
      const existing = d.prepare('SELECT id FROM users WHERE username = ?').get(doc.username);
      doctors[doc.username.replace('dr.', '')] = existing
        ? existing.id
        : d.prepare('INSERT INTO users (username, password_hash, role, full_name, created_at) VALUES (?,?,?,?,?)').run(doc.username, bcrypt.hashSync('Doctor@123', 10), 'doctor', doc.full_name, ts(600)).lastInsertRowid;
    }
    const visit = d.prepare('INSERT INTO visits (patient_id, reason, channel, recorded_by, created_at) VALUES (?,?,?,?,?)');
    const rxQ = d.prepare(
      "INSERT INTO prescriptions (patient_id, doctor_id, status, diagnosis, transcript, speech_lang, engine, created_at, updated_at, approved_at, approved_by, dispensed_at, dispensed_by, pharmacy_note) VALUES (?,?,'completed',?,NULL,'en-IN','manual',?,?,?,?,?,?,NULL)",
    );
    const itemQ = d.prepare(
      "INSERT INTO prescription_items (prescription_id, position, medicine_id, medicine_name, form, strength, dose_qty, dose_unit, frequency, slots, timing, duration_days, quantity, instructions, confidence, flags, confirmed, pharmacy_status, pharmacy_note, dispensed_qty) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?,NULL,1,'[]','[]','verified',NULL,?)",
    );
    const hasVisits = d.prepare('SELECT COUNT(*) c FROM visits WHERE patient_id = ?');
    const noVisitsBefore = new Set(TODAY.map(([pid]) => pid).filter((pid) => hasVisits.get(pid).c === 0));

    for (const [pid, name, daysAgo, doc, reason, diagnosis, meds] of HISTORY) {
      if (!isDemo.get(pid, name)) continue;
      const at = ts(daysAgo);
      const by = doctors[doc];
      visit.run(pid, reason, 'voice', staff.id, ts(daysAgo, 9));
      const rx = rxQ.run(pid, by, diagnosis, at, at, at, by, at, pharmacist ? pharmacist.id : null).lastInsertRowid;
      meds.forEach((m, i) => {
        const form = FORM[m.id] || 'tablet';
        const slots = SLOTS[m.frequency];
        const qty = slots.length * m.days;
        itemQ.run(rx, i, m.id, m.name, form, m.strength, form, m.frequency, JSON.stringify(slots), m.timing, m.days, qty, qty);
      });
    }
    for (const [pid, reason] of TODAY) {
      if (noVisitsBefore.has(pid) && d.prepare('SELECT 1 FROM patients WHERE id = ?').get(pid)) visit.run(pid, reason, 'voice', staff.id, time.iso(new Date(time.now().getTime() - 3600000)));
    }
    d.prepare('INSERT OR REPLACE INTO counters (name, value) VALUES (?, 1)').run(MARKER);
  });
  tx();
  return { added: true };
}

module.exports = { addDemoHistory, DOCTORS };
