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
const WORD_TO_DIGIT = {};
for (const [d, words] of Object.entries(DIGIT_WORDS)) for (const w of words) WORD_TO_DIGIT[w.toLowerCase()] = d;

const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
// Hindi numbers people say for ages are irregular; the common ones:
const HI_NUM = { दस: 10, बीस: 20, तीस: 30, चालीस: 40, पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90 };
const TA_NUM = { பத்து: 10, இருபது: 20, முப்பது: 30, நாற்பது: 40, ஐம்பது: 50, அறுபது: 60, எழுபது: 70, எண்பது: 80, தொண்ணூறு: 90, pathu: 10, irupathu: 20, muppathu: 30, naarpathu: 40, aimbathu: 50, arupathu: 60, ezhupathu: 70, enbathu: 80 };

const tokens = (s) => String(s || '').toLowerCase().replace(/[.,!?;:()]/g, ' ').split(/\s+/).filter(Boolean);

/** Digits from speech, e.g. "nine eight seven 6 5 4 double three" -> "987654 33". */
export function spokenDigits(text) {
  let out = '';
  const t = tokens(text);
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    if (/^\d+$/.test(w)) out += w;
    else if ((w === 'double' || w === 'triple') && i + 1 < t.length) {
      const next = /^\d$/.test(t[i + 1]) ? t[i + 1] : WORD_TO_DIGIT[t[i + 1]];
      if (next !== undefined) {
        out += next.repeat(w === 'double' ? 2 : 3);
        i++;
      }
    } else if (WORD_TO_DIGIT[w] !== undefined) out += WORD_TO_DIGIT[w];
  }
  return out;
}

/** A 10-digit Indian mobile number from speech, or null. */
export function parseMobile(text) {
  let d = spokenDigits(text);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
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
  ['female', /\b(female|woman|lady|girl|mahila|aurat|ladki|pen|penn|penmani)\b|महिला|औरत|स्त्री|लड़की|பெண்/i],
  ['male', /\b(male|man|boy|gents|purush|aadmi|ladka|aan|aambalai)\b|पुरुष|आदमी|लड़का|ஆண்/i],
  ['other', /\b(other|transgender|third gender)\b|अन्य|திருநங்கை|மற்றவை/i],
];
export function parseGender(text) {
  const s = String(text || '');
  // "female" contains "male": test female first.
  for (const [g, re] of GENDER) if (re.test(s)) return g;
  return null;
}

const YES = /\b(yes|yeah|yep|correct|right|agree|ok|okay|sure|haan|han|ji|sahi|theek|thik|aamaa|aama|aam|seri|sari|sammatham)\b|हाँ|हां|जी|सही|ठीक|सहमत|ஆமாம்|சரி|சம்மதம்/i;
const NO = /\b(no|nope|wrong|not|disagree|nahi|nahin|galat|illai|illa|venda|vendam)\b|नहीं|गलत|இல்லை|வேண்டாம்|தவறு/i;
/** 'yes' | 'no' | null */
export function parseYesNo(text) {
  const s = String(text || '');
  const no = NO.test(s);
  const yes = YES.test(s);
  if (no && !/\b(no problem)\b/i.test(s)) return 'no';
  if (yes) return 'yes';
  return null;
}

const LANGS = [
  ['ta', /\b(tamil|thamizh|tamizh)\b|தமிழ்/i],
  ['hi', /\b(hindi|hindustani)\b|हिन्दी|हिंदी/i],
  ['en', /\b(english|angrezi|aangilam)\b|अंग्रेज़ी|अंग्रेजी|ஆங்கிலம்/i],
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
