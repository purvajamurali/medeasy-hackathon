/**
 * Seeds the formulary, staff accounts and fictional demo patients.
 *   node src/db/seed.js --reset   (wipe and re-seed)
 * All patients are fictional.
 */
const fs = require('fs');
const bcrypt = require('bcryptjs');
const config = require('../config');
const db = require('./index');
const time = require('../services/time');
const formularyData = require('../services/formulary-data');

const USERS = [
  { username: 'staff', password: 'Staff@123', role: 'staff', full_name: 'Meena Raghavan (Registration Desk)' },
  { username: 'doctor', password: 'Doctor@123', role: 'doctor', full_name: 'Dr. Arun Prakash' },
  { username: 'pharmacist', password: 'Pharma@123', role: 'pharmacist', full_name: 'Selvi Kannan (Pharmacist)' },
];

const PATIENTS = [
  { id: 'MED-2026-00001', name: 'Lakshmi Subramanian', age: 68, gender: 'female', mobile: '9876543210', address: 'Door 12, Mettu Street, Keelapatti village, Madurai district, Tamil Nadu 625001', preferred_language: 'ta', allergies: 'Penicillin', pin: '1234' },
  { id: 'MED-2026-00002', name: 'Ramesh Kumar Yadav', age: 52, gender: 'male', mobile: '9812345678', address: 'Ward 4, Bhimpur village, Barabanki district, Uttar Pradesh 225001', preferred_language: 'hi', allergies: null, pin: '2345' },
  { id: 'MED-2026-00003', name: 'Murugan Pandian', age: 61, gender: 'male', mobile: '9443322110', address: '45, Kovil Street, Thirumangalam, Madurai district, Tamil Nadu 625706', preferred_language: 'ta', allergies: null, pin: '3456' },
  { id: 'MED-2026-00004', name: 'Fatima Begum', age: 45, gender: 'female', mobile: '9988776655', address: 'House 7, Station Road, Hapur, Uttar Pradesh 245101', preferred_language: 'hi', allergies: null, pin: '4567' },
  { id: 'MED-2026-00005', name: 'John D\'Souza', age: 34, gender: 'male', mobile: '9900112233', address: 'Flat 3B, St. Mary\'s Road, Mangaluru, Karnataka 575001', preferred_language: 'en', allergies: null, pin: '5678' },
];

function seedFormulary(d) {
  const insM = d.prepare('INSERT OR REPLACE INTO medicines (id, name, aliases, form, drug_class, strengths, name_hi, name_ta) VALUES (?,?,?,?,?,?,?,?)');
  const insI = d.prepare('INSERT OR REPLACE INTO inventory (medicine_id, strength, stock_qty) VALUES (?,?,?)');
  for (const m of formularyData) {
    insM.run(m.id, m.name, JSON.stringify(m.aliases), m.form, m.class, JSON.stringify(Object.keys(m.strengths)), m.hi, m.ta);
    for (const [s, q] of Object.entries(m.strengths)) insI.run(m.id, s, q);
  }
}

function seed({ reset = false } = {}) {
  if (reset && config.dbPath !== ':memory:') {
    db.close();
    for (const f of [config.dbPath, `${config.dbPath}-wal`, `${config.dbPath}-shm`]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  const d = db.open();
  if (d.prepare('SELECT COUNT(*) c FROM users').get().c > 0) return { seeded: false };

  const ts = (offsetDays = 0, hours = 0) => time.iso(new Date(time.now().getTime() + offsetDays * 86400000 + hours * 3600000));
  const tx = d.transaction(() => {
    seedFormulary(d);
    const ids = {};
    for (const u of USERS) {
      const r = d.prepare('INSERT INTO users (username, password_hash, role, full_name, created_at) VALUES (?,?,?,?,?)').run(u.username, bcrypt.hashSync(u.password, 10), u.role, u.full_name, ts(-120));
      ids[u.role] = r.lastInsertRowid;
    }
    PATIENTS.forEach((p, idx) => {
      const created = ts(-100 + idx * 10);
      d.prepare(
        'INSERT INTO patients (id, name, age, gender, mobile, address, preferred_language, consent_given, consent_at, allergies, registered_by, created_at, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,1,?,?,?,?,?,?)',
      ).run(p.id, p.name, p.age, p.gender, p.mobile, p.address, p.preferred_language, created, p.allergies, ids.staff, created, created, ids.staff);
      d.prepare('INSERT INTO users (username, password_hash, role, full_name, patient_id, created_at) VALUES (?,?,?,?,?,?)').run(p.id.toLowerCase(), bcrypt.hashSync(p.pin, 10), 'patient', p.name, p.id, created);
      d.prepare('INSERT INTO patient_history (patient_id, action, changes, changed_by, changed_at) VALUES (?,?,?,?,?)').run(p.id, 'registered', null, ids.staff, created);
    });
    d.prepare("INSERT OR REPLACE INTO counters (name, value) VALUES ('patient-2026', ?)").run(PATIENTS.length);

    const addRx = (patientId, status, diagnosis, items, { daysAgo = 0, note = null } = {}) => {
      const at = ts(-daysAgo);
      const r = d
        .prepare('INSERT INTO prescriptions (patient_id, doctor_id, status, diagnosis, transcript, speech_lang, engine, created_at, updated_at, approved_at, approved_by, dispensed_at, dispensed_by, pharmacy_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(
          patientId, ids.doctor, status, diagnosis, null, 'en-IN', 'manual', at, at,
          status !== 'pending_approval' ? at : null, status !== 'pending_approval' ? ids.doctor : null,
          ['dispensed', 'completed'].includes(status) ? at : null, ['dispensed', 'completed'].includes(status) ? ids.pharmacist : null, note,
        );
      items.forEach((it, i) => {
        d.prepare(
          'INSERT INTO prescription_items (prescription_id, position, medicine_id, medicine_name, form, strength, dose_qty, dose_unit, frequency, slots, timing, duration_days, quantity, instructions, confidence, flags, confirmed, pharmacy_status, pharmacy_note, dispensed_qty) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?)',
        ).run(r.lastInsertRowid, i, it.medicine_id, it.medicine_name, it.form, it.strength, it.dose_qty, it.dose_unit, it.frequency, JSON.stringify(it.slots), it.timing, it.duration_days, it.quantity, it.instructions || null, '[]', '[]', it.pharmacy_status || 'pending', it.pharmacy_note || null, it.dispensed_qty || null);
      });
      return r.lastInsertRowid;
    };

    // Lakshmi: past (completed) prescription only — the live demo creates her new one.
    addRx('MED-2026-00001', 'completed', 'Viral fever', [
      { medicine_id: 'paracetamol', medicine_name: 'Paracetamol', form: 'tablet', strength: '500 mg', dose_qty: 1, dose_unit: 'tablet', frequency: '1-1-1', slots: ['morning', 'afternoon', 'night'], timing: 'after_food', duration_days: 3, quantity: 9, pharmacy_status: 'verified', dispensed_qty: 9 },
    ], { daysAgo: 75 });

    // Ramesh: active, dispensed — reminders running; two missed calls -> follow-up flag.
    const rameshRx = addRx('MED-2026-00002', 'dispensed', 'Type 2 diabetes mellitus', [
      { medicine_id: 'metformin', medicine_name: 'Metformin', form: 'tablet', strength: '500 mg', dose_qty: 1, dose_unit: 'tablet', frequency: '1-0-1', slots: ['morning', 'night'], timing: 'after_food', duration_days: 30, quantity: 60, pharmacy_status: 'verified', dispensed_qty: 60 },
    ], { daysAgo: 2 });

    // Murugan: pharmacist asked doctor for clarification (40 mg out of stock).
    addRx('MED-2026-00003', 'clarification_requested', 'Dyslipidaemia', [
      { medicine_id: 'atorvastatin', medicine_name: 'Atorvastatin', form: 'tablet', strength: '40 mg', dose_qty: 1, dose_unit: 'tablet', frequency: '0-0-1', slots: ['night'], timing: 'after_food', duration_days: 30, quantity: 30, pharmacy_status: 'unavailable', pharmacy_note: 'Atorvastatin 40 mg out of stock. 10 mg and 20 mg available. Please advise.' },
    ], { daysAgo: 0, note: 'Awaiting doctor clarification' });

    // Fatima: approved, waiting in pharmacy queue.
    addRx('MED-2026-00004', 'approved', 'Hypertension', [
      { medicine_id: 'telmisartan', medicine_name: 'Telmisartan', form: 'tablet', strength: '40 mg', dose_qty: 1, dose_unit: 'tablet', frequency: '1-0-0', slots: ['morning'], timing: 'before_food', duration_days: 30, quantity: 30 },
      { medicine_id: 'pantoprazole', medicine_name: 'Pantoprazole', form: 'tablet', strength: '40 mg', dose_qty: 1, dose_unit: 'tablet', frequency: '1-0-0', slots: ['morning'], timing: 'empty_stomach', duration_days: 14, quantity: 14 },
    ], { daysAgo: 0 });

    // John: active course with a help request.
    const johnRx = addRx('MED-2026-00005', 'dispensed', 'Acute bronchitis', [
      { medicine_id: 'azithromycin', medicine_name: 'Azithromycin', form: 'tablet', strength: '500 mg', dose_qty: 1, dose_unit: 'tablet', frequency: '1-0-0', slots: ['morning'], timing: 'before_food', duration_days: 5, quantity: 5, instructions: 'Complete the full course', pharmacy_status: 'verified', dispensed_qty: 5 },
    ], { daysAgo: 1 });

    // Why each patient came in (spoken at the desk) — feeds the doctor's history summary.
    const visit = d.prepare('INSERT INTO visits (patient_id, reason, channel, recorded_by, created_at) VALUES (?,?,?,?,?)');
    visit.run('MED-2026-00001', 'Fever with body ache for three days', 'voice', ids.staff, ts(-75));
    visit.run('MED-2026-00001', 'Sore throat and fever since two days, also wants her sugar checked', 'voice', ids.staff, ts(0, -1));
    visit.run('MED-2026-00002', 'Diabetes review — sugar readings above 250 at home, feeling tired', 'voice', ids.staff, ts(-2));
    visit.run('MED-2026-00003', 'Routine check — cholesterol report from the camp was high', 'typed', ids.staff, ts(0, -2));
    visit.run('MED-2026-00004', 'Headache and high BP reading at the pharmacy', 'voice', ids.staff, ts(0, -1));
    visit.run('MED-2026-00005', 'Cough with fever for a week', 'typed', ids.staff, ts(-1));

    // Reminder history for Ramesh (2 missed in a row) and John (help).
    const rem = d.prepare('INSERT INTO reminders (prescription_id, patient_id, slot, item_ids, scheduled_at, status, attempt, kind, call_started_at, responded_at, response, response_channel, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const rItem = d.prepare('SELECT id FROM prescription_items WHERE prescription_id = ?');
    const rameshItems = JSON.stringify(rItem.all(rameshRx).map((x) => x.id));
    rem.run(rameshRx, 'MED-2026-00002', 'morning', rameshItems, ts(-1, -10), 'answered', 1, 'scheduled', ts(-1, -10), ts(-1, -10), 'taken', 'keypad', ts(-2));
    rem.run(rameshRx, 'MED-2026-00002', 'night', rameshItems, ts(-1, 3), 'missed', 2, 'scheduled', ts(-1, 3), null, null, null, ts(-2));
    rem.run(rameshRx, 'MED-2026-00002', 'morning', rameshItems, ts(0, -6), 'missed', 2, 'scheduled', ts(0, -6), null, null, null, ts(-2));
    d.prepare("INSERT INTO flags (patient_id, type, prescription_id, details, status, created_at, updated_at) VALUES (?, 'unanswered_calls', ?, ?, 'open', ?, ?)").run('MED-2026-00002', rameshRx, '2 consecutive reminder calls were not answered. Please contact the patient. Do not advise extra doses.', ts(0, -5), ts(0, -5));

    const johnItems = JSON.stringify(rItem.all(johnRx).map((x) => x.id));
    const jr = rem.run(johnRx, 'MED-2026-00005', 'morning', johnItems, ts(0, -3), 'answered', 1, 'scheduled', ts(0, -3), ts(0, -3), 'help', 'voice', ts(-1));
    d.prepare("INSERT INTO flags (patient_id, type, reminder_id, prescription_id, details, status, created_at, updated_at) VALUES (?, 'help_request', ?, ?, ?, 'open', ?, ?)").run('MED-2026-00005', jr.lastInsertRowid, johnRx, 'Patient said "I need help" during a reminder call.', ts(0, -3), ts(0, -3));

    d.prepare('INSERT INTO audit_logs (user_id, role, action, entity_type, entity_id, detail, at) VALUES (NULL, ?, ?, NULL, NULL, ?, ?)').run('system', 'seed', 'demo data loaded', ts());
  });
  tx();

  // Earlier consultations (several doctors) for the doctor's patient history
  require('./demo-history').addDemoHistory(db.getDb());

  // Colour codes for every prescription that reached the pharmacy
  const { assignColors } = require('../services/colors');
  for (const r of db.getDb().prepare("SELECT id FROM prescriptions WHERE status != 'pending_approval' ORDER BY id").all()) assignColors(r.id);

  // Future reminders for the two active courses
  const reminders = require('../services/reminders');
  const d2 = db.getDb();
  for (const pid of ['MED-2026-00002', 'MED-2026-00005']) {
    const rx = d2.prepare("SELECT id FROM prescriptions WHERE patient_id = ? AND status = 'dispensed'").get(pid);
    reminders.generateForPrescription(rx.id);
  }
  return { seeded: true };
}

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  const r = seed({ reset });
  console.log(r.seeded ? `Seeded demo data into ${config.dbPath}` : 'Database already has data (use --reset to wipe).');
  console.log('Logins: staff/Staff@123  doctor/Doctor@123  pharmacist/Pharma@123  patient Lakshmi: MED-2026-00001 / PIN 1234');
}

module.exports = { seed, seedFormulary, USERS, PATIENTS };
