/* LLM interpretation of spoken answers: only answers grounded in the words heard are accepted. */
process.env.NODE_ENV = 'test';
process.env.ANTHROPIC_API_KEY = '';
const test = require('node:test');
const assert = require('node:assert/strict');
const { check, grounded, interpret } = require('../src/services/voice-interpret');

const T = ['my number is nine eight double seven 6 5 4 3 2 1'];

test('accepts a mobile number whose every part is quoted from the transcript', () => {
  const out = { value: '9877654321', transcript: 0, evidence: [{ heard: 'nine', means: '9' }, { heard: 'eight', means: '8' }, { heard: 'double seven', means: '77' }, { heard: '6 5 4 3 2 1', means: '654321' }] };
  assert.equal(check('mobile', out, T), '9877654321');
});

test('rejects digits the model invented', () => {
  const out = { value: '9877654329', transcript: 0, evidence: [{ heard: 'nine', means: '9' }, { heard: 'eight', means: '8' }, { heard: 'double seven', means: '77' }, { heard: '6 5 4 3 2 9', means: '654329' }] };
  assert.equal(check('mobile', out, T), null, 'quote not in transcript');
  const mismatch = { value: '9999999999', transcript: 0, evidence: [{ heard: 'nine', means: '9' }] };
  assert.equal(check('mobile', mismatch, T), null, 'evidence does not add up to the value');
});

test('quotes must appear in order; gender/language/age are checked against fixed values', () => {
  assert.equal(grounded('one two three', [{ heard: 'three' }, { heard: 'one' }]), false);
  assert.equal(check('gender', { value: 'female', evidence: [{ heard: 'ஃபீமேல்' }] }, ['ஃபீமேல்']), 'female');
  assert.equal(check('gender', { value: 'woman', evidence: [{ heard: 'x' }] }, ['x']), null);
  assert.equal(check('language', { value: 'hi', evidence: [{ heard: 'हिंदी' }] }, ['हिंदी में']), 'hi');
  assert.equal(check('age', { value: 200, evidence: [{ heard: '200' }] }, ['200']), null);
});

test('without an API key it returns no answer (rules still run on the client)', async () => {
  const r = await interpret('mobile', ['nine eight'], 'en');
  assert.equal(r.value, null);
});
