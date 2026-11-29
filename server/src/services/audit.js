const { getDb } = require('../db');
const time = require('./time');

/** Append-only activity log. Never store clinical free text here — ids and short labels only. */
function audit(req, action, entityType, entityId, detail) {
  const user = req && req.user;
  getDb()
    .prepare('INSERT INTO audit_logs (user_id, role, action, entity_type, entity_id, detail, ip, at) VALUES (?,?,?,?,?,?,?,?)')
    .run(
      user ? user.id : null,
      user ? user.role : 'system',
      action,
      entityType || null,
      entityId === undefined || entityId === null ? null : String(entityId),
      detail ? (typeof detail === 'string' ? detail : JSON.stringify(detail)) : null,
      req && req.ip ? req.ip : null,
      time.iso(time.now()),
    );
}

const systemAudit = (action, entityType, entityId, detail) => audit(null, action, entityType, entityId, detail);

module.exports = { audit, systemAudit };
