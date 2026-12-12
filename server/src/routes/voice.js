/**
 * Speech-to-text via Wispr Flow.
 * POST /api/voice/transcribe  body: audio/wav (16 kHz mono 16-bit), query: lang, purpose
 * GET  /api/voice/warmup      warms the Wispr connection when a mic opens
 *
 * Only roles that speak to the app (doctors dictating, patients answering reminder calls)
 * may use it. Audio is forwarded to Wispr Flow and not stored by MedEasy.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const config = require('../config');
const { requireRole } = require('../middleware/auth');
const wispr = require('../services/speech/wispr');
const { validate, HttpError } = require('./util');

const router = express.Router();
router.use(requireRole('doctor', 'patient'));

// Wispr allows 25 MB / 6 minutes per request; 6 minutes of 16 kHz 16-bit mono is ~11.5 MB.
const MAX_AUDIO = '12mb';

const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 40,
  keyGenerator: (req) => `user:${req.user.id}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many voice requests. Please wait a moment.' },
});

const Query = z.object({
  lang: z.enum(['en-IN', 'hi-IN', 'ta-IN', 'en', 'hi', 'ta']).default('en-IN'),
  purpose: z.enum(['dictation', 'confirm', 'patient_name', 'reply']).default('dictation'),
});

router.post(
  '/transcribe',
  limiter,
  express.raw({ type: ['audio/wav', 'audio/x-wav', 'audio/wave', 'application/octet-stream'], limit: MAX_AUDIO }),
  async (req, res) => {
    if (config.speech.engine !== 'wispr') throw new HttpError(404, 'Server speech-to-text is turned off (SPEECH_ENGINE=browser).');
    const { lang, purpose } = validate(Query, req.query);
    if (req.user.role === 'patient' && purpose !== 'reply') throw new HttpError(403, 'You do not have permission to access this.');
    const problem = wispr.checkWav(req.body);
    if (problem) throw new HttpError(400, problem);
    const out = await wispr.transcribe(req.body, { lang, purpose });
    res.json({ engine: 'wispr', ...out });
  },
);

router.get('/warmup', async (req, res) => {
  res.json({ ok: config.speech.engine === 'wispr' ? await wispr.warmup() : false });
});

module.exports = router;
