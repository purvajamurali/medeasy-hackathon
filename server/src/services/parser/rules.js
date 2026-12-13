/**
 * Rule-based, offline prescription extractor.
 *
 * Safety principle: NEVER GUESS. A field the doctor did not clearly dictate is
 * left empty and flagged; anything inferred (e.g. a unit taken from the
 * formulary) is flagged for explicit confirmation.
 */
const { preprocess, B, E, escape } = require('./preprocess');
const { INSTRUCTION_TEXT, ALL_SCOPE } = require('./lexicon');
const formulary = require('../formulary');

const SLOT_ORDER = ['morning', 'afternoon', 'evening', 'night'];
const MISHEARD = new Set([13, 14, 15, 16, 17, 18, 19, 30, 40, 50, 60, 70, 80, 90]);
const UNIT_DISPLAY = { UNIT_MG: 'mg', UNIT_MCG: 'mcg', UNIT_G: 'g', UNIT_IU: 'IU', UNIT_ML: 'ml' };
const DOSE_UNIT = { UNIT_TABLET: 'tablet', UNIT_CAPSULE: 'capsule', UNIT_ML: 'ml', UNIT_PUFF: 'puff', UNIT_DROP: 'drop', UNIT_SACHET: 'sachet', UNIT_TSP: 'teaspoon' };
const FORM_DEFAULT_UNIT = { tablet: 'tablet', capsule: 'capsule', syrup: 'ml', inhaler: 'puff', drops: 'drop', sachet: 'sachet' };
const STOP = new Set(['tablet', 'take', 'give', 'start', 'and', 'then', 'next', 'also', 'the', 'a', 'of', 'for', 'to', 'aur', 'phir', 'fir', 'tak', 'ko', 'ka', 'ki', 'ke', 'medicine', 'dawai', 'dawa', 'marundhu', 'marunthu', 'prescribe', 'prescribed', 'patient', 'is', 'with', 'in', 'on', 'at', 'it', 'please', 'okay', 'ok', 'aduthu', 'appuram', 'rx']);

const flag = (field, level, code, message) => ({ field, level, code, message, source: 'parse' });

function tokenIsSpecial(t) {
  return /^[A-Z_]+$/.test(t) || /^[\d.]+$/.test(t) || t === ',';
}

/** Locate medicine mentions in the canonical text. */
function findMentions(text) {
  const mentions = [];
  const taken = (s, e) => mentions.some((m) => s < m.end && e > m.start);

  // 1. exact names / aliases (Latin + native script names)
  const forms = formulary.surfaceForms();
  for (const m of formulary.load()) {
    if (m.name_hi) forms.push({ text: m.name_hi, id: m.id });
    if (m.name_ta) forms.push({ text: m.name_ta, id: m.id });
  }
  forms.sort((a, b) => b.text.length - a.text.length);
  for (const f of forms) {
    const re = new RegExp(`${B}${escape(f.text)}${E}`, 'gu');
    let mm;
    while ((mm = re.exec(text))) {
      const s = mm.index;
      const e = s + mm[0].length;
      if (!taken(s, e)) mentions.push({ start: s, end: e, id: f.id, heard: mm[0], score: f.alias ? 0.97 : 1, exact: !f.alias, alias: !!f.alias });
    }
  }

  // 2. fuzzy: any plain word (>=4 letters) that resembles a formulary entry
  const wordRe = /[\p{L}\p{M}]{4,}(?:\s+[\p{L}\p{M}]{2,})?/gu;
  const single = /[\p{L}\p{M}]{4,}/gu;
  let w;
  while ((w = single.exec(text))) {
    const word = w[0];
    const s = w.index;
    const e = s + word.length;
    if (taken(s, e) || tokenIsSpecial(word) || STOP.has(word)) continue;
    const c = formulary.candidates(word);
    if (!c.length) continue;
    const best = c[0];
    if (best.score >= 0.72) {
      mentions.push({ start: s, end: e, id: best.medicine.id, heard: word, score: best.score, exact: false, runnerUp: c[1] });
    }
  }
  void wordRe;

  // 3. unknown names: "tablet XYZ 500 mg" style where XYZ matched nothing
  const unknownRe = /(?:UNIT_TABLET|UNIT_CAPSULE|FORM_SYRUP|FORM_INJECTION|FORM_INHALER)\s+([\p{L}\p{M}]{3,})(?=\s+\d)/gu;
  let u;
  while ((u = unknownRe.exec(text))) {
    const word = u[1];
    const s = u.index + u[0].lastIndexOf(word);
    const e = s + word.length;
    if (taken(s, e) || tokenIsSpecial(word) || STOP.has(word)) continue;
    mentions.push({ start: s, end: e, id: null, heard: word, score: 0, exact: false });
  }

  mentions.sort((a, b) => a.start - b.start);
  // extend each mention backwards over a directly preceding form word
  for (const m of mentions) {
    const before = text.slice(0, m.start);
    const fm = before.match(/(UNIT_TABLET|UNIT_CAPSULE|FORM_SYRUP|FORM_INJECTION|FORM_INHALER)\s*$/);
    if (fm && !/\d\s*(UNIT_TABLET|UNIT_CAPSULE)\s*$/.test(before)) {
      m.formWord = fm[1];
      m.segStart = m.start - fm[0].length;
    } else m.segStart = m.start;
  }
  // Strength / dose said BEFORE the name: "50 mg atenolol ...", "two tablets of 500 mg paracetamol".
  // Pull that prefix into this medicine's segment (and out of the previous one).
  const PRE = /((?:\d+(?:\.\d+)?\s*(?:UNIT_TABLET|UNIT_CAPSULE)\s*(?:of\s+)?)?(?:\d+(?:\.\d+)?\s*(?:UNIT_MG|UNIT_MCG|UNIT_G|UNIT_IU)(?:\s*(?:\/|per|in)\s*\d+(?:\.\d+)?\s*UNIT_ML)?\s*(?:of\s+)?)(?:(?:UNIT_TABLET|UNIT_CAPSULE|FORM_SYRUP|FORM_INJECTION|FORM_INHALER)\s*(?:of\s+)?)?)$/;
  mentions.forEach((m, i) => {
    const floor = i > 0 ? mentions[i - 1].end : 0;
    const before = text.slice(floor, m.start);
    const pm = before.match(PRE);
    if (pm) {
      // keep the previous medicine's own strength: only steal when that one has a number of its own after its name
      const prevTail = text.slice(floor, m.start - pm[0].length);
      if (i > 0 && !/\d/.test(prevTail) && !/UNIT_/.test(prevTail)) return;
      m.prefix = pm[1];
      m.segStart = Math.min(m.segStart, m.start - pm[0].length);
    }
  });
  return mentions;
}

function slotsToFrequency(slots) {
  if (!slots.length) return null;
  const set = new Set(slots);
  if (set.has('evening')) return SLOT_ORDER.map((s) => (set.has(s) ? '1' : '0')).join('-');
  return ['morning', 'afternoon', 'night'].map((s) => (set.has(s) ? '1' : '0')).join('-');
}

function toMg(strength) {
  const m = String(strength || '').match(/^\s*(\d+(?:\.\d+)?)\s*(mg|g|mcg)\b/i);
  if (!m) return null;
  return Number(m[1]) * { mg: 1, g: 1000, mcg: 0.001 }[m[2].toLowerCase()];
}

function extractFields(seg, med, ctx) {
  const flags = [];
  const item = {
    medicine_id: med ? med.id : null,
    medicine_name: med ? med.name : null,
    form: med ? med.form : null,
    strength: null,
    dose_qty: null,
    dose_unit: null,
    frequency: null,
    slots: [],
    timing: null,
    duration_days: null,
    instructions: null,
  };
  let s = ` ${seg} `;

  // --- strength -------------------------------------------------------------
  const strRe = /(\d+(?:\.\d+)?)\s*(UNIT_MG|UNIT_MCG|UNIT_G|UNIT_IU)(?:\s*(?:\/|per|in)\s*(\d+(?:\.\d+)?)\s*UNIT_ML)?/;
  const pctRe = /(\d+(?:\.\d+)?)\s*%/;
  let m = s.match(strRe);
  if (m) {
    const unit = UNIT_DISPLAY[m[2]];
    item.strength = m[3] ? `${m[1]} ${unit}/${m[3]} ml` : `${m[1]} ${unit}`;
    if (ctx.fromWords.has(Number(m[1])) && MISHEARD.has(Number(m[1]))) {
      flags.push(flag('strength', 'warning', 'sound_alike_number', `"${m[1]}" can be misheard (e.g. fifteen/fifty). Confirm the strength.`));
    }
    s = s.replace(m[0], ' ');
  } else if ((m = s.match(pctRe))) {
    item.strength = `${m[1]}%`;
    s = s.replace(m[0], ' ');
  } else {
    // bare number straight after the name, no unit: "amlodipine 5 once daily"
    const bare = s.match(/^\s*(\d+(?:\.\d+)?)(?!\s*(?:UNIT_|DUR_|[-–]\s*\d))/);
    if (bare && med) {
      const known = (med.strengths || []).find((st) => parseFloat(st) === Number(bare[1]));
      if (known) {
        item.strength = known;
        flags.push(flag('strength', 'warning', 'unit_inferred', `Unit was not dictated. "${bare[1]}" matched formulary strength ${known} — confirm.`));
      } else {
        flags.push(flag('strength', 'error', 'unit_missing', `Heard "${bare[1]}" without a unit and it does not match a stocked strength. Enter the strength.`));
      }
      s = s.replace(bare[0], ' ');
    }
  }

  // --- frequency pattern (1-0-1) ---------------------------------------------
  let patternDose = null;
  const pat = s.match(/(?<![\d.])([0-2](?:\.5)?)\s*[-–— ]\s*([0-2](?:\.5)?)\s*[-–— ]\s*([0-2](?:\.5)?)(?:\s*[-–— ]\s*([0-2](?:\.5)?))?(?![\d.])(?!\s*(?:UNIT_|DUR_))/);
  if (pat) {
    const parts = pat.slice(1).filter((x) => x !== undefined).map(Number);
    const order = parts.length === 4 ? SLOT_ORDER : ['morning', 'afternoon', 'night'];
    item.slots = order.filter((_, i) => parts[i] > 0);
    const nonZero = parts.filter((p) => p > 0);
    if (nonZero.length && nonZero.every((p) => p === nonZero[0])) patternDose = nonZero[0];
    else if (nonZero.length) flags.push(flag('dose_qty', 'warning', 'uneven_pattern', `Different quantities per time (${parts.join('-')}). Review dose for each time.`));
    s = s.replace(pat[0], ' ');
  }

  // --- dose -----------------------------------------------------------------
  const doseRe = /(\d+(?:\.\d+)?)\s*(UNIT_TABLET|UNIT_CAPSULE|UNIT_ML|UNIT_PUFF|UNIT_DROP|UNIT_SACHET|UNIT_TSP)/;
  m = s.match(doseRe);
  if (m) {
    item.dose_qty = Number(m[1]);
    item.dose_unit = DOSE_UNIT[m[2]];
    if (m[2] === 'UNIT_TSP') flags.push(flag('dose_qty', 'warning', 'teaspoon', 'Dose dictated in teaspoons. Confirm the volume in ml.'));
    s = s.replace(m[0], ' ');
  } else if (patternDose !== null) {
    item.dose_qty = patternDose;
    item.dose_unit = med ? FORM_DEFAULT_UNIT[med.form] || null : null;
    if (!item.dose_unit) flags.push(flag('dose_unit', 'error', 'missing', 'Dose unit not dictated.'));
  }
  if (item.dose_qty !== null && !item.dose_unit && med) item.dose_unit = FORM_DEFAULT_UNIT[med.form] || null;

  // "Paracetamol 1000 mg" when only 500 mg / 650 mg tablets are stocked: that is the dose in mg,
  // so read it as 2 x 500 mg (only when no tablet count was dictated and the split is exact).
  const solid = med && (med.form === 'tablet' || med.form === 'capsule');
  if (solid && item.strength && item.dose_qty === null && !/\//.test(item.strength) && med.strengths.length && !med.strengths.includes(item.strength)) {
    const mg = toMg(item.strength);
    const fits = med.strengths
      .map((st) => ({ st, mg: toMg(st) }))
      .filter((x) => x.mg && mg && mg > x.mg && Number.isInteger(mg / x.mg) && mg / x.mg <= 4)
      .sort((a, b) => b.mg - a.mg)[0];
    if (fits) {
      const n = mg / fits.mg;
      flags.push(flag('dose_qty', 'warning', 'dose_from_total', `${item.strength} read as the total dose: ${n} × ${fits.st} ${med.form}s each time. Confirm.`));
      item.strength = fits.st;
      item.dose_qty = n;
      item.dose_unit = FORM_DEFAULT_UNIT[med.form] || med.form;
    }
  }

  // --- slots / frequency -----------------------------------------------------
  const slotWords = [...s.matchAll(/SLOT_(MORNING|AFTERNOON|EVENING|NIGHT)/g)].map((x) => x[1].toLowerCase());
  const countMatch = s.match(/FREQ_(1|2|3|4)/);
  const count = countMatch ? Number(countMatch[1]) : null;
  const sos = /FREQ_SOS/.test(s);
  const weekly = /FREQ_WEEKLY/.test(s);
  const daily = /FREQ_DAILY/.test(s);
  const bedtime = /TIMING_BED/.test(s);
  const conditional = /INSTR_(FEVER|PAIN)/.test(s);

  if (!item.slots.length && slotWords.length) item.slots = SLOT_ORDER.filter((x) => slotWords.includes(x));

  if (sos || (conditional && !count && !item.slots.length && !daily)) {
    item.frequency = 'SOS';
    item.slots = [];
    flags.push(flag('frequency', sos ? 'info' : 'warning', 'as_needed', sos ? 'As needed — no reminder calls will be scheduled for this medicine.' : 'Interpreted as "only when needed" (no fixed times). Confirm.'));
  } else if (weekly) {
    item.frequency = 'WEEKLY';
    if (!item.slots.length) {
      item.slots = ['morning'];
      flags.push(flag('frequency', 'warning', 'slot_defaulted', 'Weekly dose: reminder set for the morning of the dispensing weekday. Confirm the day/time.'));
    }
  } else if (item.slots.length) {
    if (count && count !== item.slots.length) {
      flags.push(flag('frequency', 'warning', 'frequency_mismatch', `Heard "${count} time(s) a day" but ${item.slots.length} time(s) of day (${item.slots.join(', ')}). Confirm.`));
    }
    item.frequency = slotsToFrequency(item.slots);
  } else if (count) {
    const conv = { 1: bedtime ? ['night'] : ['morning'], 2: ['morning', 'night'], 3: ['morning', 'afternoon', 'night'], 4: SLOT_ORDER };
    item.slots = conv[count];
    item.frequency = slotsToFrequency(item.slots);
    if (count === 1 && !bedtime) flags.push(flag('frequency', 'warning', 'slot_defaulted', 'Once daily but time of day not dictated — set to morning. Confirm.'));
  } else if (bedtime) {
    item.slots = ['night'];
    item.frequency = slotsToFrequency(item.slots);
  } else if (daily) {
    item.slots = ['morning'];
    item.frequency = slotsToFrequency(item.slots);
    flags.push(flag('frequency', 'warning', 'slot_defaulted', '"Daily" interpreted as once daily in the morning. Confirm.'));
  }

  // --- timing ---------------------------------------------------------------
  const timings = [];
  if (/TIMING_AFTER/.test(s)) timings.push('after_food');
  if (/TIMING_BEFORE/.test(s)) timings.push('before_food');
  if (/TIMING_WITH/.test(s)) timings.push('with_food');
  if (/TIMING_EMPTY/.test(s)) timings.push('empty_stomach');
  if (bedtime && !timings.length) timings.push('bedtime');
  if (timings.length === 1) item.timing = timings[0];
  else if (timings.length > 1) {
    flags.push(flag('timing', 'error', 'conflict', `Conflicting food timing heard (${timings.join(' / ')}). Choose one.`));
  }

  // --- duration -------------------------------------------------------------
  const durRe = /(\d+)\s*(DUR_DAY|DUR_WEEK|DUR_MONTH)/;
  m = s.match(durRe);
  if (m) {
    const n = Number(m[1]);
    const mult = { DUR_DAY: 1, DUR_WEEK: 7, DUR_MONTH: 30 }[m[2]];
    item.duration_days = n * mult;
    if (m[2] === 'DUR_MONTH') flags.push(flag('duration_days', 'warning', 'month_converted', `${n} month(s) converted to ${n * 30} days. Confirm.`));
    if (ctx.fromWords.has(n) && MISHEARD.has(n)) flags.push(flag('duration_days', 'warning', 'sound_alike_number', `"${n}" can be misheard (e.g. thirteen/thirty). Confirm the duration.`));
    s = s.replace(m[0], ' ');
  }

  // --- instructions ---------------------------------------------------------
  const instr = [...new Set([...s.matchAll(/INSTR_[A-Z]+/g)].map((x) => INSTRUCTION_TEXT[x[0]]).filter(Boolean))];
  if (instr.length) item.instructions = instr.join('. ');

  return { item, flags };
}

const READABLE = {
  UNIT_TABLET: 'tablet', UNIT_CAPSULE: 'capsule', UNIT_MG: 'mg', UNIT_MCG: 'mcg', UNIT_G: 'g', UNIT_IU: 'IU', UNIT_ML: 'ml', UNIT_PUFF: 'puff', UNIT_DROP: 'drop', UNIT_SACHET: 'sachet', UNIT_TSP: 'teaspoon',
  FORM_SYRUP: 'syrup', FORM_INHALER: 'inhaler', FORM_INJECTION: 'injection',
  SLOT_MORNING: 'morning', SLOT_AFTERNOON: 'afternoon', SLOT_EVENING: 'evening', SLOT_NIGHT: 'night',
  TIMING_AFTER: 'after food', TIMING_BEFORE: 'before food', TIMING_WITH: 'with food', TIMING_EMPTY: 'empty stomach', TIMING_BED: 'at bedtime',
  FREQ_1: 'once daily', FREQ_2: 'twice daily', FREQ_3: 'three times daily', FREQ_4: 'four times daily', FREQ_SOS: 'when needed', FREQ_WEEKLY: 'once a week', FREQ_DAILY: 'daily',
  DUR_DAY: 'days', DUR_WEEK: 'weeks', DUR_MONTH: 'months',
};
/** Canonical tokens back to plain English, so the doctor sees how the dictation was understood. */
function readable(seg) {
  return seg
    .replace(/INSTR_[A-Z]+/g, (t) => (INSTRUCTION_TEXT[t] || '').toLowerCase())
    .replace(/[A-Z]+_[A-Z0-9]+/g, (t) => READABLE[t] || t)
    .replace(/\s+,/g, ',')
    .replace(/(,\s*)+/g, ', ')
    .replace(/(?:,\s*)?\b(next|then|aur|phir|and|aduthu)\s*,?\s*$/i, '')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .replace(/\s{2,}/g, ' ');
}

function quantityFor(item) {
  if (!item.dose_qty || !item.duration_days) return null;
  if (!['tablet', 'capsule', 'sachet'].includes(item.dose_unit)) return null;
  if (item.frequency === 'SOS') return null;
  const perDay = item.slots.length;
  if (!perDay) return null;
  const days = item.frequency === 'WEEKLY' ? Math.ceil(item.duration_days / 7) : item.duration_days;
  return Math.ceil(item.dose_qty * perDay * days);
}

/**
 * @param {string} transcript
 * @param {{speechConfidence?: number}} opts
 */
function parse(transcript, opts = {}) {
  const { text, fromWords } = preprocess(transcript);
  const mentions = findMentions(text);
  const ctx = { fromWords };
  const items = [];
  const globalFlags = [];

  if (!mentions.length) {
    const hasInfo = /\d|FREQ_|SLOT_|DUR_/.test(text);
    if (hasInfo && text.length > 6) {
      const { item, flags } = extractFields(text, null, ctx);
      flags.unshift(flag('medicine', 'error', 'unknown_medicine', 'Could not identify the medicine name. Please repeat or type it.'));
      items.push({ ...item, raw_text: readable(text), confidence: 0, flags });
    }
  }

  mentions.forEach((mention, i) => {
    const end = i + 1 < mentions.length ? mentions[i + 1].segStart : text.length;
    const after = text.slice(mention.end, end);
    const med = mention.id ? formulary.byId(mention.id) : null;
    // A strength said before the name goes after it, so the usual "name <strength> <dose>" reading applies.
    const { item, flags } = extractFields(mention.prefix ? `${mention.prefix.replace(/\bof\b/g, ' ')} ${after}` : after, med, ctx);
    const segmentText = readable(text.slice(mention.segStart, end));

    if (!med) {
      item.medicine_name = mention.heard;
      flags.unshift(flag('medicine', 'error', 'unknown_medicine', `"${mention.heard}" is not in the formulary. Verify the medicine name.`));
    } else if (mention.alias) {
      flags.unshift(flag('medicine', 'warning', 'alias_match', `Heard "${mention.heard}" — mapped to generic ${med.name}. Confirm.`));
    } else if (!mention.exact) {
      const ru = mention.runnerUp;
      const close = ru && ru.score >= 0.7 && mention.score - ru.score < 0.12 ? ` (or ${ru.medicine.name}?)` : '';
      flags.unshift(flag('medicine', mention.score < 0.85 ? 'error' : 'warning', 'uncertain_medicine', `Heard "${mention.heard}" — matched to ${med.name}${close}. Confirm the medicine.`));
    }
    if (mention.formWord === 'FORM_SYRUP' && med && med.form !== 'syrup') {
      flags.push(flag('medicine', 'warning', 'form_mismatch', `"Syrup" was dictated but ${med.name} is stocked as ${med.form}.`));
    }
    if (med && item.strength && med.strengths.length && !med.strengths.includes(item.strength) && !flags.some((f) => f.field === 'strength')) {
      flags.push(flag('strength', 'warning', 'non_standard_strength', `${item.strength} is not a stocked strength of ${med.name} (stocked: ${med.strengths.join(', ')}). Confirm.`));
    }
    item.quantity = quantityFor(item);
    items.push({ ...item, raw_text: segmentText, confidence: mention.score, flags });
  });

  // "... all for 30 days" applies to items without a duration
  const scope = new RegExp(`${B}(?:${ALL_SCOPE.map(escape).join('|')})${E}[^\\d]{0,12}(\\d+)\\s*(DUR_DAY|DUR_WEEK|DUR_MONTH)`, 'u');
  const sm = text.match(scope);
  if (sm) {
    const days = Number(sm[1]) * { DUR_DAY: 1, DUR_WEEK: 7, DUR_MONTH: 30 }[sm[2]];
    for (const it of items) {
      if (!it.duration_days) {
        it.duration_days = days;
        it.quantity = quantityFor(it);
        it.flags.push(flag('duration_days', 'warning', 'shared_duration', `Duration ${days} days applied from "all for …". Confirm.`));
      }
    }
  }

  if (typeof opts.speechConfidence === 'number' && opts.speechConfidence < 0.6) {
    globalFlags.push({ level: 'warning', code: 'low_asr_confidence', message: 'Speech recognition confidence was low (noisy audio?). Check every value carefully.' });
    for (const it of items) {
      for (const f of ['strength', 'dose_qty', 'duration_days']) {
        if (it[f] !== null && !it.flags.some((x) => x.field === f)) it.flags.push(flag(f, 'warning', 'low_asr_confidence', 'Low audio confidence — confirm this value.'));
      }
    }
  }

  const unclear = items.length === 0;
  return {
    engine: 'rules',
    normalized: text,
    items,
    warnings: globalFlags,
    unclear,
    message: unclear ? 'I could not understand the prescription clearly. Please repeat slowly, one medicine at a time.' : null,
  };
}

module.exports = { parse, quantityFor, slotsToFrequency, SLOT_ORDER };
