const express = require('express');
const config = require('../config');
const { getDb } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const languages = require('../services/languages');
const formulary = require('../services/formulary');
const reminders = require('../services/reminders');
const { audit } = require('../services/audit');
const time = require('../services/time');
const { HttpError } = require('./util');

const router = express.Router();

router.get('/health', (req, res) => {
  getDb().prepare('SELECT 1').get();
  res.json({ status: 'ok' });
});

router.get('/meta', (req, res) => {
  res.json({
    hospital: { name: config.hospitalName, address: config.hospitalAddress },
    languages,
    slotTimes: config.slotTimes,
    demoMode: config.demoMode,
    extractionEngine: config.extraction.engine === 'claude' && config.extraction.anthropicApiKey ? 'claude' : 'rules',
    // The AI engine is optional: without a key the app runs fully on its offline rules.
    aiKey: config.extraction.engine === 'claude' && !config.extraction.anthropicApiKey ? 'not_set' : config.extraction.anthropicApiKey ? 'set' : 'not_needed',
    // Speech-to-text engine for all voice input. "wispr" = Wispr Flow Voice API (via this server).
    speechEngine: config.speech.engine,
    speechKey: config.speech.engine !== 'wispr' ? 'not_needed' : config.speech.wisprApiKey ? 'set' : 'not_set',
  });
});

router.get('/formulary', authenticate, requireRole('doctor', 'pharmacist'), (req, res) => {
  res.json({ medicines: formulary.load().map((m) => ({ id: m.id, name: m.name, form: m.form, strengths: m.strengths, aliases: m.aliases, drug_class: m.drug_class })) });
});

/** Small role-aware counters for navigation badges. */
router.get('/counts', authenticate, (req, res) => {
  const db = getDb();
  const one = (sql, ...a) => db.prepare(sql).get(...a).c;
  const role = req.user.role;
  if (role === 'staff') {
    const since = time.iso(time.atLocal(time.localDate(), '00:00'));
    return res.json({
      followup: one("SELECT COUNT(*) c FROM flags WHERE status IN ('open','in_progress')"),
      registeredToday: one("SELECT COUNT(*) c FROM patient_history WHERE action = 'registered' AND changed_at >= ?", since),
      patients: one('SELECT COUNT(*) c FROM patients'),
    });
  }
  if (role === 'doctor') return res.json({ queue: one("SELECT COUNT(*) c FROM prescriptions WHERE status IN ('pending_approval','clarification_requested')") });
  if (role === 'pharmacist') return res.json({ toVerify: one("SELECT COUNT(*) c FROM prescriptions WHERE status = 'approved'") });
  return res.json({});
});

/** Activity log for hospital administration (staff). Contains ids/labels only, no clinical text. */
router.get('/audit', authenticate, requireRole('staff'), (req, res) => {
  const rows = getDb()
    .prepare('SELECT a.*, u.full_name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?')
    .all(Math.min(Number(req.query.limit) || 200, 1000));
  res.json({ log: rows });
});

// Demo: run one scheduler pass immediately (otherwise runs every REMINDER_TICK_SECONDS)
router.post('/demo/tick', authenticate, requireRole('staff'), async (req, res) => {
  if (!config.demoMode) throw new HttpError(404, 'Not available');
  await reminders.tick();
  audit(req, 'demo.tick');
  res.json({ ok: true });
});

module.exports = router;
