const path = require('path');

// Read .env before anything looks at process.env (tests set NODE_ENV=test and skip it).
const envFiles = process.env.NODE_ENV === 'test' ? [] : require('./env').loadEnv();

const bool = (v, d) => (v === undefined ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' ? d : parseInt(v, 10));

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
    // "auto" (default: Claude when ANTHROPIC_API_KEY is set, else offline rules), "claude" or "rules".
    // Claude's output is always re-checked by the same rules and safety layer.
    engine: process.env.EXTRACTION_ENGINE || 'auto',
    // Placeholder values from .env.example (e.g. 'your-anthropic-api-key-here') count as "not set".
    anthropicApiKey: /^sk-/.test((process.env.ANTHROPIC_API_KEY || '').trim()) ? process.env.ANTHROPIC_API_KEY.trim() : '',
    anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
  },

  // LLM features beyond extraction: AI safety second opinion on prescriptions and
  // patient-history summaries for doctors. On whenever a real API key is present
  // (set AI_ASSIST=false to turn them off). Without a key the rule-based guardrails
  // and summaries still work; the AI layer can only ever add warnings.
  ai: {
    enabled: bool(process.env.AI_ASSIST, true),
    timeoutMs: int(process.env.AI_TIMEOUT_MS, 20000),
  },
};
config.envFiles = envFiles;
config.ai.available = config.ai.enabled && !!config.extraction.anthropicApiKey;
config.extraction.useClaude = ['auto', 'claude'].includes(config.extraction.engine) && !!config.extraction.anthropicApiKey;

if (config.env === 'production' && config.jwtSecret === 'dev-only-change-me') {
  // eslint-disable-next-line no-console
  console.warn('[medeasy] WARNING: JWT_SECRET is not set. Set a long random secret in production.');
}

module.exports = config;
