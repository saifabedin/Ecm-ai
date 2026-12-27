'use strict';

const { Router } = require('express');
const { query } = require('../config/db');
const { authenticateJWT } = require('../middleware/auth');
const { requireBrandId, verifyBrandOwnership } = require('../middleware/brandId');
const { success, createError } = require('../utils/response');

const router = Router();

router.get('/jobs', authenticateJWT, requireBrandId, verifyBrandOwnership, async (req, res, next) => {
  const rawLimit = req.query.limit === undefined ? '20' : String(req.query.limit);
  if (!/^[0-9]{1,2}$/.test(rawLimit)) {
    return next(createError('VALIDATION_ERROR', 'limit must be an integer between 1 and 50', 400));
  }
  const limit = Number(rawLimit);
  if (limit < 1 || limit > 50) {
    return next(createError('VALIDATION_ERROR', 'limit must be an integer between 1 and 50', 400));
  }

  try {
    const result = await query(
      'SELECT job_id, engine_slug, status, created_at, updated_at ' +
      'FROM engine_jobs WHERE brand_id = $1 ' +
      'ORDER BY created_at DESC, job_id DESC LIMIT $2',
      [req.brand_id, limit]
    );
    return success(res, {
      jobs: result.rows,
      limit,
    });
  } catch {
    return next(createError('ENGINE_JOBS_FETCH_FAILED', 'Recent engine activity could not be loaded', 500));
  }
});

module.exports = router;
