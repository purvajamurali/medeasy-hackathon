const config = require('./config');
const db = require('./db');
const { seed } = require('./db/seed');
const reminders = require('./services/reminders');
const { createApp } = require('./app');

db.open();
if (config.seedOnStart) {
  const r = seed();
  if (r.seeded) console.log('[medeasy] Demo data seeded (fictional patients, incl. Lakshmi).');
  // Databases seeded by an earlier version: add the demo patients' past consultations once.
  else if (require('./db/demo-history').addDemoHistory(require('./db').getDb()).added) console.log('[medeasy] Added past consultations for the demo patients.');
}

console.log(config.ai.available
  ? `[medeasy] AI on: Claude (${config.extraction.anthropicModel}) for dictation, safety second opinion and patient summaries.`
  : `[medeasy] AI ${config.ai.enabled ? 'needs a key' : 'turned off'}: ${config.ai.enabled ? 'set ANTHROPIC_API_KEY=sk-... in .env and restart' : 'AI_ASSIST=false in .env'}. Rule-based guardrails are still on.`);
reminders.start();
reminders.tick().catch((e) => console.error(e));

if (config.extraction.engine === 'claude' && !config.extraction.anthropicApiKey) {
  console.log('[medeasy] EXTRACTION_ENGINE=claude but ANTHROPIC_API_KEY is not set — using the offline rules engine.');
}

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[medeasy] listening on http://localhost:${config.port} (demo mode: ${config.demoMode ? 'on' : 'off'}, extraction: ${config.extraction.engine})`);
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
