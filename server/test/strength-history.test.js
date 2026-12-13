/* Strength vs dose understanding in dictation, and the doctor's consultation history. */
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.ANTHROPIC_API_KEY = '';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const { seed } = require('../src/db/seed');
const rules = require('../src/services/parser/rules');
const history = require('../src/services/history');
const { addDemoHistory } = require('../src/db/demo-history');

db.open();
seed();
const one = (t) => rules.parse(t).items[0];

test('strength said before the medicine name goes to Strength', () => {
  const it = one('50 mg atenolol once daily for 30 days');
  assert.equal(it.medicine_name, 'Atenolol');
  assert.equal(it.strength, '50 mg');
  assert.equal(it.dose_qty, null, 'the dose is still not guessed');
});

test('"50 milli gram" / "mgs" are read as mg', () => {
  assert.equal(one('atenolol 50 milli gram once daily 30 days').strength, '50 mg');
  assert.equal(one('Diclofenac 50 mgs BD 5 days').strength, '50 mg');
});

test('a total dose in mg becomes stocked strength x number of tablets', () => {
  const it = one('Paracetamol 1000 mg three times a day for 3 days');
  assert.equal(it.strength, '500 mg');
  assert.equal(it.dose_qty, 2);
  assert.ok(it.flags.some((f) => f.code === 'dose_from_total' && f.level === 'warning'), 'doctor must confirm');
});

test('each medicine keeps its own strength', () => {
  const items = rules.parse('Atenolol 50 mg once daily 30 days 5 mg amlodipine once daily 30 days').items;
  assert.deepEqual(items.map((i) => [i.medicine_name, i.strength]), [['Atenolol', '50 mg'], ['Amlodipine', '5 mg']]);
});

test('doctor history: earlier consultations by several doctors, newest first', async () => {
  const s = await history.summary('MED-2026-00001', { ai: false });
  const past = s.timeline.filter((e) => e.rxId);
  assert.ok(past.length >= 6);
  assert.ok(new Set(past.map((e) => e.doctor)).size >= 3, 'seen by more than one doctor');
  assert.ok(past.some((e) => /penicillin/i.test(e.diagnosis || '')));
  assert.ok(past.every((e, i) => i === 0 || Date.parse(past[i - 1].date) >= Date.parse(e.date)));
  assert.equal(addDemoHistory(db.getDb()).added, false, 'loaded only once');
});
