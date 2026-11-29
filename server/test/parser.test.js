/* Unit tests for the multilingual prescription parser and the voice-reply classifier. */
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const { seedFormulary } = require('../src/db/seed');

db.open();
seedFormulary(db.getDb());

const { parse } = require('../src/services/parser/rules');
const { classifyVoice } = require('../src/services/reminders');
const { medicineLine, callScript } = require('../src/services/messages');

const one = (t, o) => parse(t, o).items[0];

test('English dictation with abbreviations', () => {
  const it = one('Tab Paracetamol 650 mg 1 tablet TDS after food for 3 days');
  assert.equal(it.medicine_name, 'Paracetamol');
  assert.equal(it.strength, '650 mg');
  assert.equal(it.dose_qty, 1);
  assert.deepEqual(it.slots, ['morning', 'afternoon', 'night']);
  assert.equal(it.timing, 'after_food');
  assert.equal(it.duration_days, 3);
  assert.equal(it.quantity, 9);
});

test('Hinglish dictation', () => {
  const it = one('Telma 40 mg ek goli subah khane se pehle 30 din');
  assert.equal(it.medicine_name, 'Telmisartan');
  assert.equal(it.dose_qty, 1);
  assert.deepEqual(it.slots, ['morning']);
  assert.equal(it.timing, 'before_food');
  assert.equal(it.duration_days, 30);
});

test('Tanglish and Tamil script dictation', () => {
  const a = one('Metformin 500 mg oru maathirai kaalai iravu saapattukku appuram 30 naal');
  assert.deepEqual([a.dose_qty, a.slots, a.timing, a.duration_days], [1, ['morning', 'night'], 'after_food', 30]);
  const b = one('மெட்ஃபார்மின் 500 mg ஒரு மாத்திரை காலை இரவு உணவுக்குப் பிறகு 30 நாட்களுக்கு');
  assert.equal(b.medicine_name, 'Metformin');
  assert.equal(b.duration_days, 30);
});

test('1-0-1 pattern and number words', () => {
  const it = one('Amlodipine five milligram one tablet one zero one for two weeks');
  assert.equal(it.strength, '5 mg');
  assert.deepEqual(it.slots, ['morning', 'night']);
  assert.equal(it.duration_days, 14);
});

test('multiple medicines are segmented', () => {
  const r = parse('Metformin 500 mg 1 tablet BD after food 30 days, next Atorvastatin 20 mg 1 tablet at night for 30 days');
  assert.deepEqual(r.items.map((i) => i.medicine_name), ['Metformin', 'Atorvastatin']);
  assert.deepEqual(r.items[1].slots, ['night']);
});

test('never guesses missing details', () => {
  const it = one('Pantoprazole once daily');
  assert.equal(it.strength, null);
  assert.equal(it.dose_qty, null);
  assert.equal(it.duration_days, null);
  assert.ok(it.flags.some((f) => f.code === 'slot_defaulted'), 'defaulted time of day must be confirmed');
});

test('uncertain / unknown medicine names are flagged', () => {
  const fuzzy = one('metphormin 500 mg 1 tablet twice daily 10 days');
  assert.equal(fuzzy.medicine_name, 'Metformin');
  assert.ok(fuzzy.flags.some((f) => ['uncertain_medicine', 'alias_match'].includes(f.code)));
  const misheard = one('amlodipene 5 mg 1 tablet once daily morning 30 days');
  assert.equal(misheard.medicine_name, 'Amlodipine');
  assert.ok(misheard.flags.some((f) => f.code === 'uncertain_medicine'));
  const unknown = one('tablet zorblax 20 mg once daily 5 days');
  assert.ok(unknown.flags.some((f) => f.code === 'unknown_medicine'));
});

test('sound-alike numbers spoken as words are flagged', () => {
  const it = one('Metformin 500 mg one tablet twice daily for fifteen days');
  assert.ok(it.flags.some((f) => f.field === 'duration_days' && f.code === 'sound_alike_number'));
});

test('as-needed medicines get no reminder slots', () => {
  const it = one('Paracetamol 500 mg 1 tablet SOS for fever 3 days');
  assert.equal(it.frequency, 'SOS');
  assert.deepEqual(it.slots, []);
});

test('unclear speech returns no items', () => {
  const r = parse('umm the the okay');
  assert.equal(r.unclear, true);
});

test('voice reply classification (en/hi/ta) and negation', () => {
  assert.equal(classifyVoice('yes I have taken it'), 'taken');
  assert.equal(classifyVoice('haan le li'), 'taken');
  assert.equal(classifyVoice('ஆமாம் எடுத்தேன்'), 'taken');
  assert.equal(classifyVoice('baad mein'), 'later');
  assert.equal(classifyVoice('மருந்து பிரச்சனை'), 'help');
  assert.equal(classifyVoice('not taken'), null);
  assert.equal(classifyVoice('nahi li'), null);
  assert.equal(classifyVoice('what?'), null);
});

test('patient instructions are generated in Tamil and Hindi', () => {
  const item = { medicine_id: 'metformin', medicine_name: 'Metformin', strength: '500 mg', dose_qty: 1, dose_unit: 'tablet', slots: ['morning', 'night'], frequency: '1-0-1', timing: 'after_food', duration_days: 30 };
  assert.match(medicineLine(item, 'ta'), /மெட்ஃபார்மின் 500 மி.கி: காலை மற்றும் இரவு உணவுக்குப் பிறகு 1 மாத்திரை/);
  assert.match(medicineLine(item, 'hi'), /मेटफॉर्मिन 500 मिलीग्राम: सुबह और रात खाने के बाद 1 गोली लें, 30 दिन तक/);
  const s = callScript({ name: 'Lakshmi Subramanian', preferred_language: 'ta' }, 'morning', [item]);
  assert.equal(s.greeting, 'வணக்கம், Lakshmi. இது மெட்ஈஸி, உங்கள் மருந்து நினைவூட்டல் உதவியாளர்.');
  assert.ok(!/double dose/i.test(s.english.question));
});
