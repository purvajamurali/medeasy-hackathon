const LX = require('./lexicon');

const B = '(?<![\\p{L}\\p{M}\\p{N}])'; // left boundary that works for Devanagari/Tamil too
const E = '(?![\\p{L}\\p{M}\\p{N}])'; // right boundary

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

function compileCategory(entries) {
  const flat = [];
  for (const { token, phrases } of entries) for (const p of phrases) flat.push({ token, p: p.toLowerCase() });
  flat.sort((a, b) => b.p.length - a.p.length);
  const map = new Map(flat.map((f) => [f.p.replace(/\s+/g, ' '), f.token]));
  const re = new RegExp(`${B}(${flat.map((f) => escape(f.p)).join('|')})${E}`, 'gu');
  return { re, map };
}

const CATEGORIES = [LX.COMBINED, LX.TIMING, LX.INSTRUCTIONS, LX.FREQUENCY, LX.SLOTS, LX.FORMS, LX.UNITS, LX.DURATION].map(compileCategory);

const DIGITS = { '०': 0, '१': 1, '२': 2, '३': 3, '४': 4, '५': 5, '६': 6, '७': 7, '८': 8, '९': 9, '௦': 0, '௧': 1, '௨': 2, '௩': 3, '௪': 4, '௫': 5, '௬': 6, '௭': 7, '௮': 8, '௯': 9 };

/** Convert runs of English number words to digits ("six fifty" -> 650, "five hundred" -> 500). */
function englishNumbers(text, fromWords) {
  const words = Object.keys(LX.EN_NUMBERS).concat(Object.keys(LX.EN_SCALES), ['half', 'and']);
  const re = new RegExp(`${B}((?:(?:${words.join('|')})(?:\\s+|-)?)+)${E}`, 'gu');
  return text.replace(re, (match) => {
    const toks = match.trim().split(/[\s-]+/).filter((t) => t && t !== 'and');
    if (!toks.length) return match;
    if (toks.length === 1 && toks[0] === 'half') {
      fromWords.add(0.5);
      return ' 0.5 ';
    }
    if (toks.every((t) => t === 'half')) return match;
    let total = 0;
    let current = 0;
    const plain = [];
    for (const t of toks) {
      if (t === 'half') {
        current += 0.5;
        continue;
      }
      if (LX.EN_SCALES[t]) {
        current = (current || 1) * LX.EN_SCALES[t];
        if (LX.EN_SCALES[t] >= 1000) {
          total += current;
          current = 0;
        }
        continue;
      }
      plain.push(LX.EN_NUMBERS[t]);
      current += LX.EN_NUMBERS[t];
    }
    let value = total + current;
    // Indian dictation idiom: "six fifty" = 650, "two fifty" = 250
    if (toks.length === 2 && plain.length === 2 && plain[0] < 10 && plain[1] >= 10 && plain[1] % 10 === 0) {
      value = plain[0] * 100 + plain[1];
    }
    // Digit-by-digit frequency: "one zero one" -> "1 0 1"
    if (toks.length >= 3 && plain.length === toks.length && plain.every((n) => n <= 2)) {
      return ` ${plain.join(' ')} `;
    }
    fromWords.add(value);
    return ` ${value} `;
  });
}

function localNumbers(text, fromWords) {
  const keys = Object.keys(LX.LOCAL_NUMBERS).sort((a, b) => b.length - a.length);
  const re = new RegExp(`${B}(${keys.map(escape).join('|')})\\s+(?=(UNIT_|DUR_))`, 'gu');
  return text.replace(re, (m, w) => {
    const v = LX.LOCAL_NUMBERS[w];
    fromWords.add(v);
    return `${v} `;
  });
}

/**
 * Rewrite a raw transcript into a canonical token stream.
 * Returns { text, fromWords:Set<number> } — fromWords holds numbers that were
 * spoken as words (more prone to mis-hearing, e.g. fifteen/fifty).
 */
function preprocess(raw) {
  const fromWords = new Set();
  let t = String(raw || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[०-९௦-௯]/g, (d) => DIGITS[d]);

  // Separate digits glued to units: "500mg" -> "500 mg", "1-0-1" kept.
  t = t.replace(/(\d)([a-zऀ-ॿ஀-௿])/gu, '$1 $2');
  t = t.replace(/½/g, ' 0.5 ');
  // Punctuation that is not part of numbers becomes a soft separator.
  t = t.replace(/[,;:!?()"“”]/g, ' , ').replace(/(?<!\d)\.(?!\d)/g, ' , ');

  for (const { re, map } of CATEGORIES) {
    t = t.replace(re, (m) => ` ${map.get(m.replace(/\s+/g, ' ')) || m} `);
  }
  t = englishNumbers(t, fromWords);
  t = localNumbers(t, fromWords);
  t = t.replace(/\s+/g, ' ').trim();
  return { text: t, fromWords };
}

module.exports = { preprocess, B, E, escape };
