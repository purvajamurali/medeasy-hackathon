/**
 * Wispr Flow Voice API client (speech-to-text).
 * Docs: https://api-docs.wisprflow.ai  (REST with API key auth: POST {base}/api)
 *
 * The browser records audio and posts a 16 kHz mono 16-bit WAV to /api/voice/transcribe;
 * this module forwards it to Wispr Flow with the server-side API key and returns the text.
 * Every transcript then goes through the same "never guess" parser + validation as before,
 * and the doctor reviews every field before approval.
 */
const config = require('../../config');
const formulary = require('../formulary');
const { HttpError } = require('../../routes/util');

/** An error whose message is shown to the user (safe: it never contains the key or audio). */
const upstream = (status, message) => Object.assign(new HttpError(status, message), { expose: true });

// Language hints. A single code forces that language; Indian doctors and patients
// mix English into Hindi and Tamil, so those sessions allow English too.
const LANGUAGES = { en: ['en'], hi: ['hi', 'en'], ta: ['ta', 'en'] };

function languagesFor(tag) {
  const base = String(tag || 'en').split('-')[0].toLowerCase();
  return LANGUAGES[base] || ['en'];
}

// Clinical shorthand doctors dictate, so Flow keeps it as written.
const CLINICAL_TERMS = ['mg', 'mcg', 'ml', 'IU', 'OD', 'BD', 'TDS', 'QID', 'HS', 'SOS', 'stat', 'tablet', 'capsule', 'syrup', 'inhaler', 'sachet'];

// "dolo" -> "Dolo", "pcm" -> "PCM", "met xl" -> "Met XL"
const displayCase = (alias) =>
  alias.length <= 3
    ? alias.toUpperCase()
    : alias.split(' ').map((w) => (/[aeiou]/i.test(w) ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase())).join(' ');

let dictionaryCache = null;
/**
 * Custom vocabulary for prescription dictation: generic names from the hospital
 * formulary plus brand names doctors say instead (Dolo, Telma, Glycomet…).
 * Aliases that are just misspellings of the generic (kept in the formulary for
 * matching) are left out so Flow is never nudged towards a misspelling.
 */
function dictationDictionary() {
  if (dictionaryCache) return dictionaryCache;
  const words = new Set(CLINICAL_TERMS);
  for (const m of formulary.load()) {
    words.add(m.name);
    for (const a of m.aliases || []) {
      if (formulary.similarity(a, m.name) < 0.6 && /^[a-z][a-z ]+$/i.test(a)) words.add(displayCase(a));
    }
  }
  dictionaryCache = [...words].slice(0, 300);
  return dictionaryCache;
}

/** What Flow should know about each kind of utterance. No patient data is added here. */
function contextFor(purpose) {
  const context = { app: { name: 'MedEasy', type: 'other' } };
  if (purpose === 'dictation') context.dictionary_context = dictationDictionary();
  else if (purpose === 'confirm') context.dictionary_context = ['Confirm', 'Edit'];
  return context;
}

function apiKey() {
  if (!config.speech.wisprApiKey) {
    throw upstream(503, 'Wispr Flow is not configured on the server. Set WISPR_API_KEY and restart.');
  }
  return config.speech.wisprApiKey;
}

async function callWispr(path, { method = 'GET', body, timeoutMs = config.speech.timeoutMs } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${config.speech.wisprApiUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${apiKey()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw upstream(502, err.name === 'AbortError' ? 'Wispr Flow took too long to respond. Please try again.' : `Could not reach Wispr Flow (${err.cause?.code || err.message}).`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Transcribe a 16 kHz mono WAV.
 * @param {Buffer} wav
 * @param {{lang?: string, purpose?: 'dictation'|'confirm'|'patient_name'|'reply'}} opts
 */
async function transcribe(wav, { lang = 'en-IN', purpose = 'dictation' } = {}) {
  const started = Date.now();
  const res = await callWispr('/api', {
    method: 'POST',
    body: { audio: wav.toString('base64'), language: languagesFor(lang), context: contextFor(purpose) },
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    // Never pass Wispr's 401 through: the web client treats a 401 as "signed out".
    let detail = data && data.detail !== undefined ? data.detail : null;
    if (detail && typeof detail !== 'string') detail = JSON.stringify(detail);
    const message =
      res.status === 401 || res.status === 403
        ? `Wispr Flow rejected the API key (${res.status}). Check WISPR_API_KEY.`
        : res.status === 413
          ? 'Recording is too long for Wispr Flow (max 6 minutes). Dictate in shorter parts.'
          : `Wispr Flow error ${res.status}${detail ? `: ${String(detail).slice(0, 300)}` : ''}`;
    throw upstream(502, message);
  }
  return {
    text: String((data && data.text) || '').trim(),
    detectedLanguage: (data && data.detected_language) || null,
    wisprMs: data && Number.isFinite(data.total_time) ? data.total_time : null,
    roundTripMs: Date.now() - started,
  };
}

let lastWarmup = 0;
/** Keep the Wispr connection warm while someone is about to speak (cuts first-request latency). */
async function warmup() {
  if (!config.speech.wisprApiKey || Date.now() - lastWarmup < 50000) return false;
  lastWarmup = Date.now();
  try {
    const res = await callWispr('/warmup_dash', { timeoutMs: 5000 });
    return res.ok;
  } catch {
    return false;
  }
}

/** Minimal check that a buffer is the WAV format Wispr expects (PCM, mono, 16 kHz, 16-bit). */
function checkWav(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) return 'No audio received.';
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return 'Audio must be a WAV file.';
  const format = buf.readUInt16LE(20);
  const channels = buf.readUInt16LE(22);
  const rate = buf.readUInt32LE(24);
  const bits = buf.readUInt16LE(34);
  if (format !== 1 || channels !== 1 || rate !== 16000 || bits !== 16) {
    return `Audio must be 16 kHz mono 16-bit PCM WAV (got ${rate} Hz, ${channels} channel(s), ${bits}-bit).`;
  }
  return null;
}

module.exports = { transcribe, warmup, checkWav, languagesFor, contextFor, dictationDictionary };
