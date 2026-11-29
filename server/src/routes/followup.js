/** Hospital staff follow-up dashboard: patients who need attention. */
const express = require('express');
const { z } = require('zod');
const { getDb } = require('../db');
const { requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');
const time = require('../services/time');
const { validate, HttpError } = require('./util');

const router = express.Router();
router.use(requireRole('staff'));

router.get('/', (req, res) => {
  const status = ['open', 'in_progress', 'resolved', 'active'].includes(req.query.status) ? req.query.status : 'active';
  const where = status === 'active' ? "f.status IN ('open','in_progress')" : 'f.status = ?';
  const args = status === 'active' ? [] : [status];
  const db = getDb();
  const flags = db
    .prepare(
      `SELECT f.*, p.name AS patient_name, p.mobile, p.preferred_language, p.age, u.full_name AS handled_by_name
       FROM flags f JOIN patients p ON p.id = f.patient_id LEFT JOIN users u ON u.id = f.handled_by
       WHERE ${where} ORDER BY CASE f.type WHEN 'help_request' THEN 0 WHEN 'medication_problem' THEN 1 WHEN 'unanswered_calls' THEN 2 ELSE 3 END, f.created_at DESC`,
    )
    .all(...args);
  const stats = db.prepare("SELECT type, COUNT(*) c FROM flags WHERE status IN ('open','in_progress') GROUP BY type").all();
  const today = time.localDate();
  const calls = db
    .prepare(
      `SELECT status, response, COUNT(*) c FROM reminders WHERE coalesce(call_started_at, scheduled_at) >= ? AND status IN ('answered','unanswered','missed') GROUP BY status, response`,
    )
    .all(time.iso(time.atLocal(today, '00:00')));
  res.json({ flags, stats, calls });
});

router.put('/:id', (req, res) => {
  const { status, note } = validate(z.object({ status: z.enum(['open', 'in_progress', 'resolved']), note: z.string().trim().max(500).optional() }), req.body);
  if (status === 'resolved' && !note) throw new HttpError(400, 'Add a note describing the follow-up done.');
  const db = getDb();
  const f = db.prepare('SELECT * FROM flags WHERE id = ?').get(req.params.id);
  if (!f) throw new HttpError(404, 'Flag not found');
  db.prepare('UPDATE flags SET status = ?, resolution_note = coalesce(?, resolution_note), handled_by = ?, updated_at = ? WHERE id = ?').run(status, note || null, req.user.id, time.iso(time.now()), f.id);
  audit(req, `followup.${status}`, 'flag', f.id, { patientId: f.patient_id });
  res.json({ flag: db.prepare('SELECT * FROM flags WHERE id = ?').get(f.id) });
});

router.get('/calls/:patientId', (req, res) => {
  const db = getDb();
  const calls = db.prepare('SELECT * FROM reminders WHERE patient_id = ? ORDER BY scheduled_at DESC LIMIT 40').all(req.params.patientId);
  const events = db.prepare(`SELECT e.* FROM call_events e JOIN reminders r ON r.id = e.reminder_id WHERE r.patient_id = ? ORDER BY e.at DESC LIMIT 80`).all(req.params.patientId);
  res.json({ calls, events });
});

module.exports = router;
