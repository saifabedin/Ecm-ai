const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
const logger = require('./logger');

// ─── Webhook Route Map ────────────────────────────────────────────────────────
// Maps each engine slug to its exact n8n webhook path.
// Base URL comes from N8N_BASE_URL env var.
const WEBHOOK_MAP = {
  'db-migration':        '/webhook/engine-db',
  'brand-knowledge':     '/webhook/engine-1',
  'market-intelligence': '/webhook/engine-2',
  'strategy-planning':   '/webhook/engine-3',
  'content-generation':  '/webhook/engine-4',
  'image-generation':    '/webhook/engine-5',
  'video-generation':    '/webhook/engine-6',
  'publishing-spider':   '/webhook/engine-7',
  'ads-management':      '/webhook/engine-8',
  'campaign-creator':    '/webhook/engine-8a',
  'daily-performance':   '/webhook/engine-8b',
  'campaign-activate':   '/webhook/engine-8c',
  'perf-tracking':       '/webhook/engine-9',
  'optimization-spider': '/webhook/engine-10',
  'orchestrator-brain':  '/webhook/engine-11'
};

// All known engine slugs in definition order
const ALL_ENGINE_SLUGS = Object.keys(WEBHOOK_MAP);

/**
 * Resolve the full webhook URL for a given engine slug.
 * Throws if the slug is unknown or the base URL is not configured.
 */
function resolveWebhookUrl(slug) {
  const baseUrl = process.env.N8N_BASE_URL || process.env.N8N_WEBHOOK_BASE_URL;
  if (!baseUrl) throw new Error('N8N_BASE_URL is not configured');

  const path = WEBHOOK_MAP[slug];
  if (!path) throw new Error(`Unknown engine slug: "${slug}". Not in WEBHOOK_MAP.`);

  let base;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error('N8N_BASE_URL is invalid');
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('N8N_BASE_URL must be an HTTP(S) URL without embedded credentials');
  }

  // The mapped webhook paths are absolute. URL resolution avoids duplicate
  // "/webhook" segments when the configured base already includes a path.
  return new URL(path, base).toString();
}

/**
 * Build standard n8n headers including optional API key auth.
 */
function buildHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.N8N_API_KEY) {
    headers['X-N8N-API-KEY'] = process.env.N8N_API_KEY;
  }
  return headers;
}

/**
 * Trigger an n8n workflow by engine slug.
 *
 * Always sends: brand_id, engine_id, job_id, payload, timestamp.
 * n8n responses are async — caller receives job_id for status polling.
 *
 * @param {string} slug      - engine slug from WEBHOOK_MAP
 * @param {string} brand_id  - UUID v4 of the brand
 * @param {object} payload   - engine-specific input data
 * @returns {{ job_id, webhook_url, n8n_response }}
 */
async function triggerWorkflow(slug, brand_id, payload = {}, options = {}) {
  const webhookUrl = resolveWebhookUrl(slug);
  const job_id = options.job_id || uuidv4();

  const body = {
    brand_id,
    engine_id:  slug,
    job_id,
    payload,
    timestamp:  new Date().toISOString()
  };

  try {
    const response = await axios.post(webhookUrl, body, {
      headers: buildHeaders(),
      timeout: 15000
    });
    logger.info('n8n workflow triggered', { slug, brand_id, job_id, url: webhookUrl });
    return { job_id, webhook_url: webhookUrl, n8n_response: response.data };
  } catch (err) {
    logger.error('n8n webhook failed', { slug, brand_id, job_id, error: err.message });
    throw new Error(`Engine "${slug}" trigger failed: ${err.message}`);
  }
}

/**
 * Report whether an engine can be safely verified without invoking its workflow.
 * No execution webhook is called; a dedicated read-only health endpoint is required.
 *
 * @returns {{ slug, status: 'ok'|'error', latency_ms, error? }}
 */
async function pingEngine(slug) {
  const startedAt = Date.now();

  if (!Object.prototype.hasOwnProperty.call(WEBHOOK_MAP, slug)) {
    return {
      slug,
      status: 'error',
      latency_ms: 0,
      error: `Unknown engine slug: "${String(slug)}"`
    };
  }

  const baseUrl = process.env.N8N_BASE_URL || process.env.N8N_WEBHOOK_BASE_URL;
  if (!baseUrl) {
    return {
      slug,
      status: 'unconfigured',
      latency_ms: 0,
      error: 'N8N_BASE_URL is not configured'
    };
  }

  // Never POST a health-check payload to an execution webhook. A webhook POST
  // can run real workflows, create records, publish content, or trigger ads.
  // Until a dedicated read-only health endpoint exists, report readiness as
  // unverified rather than causing side effects or claiming the engine is up.
  return {
    slug,
    status: 'unverified',
    latency_ms: Date.now() - startedAt,
    error: 'No dedicated read-only engine health endpoint is configured; workflow webhook was not invoked'
  };
}

async function pingAllEngines() {
  const results = await Promise.all(ALL_ENGINE_SLUGS.map(pingEngine));
  const ok = results.filter(result => result.status === 'ok').length;
  const error = results.filter(result => result.status === 'error').length;
  const unconfigured = results.filter(result => result.status === 'unconfigured').length;
  const unverified = results.filter(result => result.status === 'unverified').length;
  return {
    engines: results,
    summary: { total: results.length, ok, error, unconfigured, unverified }
  };
}

module.exports = { triggerWorkflow, pingEngine, pingAllEngines, resolveWebhookUrl, WEBHOOK_MAP, ALL_ENGINE_SLUGS };
