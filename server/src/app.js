const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { authenticate, requireRole, pageGuard } = require('./middleware/auth');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          mediaSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
      // Microphone is required for dictation and voice replies.
      permissionsPolicy: undefined,
    }),
  );
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  // ---- API -------------------------------------------------------------------
  const api = express.Router();
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use('/auth', require('./routes/auth'));
  api.use('/', require('./routes/misc'));
  api.use('/patients', authenticate, require('./routes/patients'));
  api.use('/prescriptions', authenticate, require('./routes/prescriptions'));
  api.use('/pharmacy', authenticate, require('./routes/pharmacy'));
  api.use('/me', authenticate, require('./routes/patient-portal'));
  api.use('/followup', authenticate, require('./routes/followup'));
  api.use('/voice', authenticate, require('./routes/voice'));
  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);

  // ---- SPA (built React client) ------------------------------------------------
  // Role-protected page URLs are checked server-side too (direct URL access).
  app.use(pageGuard);
  if (fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  } else {
    app.get('/', (req, res) => res.type('text').send('MedEasy API is running. Build the client (npm run build) to serve the web app.'));
  }

  // ---- errors ----------------------------------------------------------------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    // `expose` marks 5xx errors whose message is safe and useful to show (e.g. "Wispr Flow is not reachable").
    if (status >= 500 && err.expose) console.warn(`[medeasy] ${status} ${err.message}`);
    else if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 && !err.expose ? 'Something went wrong. Please try again.' : err.message, details: err.details });
  });
  void requireRole;
  return app;
}

module.exports = { createApp };
