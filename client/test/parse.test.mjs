import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAge, parseGender, parseLanguage, parseMobile, parseName, parseYesNo, spokenDigits } from '../src/voice/parse.js';

test('mobile numbers from mixed spoken digits', () => {
  assert.equal(parseMobile('nine eight seven six five 43210'), '9876543210');
  assert.equal(parseMobile('98765 double four 3 2 1'), '9876544321');
  assert.equal(parseMobile('+91 98765 43210'), '9876543210');
  assert.equal(parseMobile('नौ आठ सात छह पांच चार तीन दो एक शून्य'), '9876543210');
  assert.equal(parseMobile('12345'), null);
  assert.equal(spokenDigits('ஒன்பது எட்டு'), '98');
});

test('ages', () => {
  assert.equal(parseAge('68'), 68);
  assert.equal(parseAge('I am sixty eight years old'), 68);
  assert.equal(parseAge('saath'), 60);
  assert.equal(parseAge('two hundred'), 2);
  assert.equal(parseAge('nothing'), null);
});

test('gender, yes/no, language and names', () => {
  assert.equal(parseGender('female'), 'female');
  assert.equal(parseGender('I am a man'), 'male');
  assert.equal(parseGender('பெண்'), 'female');
  assert.equal(parseGender('महिला'), 'female');
  assert.equal(parseYesNo('haan ji'), 'yes');
  assert.equal(parseYesNo('சரி'), 'yes');
  assert.equal(parseYesNo('no that is wrong'), 'no');
  assert.equal(parseYesNo('हाँ, नाम सही है'), 'yes');
  assert.equal(parseLanguage('தமிழ்'), 'ta');
  assert.equal(parseLanguage('Hindi please'), 'hi');
  assert.equal(parseName('my name is lakshmi devi'), 'Lakshmi Devi');
  assert.equal(parseName('मेरा नाम सीता है'), 'सीता');
});
