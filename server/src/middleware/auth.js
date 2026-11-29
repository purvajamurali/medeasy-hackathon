const jwt = require('jsonwebtoken');
const config = require('../config');
const { getDb } = require('../db');
const { audit } = require('../services/audit');

const COOKIE = 'medeasy_session';

function sign(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: `${config.sessionHours}h` });
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: config.sessionHours * 3600 * 1000,
    path: '/',
  };
}

/** Resolve the user from the session cookie (or Bearer token). Never trusts the role inside the token alone. */
function resolveUser(req) {
  const header = req.headers.authorization || '';
  const token = (req.cookies && req.cookies[COOKIE]) || (header.startsWith('Bearer ') ? header.slice(7) : null);
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = getDb().prepare('SELECT id, username, role, full_name, patient_id, active FROM users WHERE id = ?').get(payload.sub);
    if (!user || !user.active || user.role !== payload.role) return null;
    return user;
  } catch {
    return null;
  }
}

function authenticate(req, res, next) {
  const user = resolveUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in.' });
  req.user = user;
  next();
}

/** Role-based access control. Logs denied attempts. */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
    if (!roles.includes(req.user.role)) {
      audit(req, 'access.denied', 'route', req.originalUrl, { method: req.method });
      return res.status(403).json({ error: 'You do not have permission to access this.' });
    }
    next();
  };
}

/** Server-side guard for SPA page URLs, so typing /doctor as staff is refused before any page loads. */
const PAGE_ROLES = { '/staff': 'staff', '/doctor': 'doctor', '/pharmacist': 'pharmacist', '/patient': 'patient' };
function pageGuard(req, res, next) {
  const prefix = Object.keys(PAGE_ROLES).find((p) => req.path === p || req.path.startsWith(`${p}/`));
  if (!prefix) return next();
  const user = resolveUser(req);
  if (!user) return res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (user.role !== PAGE_ROLES[prefix]) {
    req.user = user;
    audit(req, 'access.denied', 'page', req.originalUrl);
    return res.redirect(302, '/forbidden');
  }
  next();
}

module.exports = { COOKIE, sign, cookieOptions, authenticate, requireRole, resolveUser, pageGuard };
