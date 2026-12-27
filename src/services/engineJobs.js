'use strict';

const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/db');
const { triggerWorkflow, resolveWebhookUrl, WEBHOOK_MAP } = require('../utils/engineWebhook');
const logger = require('../utils/logger');

const CAMPAIGN_WRITE_ENGINES = new Set([
  'ads-management',
  'campaign-creator',
  'campaign-activate',
  'optimization-spider',
]);

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createEngineJobDispatcher({
  queryFn = query,
  triggerFn = triggerWorkflow,
  createJobId = uuidv4,
  loggerInstance = logger,
  getCallbackSecret = () => process.env.ENGINE_CALLBACK_SECRET,
  resolveWebhookUrlFn = resolveWebhookUrl,
  isCampaignWritesEnabled = () => process.env.META_CAMPAIGN_WRITES_ENABLED === 'true',
} = {}) {
  return async function dispatchEngineJob({ slug, brand_id, payload = {}, initiated_by = null, actorRole = null } = {}) {
    if (typeof brand_id !== 'string' || !UUID_V4_RE.test(brand_id)) {
      throw new TypeError('A valid UUID v4 brand_id is required to dispatch an engine job');
    }
    if (typeof slug !== 'string' || !Object.prototype.hasOwnProperty.call(WEBHOOK_MAP, slug)) {
      throw new TypeError('A registered engine slug is required to dispatch an engine job');
    }
    if (CAMPAIGN_WRITE_ENGINES.has(slug)) {
      if (!isCampaignWritesEnabled()) {
        const error = new Error('Campaign write operations are disabled until Meta grants the required permissions and the platform is explicitly enabled.');
        error.status = 403;
        error.error_code = 'CAMPAIGN_WRITES_DISABLED';
        throw error;
      }
      if (!['admin', 'super_admin'].includes(actorRole)) {
        const error = new Error('Only a workspace administrator can trigger campaign write operations.');
        error.status = 403;
        error.error_code = 'CAMPAIGN_WRITES_ADMIN_REQUIRED';
        throw error;
      }
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new TypeError('Engine job payload must be a JSON object');
    }

    // Require a valid provider-neutral webhook target and callback secret before creating a job.
    resolveWebhookUrlFn(slug);
    const callbackSecret = getCallbackSecret();
    if (typeof callbackSecret !== 'string' || callbackSecret.trim().length < 32) {
      throw new Error('ENGINE_CALLBACK_SECRET must contain at least 32 characters before dispatch');
    }

    const job_id = createJobId();
    if (typeof job_id !== 'string' || !UUID_V4_RE.test(job_id)) {
      throw new TypeError('Job ID generator must return a UUID v4');
    }

    const storedPayload = initiated_by
      ? { ...payload, initiated_by }
      : payload;

    // Persist first: the webhook must never start an untrackable job.
    await queryFn(
      'INSERT INTO engine_jobs ' +
      '(job_id, brand_id, engine_slug, status, payload, created_at, updated_at) ' +
      "VALUES ($1, $2, $3, 'queued', $4::jsonb, NOW(), NOW())",
      [job_id, brand_id, slug, JSON.stringify(storedPayload)]
    );

    try {
      await triggerFn(slug, brand_id, storedPayload, { job_id });
      return { job_id, status: 'queued' };
    } catch (error) {
      try {
        await queryFn(
          "UPDATE engine_jobs SET status = 'failed', error = $3, updated_at = NOW() " +
          "WHERE job_id = $1 AND brand_id = $2 AND status = 'queued'",
          [job_id, brand_id, String(error.message || 'Engine dispatch failed').slice(0, 4000)]
        );
      } catch (updateError) {
        loggerInstance.error('Failed to mark undispatched engine job as failed', {
          job_id,
          brand_id,
          error: updateError.message,
        });
      }
      throw error;
    }
  };
}

const dispatchEngineJob = createEngineJobDispatcher();

module.exports = { dispatchEngineJob, createEngineJobDispatcher, UUID_V4_RE };
