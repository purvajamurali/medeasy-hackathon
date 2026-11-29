/**
 * Patient-facing voice/text templates (English, Hindi, Tamil).
 * Used for the dashboard "listen" feature and for reminder call scripts, so
 * the same words would go to a real telephony/IVR provider.
 *
 * Wording rule: never suggest an extra or double dose after a missed dose.
 */
const formulary = require('./formulary');

const T = {
  en: {
    slot: { morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night' },
    and: ' and ',
    timing: { after_food: 'after food', before_food: 'before food', with_food: 'with food', empty_stomach: 'on an empty stomach', bedtime: 'at bedtime' },
    unit: (n, u) => {
      const words = { tablet: 'tablet', capsule: 'capsule', ml: 'ml', puff: 'puff', drop: 'drop', sachet: 'sachet', teaspoon: 'teaspoon' };
      const w = words[u] || u || '';
      return `${n} ${w}${n > 1 && !['ml'].includes(u) ? 's' : ''}`;
    },
    strength: (s) => s,
    sos: 'only when needed',
    weekly: 'once a week',
    duration: (d) => `for ${d} day${d > 1 ? 's' : ''}`,
    line: ({ med, strength, dose, when, timing, duration }) => `${med} ${strength}: take ${dose} ${when}${timing ? ` ${timing}` : ''}, ${duration}.`,
    greeting: (name) => `Hello, ${name}. This is MedEasy, your medication reminder assistant.`,
    intro: (slot) => `It is time for your ${slot} medicine.`,
    caution: 'If you missed a dose, do not take an extra or double dose.',
    question: 'Have you taken your medicine? You can say taken, later or help. Or press 1 if you have taken it, 2 to be reminded later, or 3 if you need help.',
    taken: 'Thank you. Your response has been recorded.',
    later: 'Okay. We will remind you again at the scheduled time.',
    help: 'We will notify your healthcare team so they can assist you.',
    unclear: 'Sorry, I could not understand. Please say it again, or press 1, 2 or 3.',
    keypadOnly: 'Let us use the keypad. Press 1 if you have taken your medicine. Press 2 to be reminded later. Press 3 if you need help.',
    repeatHint: 'Press 9 to hear this again.',
    goodbye: 'Thank you. Goodbye.',
  },
  hi: {
    slot: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम', night: 'रात' },
    and: ' और ',
    timing: { after_food: 'खाने के बाद', before_food: 'खाने से पहले', with_food: 'खाने के साथ', empty_stomach: 'खाली पेट', bedtime: 'सोने से पहले' },
    unit: (n, u) => {
      const words = { tablet: 'गोली', capsule: 'कैप्सूल', ml: 'मिलीलीटर', puff: 'पफ', drop: 'बूंद', sachet: 'पाउच', teaspoon: 'चम्मच' };
      return `${n === 0.5 ? 'आधी' : n} ${words[u] || u || ''}`;
    },
    strength: (s) => s.replace(/\bmg\b/g, 'मिलीग्राम').replace(/\bmcg\b/g, 'माइक्रोग्राम').replace(/\bml\b/g, 'मिलीलीटर'),
    sos: 'केवल ज़रूरत पड़ने पर',
    weekly: 'हफ्ते में एक बार',
    duration: (d) => `${d} दिन तक`,
    line: ({ med, strength, dose, when, timing, duration }) => `${med} ${strength}: ${when}${timing ? ` ${timing}` : ''} ${dose} लें, ${duration}।`,
    greeting: (name) => `नमस्ते, ${name}। मैं मेडईज़ी हूँ, आपकी दवा याद दिलाने वाली सहायक।`,
    intro: (slot) => `अब आपकी ${slot} की दवा का समय है।`,
    caution: 'अगर कोई खुराक छूट गई हो, तो अतिरिक्त या दोगुनी खुराक न लें।',
    question: 'क्या आपने अपनी दवा ले ली है? आप "ले ली", "बाद में" या "मदद" बोल सकते हैं। या दवा ले ली है तो 1 दबाएँ, बाद में याद दिलाने के लिए 2 दबाएँ, मदद चाहिए तो 3 दबाएँ।',
    taken: 'धन्यवाद। आपका जवाब दर्ज कर लिया गया है।',
    later: 'ठीक है। हम तय समय पर आपको फिर से याद दिलाएँगे।',
    help: 'हम आपकी स्वास्थ्य टीम को सूचित करेंगे ताकि वे आपकी मदद कर सकें।',
    unclear: 'माफ़ कीजिए, समझ नहीं आया। कृपया फिर से बोलें, या 1, 2 या 3 दबाएँ।',
    keypadOnly: 'चलिए कीपैड का उपयोग करते हैं। दवा ले ली है तो 1 दबाएँ। बाद में याद दिलाने के लिए 2 दबाएँ। मदद चाहिए तो 3 दबाएँ।',
    repeatHint: 'फिर से सुनने के लिए 9 दबाएँ।',
    goodbye: 'धन्यवाद। नमस्ते।',
  },
  ta: {
    slot: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை', night: 'இரவு' },
    and: ' மற்றும் ',
    timing: { after_food: 'உணவுக்குப் பிறகு', before_food: 'உணவுக்கு முன்', with_food: 'உணவுடன்', empty_stomach: 'வெறும் வயிற்றில்', bedtime: 'தூங்கும் முன்' },
    unit: (n, u) => {
      const words = { tablet: 'மாத்திரை', capsule: 'கேப்ஸ்யூல்', ml: 'மி.லி', puff: 'பஃப்', drop: 'சொட்டு', sachet: 'பாக்கெட்', teaspoon: 'தேக்கரண்டி' };
      return `${n === 0.5 ? 'அரை' : n} ${words[u] || u || ''}`;
    },
    strength: (s) => s.replace(/\bmg\b/g, 'மி.கி').replace(/\bmcg\b/g, 'மைக்ரோகிராம்').replace(/\bml\b/g, 'மி.லி'),
    sos: 'தேவைப்படும் போது மட்டும்',
    weekly: 'வாரத்திற்கு ஒரு முறை',
    duration: (d) => `${d} நாட்களுக்கு`,
    line: ({ med, strength, dose, when, timing, duration }) => `${med} ${strength}: ${when}${timing ? ` ${timing}` : ''} ${dose} எடுத்துக்கொள்ளுங்கள், ${duration}.`,
    greeting: (name) => `வணக்கம், ${name}. இது மெட்ஈஸி, உங்கள் மருந்து நினைவூட்டல் உதவியாளர்.`,
    intro: (slot) => `இப்போது உங்கள் ${slot} மருந்து எடுக்கும் நேரம்.`,
    caution: 'ஒரு வேளை மருந்து தவறியிருந்தால், கூடுதல் அல்லது இரட்டை அளவு எடுக்க வேண்டாம்.',
    question: 'நீங்கள் மருந்து எடுத்துக்கொண்டீர்களா? "எடுத்தேன்", "பிறகு" அல்லது "உதவி" என்று சொல்லலாம். அல்லது எடுத்திருந்தால் 1, பிறகு நினைவூட்ட 2, உதவி தேவை என்றால் 3 அழுத்தவும்.',
    taken: 'நன்றி. உங்கள் பதில் பதிவு செய்யப்பட்டது.',
    later: 'சரி. குறிப்பிட்ட நேரத்தில் மீண்டும் நினைவூட்டுவோம்.',
    help: 'உங்களுக்கு உதவ உங்கள் சுகாதாரக் குழுவுக்குத் தெரிவிப்போம்.',
    unclear: 'மன்னிக்கவும், புரியவில்லை. மீண்டும் சொல்லுங்கள், அல்லது 1, 2 அல்லது 3 அழுத்தவும்.',
    keypadOnly: 'விசைப்பலகையைப் பயன்படுத்துவோம். மருந்து எடுத்திருந்தால் 1 அழுத்தவும். பிறகு நினைவூட்ட 2 அழுத்தவும். உதவி தேவை என்றால் 3 அழுத்தவும்.',
    repeatHint: 'மீண்டும் கேட்க 9 அழுத்தவும்.',
    goodbye: 'நன்றி. வணக்கம்.',
  },
};

/** Spoken keywords accepted as answers during a reminder call. */
const RESPONSE_KEYWORDS = {
  taken: ['taken', 'take', 'took', 'yes', 'done', 'haan', 'han', 'ha', 'le li', 'le liya', 'li', 'ले ली', 'ले लिया', 'हाँ', 'हां', 'ली', 'eduthen', 'eduthuten', 'saapitten', 'aamaa', 'aama', 'ஆமாம்', 'ஆமா', 'எடுத்தேன்', 'எடுத்துட்டேன்', 'சாப்பிட்டேன்', 'one', '1'],
  later: ['later', 'not yet', 'remind', 'baad mein', 'baad me', 'abhi nahi', 'बाद में', 'अभी नहीं', 'apram', 'appuram', 'piragu', 'innum illa', 'பிறகு', 'அப்புறம்', 'இன்னும் இல்லை', 'two', '2'],
  help: ['help', 'problem', 'doctor', 'madad', 'dikkat', 'मदद', 'दिक्कत', 'समस्या', 'udhavi', 'uthavi', 'prachanai', 'உதவி', 'பிரச்சனை', 'three', '3'],
};

const INSTRUCTIONS = {
  'Swallow whole; do not crush or chew': { hi: 'पूरी निगलें; कुचलें या चबाएँ नहीं', ta: 'முழுதாக விழுங்கவும்; நசுக்கவோ மெல்லவோ வேண்டாம்' },
  'Take with plenty of water': { hi: 'खूब पानी के साथ लें', ta: 'நிறைய தண்ணீருடன் எடுத்துக்கொள்ளுங்கள்' },
  'Shake well before use': { hi: 'इस्तेमाल से पहले अच्छी तरह हिलाएँ', ta: 'பயன்படுத்தும் முன் நன்றாகக் குலுக்கவும்' },
  'Complete the full course': { hi: 'पूरा कोर्स पूरा करें', ta: 'முழு மருந்து காலத்தையும் முடிக்கவும்' },
  'Avoid alcohol': { hi: 'शराब से बचें', ta: 'மது அருந்த வேண்டாம்' },
  'Only if fever': { hi: 'केवल बुखार होने पर', ta: 'காய்ச்சல் இருந்தால் மட்டும்' },
  'Only if pain': { hi: 'केवल दर्द होने पर', ta: 'வலி இருந்தால் மட்டும்' },
  'Dissolve in water before taking': { hi: 'लेने से पहले पानी में घोलें', ta: 'எடுக்கும் முன் தண்ணீரில் கரைக்கவும்' },
};

function translateInstructions(text, code) {
  if (!text) return '';
  if (code === 'en') return text;
  return text
    .split(/\.\s*/)
    .filter(Boolean)
    .map((part) => (INSTRUCTIONS[part] && INSTRUCTIONS[part][code]) || part)
    .join('. ');
}

function lang(code) {
  return T[code] ? code : 'en';
}

function medName(item, code) {
  const m = item.medicine_id ? formulary.byId(item.medicine_id) : null;
  if (m && code === 'hi' && m.name_hi) return m.name_hi;
  if (m && code === 'ta' && m.name_ta) return m.name_ta;
  return item.medicine_name;
}

function medicineLine(item, code) {
  const l = lang(code);
  const t = T[l];
  const slots = Array.isArray(item.slots) ? item.slots : [];
  let when;
  if (item.frequency === 'SOS') when = t.sos;
  else if (item.frequency === 'WEEKLY') when = `${t.weekly}, ${slots.map((s) => t.slot[s]).join(t.and)}`;
  else when = slots.map((s) => t.slot[s]).join(t.and);
  return t.line({
    med: medName(item, l),
    strength: item.strength && item.strength !== 'standard' ? t.strength(item.strength) : '',
    dose: t.unit(item.dose_qty, item.dose_unit),
    when,
    timing: item.timing ? t.timing[item.timing] : '',
    duration: t.duration(item.duration_days),
  }).replace(/\s+:/, ':').replace(/\s{2,}/g, ' ') + (item.instructions ? ` ${translateInstructions(item.instructions, l)}.` : '');
}

function callScript(patient, slot, items) {
  const l = lang(patient.preferred_language);
  const t = T[l];
  const firstName = String(patient.name).split(' ')[0];
  const medicines = items.map((it) => medicineLine(it, l));
  const script = {
    lang: l,
    fallback: l !== patient.preferred_language,
    greeting: t.greeting(firstName),
    intro: t.intro(t.slot[slot] || slot),
    medicines,
    caution: t.caution,
    question: t.question,
    responses: { taken: t.taken, later: t.later, help: t.help },
    unclear: t.unclear,
    keypadOnly: t.keypadOnly,
    repeatHint: t.repeatHint,
    goodbye: t.goodbye,
  };
  if (l !== 'en') {
    const e = T.en;
    script.english = {
      greeting: e.greeting(firstName),
      intro: e.intro(e.slot[slot] || slot),
      medicines: items.map((it) => medicineLine(it, 'en')),
      caution: e.caution,
      question: e.question,
      responses: { taken: e.taken, later: e.later, help: e.help },
    };
  }
  return script;
}

module.exports = { medicineLine, callScript, RESPONSE_KEYWORDS, TEMPLATES: T };
