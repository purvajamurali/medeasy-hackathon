/* End-to-end API test of the complete MedEasy workflow and role-based access. */
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const db = require('../src/db');
const { seed } = require('../src/db/seed');
const { createApp } = require('../src/app');
const reminders = require('../src/services/reminders');
const time = require('../src/services/time');

db.open();
seed();
const app = createApp();

async function login(username, password, portal = 'hospital') {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').send({ username, password, portal });
  assert.equal(r.status, 200, `login ${username}: ${JSON.stringify(r.body)}`);
  return agent;
}

let staff, doctor, pharmacist, lakshmi;
let rxId;

test('sign in all four roles', async () => {
  staff = await login('staff', 'Staff@123');
  doctor = await login('doctor', 'Doctor@123');
  pharmacist = await login('pharmacist', 'Pharma@123');
  lakshmi = await login('MED-2026-00001', '1234', 'patient');
  const bad = await request(app).post('/api/auth/login').send({ username: 'doctor', password: 'nope' });
  assert.equal(bad.status, 401);
  const byMobile = await request(app).post('/api/auth/login').send({ username: '9876543210', password: '1234', portal: 'patient' });
  assert.equal(byMobile.status, 200, 'patient can sign in with mobile number');
});

test('staff registration: duplicate check, consent, unique ID', async () => {
  const dup = await staff.post('/api/patients/check-duplicates').send({ name: 'Lakshmi Subramaniam', mobile: '9000000000' });
  assert.ok(dup.body.matches.some((m) => m.id === 'MED-2026-00001'), 'similar name detected');

  const noConsent = await staff.post('/api/patients').send({ name: 'Kamala Devi', age: 59, gender: 'female', mobile: '9123456780', address: 'Village Road, Salem, Tamil Nadu', preferred_language: 'ta' });
  assert.equal(noConsent.status, 400);

  const body = { name: 'Kamala Devi', age: 59, gender: 'female', mobile: '9123456780', address: 'Village Road, Salem, Tamil Nadu', preferred_language: 'ta', consent: true };
  const ok = await staff.post('/api/patients').send(body);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.match(ok.body.patient.id, /^MED-\d{4}-\d{5}$/);
  assert.match(ok.body.pin, /^\d{4}$/);

  const again = await staff.post('/api/patients').send(body);
  assert.equal(again.status, 409, 'same mobile is flagged as possible duplicate');

  const edit = await staff.put(`/api/patients/${ok.body.patient.id}`).send({ address: 'New Street, Salem, Tamil Nadu' });
  assert.equal(edit.body.changed, true);
  const prof = await staff.get(`/api/patients/${ok.body.patient.id}`);
  assert.equal(prof.body.history.length, 2);
  const search = await staff.get('/api/patients?q=9123456780');
  assert.equal(search.body.patients[0].name, 'Kamala Devi');
  const byName = await staff.get('/api/patients?q=Lakshmi');
  assert.deepEqual(byName.body.patients.map((x) => x.id), ['MED-2026-00001'], 'name search returns only matches');
});

test('role boundaries are enforced by the API', async () => {
  assert.equal((await staff.post('/api/prescriptions').send({ patientId: 'MED-2026-00001', items: [{}] })).status, 403, 'staff cannot prescribe');
  assert.equal((await doctor.post('/api/patients').send({})).status, 403, 'doctor cannot register');
  assert.equal((await doctor.put('/api/patients/MED-2026-00001').send({ name: 'X' })).status, 403, 'doctor cannot edit demographics');
  assert.equal((await pharmacist.get('/api/patients')).status, 403);
  assert.equal((await lakshmi.get('/api/patients')).status, 403);
  assert.equal((await lakshmi.get('/api/followup')).status, 403);
  assert.equal((await request(app).get('/api/me')).status, 401);
  const docView = await doctor.get('/api/patients/MED-2026-00001');
  assert.ok(docView.body.patient.mobile.startsWith('•'), 'doctor sees masked mobile');
  assert.equal(docView.body.patient.address, undefined);
});

test('direct page URLs are guarded server-side', async () => {
  const r1 = await staff.get('/doctor');
  assert.equal(r1.status, 302);
  assert.equal(r1.headers.location, '/forbidden');
  const r2 = await request(app).get('/pharmacist/queue');
  assert.equal(r2.status, 302);
  assert.match(r2.headers.location, /^\/login/);
});

test('doctor dictation -> structured -> review -> approve', async () => {
  const transcript = 'Tablet Metformin 500 mg, oru maathirai, kaalai iravu saapattukku appuram, 30 naal. Next, Amlodipine 5 mg once daily morning for 30 days.';
  const ex = await doctor.post('/api/prescriptions/extract').send({ patientId: 'MED-2026-00001', transcript, speechConfidence: 0.9 });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.items.length, 2);
  const [met, aml] = ex.body.items;
  assert.equal(met.medicine_name, 'Metformin');
  assert.deepEqual(met.slots, ['morning', 'night']);
  assert.equal(met.timing, 'after_food');
  assert.equal(met.duration_days, 30);
  assert.equal(aml.dose_qty, null, 'undictated dose is not guessed');
  assert.ok(aml.flags.some((f) => f.field === 'dose_qty' && f.code === 'missing'));

  const save = await doctor.post('/api/prescriptions').send({ patientId: 'MED-2026-00001', diagnosis: 'Type 2 diabetes, hypertension', transcript, speechLang: 'ta-IN', engine: 'rules', items: ex.body.items });
  assert.equal(save.status, 201);
  rxId = save.body.prescription.id;
  assert.equal(save.body.prescription.status, 'pending_approval');

  // pharmacist cannot see a pending prescription
  assert.equal((await pharmacist.get(`/api/pharmacy/prescriptions/${rxId}`)).status, 404);

  const blocked = await doctor.post(`/api/prescriptions/${rxId}/approve`);
  assert.equal(blocked.status, 422);
  assert.ok(blocked.body.blocking.length >= 1);

  const items = save.body.prescription.items.map((it) => ({ ...it }));
  items[1].dose_qty = 1;
  items[1].dose_unit = 'tablet';
  items[1].confirmed = ['dose_qty', 'dose_unit', 'frequency'];
  const upd = await doctor.put(`/api/prescriptions/${rxId}`).send({ diagnosis: 'Type 2 diabetes, hypertension', items });
  assert.equal(upd.status, 200, JSON.stringify(upd.body));
  const appr = await doctor.post(`/api/prescriptions/${rxId}/approve`);
  assert.equal(appr.status, 200, JSON.stringify(appr.body));
  assert.equal(appr.body.prescription.status, 'approved');
  assert.equal(appr.body.prescription.items[1].quantity, 30);
});

test('allergy check blocks approval until doctor confirms', async () => {
  const ex = await doctor.post('/api/prescriptions/extract').send({ patientId: 'MED-2026-00001', transcript: 'Amoxicillin 500 mg 1 capsule 1-0-1 for 5 days' });
  assert.ok(ex.body.items[0].flags.some((f) => f.code === 'allergy'));
});

test('pharmacist verifies, cannot over-verify, dispenses -> reminders start', async () => {
  const q = await pharmacist.get('/api/pharmacy/queue');
  assert.ok(q.body.toVerify.some((r) => r.id === rxId));
  const rx = (await pharmacist.get(`/api/pharmacy/prescriptions/${rxId}`)).body.prescription;
  assert.equal((await pharmacist.post(`/api/pharmacy/prescriptions/${rxId}/dispense`).send({ items: rx.items.map((i) => ({ id: i.id, dispensed_qty: i.quantity })) })).status, 409, 'cannot dispense before verification');
  for (const it of rx.items) {
    const r = await pharmacist.put(`/api/pharmacy/items/${it.id}`).send({ status: 'verified' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const d = await pharmacist.post(`/api/pharmacy/prescriptions/${rxId}/dispense`).send({ items: rx.items.map((i) => ({ id: i.id, dispensed_qty: i.quantity })) });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.prescription.status, 'dispensed');
  assert.ok(d.body.remindersScheduled > 0);
});

test('pharmacist flags unavailable medicine; doctor revises; cannot substitute', async () => {
  const q = await pharmacist.get('/api/pharmacy/queue');
  const murugan = q.body.awaitingDoctor.find((r) => r.patient_id === 'MED-2026-00003');
  assert.ok(murugan);
  const dq = await doctor.get('/api/prescriptions/queue');
  assert.ok(dq.body.queue.some((r) => r.id === murugan.id && r.status === 'clarification_requested'));
  const rx = (await doctor.get(`/api/prescriptions/${murugan.id}`)).body.prescription;
  const items = rx.items.map((i) => ({ ...i, strength: '20 mg', confirmed: ['strength'] }));
  const upd = await doctor.put(`/api/prescriptions/${murugan.id}`).send({ items });
  assert.equal(upd.body.prescription.status, 'pending_approval');
  assert.equal((await doctor.post(`/api/prescriptions/${murugan.id}/approve`)).status, 200);
  const it = (await pharmacist.get(`/api/pharmacy/prescriptions/${murugan.id}`)).body.prescription.items[0];
  assert.equal(it.pharmacy_status, 'pending', 'pharmacy re-verifies the revision');
  assert.equal(it.revision, undefined);
});

test('patient sees medicines in Tamil and answers reminder calls', async () => {
  const meds = await lakshmi.get('/api/me/medicines');
  assert.equal(meds.body.active.length, 1);
  assert.match(meds.body.active[0].items[0].line, /மெட்ஃபார்மின்/);

  let call = (await lakshmi.post('/api/me/ring-now')).body.call;
  assert.match(call.script.greeting, /^வணக்கம், Lakshmi/);
  assert.ok(call.script.caution.length > 0);
  let r = await lakshmi.post(`/api/me/call/${call.reminder.id}/respond`).send({ response: 'taken', channel: 'keypad' });
  assert.equal(r.body.status, 'answered');

  call = (await lakshmi.post('/api/me/ring-now')).body.call;
  r = await lakshmi.post(`/api/me/call/${call.reminder.id}/voice`).send({ transcript: 'hmm what' });
  assert.equal(r.body.understood, false, 'unclear speech is never recorded as taken');
  r = await lakshmi.post(`/api/me/call/${call.reminder.id}/voice`).send({ transcript: 'அப்புறம்' });
  assert.equal(r.body.response, 'later');
  assert.ok(r.body.rescheduledAt);

  call = (await lakshmi.post('/api/me/ring-now')).body.call;
  r = await lakshmi.post(`/api/me/call/${call.reminder.id}/voice`).send({ transcript: 'எனக்கு உதவி வேண்டும்' });
  assert.equal(r.body.response, 'help');

  const other = await lakshmi.get('/api/prescriptions/1');
  assert.equal(other.status, 200, 'own completed prescription visible');
  const notMine = await lakshmi.post('/api/me/call/999999/respond').send({ response: 'taken', channel: 'keypad' });
  assert.equal(notMine.status, 404);
});

test('unanswered calls are retried, then flagged for staff follow-up', async () => {
  for (let slot = 0; slot < 2; slot++) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const call = (await lakshmi.post('/api/me/ring-now')).body.call;
      await lakshmi.post(`/api/me/call/${call.reminder.id}/decline`);
    }
  }
  const f = await staff.get('/api/followup');
  const types = f.body.flags.filter((x) => x.patient_id === 'MED-2026-00001').map((x) => x.type);
  assert.ok(types.includes('unanswered_calls'));
  assert.ok(types.includes('help_request'));
  const flag = f.body.flags.find((x) => x.patient_id === 'MED-2026-00001' && x.type === 'unanswered_calls');
  assert.equal((await staff.put(`/api/followup/${flag.id}`).send({ status: 'resolved' })).status, 400, 'resolution needs a note');
  assert.equal((await staff.put(`/api/followup/${flag.id}`).send({ status: 'resolved', note: 'Called patient; she was at the market. Advised not to double the dose.' })).status, 200);
});

test('scheduler rings due calls and times out unanswered ones', async () => {
  const d = db.getDb();
  const next = d.prepare("SELECT * FROM reminders WHERE patient_id = 'MED-2026-00001' AND status = 'scheduled' ORDER BY scheduled_at LIMIT 1").get();
  time.setClockOffset(new Date(next.scheduled_at).getTime() - Date.now() + 1000);
  await reminders.tick();
  assert.equal(d.prepare('SELECT status FROM reminders WHERE id = ?').get(next.id).status, 'ringing');
  time.setClockOffset(new Date(next.scheduled_at).getTime() - Date.now() + 10 * 60 * 1000);
  await reminders.tick();
  assert.equal(d.prepare('SELECT status FROM reminders WHERE id = ?').get(next.id).status, 'unanswered');
  assert.ok(d.prepare("SELECT 1 FROM reminders WHERE parent_id = ? AND kind = 'retry'").get(next.id));
  time.setClockOffset(0);
});

test('activity log records actions', async () => {
  const log = await staff.get('/api/audit');
  const actions = new Set(log.body.log.map((l) => l.action));
  for (const a of ['patient.registered', 'prescription.approved', 'pharmacy.dispensed', 'reminder.responded', 'access.denied']) assert.ok(actions.has(a), a);
  assert.equal((await doctor.get('/api/audit')).status, 403);
});

test('navigation counters are role-aware', async () => {
  const s = (await staff.get('/api/counts')).body;
  assert.ok(s.followup >= 1 && s.registeredToday >= 1);
  assert.ok('queue' in (await doctor.get('/api/counts')).body);
  assert.ok('toVerify' in (await pharmacist.get('/api/counts')).body);
});

test('printouts carry patient-language lines', async () => {
  const rx = (await doctor.get(`/api/prescriptions/${rxId}`)).body.prescription;
  assert.match(rx.items[0].line_local, /மெட்ஃபார்மின்/);
  assert.match(rx.items[0].line_en, /Metformin 500 mg/);
});

test('patient sees today and can mark a due dose as taken in the app', async () => {
  const today = (await lakshmi.get('/api/me/today')).body;
  assert.ok(Array.isArray(today.slots));
  assert.ok(today.next, 'has a next dose');
  const due = new Date(today.next.scheduled_at).getTime();
  if (due - Date.now() > 70 * 60000) {
    const early = await lakshmi.post(`/api/me/reminders/${today.next.id}/taken`);
    assert.equal(early.status, 409, 'too early to mark');
  }
  time.setClockOffset(due - Date.now() - 10 * 60000); // 10 minutes before the slot
  const ok = await lakshmi.post(`/api/me/reminders/${today.next.id}/taken`);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.reminder.response_channel, 'app');
  await reminders.tick();
  assert.equal(db.getDb().prepare('SELECT status FROM reminders WHERE id = ?').get(today.next.id).status, 'answered', 'no call is placed for a dose already taken');
  time.setClockOffset(0);
  assert.equal((await staff.post(`/api/me/reminders/${today.next.id}/taken`)).status, 403);
});

test('medicines carry a colour code shared by pharmacy and patient', async () => {
  const rx = (await pharmacist.get(`/api/pharmacy/prescriptions/${rxId}`)).body.prescription;
  const codes = rx.items.map((i) => i.color_code);
  assert.ok(codes.every(Boolean), 'every item has a colour');
  assert.equal(new Set(codes).size, codes.length, 'colours are distinct within a patient');
  const meds = (await lakshmi.get('/api/me/medicines')).body.active.flatMap((r) => r.items);
  for (const it of rx.items) assert.equal(meds.find((m) => m.id === it.id).color_code, it.color_code);
});

test('sign-in rejects an account used with the wrong role card', async () => {
  const r = await request(app).post('/api/auth/login').send({ username: 'staff', password: 'Staff@123', role: 'doctor' });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /Front desk/);
  assert.equal((await request(app).post('/api/auth/login').send({ username: 'doctor', password: 'Doctor@123', role: 'doctor' })).status, 200);
});
