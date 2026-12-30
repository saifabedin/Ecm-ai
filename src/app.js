const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { createCorsOptions } = require('./middleware/corsPolicy');
const { globalRateLimiter } = require('./middleware/rateLimiter');
const { errorHandler } = require('./middleware/errorHandler');
const router = require('./routes/index');
const logger = require('./utils/logger');

const app = express();

// Render terminates the public connection at one trusted reverse proxy.
// Trust exactly one proxy hop; do not use "true", which would trust arbitrary
// forwarded chains and allow client-IP spoofing in rate-limit decisions.
app.set('trust proxy', 1);

// ─── Security & Parsing ───────────────────────────────────────────────────────
app.use(helmet());
app.use(cors(createCorsOptions()));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// ─── Rate Limiting (all routes) ───────────────────────────────────────────────
app.use(globalRateLimiter);

// ─── Request Logger ───────────────────────────────────────────────────────────
app.use((req, _res, next) => {
  logger.info(`${req.method} ${req.path}`, {
    ip: req.ip,
    brand_id: req.headers['x-brand-id'] || req.body?.brand_id || 'none'
  });
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/api', router);

// ─── Health Check (Level 0 — no auth) ────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'ecm-api', timestamp: new Date().toISOString() });
});

// ─── 404 ─────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    brand_id: req.body?.brand_id || null,
    error_code: 'NOT_FOUND',
    message: `Route ${req.method} ${req.path} not found`,
    timestamp: new Date().toISOString()
  });
});

// ─── Error Handler ───────────────────────────────────────────────────────────
app.use(errorHandler);

module.exports = app;
