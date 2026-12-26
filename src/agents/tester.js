/**
 * Tester Agent
 *
 * Validates recorded engine responses and job ownership. Engine readiness checks
 * are deliberately unverified until a read-only health endpoint is configured;
 * execution webhooks are never called by the tester.
 *
 * Also provides a DB-level job status validator.
 */

const { pingEngine, pingAllEngines, ALL_ENGINE_SLUGS } = require('../utils/engineWebhook');
const { query } = require('../config/db');
const logger = require('../utils/logger');

const REQUIRED_RESPONSE_FIELDS = ['brand_id', 'engine_id', 'job_id', 'status', 'timestamp'];

function validateEngineResponse(response, expected_brand_id) {
  const failures = [];
  if (!response || typeof response !== 'object') {
    return { passed: false, failures: ['Response is not a JSON object'] };
  }
  for (const field of REQUIRED_RESPONSE_FIELDS) {
    if (response[field] === undefined || response[field] === null) {
      failures.push(`Missing required field: "${field}"`);
    }
  }
  if (expected_brand_id && response.brand_id !== expected_brand_id) {
    failures.push(`brand_id mismatch — expected "${expected_brand_id}", got "${response.brand_id}"`);
  }
  if (response.success === false && !response.error_code) {
    failures.push('Error response missing "error_code"');
  }
  return { passed: failures.length === 0, failures };
}

async function testEngine(engine_slug, brand_id) {
  const ping = await pingEngine(engine_slug);
  const passed = ping.status === 'ok';
  logger.info('Engine test result', { engine_slug, brand_id, passed, latency_ms: ping.latency_ms });
  return {
    engine_slug,
    brand_id,
    ping_status: ping.status,
    latency_ms: ping.latency_ms,
    passed,
    error: ping.error || null
  };
}

async function testAllEngines(brand_id) {
  const { engines, summary } = await pingAllEngines();
  const results = engines.map(r => ({
    engine_slug: r.slug,
    brand_id,
    ping_status: r.status,
    latency_ms: r.latency_ms,
    passed: r.status === 'ok',
    error: r.error || null
  }));
  logger.info('All engines tested', { brand_id, ...summary });
  return {
    results,
    summary,
    all_passed: summary.error === 0 && summary.unconfigured === 0 && summary.unverified === 0
  };
}

async function validateJob(job_id, brand_id) {
  const result = await query(
    `SELECT job_id, brand_id, engine_slug, status, error
     FROM engine_jobs WHERE job_id = $1 AND brand_id = $2`,
    [job_id, brand_id]
  );
  if (!result.rows.length) {
    return { passed: false, job_id, failure: 'Job not found in database' };
  }
  const job = result.rows[0];
  const failures = [];
  if (job.status === 'failed') failures.push(`Job status is "failed": ${job.error || 'no error message'}`);
  return {
    passed: failures.length === 0,
    job_id: job.job_id,
    brand_id: job.brand_id,
    engine_slug: job.engine_slug,
    status: job.status,
    failures
  };
}

module.exports = { validateEngineResponse, testEngine, testAllEngines, validateJob, REQUIRED_RESPONSE_FIELDS, ALL_ENGINE_SLUGS };
