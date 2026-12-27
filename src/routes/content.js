'use strict';

const { Router } = require('express');
const { query } = require('../config/db');
const { authenticateJWT } = require('../middleware/auth');
const { requireBrandId, verifyBrandOwnership } = require('../middleware/brandId');
const { success, createError } = require('../utils/response');

const router = Router();
const PLATFORMS = new Set(['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'x']);
const STATUSES = new Set(['draft', 'archived']);
const MAX_CONTENT_BYTES = 64 * 1024;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateDraftId(id, next) {
  if (!UUID_V4_RE.test(id || '')) {
    next(createError('VALIDATION_ERROR', 'Draft ID must be a valid UUID v4', 400));
    return false;
  }
  return true;
}

router.use(authenticateJWT, requireBrandId, verifyBrandOwnership);

function validateDraft(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Draft must be a JSON object';
  if (!PLATFORMS.has(body.platform)) return 'A supported platform is required';
  if (typeof body.title !== 'string' || body.title.length > 200) return 'Title must be 200 characters or fewer';
  if (typeof body.caption !== 'string' || body.caption.length > 10000) return 'Caption must be 10,000 characters or fewer';
  if (!body.content || typeof body.content !== 'object' || Array.isArray(body.content)) return 'Content must be a JSON object';
  if (Buffer.byteLength(JSON.stringify(body.content), 'utf8') > MAX_CONTENT_BYTES) return 'Content must be 64 KB or smaller';
  if (body.status !== undefined && !STATUSES.has(body.status)) return 'Status must be draft or archived';
  return null;
}

router.get('/drafts', async (req, res, next) => {
  const rawLimit = req.query.limit === undefined ? '50' : String(req.query.limit);
  if (!/^[0-9]{1,3}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) {
    return next(createError('VALIDATION_ERROR', 'limit must be an integer between 1 and 100', 400));
  }
  try {
    const result = await query(
      'SELECT id, platform, title, caption, content, status, created_at, updated_at ' +
      'FROM public.content_drafts WHERE brand_id = $1 ' +
      'ORDER BY updated_at DESC, id DESC LIMIT $2',
      [req.brand_id, Number(rawLimit)]
    );
    return success(res, { drafts: result.rows, limit: Number(rawLimit) });
  } catch {
    return next(createError('CONTENT_DRAFTS_FETCH_FAILED', 'Content drafts could not be loaded', 500));
  }
});

router.post('/drafts', async (req, res, next) => {
  const body = req.body?.draft;
  const validationError = validateDraft(body);
  if (validationError) return next(createError('VALIDATION_ERROR', validationError, 400));
  try {
    const result = await query(
      'INSERT INTO public.content_drafts ' +
      '(brand_id, created_by_user_id, platform, title, caption, content, status) ' +
      'VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7) ' +
      'RETURNING id, platform, title, caption, content, status, created_at, updated_at',
      [req.brand_id, req.user.brand_id === req.brand_id ? req.user.user_id : null, body.platform, body.title.trim(), body.caption, JSON.stringify(body.content), body.status || 'draft']
    );
    return success(res, { draft: result.rows[0] }, 201);
  } catch {
    return next(createError('CONTENT_DRAFT_SAVE_FAILED', 'Content draft could not be saved', 500));
  }
});

router.get('/drafts/:id', async (req, res, next) => {
  if (!validateDraftId(req.params.id, next)) return;
  try {
    const result = await query(
      'SELECT id, platform, title, caption, content, status, created_at, updated_at ' +
      'FROM public.content_drafts WHERE id = $1 AND brand_id = $2',
      [req.params.id, req.brand_id]
    );
    if (!result.rows.length) return next(createError('DRAFT_NOT_FOUND', 'Draft was not found in this workspace', 404));
    return success(res, { draft: result.rows[0] });
  } catch {
    return next(createError('CONTENT_DRAFT_FETCH_FAILED', 'Content draft could not be loaded', 500));
  }
});

router.put('/drafts/:id', async (req, res, next) => {
  if (!validateDraftId(req.params.id, next)) return;
  const body = req.body?.draft;
  const validationError = validateDraft(body);
  if (validationError) return next(createError('VALIDATION_ERROR', validationError, 400));
  try {
    const result = await query(
      'UPDATE public.content_drafts SET platform = $1, title = $2, caption = $3, content = $4::jsonb, status = $5 ' +
      'WHERE id = $6 AND brand_id = $7 ' +
      'RETURNING id, platform, title, caption, content, status, created_at, updated_at',
      [body.platform, body.title.trim(), body.caption, JSON.stringify(body.content), body.status || 'draft', req.params.id, req.brand_id]
    );
    if (!result.rows.length) return next(createError('DRAFT_NOT_FOUND', 'Draft was not found in this workspace', 404));
    return success(res, { draft: result.rows[0] });
  } catch {
    return next(createError('CONTENT_DRAFT_UPDATE_FAILED', 'Content draft could not be updated', 500));
  }
});

router.delete('/drafts/:id', async (req, res, next) => {
  if (!validateDraftId(req.params.id, next)) return;
  try {
    const result = await query(
      'DELETE FROM public.content_drafts WHERE id = $1 AND brand_id = $2 RETURNING id',
      [req.params.id, req.brand_id]
    );
    if (!result.rows.length) return next(createError('DRAFT_NOT_FOUND', 'Draft was not found in this workspace', 404));
    return success(res, { deleted: true, id: result.rows[0].id });
  } catch {
    return next(createError('CONTENT_DRAFT_DELETE_FAILED', 'Content draft could not be deleted', 500));
  }
});

module.exports = router;
