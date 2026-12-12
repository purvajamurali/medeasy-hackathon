/* Wispr Flow speech-to-text: the /api/voice routes against a local mock of the Wispr Flow API. */
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.SPEECH_ENGINE = 'wispr';
process.env.WISPR_API_KEY = 'fl-test-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const request = require('supertest');

// ---- mock Wispr Flow API ------------------------------------------------------
const calls = [];
let mode = 'ok';
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const call = { method: req.method, path: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null };
    calls.push(call);
    if (call.auth !== 'Bearer fl-test-key') return send(401, { detail: 'Invalid API key' });
    if (req.url === '/warmup_dash') return send(200, { status: 'warmed' });
    if (req.url !== '/api' || req.method !== 'POST') return send(404, { detail: 'Not Found' });
    if (mode === 'error') return send(500, { detail: 'model overloaded' });
    if (mode === 'validation') return send(422, { detail: [{ loc: ['body', 'audio'], msg: 'field required' }] });
    return send(200, { id: '6b1f', text: 'Paracetamol 650 mg one tablet thrice daily after food for 3 days', detected_language: 'en', total_time: 180, generated_tokens: 14 });
  });
});

/** 16-bit PCM WAV with a short tone. */
function wav({ rate = 16000, channels = 1, seconds = 0.5 } = {}) {
  const frames = Math.round(rate * seconds);
  const buf = Buffer.alloc(44 + frames * channels * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + frames * channels * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(frames * channels * 2, 40);
  for (let i = 0; i < frames * channels; i++) buf.writeInt16LE(Math.round(8000 * Math.sin((i / rate) * 2 * Math.PI * 220)), 44 + i * 2);
  return buf;
}

let app;
let config;
let doctor, patient, staff;

async function login(username, password, portal = 'hospital') {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').send({ username, password, portal });
  assert.equal(r.status, 200, `login ${username}`);
  return agent;
}

const post = (agent, query, body = wav()) => agent.post(`/api/voice/transcribe${query}`).set('Content-Type', 'audio/wav').send(body);

test.before(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  process.env.WISPR_API_URL = `http://127.0.0.1:${mock.address().port}/`;
  const db = require('../src/db');
  db.open();
  require('../src/db/seed').seed();
  config = require('../src/config');
  app = require('../src/app').createApp();
  doctor = await login('doctor', 'Doctor@123');
  patient = await login('MED-2026-00001', '1234', 'patient');
  staff = await login('staff', 'Staff@123');
});
test.after(() => mock.close());

test('meta reports Wispr Flow as the speech engine', async () => {
  const r = await request(app).get('/api/meta');
  assert.equal(r.body.speechEngine, 'wispr');
  assert.equal(r.body.speechKey, 'set');
  assert.ok(!JSON.stringify(r.body).includes('fl-test-key'), 'key is never sent to the browser');
});

test('doctor dictation is transcribed by Wispr Flow with the formulary as vocabulary', async () => {
  calls.length = 0;
  const audio = wav();
  const r = await post(doctor, '?lang=en-IN&purpose=dictation', audio);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.engine, 'wispr');
  assert.match(r.body.text, /^Paracetamol 650 mg/);

  const sent = calls.find((c) => c.path === '/api');
  assert.equal(sent.auth, 'Bearer fl-test-key');
  assert.ok(Buffer.from(sent.body.audio, 'base64').equals(audio), 'audio forwarded unchanged as base64 WAV');
  assert.deepEqual(sent.body.language, ['en']);
  const dict = sent.body.context.dictionary_context;
  for (const w of ['Paracetamol', 'Metformin', 'Dolo', 'Telma', 'TDS']) assert.ok(dict.includes(w), `dictionary has ${w}`);
  assert.ok(!dict.some((w) => /paracetamal|metphormin/i.test(w)), 'misspelling aliases are not sent as vocabulary');

  // The transcript goes through the same safety parser as before.
  const ex = await doctor.post('/api/prescriptions/extract').send({ patientId: 'MED-2026-00001', transcript: r.body.text });
  assert.equal(ex.status, 200);
  assert.equal(ex.body.items[0].medicine_name, 'Paracetamol');
  assert.equal(ex.body.items[0].duration_days, 3);
});

test('Hindi and Tamil sessions allow English code-switching', async () => {
  calls.length = 0;
  await post(doctor, '?lang=hi-IN&purpose=dictation');
  await post(patient, '?lang=ta-IN&purpose=reply');
  const [hi, ta] = calls.filter((c) => c.path === '/api');
  assert.deepEqual(hi.body.language, ['hi', 'en']);
  assert.deepEqual(ta.body.language, ['ta', 'en']);
  assert.equal(ta.body.context.dictionary_context, undefined, 'no vocabulary for patient replies');
});

test('only doctors and patients can use voice, patients only for call replies', async () => {
  assert.equal((await post(request(app), '?purpose=reply')).status, 401);
  assert.equal((await post(staff, '?purpose=dictation')).status, 403);
  assert.equal((await post(patient, '?purpose=dictation')).status, 403);
  assert.equal((await post(patient, '?purpose=reply')).status, 200);
});

test('audio must be 16 kHz mono 16-bit WAV', async () => {
  const r1 = await post(doctor, '', Buffer.from('not audio at all, definitely not a wav file header'));
  assert.equal(r1.status, 400);
  const r2 = await post(doctor, '', wav({ rate: 44100, channels: 2 }));
  assert.equal(r2.status, 400);
  assert.match(r2.body.error, /16 kHz mono/);
  const r3 = await post(doctor, '?purpose=everything');
  assert.equal(r3.status, 400);
});

test('Wispr errors are reported clearly and never sign the user out', async () => {
  const saved = config.speech.wisprApiKey;
  try {
    config.speech.wisprApiKey = 'fl-wrong-key';
    const bad = await post(doctor, '');
    assert.equal(bad.status, 502, 'upstream 401 is not passed through as 401');
    assert.match(bad.body.error, /rejected the API key/);

    config.speech.wisprApiKey = saved;
    mode = 'error';
    const down = await post(doctor, '');
    assert.equal(down.status, 502);
    assert.match(down.body.error, /model overloaded/);

    mode = 'validation';
    const v = await post(doctor, '');
    assert.match(v.body.error, /field required/);

    config.speech.wisprApiKey = '';
    const off = await post(doctor, '');
    assert.equal(off.status, 503);
    assert.match(off.body.error, /WISPR_API_KEY/);
  } finally {
    config.speech.wisprApiKey = saved;
    mode = 'ok';
  }
  // still signed in
  assert.equal((await doctor.get('/api/auth/me')).body.user.role, 'doctor');
});

test('warm-up call reaches Wispr Flow', async () => {
  calls.length = 0;
  const r = await doctor.get('/api/voice/warmup');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.ok(calls.some((c) => c.path === '/warmup_dash' && c.auth === 'Bearer fl-test-key'));
});
