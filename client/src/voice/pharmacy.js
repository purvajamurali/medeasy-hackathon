/**
 * Pharmacist voice commands. Examples:
 *   "item two verified"        "verify all"           "metformin verified"
 *   "item one unavailable out of stock"               "item 3 needs clarification strength unclear"
 *   "read item two"            "read all"             "counsel patient" (reads in the patient's language)
 *   "send to doctor"           "dispense"             "stop listening"
 * Returns { action, index?, note? } or null when not understood.
 */
const ORD = {
  one: 1, first: 1, '1': 1, won: 1, ek: 1,
  two: 2, second: 2, '2': 2, to: 2, too: 2, do: 2,
  three: 3, third: 3, '3': 3, teen: 3,
  four: 4, fourth: 4, '4': 4, for: 4, char: 4,
  five: 5, fifth: 5, '5': 5,
  six: 6, sixth: 6, '6': 6,
  seven: 7, seventh: 7, '7': 7,
  eight: 8, eighth: 8, '8': 8,
};

function findIndex(words, items) {
  // "item two", "number 2", "medicine three", or a bare ordinal
  for (let i = 0; i < words.length; i++) {
    if (['item', 'number', 'medicine', 'line', 'no'].includes(words[i]) && ORD[words[i + 1]]) return ORD[words[i + 1]] - 1;
  }
  for (const w of words) if (['first', 'second', 'third', 'fourth', 'fifth', 'sixth'].includes(w)) return ORD[w] - 1;
  // medicine name
  const text = words.join(' ');
  const byName = items.findIndex((it) => it.medicine_name && text.includes(it.medicine_name.toLowerCase().split(' ')[0]));
  if (byName >= 0) return byName;
  for (const w of words) if (/^\d$/.test(w)) return Number(w) - 1;
  return null;
}

/** Words after the status keyword become the note: "unavailable out of stock" -> "out of stock". */
function noteAfter(text, re) {
  const m = text.match(re);
  if (!m) return '';
  return text.slice(m.index + m[0].length).replace(/^[\s,.-]+/, '').trim();
}

export function parsePharmacyCommand(raw, items = []) {
  const text = String(raw || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const words = text.split(' ');
  const has = (re) => re.test(text);
  const idx = () => {
    const i = findIndex(words, items);
    return i !== null && i >= 0 && i < items.length ? i : null;
  };

  if (has(/\b(stop listening|stop voice|exit|band karo|niruthu)\b/)) return { action: 'stop' };
  if (has(/\b(counsel|explain to patient|read to (the )?patient|patient language)\b/)) return { action: 'counsel' };
  if (has(/\b(send|query|flag)\b.*\bdoctor\b/)) return { action: 'query_doctor' };
  if (has(/\b(dispense|hand over|give medicines)\b/) && !has(/\bnot\b/)) return { action: 'dispense' };
  if (has(/\b(verify|verified|check|checked|ok|okay|correct)\b/) && has(/\ball\b/)) return { action: 'verify_all' };
  if (has(/\b(read|repeat|say)\b/)) {
    if (has(/\b(all|everything|prescription|whole)\b/)) return { action: 'read_all' };
    const i = idx();
    return i !== null ? { action: 'read', index: i } : { action: 'read_all' };
  }
  if (has(/\b(unavailable|not available|out of stock|no stock)\b/)) {
    const i = idx();
    if (i === null) return null;
    const note = noteAfter(text, /\b(unavailable|not available)\b/) || (has(/out of stock|no stock/) ? 'Out of stock' : '');
    return { action: 'unavailable', index: i, note };
  }
  if (has(/\b(clarification|clarify|unclear|doubt|query)\b/)) {
    const i = idx();
    if (i === null) return null;
    return { action: 'clarification', index: i, note: noteAfter(text, /\b(needs clarification|clarification|clarify|unclear|doubt|query)\b/) };
  }
  if (has(/\b(verify|verified|checked|ok|okay|correct|done)\b/)) {
    const i = idx();
    return i !== null ? { action: 'verified', index: i } : null;
  }
  return null;
}
