const path = require('path');

const bool = (v, d) => (v === undefined ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' ? d : parseInt(v, 10));
// Empty values and the placeholders from .env.example count as "not set".
const secret = (v) => {
  const s = String(v || '').trim();
  return !s || /^your-|replace-with/i.test(s) ? '' : s;
};

const config = {
  env: process.env.NODE_ENV || 'development',
  hospitalName: process.env.HOSPITAL_NAME || 'Government Primary Health Centre, Keelapatti',
  hospitalAddress: process.env.HOSPITAL_ADDRESS || 'Madurai district, Tamil Nadu',
  port: int(process.env.PORT, 3000),
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'medeasy.db'),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-me',
  sessionHours: int(process.env.SESSION_HOURS, 12),
  clientDist: process.env.CLIENT_DIST || path.join(__dirname, '..', '..', 'client', 'dist'),
  timezone: process.env.TZ || 'Asia/Kolkata',

  // Demo mode exposes a few simulation helpers (ring a call now, fast-forward reminders).
  demoMode: bool(process.env.DEMO_MODE, true),
  seedOnStart: bool(process.env.SEED_ON_START, true),

  // Medication slot times (24h, local time)
  slotTimes: {
    morning: process.env.SLOT_MORNING || '08:00',
    afternoon: process.env.SLOT_AFTERNOON || '13:00',
    evening: process.env.SLOT_EVENING || '18:00',
    night: process.env.SLOT_NIGHT || '21:00',
  },

  reminders: {
    tickSeconds: int(process.env.REMINDER_TICK_SECONDS, 20),
    ringTimeoutSeconds: int(process.env.CALL_RING_TIMEOUT_SECONDS, 90),
    retryMinutes: int(process.env.CALL_RETRY_MINUTES, 15),
    maxRetries: int(process.env.CALL_MAX_RETRIES, 1),
    snoozeMinutes: int(process.env.SNOOZE_MINUTES, 30),
    unansweredFlagThreshold: int(process.env.UNANSWERED_FLAG_THRESHOLD, 2),
  },

  extraction: {
    // "rules" (offline, default) or "claude" (uses Anthropic API, validated by the same safety layer)
    engine: process.env.EXTRACTION_ENGINE || 'rules',
    // Placeholder values from .env.example (e.g. 'your-anthropic-api-key-here') count as "not set".
    anthropicApiKey: /^sk-/.test(process.env.ANTHROPIC_API_KEY || '') ? process.env.ANTHROPIC_API_KEY : '',
    anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
  },

  // Speech-to-text. All voice input (doctor dictation, read-back confirmation,
  // patient replies on reminder calls) is transcribed by the Wispr Flow Voice API.
  // The browser records audio and sends it to this server, which calls Wispr with
  // the key — the key never reaches the browser.
  speech: {
    // "wispr" (default). "browser" is a developer fallback (Chrome Web Speech API) for running without a key.
    engine: String(process.env.SPEECH_ENGINE || 'wispr').toLowerCase() === 'browser' ? 'browser' : 'wispr',
    wisprApiKey: secret(process.env.WISPR_API_KEY),
    wisprApiUrl: String(process.env.WISPR_API_URL || 'https://platform-api.wisprflow.ai/api/v1/dash').replace(/\/+$/, ''),
    timeoutMs: int(process.env.WISPR_TIMEOUT_MS, 30000),
  },
};

if (config.env === 'production' && config.jwtSecret === 'dev-only-change-me') {
  // eslint-disable-next-line no-console
  console.warn('[medeasy] WARNING: JWT_SECRET is not set. Set a long random secret in production.');
}

module.exports = config;
