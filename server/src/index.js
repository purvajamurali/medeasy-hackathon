const config = require('./config');
const db = require('./db');
const { seed } = require('./db/seed');
const reminders = require('./services/reminders');
const { createApp } = require('./app');

db.open();
if (config.seedOnStart) {
  const r = seed();
  if (r.seeded) console.log('[medeasy] Demo data seeded (fictional patients, incl. Lakshmi).');
}

reminders.start();
reminders.tick().catch((e) => console.error(e));

if (config.extraction.engine === 'claude' && !config.extraction.anthropicApiKey) {
  console.log('[medeasy] EXTRACTION_ENGINE=claude but ANTHROPIC_API_KEY is not set — using the offline rules engine.');
}

if (config.speech.engine === 'wispr' && !config.speech.wisprApiKey) {
  console.log('[medeasy] WISPR_API_KEY is not set — voice input is off until it is (typing and keypad still work).');
}

const app = createApp();
const server = app.listen(config.port, () => {
  const speech = config.speech.engine === 'wispr' ? `Wispr Flow${config.speech.wisprApiKey ? '' : ' (key not set)'}` : 'browser (dev fallback)';
  console.log(`[medeasy] listening on http://localhost:${config.port} (demo mode: ${config.demoMode ? 'on' : 'off'}, extraction: ${config.extraction.engine}, speech: ${speech})`);
});

function shutdown() {
  reminders.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
