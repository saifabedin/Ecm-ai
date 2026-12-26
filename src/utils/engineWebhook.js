'use strict';

const axios = require('axios');
const logger = require('./logger');

const WEBHOOK_MAP = Object.freeze({
  'db-migration': 'db-migration',
  'brand-knowledge': 'brand-knowledge',
  'market-intelligence': 'market-intelligence',
  'strategy-planning': 'strategy-planning',
  'content-generation': 'content-generation',
  'image-generation': 'image-generation',
  'video-generation': 'video-generation',
  'publishing-spider': 'publishing-spider',
  'ads-management': 'ads-management',
  'campaign-creator': 'campaign-creator',
  'daily-performance': 'daily-performance',
  'campaign-activate': 'campaign-activate',
  'perf-tracking': 'perf-tracking',
  'optimization-spider': 'optimization-spider',
  'orchestrator-brain': 'orchestrator-brain'
});

const ALL_ENGINE_SLUGS = Object.freeze(Object.keys(WEBHOOK_MAP));

function readWebhookMap() {
  const raw = process.env.ENGINE_WEBHOOKS_JSON;
  if (!raw || !raw.trim()) {
    throw new Error('ENGINE_WEBHOOKS_JSON is not configured');
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('ENGINE_WEBHOOKS_JSON must be valid JSON');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ENGINE_WEBHOOKS_JSON must be a JSON object');
  }

  for (const [slug, value] of Object.entries(parsed)) {
    if (!Object.prototype.hasOwnProperty.call(WEBHOOK_MAP, slug)) {
      throw new Error('ENGINE_WEBHOOKS_JSON contains an unknown engine slug');
    }
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error('Each configured engine webhook URL must be a non-empty string');
    }
  }

  return parsed;
}

function validateWebhookUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Engine webhook URL is invalid');
  }

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('Engine webhook URL must be HTTP(S), without credentials or fragments');
  }

  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(process.env.NODE_ENV === 'test' && isLoopback)) {
    throw new Error('Engine webhook URL must use HTTPS outside local tests');
  }

  return url.toString();
}

function resolveWebhookUrl(slug) {
  if (!Object.prototype.hasOwnProperty.call(WEBHOOK_MAP, slug)) {
    throw new Error('Unknown engine slug: "' + String(slug) + '"');
  }

  const configured = readWebhookMap()[slug];
  if (!configured) {
    throw new Error('No webhook URL is configured for engine "' + slug + '"');
  }

  return validateWebhookUrl(configured);
}

function buildHeaders() {
  const secret = process.env.ENGINE_WEBHOOK_SECRET;
  if (typeof secret !== 'string' || secret.trim().length < 32) {
    throw new Error('ENGINE_WEBHOOK_SECRET must contain at least 32 characters');
  }

  return {
    'Content-Type': 'application/json',
    'X-ECM-ENGINE-SECRET': secret
  };
}

async function triggerWorkflow(slug, brand_id, payload = {}, options = {}) {
  const webhookUrl = resolveWebhookUrl(slug);
  const job_id = options.job_id;

  if (typeof job_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(job_id)) {
    throw new Error('A valid pre-created job_id is required for engine dispatch');
  }

  const body = {
    brand_id,
    engine_id: slug,
    job_id,
    payload,
    timestamp: new Date().toISOString()
  };

  try {
    const response = await axios.post(webhookUrl, body, {
      headers: buildHeaders(),
      timeout: 15000,
      maxContentLength: 1024 * 1024,
      maxBodyLength: 1024 * 1024
    });
    logger.info('Engine workflow accepted', { slug, brand_id, job_id });
    return { job_id, accepted: true, provider_response: response.data };
  } catch (err) {
    logger.error('Engine webhook dispatch failed', {
      slug,
      brand_id,
      job_id,
      error: err.message
    });
    throw new Error('Engine "' + slug + '" trigger failed: ' + err.message);
  }
}

async function pingEngine(slug) {
  const startedAt = Date.now();
  if (!Object.prototype.hasOwnProperty.call(WEBHOOK_MAP, slug)) {
    return {
      slug,
      status: 'error',
      latency_ms: 0,
      error: 'Unknown engine slug: "' + String(slug) + '"'
    };
  }

  try {
    resolveWebhookUrl(slug);
    buildHeaders();
    return {
      slug,
      status: 'unverified',
      latency_ms: Date.now() - startedAt,
      error: 'Webhook is configured but has no read-only health endpoint; execution URL was not invoked'
    };
  } catch (error) {
    return {
      slug,
      status: 'unconfigured',
      latency_ms: Date.now() - startedAt,
      error: error.message
    };
  }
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

module.exports = {
  triggerWorkflow,
  pingEngine,
  pingAllEngines,
  resolveWebhookUrl,
  readWebhookMap,
  WEBHOOK_MAP,
  ALL_ENGINE_SLUGS
};
