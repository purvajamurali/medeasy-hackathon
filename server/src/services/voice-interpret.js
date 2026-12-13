/**
 * LLM help for spoken registration answers the built-in rules could not read
 * (mobile number, gender, age, preferred language).
 *
 * Guardrails:
 *  - Only the single spoken answer (and the recogniser's alternative guesses) is
 *    sent: no name, address or patient ID.
 *  - The model must quote, for every part of its answer, the exact words of the
 *    transcript it came from. The server checks each quote really occurs in the
 *    transcript, in order, and that the parts add up to the answer. Anything the
 *    model cannot ground in what was said is rejected, so it cannot invent a
 *    phone number.
 *  - Values are checked against strict formats (10-digit Indian mobile, fixed
 *    gender / language codes, age 0-130).
 *  - The result is still read back to the patient and checked by staff.
 */
const llm = require('./llm');

const FIELDS = ['mobile', 'gender', 'age', 'language'];

const SYSTEM = `You help a hospital registration desk in India understand one spoken answer from a patient.
The text comes from a speech recogniser (Chrome) set to Tamil, Hindi or Indian English. It may write English words in Tamil or Devanagari script (e.g. "நைன்" = nine, "फीमेल" = female), mix languages, split or join digits, or mis-hear words. Several alternative transcripts of the SAME answer may be given, best first.

Return ONLY JSON:
{"value": <answer or null>, "transcript": <index of the transcript you used>, "evidence": [{"heard": <exact words copied from that transcript>, "means": <string>}]}

Field rules:
- mobile: value = the 10-digit Indian mobile number (starts with 6-9) as a string of digits. Drop a leading +91, 91 or 0. evidence = one entry per spoken piece, in order, where "means" is the digits that piece stands for (e.g. {"heard":"double nine","means":"99"}, {"heard":"நைன்","means":"9"}, {"heard":"98765","means":"98765"}). Do not include +91/0 prefixes in evidence. Joined "means" must equal value.
- gender: value = "male", "female" or "other". One evidence entry with the word(s) that say it.
- age: value = whole number of years, 0-130. One evidence entry.
- language: value = "ta", "hi" or "en" (the language the patient wants). One evidence entry.

Copy "heard" text exactly as it appears in the transcript. If the answer is unclear, missing or would need guessing, return {"value": null, "transcript": 0, "evidence": []}. Never invent digits that were not said.`;

const norm = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/[.,!?;:()"'+\-]/g, ' ').replace(/\s+/g, ' ').trim();

/** Each quote must occur in the transcript, in order. */
function grounded(transcript, evidence) {
  const t = norm(transcript);
  let pos = 0;
  for (const e of evidence) {
    const h = norm(e.heard);
    if (!h) return false;
    const at = t.indexOf(h, pos);
    if (at < 0) return false;
    pos = at + h.length;
  }
  return true;
}

/** Validate the model's answer. Exported for tests. */
function check(field, out, transcripts) {
  if (!out || out.value === null || out.value === undefined) return null;
  const idx = Number.isInteger(out.transcript) && out.transcript >= 0 && out.transcript < transcripts.length ? out.transcript : 0;
  const evidence = Array.isArray(out.evidence) ? out.evidence.slice(0, 20).filter((e) => e && typeof e.heard === 'string') : [];
  if (!evidence.length || !grounded(transcripts[idx], evidence)) return null;
  const v = String(out.value).trim();
  if (field === 'mobile') {
    const joined = evidence.map((e) => String(e.means || '').replace(/\D/g, '')).join('');
    if (!/^[6-9]\d{9}$/.test(v) || joined !== v) return null;
    return v;
  }
  if (field === 'gender') return ['male', 'female', 'other'].includes(v) ? v : null;
  if (field === 'language') return ['ta', 'hi', 'en'].includes(v) ? v : null;
  if (field === 'age') return /^\d{1,3}$/.test(v) && Number(v) <= 130 ? Number(v) : null;
  return null;
}

async function interpret(field, heard, lang) {
  if (!FIELDS.includes(field)) return { value: null, source: 'none', message: 'Unsupported field' };
  const transcripts = (Array.isArray(heard) ? heard : [heard]).map((h) => llm.cleanText(String(h || ''), 300)).filter(Boolean).slice(0, 5);
  if (!transcripts.length) return { value: null, source: 'none', message: 'Nothing was heard' };
  if (!llm.available()) return { value: null, source: 'none', message: 'AI not configured' };
  const user = `Field: ${field}\nRecogniser language: ${['ta', 'hi', 'en'].includes(lang) ? lang : 'en'}\nTranscripts:\n${transcripts.map((t, i) => `<transcript index="${i}">${t}</transcript>`).join('\n')}`;
  try {
    const out = await llm.completeJson({ system: SYSTEM, user, maxTokens: 400, timeoutMs: 8000 });
    const value = check(field, out, transcripts);
    return value === null ? { value: null, source: 'ai', message: 'AI could not find a clear answer in what was said' } : { value, source: 'ai' };
  } catch (err) {
    return { value: null, source: 'error', message: err.message };
  }
}

module.exports = { interpret, check, grounded, FIELDS };
