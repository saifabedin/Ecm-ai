'use strict';

const { Router } = require('express');
const { timingSafeEqual } = require('node:crypto');
const { query } = require('../config/db');
const { callbackRateLimiter } = require('../middleware/rateLimiter');

const router = Router();
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_STATUSES = new Set(['running', 'done', 'failed']);
const TERMINAL_STATUSES = new Set(['done', 'failed']);

function secureSecretEquals(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const providedBuffer = Buffer.from(provided, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

router.post('/engine-callback', callbackRateLimiter, async (req, res) => {
  const configuredSecret = process.env.N8N_CALLBACK_SECRET;
  if (typeof configuredSecret !== 'string' || configuredSecret.trim().length < 32) {
    return res.status(503).json({ error: 'CALLBACK_NOT_CONFIGURED' });
  }

  const providedSecret = req.get('x-ecm-callback-secret');
  if (!secureSecretEquals(providedSecret, configuredSecret)) {
    return res.status(401).json({ error: 'UNAUTHORIZED_CALLBACK' });
  }

  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'INVALID_CALLBACK_BODY' });
  }

  const { job_id, brand_id, status, result, error } = body;
  if (typeof job_id !== 'string' || !UUID_V4_RE.test(job_id) ||
      typeof brand_id !== 'string' || !UUID_V4_RE.test(brand_id)) {
    return res.status(400).json({ error: 'INVALID_JOB_OR_BRAND_ID' });
  }
  if (!ALLOWED_STATUSES.has(status)) {
    return res.status(400).json({ error: 'INVALID_JOB_STATUS' });
  }
  if (result !== undefined && (!result || typeof result !== 'object' || Array.isArray(result))) {
    return res.status(400).json({ error: 'RESULT_MUST_BE_A_JSON_OBJECT' });
  }
  if (status === 'failed' && (typeof error !== 'string' || !error.trim() || error.length > 4000)) {
    return res.status(400).json({ error: 'FAILURE_MESSAGE_REQUIRED' });
  }

  try {
    const updated = await query(
      'UPDATE engine_jobs ' +
      "SET status = $3::job_status, " +
      "result = CASE WHEN $3 = 'done' THEN COALESCE($4::jsonb, result) ELSE result END, " +
      "error = CASE WHEN $3 = 'failed' THEN $5 ELSE NULL END, " +
      'updated_at = NOW() ' +
      "WHERE job_id = $1 AND brand_id = $2 AND status IN ('queued', 'running') " +
      'RETURNING job_id, status',
      [
        job_id,
        brand_id,
        status,
        result === undefined ? null : JSON.stringify(result),
        status === 'failed' ? error.trim() : null,
      ]
    );

    if (updated.rows.length) {
      return res.status(200).json({
        accepted: true,
        job_id: updated.rows[0].job_id,
        status: updated.rows[0].status,
      });
    }

    const existing = await query(
      'SELECT status FROM engine_jobs WHERE job_id = $1 AND brand_id = $2',
      [job_id, brand_id]
    );

    if (!existing.rows.length) {
      return res.status(404).json({ error: 'JOB_NOT_FOUND' });
    }

    const currentStatus = existing.rows[0].status;
    if (TERMINAL_STATUSES.has(status) && currentStatus === status) {
      return res.status(200).json({ accepted: true, idempotent: true, job_id, status });
    }

    return res.status(409).json({
      error: 'JOB_ALREADY_TERMINAL',
      job_id,
      status: currentStatus,
    });
  } catch {
    return res.status(500).json({ error: 'CALLBACK_UPDATE_FAILED' });
  }
});

module.exports = router;
module.exports.secureSecretEquals = secureSecretEquals;
