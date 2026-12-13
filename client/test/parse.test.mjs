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

// --- what speech engines actually return for mobile numbers, consent and language ---
import { sentences } from '../src/voice/speech.js';
import { parseLanguage as lang2, parseMobile as mob, parseYesNo as yn } from '../src/voice/parse.js';

test('mobile numbers as speech engines write them', () => {
  for (const s of ['98765-43210', '+91 98765 43210', '+919876543210', '9876 543 210.', 'my number is for 9876543210', '९८७६५४३२१०', 'ninety eight seventy six five four three two ten', '98765 43210 that is my number']) {
    assert.equal(mob(s), '9876543210', s);
  }
  assert.equal(mob('double nine four four five five six six seven seven'), '9944556677');
  assert.equal(mob('98765 4321'), null, '9 digits is not a number');
});

test('consent answers in three languages', () => {
  for (const s of ['I agree', 'I accept', 'yes please', 'हाँ, मैं सहमत हूँ', 'सहमत हूँ', 'ஆமாம் சம்மதம்', 'சம்மதிக்கிறேன்', 'ஒப்புக்கொள்கிறேன்', 'no problem', 'कोई दिक्कत नहीं']) assert.equal(yn(s), 'yes', s);
  for (const s of ['no', 'I do not agree', 'नहीं', 'இல்லை', 'வேண்டாம்']) assert.equal(yn(s), 'no', s);
});

test('preferred language named in any of the three languages', () => {
  assert.equal(lang2('Tamil'), 'ta');
  assert.equal(lang2('तमिल'), 'ta');
  assert.equal(lang2('இந்தி'), 'hi');
  assert.equal(lang2('अंग्रेजी में'), 'en');
});

test('long text is spoken in sentences (Chrome cuts off long utterances)', () => {
  const parts = sentences('Your name will be stored securely. MedEasy will call you. Only staff can see it. Do you agree?');
  assert.ok(parts.length >= 3);
  assert.ok(parts.every((p) => p.length < 120));
  assert.equal(sentences('आपका नाम और फ़ोन नंबर अस्पताल में सुरक्षित रखा जाएगा। केवल अधिकृत कर्मचारी ही रिकॉर्ड देख सकते हैं।').length, 2);
});

// --- Chrome's Tamil / Hindi recognisers spell English words in local script ---
import { parseGender as gen } from '../src/voice/parse.js';

test('English digits written in Tamil or Devanagari script', () => {
  assert.equal(mob('நைன் எய்ட் செவன் சிக்ஸ் ஃபைவ் ஃபோர் த்ரீ டூ ஒன் ஜீரோ'), '9876543210');
  assert.equal(mob('नाइन एट सेवन सिक्स फाइव फोर थ्री टू वन जीरो'), '9876543210');
  assert.equal(mob('டபுள் நைன் 44 55 66 77'), '9944556677');
});

test('gender in English, local words and local-script English', () => {
  for (const s of ['female', 'ஃபீமேல்', 'பெண்', 'பொண்ணு', 'फीमेल', 'महिला', 'lady', 'लेडी']) assert.equal(gen(s), 'female', s);
  for (const s of ['male', 'மேல்', 'ஆண்', 'मेल', 'पुरुष', 'gents', 'ஆம்பள']) assert.equal(gen(s), 'male', s);
  for (const s of ['other', 'திருநங்கை', 'transgender']) assert.equal(gen(s), 'other', s);
});
