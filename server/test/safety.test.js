/* Clinical guardrails, AI-output sanitising, visits and history summary. */
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.ANTHROPIC_API_KEY = '';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const db = require('../src/db');
const { seed } = require('../src/db/seed');
const { createApp } = require('../src/app');
const { checkDose, perDoseAmount } = require('../src/services/safety/dosing');
const { checkAllergy } = require('../src/services/safety/allergy');
const { checkInteractions } = require('../src/services/safety/interactions');
const { sanitizeConcerns, buildPrompt } = require('../src/services/safety/ai-review');
const { guardPoints } = require('../src/services/history');

db.open();
seed();
const app = createApp();

const adult = { id: 'X', age: 40, gender: 'male', allergies: null };
const item = (o) => ({ dose_unit: 'tablet', slots: ['morning'], frequency: '1-0-0', duration_days: 5, ...o });
const codes = (flags) => flags.map((f) => f.code);

test('dose: per-dose amount handles tablets, syrups and micrograms', () => {
  assert.equal(perDoseAmount(item({ strength: '500 mg', dose_qty: 2 })), 1000);
  assert.equal(perDoseAmount(item({ strength: '250 mg/5 ml', dose_qty: 10, dose_unit: 'ml' })), 500);
  assert.equal(perDoseAmount(item({ strength: '50 mcg', dose_qty: 1 }), 'mcg'), 50);
  assert.equal(perDoseAmount(item({ strength: 'standard', dose_qty: 1 })), null);
});

test('dose: overdose is an error, above-usual is a warning, normal is clean', () => {
  const over = checkDose(item({ medicine_id: 'paracetamol', medicine_name: 'Paracetamol', strength: '650 mg', dose_qty: 2, slots: ['morning', 'afternoon', 'evening', 'night'] }), adult);
  assert.ok(over.some((f) => f.code === 'overdose' && f.level === 'error'));
  const high = checkDose(item({ medicine_id: 'paracetamol', medicine_name: 'Paracetamol', strength: '500 mg', dose_qty: 2, slots: ['morning', 'afternoon', 'evening', 'night'] }), adult);
  assert.deepEqual(codes(high), ['high_daily_dose']);
  const ok = checkDose(item({ medicine_id: 'metformin', medicine_name: 'Metformin', strength: '500 mg', dose_qty: 1, slots: ['morning', 'night'] }), adult);
  assert.deepEqual(ok, []);
  const domp = checkDose(item({ medicine_id: 'domperidone', medicine_name: 'Domperidone', strength: '10 mg', dose_qty: 1, slots: ['morning', 'afternoon', 'evening', 'night'] }), adult);
  assert.ok(codes(domp).includes('overdose'), '40 mg/day domperidone is above the 30 mg ceiling');
  const clopLoad = checkDose(item({ medicine_id: 'clopidogrel', medicine_name: 'Clopidogrel', strength: '75 mg', dose_qty: 4, duration_days: 1 }), adult);
  assert.ok(!codes(clopLoad).includes('overdose'), 'one-day loading dose is allowed');
});

test('dose: age cautions for children and older adults', () => {
  assert.ok(codes(checkDose(item({ medicine_id: 'ciprofloxacin', medicine_name: 'Ciprofloxacin', strength: '250 mg', dose_qty: 1 }), { age: 10 })).includes('age_contraindication'));
  assert.ok(codes(checkDose(item({ medicine_id: 'paracetamol', medicine_name: 'Paracetamol', strength: '500 mg', dose_qty: 1 }), { age: 6 })).includes('paediatric_dose'));
  assert.ok(codes(checkDose(item({ medicine_id: 'diclofenac', medicine_name: 'Diclofenac', strength: '50 mg', dose_qty: 1 }), { age: 70 })).includes('elderly_caution'));
});

test('allergy: direct, class and cross-reactive matches', () => {
  const pen = { allergies: 'Penicillin' };
  assert.equal(checkAllergy({ medicine_id: 'amoxicillin', medicine_name: 'Amoxicillin' }, pen)[0].level, 'error');
  assert.equal(checkAllergy({ medicine_id: 'cefixime', medicine_name: 'Cefixime' }, pen)[0].code, 'allergy_cross');
  assert.deepEqual(checkAllergy({ medicine_id: 'paracetamol', medicine_name: 'Paracetamol' }, pen), []);
  assert.equal(checkAllergy({ medicine_id: 'ibuprofen', medicine_name: 'Ibuprofen' }, { allergies: 'aspirin' })[0].level, 'error');
  assert.equal(checkAllergy({ medicine_id: 'hydrochlorothiazide', medicine_name: 'Hydrochlorothiazide' }, { allergies: 'sulfa drugs' })[0].code, 'allergy_cross');
  assert.equal(checkAllergy({ medicine_id: 'azithromycin', medicine_name: 'Azithromycin' }, { allergies: 'Azee' })[0].level, 'error', 'brand name allergy');
  assert.deepEqual(checkAllergy({ medicine_id: 'amoxicillin', medicine_name: 'Amoxicillin' }, { allergies: 'none' }), []);
});

test('interactions: duplicates and known pairs, including current medicines', () => {
  const r = checkInteractions([{ medicine_id: 'clopidogrel', medicine_name: 'Clopidogrel' }, { medicine_id: 'omeprazole', medicine_name: 'Omeprazole' }]);
  assert.ok(codes(r[1]).includes('interaction'));
  const dup = checkInteractions([{ medicine_id: 'telmisartan', medicine_name: 'Telmisartan' }], [{ medicine_id: 'losartan', medicine_name: 'Losartan', prescription_id: 9 }]);
  assert.ok(codes(dup[0]).includes('duplicate_therapy'));
  const acearb = checkInteractions([{ medicine_id: 'ramipril', medicine_name: 'Ramipril' }], [{ medicine_id: 'telmisartan', medicine_name: 'Telmisartan', prescription_id: 3 }]);
  assert.ok(codes(acearb[0]).includes('interaction'));
});

test('AI output is sanitised: bad items, categories and junk are dropped', () => {
  const out = sanitizeConcerns({
    concerns: [
      { item: 1, severity: 'high', category: 'interaction', message: 'Both drugs prolong QT; check ECG history.' },
      { item: 5, severity: 'high', category: 'overdose', message: 'Out of range item' },
      { item: 1, severity: 'catastrophic', category: 'made-up', message: '<script>alert(1)</script> unusual duration for this drug' },
      { item: 1, message: 'x' },
      'not an object',
    ],
  }, 2);
  assert.equal(out.length, 2);
  assert.equal(out[1].severity, 'moderate');
  assert.equal(out[1].category, 'other');
  assert.ok(!out[1].message.includes('<'));
  assert.deepEqual(sanitizeConcerns({ nonsense: true }, 2), []);
});

test('AI prompt is de-identified', () => {
  const p = buildPrompt([{ medicine_name: 'Metformin', strength: '500 mg', dose_qty: 1, dose_unit: 'tablet', slots: ['morning'] }],
    { id: 'MED-2026-00001', name: 'Lakshmi Subramanian', age: 68, gender: 'female', mobile: '9876543210', allergies: 'Penicillin' }, { diagnoses: ['Viral fever'], visitReason: 'Fever' });
  assert.ok(!p.includes('Lakshmi') && !p.includes('9876543210') && !p.includes('MED-2026'));
  assert.ok(p.includes('<patient_data>') && p.includes('Penicillin'));
});

test('AI summary guard drops advice and medicines not in the record', () => {
  const f = { patient: { allergies: 'Penicillin' }, prescriptions: [{ items: [{ medicine_name: 'Paracetamol' }] }], active: [] };
  const kept = guardPoints([
    'Treated for viral fever with Paracetamol.',
    'Should take Metformin for diabetes.',
    'Was given Atorvastatin last year.',
    'Allergic to penicillin.',
  ], f);
  assert.deepEqual(kept, ['Treated for viral fever with Paracetamol.', 'Allergic to penicillin.']);
});

// ---- API ------------------------------------------------------------------------
async function login(username, password, portal = 'hospital') {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').send({ username, password, portal });
  assert.equal(r.status, 200);
  return agent;
}

test('API: overdose cannot be confirmed away; allergy needs explicit confirmation', async () => {
  const doctor = await login('doctor', 'Doctor@123');
  const base = { medicine_id: 'paracetamol', medicine_name: 'Paracetamol', strength: '650 mg', dose_qty: 2, dose_unit: 'tablet', slots: ['morning', 'afternoon', 'evening', 'night'], duration_days: 3 };
  const save = await doctor.post('/api/prescriptions').send({ patientId: 'MED-2026-00001', items: [{ ...base, confirmed: ['dose_qty', 'safety'] }] });
  assert.equal(save.status, 201);
  const approve = await doctor.post(`/api/prescriptions/${save.body.prescription.id}/approve`);
  assert.equal(approve.status, 422);
  assert.ok(approve.body.blocking.some((b) => b.code === 'overdose'));

  const amox = { medicine_id: 'amoxicillin', medicine_name: 'Amoxicillin', strength: '500 mg', dose_qty: 1, dose_unit: 'capsule', slots: ['morning', 'afternoon', 'night'], duration_days: 5 };
  const check = await doctor.post('/api/prescriptions/check').send({ patientId: 'MED-2026-00001', items: [amox] });
  assert.ok(check.body.items[0].unresolved.some((f) => f.field === 'allergy'));
  const ok = await doctor.post('/api/prescriptions/check').send({ patientId: 'MED-2026-00001', items: [{ ...amox, confirmed: ['allergy'] }] });
  assert.equal(ok.body.items[0].unresolved.length, 0, 'doctor confirmed the allergy override');
});

test('API: AI review degrades gracefully without a key', async () => {
  const doctor = await login('doctor', 'Doctor@123');
  const r = await doctor.post('/api/prescriptions/ai-review').send({ patientId: 'MED-2026-00002', items: [{ medicine_id: 'metformin', medicine_name: 'Metformin', strength: '500 mg', dose_qty: 1, dose_unit: 'tablet', slots: ['morning', 'night'], duration_days: 30 }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'unavailable');
  assert.ok(r.body.items[0].flags.some((f) => f.code === 'already_taking'), 'rules still ran: Ramesh already takes metformin');
});

test('API: visit reasons and the doctor history summary', async () => {
  const staff = await login('staff', 'Staff@123');
  const doctor = await login('doctor', 'Doctor@123');
  const pharmacist = await login('pharmacist', 'Pharma@123');
  const v = await staff.post('/api/patients/MED-2026-00005/visits').send({ reason: 'Cough not better, now breathless at night', channel: 'voice' });
  assert.equal(v.status, 201);
  assert.equal((await pharmacist.post('/api/patients/MED-2026-00005/visits').send({ reason: 'nope nope' })).status, 403);

  const s = await doctor.get('/api/patients/MED-2026-00005/summary');
  assert.equal(s.status, 200);
  assert.equal(s.body.todayVisit.reason, 'Cough not better, now breathless at night');
  assert.ok(s.body.rules.some((l) => l.includes('Azithromycin')), 'current medicines listed');
  assert.equal(s.body.ai.status, 'unavailable');
  assert.equal((await staff.get('/api/patients/MED-2026-00005/summary')).status, 403, 'summary is doctor-only');

  const prof = await doctor.get('/api/patients/MED-2026-00005');
  assert.ok(prof.body.visits.length >= 2);
});

test('API: voice registration records the channel and the visit reason', async () => {
  const staff = await login('staff', 'Staff@123');
  const r = await staff.post('/api/patients').send({ name: 'Selvam Raj', age: 47, gender: 'male', mobile: '9345678901', address: 'North Street, Melur, Madurai', preferred_language: 'ta', consent: true, channel: 'voice', visitReason: 'Chest burning after food for one week' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const prof = await staff.get(`/api/patients/${r.body.patient.id}`);
  assert.equal(prof.body.visits[0].reason, 'Chest burning after food for one week');
  assert.equal(prof.body.visits[0].channel, 'voice');
  assert.match(JSON.stringify(prof.body.history), /captured by voice/);
});
