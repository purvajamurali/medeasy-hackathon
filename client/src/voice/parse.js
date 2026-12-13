/**
 * Small parsers for spoken answers in English, Hindi and Tamil (native script
 * or romanised). Used by the guided voice flows. Every value they produce is
 * shown on screen for the staff member to check before anything is saved.
 */

const DIGIT_WORDS = {
  0: ['zero', 'oh', 'shunya', 'sunya', 'शून्य', 'जीरो', 'ज़ीरो', 'pujjiyam', 'poojiyam', 'பூஜ்ஜியம்', 'சுழியம்'],
  1: ['one', 'ek', 'एक', 'onnu', 'ondru', 'onru', 'ஒன்று', 'ஒன்னு'],
  2: ['two', 'to', 'too', 'do', 'दो', 'rendu', 'irandu', 'இரண்டு', 'ரெண்டு'],
  3: ['three', 'teen', 'तीन', 'moonu', 'moondru', 'மூன்று', 'மூணு'],
  4: ['four', 'for', 'char', 'chaar', 'चार', 'naalu', 'nangu', 'நான்கு', 'நாலு'],
  5: ['five', 'paanch', 'panch', 'पांच', 'पाँच', 'anju', 'ainthu', 'ஐந்து', 'அஞ்சு'],
  6: ['six', 'chhe', 'chhah', 'che', 'छह', 'छः', 'aaru', 'ஆறு'],
  7: ['seven', 'saat', 'सात', 'ezhu', 'elu', 'ஏழு'],
  8: ['eight', 'aath', 'aat', 'आठ', 'ettu', 'எட்டு'],
  9: ['nine', 'nau', 'नौ', 'onbathu', 'ombadhu', 'ஒன்பது'],
};
// Chrome's Tamil and Hindi recognisers write English words in the local script
// ("nine" -> "நைன்" / "नाइन"). People in India often say phone numbers in English.
const TRANSLIT_DIGITS = {
  0: ['ஜீரோ', 'சீரோ', 'ஜிரோ', 'ஸீரோ', 'ஓ', 'जीरो', 'ज़ीरो', 'ज़ेरो', 'ओ'],
  1: ['ஒன்', 'வன்', 'वन'],
  2: ['டூ', 'டு', 'टू', 'टु'],
  3: ['த்ரீ', 'திரீ', 'தீ', 'थ्री', 'त्री'],
  4: ['ஃபோர்', 'போர்', 'பார்', 'फोर', 'फ़ोर', 'फॉर'],
  5: ['ஃபைவ்', 'பைவ்', 'ஃபைவ', 'फाइव', 'फ़ाइव', 'फाईव'],
  6: ['சிக்ஸ்', 'சிக்ஸ', 'ஸிக்ஸ்', 'सिक्स'],
  7: ['செவன்', 'செவென்', 'ஸெவன்', 'सेवन', 'सेवेन'],
  8: ['எய்ட்', 'எயிட்', 'எய்ட்டு', 'ஏட்', 'एट', 'एइट', 'ऐट'],
  9: ['நைன்', 'நயன்', 'नाइन', 'नाईन', 'नायन'],
};
for (const [d, words] of Object.entries(TRANSLIT_DIGITS)) DIGIT_WORDS[d].push(...words);
const WORD_TO_DIGIT = {};
for (const [d, words] of Object.entries(DIGIT_WORDS)) for (const w of words) WORD_TO_DIGIT[w.toLowerCase()] = d;

const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
// Hindi numbers people say for ages are irregular; the common ones:
const HI_NUM = { दस: 10, बीस: 20, तीस: 30, चालीस: 40, पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90 };
const TA_NUM = { பத்து: 10, இருபது: 20, முப்பது: 30, நாற்பது: 40, ஐம்பது: 50, அறுபது: 60, எழுபது: 70, எண்பது: 80, தொண்ணூறு: 90, pathu: 10, irupathu: 20, muppathu: 30, naarpathu: 40, aimbathu: 50, arupathu: 60, ezhupathu: 70, enbathu: 80 };

const tokens = (s) => String(s || '').toLowerCase().replace(/[.,!?;:()]/g, ' ').split(/\s+/).filter(Boolean);

// Words that are digits but also ordinary filler ("my number is for…", "say it to me").
const AMBIGUOUS = new Set(['to', 'too', 'for', 'do', 'oh', 'ஓ', 'ओ', 'பார்', 'தீ']);
const REPEAT = { double: 2, dabal: 2, dubble: 2, triple: 3, tripple: 3, tribble: 3, 'டபுள்': 2, 'டபிள்': 2, 'ட்ரிபிள்': 3, 'டிரிபிள்': 3, 'डबल': 2, 'ट्रिपल': 3 };

/** Native-script digits (Devanagari ०-९, Tamil ௦-௯) to ASCII. */
function asciiDigits(s) {
  return String(s || '')
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[\u0BE6-\u0BEF]/g, (c) => String(c.charCodeAt(0) - 0x0BE6));
}

/**
 * Digits from speech. Handles what speech engines actually write:
 * "98765-43210", "+91 98765 43210", "nine eight seven…", "double three",
 * "ninety eight forty three…", and Hindi/Tamil digit words or numerals.
 * strict=true ignores words like "to"/"for" that are usually filler.
 */
export function spokenDigits(text, { strict = false } = {}) {
  let out = '';
  const t = tokens(asciiDigits(text));
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    const word = (x) => (strict && AMBIGUOUS.has(x) ? undefined : WORD_TO_DIGIT[x]);
    if (/\d/.test(w)) out += w.replace(/\D/g, ''); // "98765-43210", "+91", "9876543210."
    else if (REPEAT[w] && i + 1 < t.length) {
      const nx = t[i + 1];
      const d = /^\d$/.test(nx) ? nx : WORD_TO_DIGIT[nx];
      if (d !== undefined) {
        out += d.repeat(REPEAT[w]);
        i++;
      }
    } else if (TENS[w] !== undefined) {
      const v = TENS[w];
      const nx = t[i + 1];
      const unit = nx !== undefined && v >= 20 && v % 10 === 0 ? word(nx) : undefined;
      if (unit !== undefined && unit !== '0') {
        out += String(v + Number(unit));
        i++;
      } else out += String(v);
    } else if (word(w) !== undefined) out += word(w);
  }
  return out;
}

function mobileFrom(d) {
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** A 10-digit Indian mobile number from speech, or null. */
export function parseMobile(text) {
  return mobileFrom(spokenDigits(text, { strict: true })) || mobileFrom(spokenDigits(text));
}

/** An age 0-130 from speech, or null. */
export function parseAge(text) {
  const raw = String(text || '');
  const num = raw.match(/\d{1,3}/);
  if (num) {
    const n = Number(num[0]);
    return n <= 130 ? n : null;
  }
  const t = tokens(raw);
  let total = 0;
  let found = false;
  for (const w of t) {
    const v = TENS[w] ?? HI_NUM[w] ?? TA_NUM[w];
    if (v !== undefined) {
      total += v;
      found = true;
    } else if (WORD_TO_DIGIT[w] !== undefined && w !== 'to' && w !== 'for' && w !== 'oh') {
      total += Number(WORD_TO_DIGIT[w]);
      found = true;
    }
  }
  return found && total > 0 && total <= 130 ? total : null;
}

const GENDER = [
  ['other', /\b(other|others|transgender|third gender|trans)\b|अन्य|ट्रांसजेंडर|किन्नर|திருநங்கை|மற்றவை|மற்ற|ட்ரான்ஸ்ஜெண்டர்|அதர்/i],
  ['female', /\b(female|woman|women|lady|ladies|girl|mahila|aurat|ladki|stri|pen|penn|ponnu|pombalai|penmani)\b|महिला|औरत|स्त्री|लड़की|लडकी|फीमेल|फ़ीमेल|फिमेल|लेडी|வுமன்|பெண்|பொண்ணு|பொம்பள|ஃபீமேல்|பீமேல்|ஃபிமேல்|லேடி|பெண்மணி/i],
  ['male', /\b(male|man|men|boy|gents|gent|purush|aadmi|ladka|mard|aan|aambalai|aambala)\b|पुरुष|आदमी|लड़का|लडका|मर्द|मेल|जेंट्स|ஆண்|ஆம்பள|மேல்|மேல|ஜென்ட்ஸ்|பையன்/i],
];
export function parseGender(text) {
  const s = String(text || '');
  // "female" contains "male" (also फीमेल/मेल, ஃபீமேல்/மேல்): test other, then female, then male.
  for (const [g, re] of GENDER) if (re.test(s)) return g;
  return null;
}

const YES = /\b(yes|yeah|yep|yup|ya|correct|right|agree[sd]?|accept(ed)?|ok|okay|sure|fine|alright|of course|i do|haan|han|haa|ji|sahi|theek|thik|manzoor|manjur|sweekar|aamaa|aama|aam|seri|sari|sammatham|sammathikiren|oppukolgiren)\b|हाँ|हां|जी|सही|ठीक|सहमत|मंज़ूर|मंजूर|स्वीकार|ஆமாம்|ஆம்|சரி|சம்மத|ஒப்புக்கொள்|ஒப்புக்கொண்|ஓகே/i;
const NO = /\b(no|nope|wrong|not|disagree|don't|do not|nahi|nahin|galat|illai|illa|venda|vendam|maatten)\b|नहीं|नही|गलत|இல்லை|வேண்டாம்|தவறு|மாட்டேன்/i;
const NOT_REALLY_NO = /\b(no problem|no objection|not a problem|why not|nahi hai koi)\b|कोई (बात|दिक्कत|आपत्ति) नहीं|ஆட்சேபனை இல்லை|பிரச்சனை இல்லை/i;
/** 'yes' | 'no' | null */
export function parseYesNo(text) {
  const s = String(text || '');
  const no = NO.test(s);
  const yes = YES.test(s);
  if (NOT_REALLY_NO.test(s)) return 'yes';
  if (no) return 'no';
  if (yes) return 'yes';
  return null;
}

const LANGS = [
  ['ta', /\b(tamil|thamizh|tamizh|thamil)\b|தமிழ்|तमिल/i],
  ['hi', /\b(hindi|hindustani)\b|हिन्दी|हिंदी|ஹிந்தி|இந்தி/i],
  ['en', /\b(english|angrezi|angreji|aangilam|inglish)\b|अंग्रेज़ी|अंग्रेजी|इंग्लिश|ஆங்கிலம்|இங்கிலீஷ்/i],
];
export function parseLanguage(text) {
  for (const [code, re] of LANGS) if (re.test(String(text || ''))) return code;
  return null;
}

/** Tidy a spoken name: drop "my name is" style lead-ins, title-case Latin script. */
export function parseName(text) {
  let s = String(text || '').trim();
  s = s.replace(/^(my name is|name is|i am|i'm|this is|mera naam|mera nam|en peyar|ennoda peyar|என் பெயர்|मेरा नाम)\s*/i, '');
  s = s.replace(/\s*(hai|hain|है|ஆகும்)\.?$/i, '').replace(/[.,]+$/, '').trim();
  if (/^[a-z\s.'-]+$/i.test(s)) s = s.replace(/\b\w/g, (c) => c.toUpperCase());
  return s.length >= 2 ? s.slice(0, 100) : null;
}
