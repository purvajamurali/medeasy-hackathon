const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { getDb } = require('../db');
const { sign, cookieOptions, COOKIE, resolveUser } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { validate, HttpError } = require('./util');

const router = express.Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 1000 : 30, standardHeaders: true, legacyHeaders: false });

const LoginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
  portal: z.enum(['hospital', 'patient']).default('hospital'),
  role: z.enum(['staff', 'doctor', 'pharmacist', 'patient']).optional(),
});

function publicUser(u) {
  return { id: u.id, username: u.username, role: u.role, fullName: u.full_name, patientId: u.patient_id || null };
}

router.post('/login', loginLimiter, (req, res) => {
  const { username, password, portal, role } = validate(LoginSchema, req.body);
  const db = getDb();
  let user;
  if (portal === 'patient') {
    // Patients sign in with Patient ID or registered mobile number + PIN.
    const key = username.trim();
    user = db.prepare("SELECT * FROM users WHERE role = 'patient' AND lower(username) = lower(?)").get(key);
    if (!user) {
      const p = db.prepare('SELECT id FROM patients WHERE mobile = ?').all(key.replace(/\D/g, ''));
      if (p.length === 1) user = db.prepare("SELECT * FROM users WHERE role = 'patient' AND patient_id = ?").get(p[0].id);
    }
  } else {
    user = db.prepare("SELECT * FROM users WHERE role != 'patient' AND lower(username) = lower(?)").get(username);
  }
  if (!user || !user.active || !bcrypt.compareSync(password, user.password_hash)) {
    audit(req, 'auth.login_failed', 'user', username, { portal });
    throw new HttpError(401, portal === 'patient' ? 'Patient ID / mobile or PIN is incorrect.' : 'Username or password is incorrect.');
  }
  if (role && user.role !== role) {
    audit(req, 'auth.login_wrong_role', 'user', user.id, { selected: role });
    const names = { staff: 'Front desk', doctor: 'Doctor', pharmacist: 'Pharmacy', patient: 'Patient' };
    throw new HttpError(403, `This is a ${names[user.role]} account. Go back and choose "${names[user.role]}".`);
  }
  res.cookie(COOKIE, sign(user), cookieOptions());
  req.user = user;
  audit(req, 'auth.login', 'user', user.id);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

// Returns { user: null } when signed out (avoids noisy 401s on the sign-in page).
router.get('/me', (req, res) => {
  const user = resolveUser(req);
  res.json({ user: user ? publicUser(user) : null });
});

module.exports = router;
module.exports.publicUser = publicUser;
