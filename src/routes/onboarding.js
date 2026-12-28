'use strict';

const { Router } = require('express');
const { authenticateJWT, requireAdmin } = require('../middleware/auth');
const { requireBrandId, verifyBrandOwnership } = require('../middleware/brandId');
const { query } = require('../config/db');
const { success, createError } = require('../utils/response');

const router = Router();
const ALLOWED_NICHES = new Set(['dental', 'real_estate', 'agency', 'general']);

router.use(authenticateJWT, requireBrandId, verifyBrandOwnership);

router.get('/status', async (req, res, next) => {
  try {
    const result = await query(
      'SELECT whatsapp_number, cal_link, niche, onboarding_complete FROM brands WHERE brand_id = $1',
      [req.brand_id]
    );
    if (!result.rows.length) return next(createError('BRAND_NOT_FOUND', 'Business workspace was not found', 404));
    return success(res, result.rows[0]);
  } catch {
    return next(createError('ONBOARDING_STATUS_FAILED', 'Connection settings could not be loaded', 500));
  }
});

router.post('/niche', requireAdmin, async (req, res, next) => {
  const { niche, business_name } = req.body || {};
  if (!ALLOWED_NICHES.has(niche) || typeof business_name !== 'string' ||
      !business_name.trim() || business_name.trim().length > 255) {
    return next(createError('VALIDATION_ERROR', 'A supported niche and business name are required', 400));
  }
  try {
    const result = await query(
      'UPDATE brands SET name = $1, business_name = $1, niche = $2 WHERE brand_id = $3 RETURNING brand_id, business_name, niche, onboarding_complete',
      [business_name.trim(), niche, req.brand_id]
    );
    if (!result.rows.length) return next(createError('BRAND_NOT_FOUND', 'Business workspace was not found', 404));
    return success(res, { brand_id: req.brand_id, onboarding: result.rows[0] });
  } catch {
    return next(createError('ONBOARDING_SAVE_FAILED', 'Business details could not be saved', 500));
  }
});

router.post('/connections', requireAdmin, async (req, res, next) => {
  const body = req.body || {};
  const whatsapp = typeof body.whatsapp_number === 'string' ? body.whatsapp_number.trim() : '';
  const calLink = typeof body.cal_link === 'string' ? body.cal_link.trim() : '';
  if (whatsapp.length > 50 || calLink.length > 2048) {
    return next(createError('VALIDATION_ERROR', 'Connection details exceed the allowed length', 400));
  }
  if (calLink && !/^https:\/\//i.test(calLink)) {
    return next(createError('VALIDATION_ERROR', 'Booking link must use HTTPS', 400));
  }
  try {
    const result = await query(
      'UPDATE brands SET whatsapp_number = $1, cal_link = $2 WHERE brand_id = $3 RETURNING brand_id',
      [whatsapp || null, calLink || null, req.brand_id]
    );
    if (!result.rows.length) return next(createError('BRAND_NOT_FOUND', 'Business workspace was not found', 404));
    return success(res, { brand_id: req.brand_id, saved: true });
  } catch {
    return next(createError('ONBOARDING_SAVE_FAILED', 'Connection details could not be saved', 500));
  }
});

router.post('/complete', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      'UPDATE brands SET onboarding_complete = TRUE WHERE brand_id = $1 RETURNING brand_id',
      [req.brand_id]
    );
    if (!result.rows.length) return next(createError('BRAND_NOT_FOUND', 'Business workspace was not found', 404));
    return success(res, { brand_id: req.brand_id, onboarding_complete: true });
  } catch {
    return next(createError('ONBOARDING_SAVE_FAILED', 'Onboarding could not be completed', 500));
  }
});

module.exports = router;
