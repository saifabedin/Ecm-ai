'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { closeTestResources } = require('./helpers/close-resources.cjs');

const CALLBACK_SECRET = 'test-callback-secret-that-is-at-least-32-chars';
let server;
let baseUrl;
let originalSecret;

before(async () => {
  originalSecret = process.env.ENGINE_CALLBACK_SECRET;
  process.env.ENGINE_CALLBACK_SECRET = CALLBACK_SECRET;
  server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
  if (originalSecret === undefined) delete process.env.ENGINE_CALLBACK_SECRET;
  else process.env.ENGINE_CALLBACK_SECRET = originalSecret;
  await closeTestResources();
});

async function createBrand(name) {
  const result = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    [name]
  );
  return result.rows[0].brand_id;
}

async function createJob(brandId) {
  const jobId = crypto.randomUUID();
  await pool.query(
    "INSERT INTO engine_jobs (job_id, brand_id, engine_slug, status, payload) VALUES ($1, $2, 'brand-knowledge', 'queued', $3::jsonb)",
    [jobId, brandId, JSON.stringify({ test: true })]
  );
  return jobId;
}

async function callback(body, secret = CALLBACK_SECRET) {
  const headers = { 'Content-Type': 'application/json' };
  if (secret !== null) headers['x-ecm-callback-secret'] = secret;
  const response = await fetch(`${baseUrl}/api/internal/engine-callback`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('engine callback authenticates, updates only the owning brand job, and is idempotent', async () => {
  const brandA = await createBrand('Callback Brand A');
  const brandB = await createBrand('Callback Brand B');
  const jobId = await createJob(brandA);

  const missingSecret = await callback({ job_id: jobId, brand_id: brandA, status: 'running' }, null);
  assert.equal(missingSecret.status, 401);
  const wrongSecret = await callback({ job_id: jobId, brand_id: brandA, status: 'running' }, 'wrong-secret');
  assert.equal(wrongSecret.status, 401);
  const crossBrand = await callback({ job_id: jobId, brand_id: brandB, status: 'running' });
  assert.equal(crossBrand.status, 404);

  const running = await callback({ job_id: jobId, brand_id: brandA, status: 'running' });
  assert.equal(running.status, 200);
  assert.equal(running.body.status, 'running');

  const done = await callback({
    job_id: jobId,
    brand_id: brandA,
    status: 'done',
    result: { summary: 'completed' },
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.status, 'done');

  const duplicateDone = await callback({
    job_id: jobId,
    brand_id: brandA,
    status: 'done',
    result: { summary: 'completed' },
  });
  assert.equal(duplicateDone.status, 200);
  assert.equal(duplicateDone.body.idempotent, true);

  const conflictingTerminal = await callback({
    job_id: jobId,
    brand_id: brandA,
    status: 'failed',
    error: 'late conflicting callback',
  });
  assert.equal(conflictingTerminal.status, 409);

  const stored = await pool.query(
    'SELECT status, result, error FROM engine_jobs WHERE job_id = $1 AND brand_id = $2',
    [jobId, brandA]
  );
  assert.equal(stored.rows[0].status, 'done');
  assert.deepEqual(stored.rows[0].result, { summary: 'completed' });
  assert.equal(stored.rows[0].error, null);
});

test('engine callback records failure state and rejects malformed payloads', async () => {
  const brandId = await createBrand('Callback Failure Brand');
  const jobId = await createJob(brandId);

  const invalidStatus = await callback({ job_id: jobId, brand_id: brandId, status: 'completed' });
  assert.equal(invalidStatus.status, 400);
  const missingError = await callback({ job_id: jobId, brand_id: brandId, status: 'failed' });
  assert.equal(missingError.status, 400);

  const failed = await callback({
    job_id: jobId,
    brand_id: brandId,
    status: 'failed',
    error: 'workflow execution failed',
  });
  assert.equal(failed.status, 200);
  assert.equal(failed.body.status, 'failed');

  const stored = await pool.query(
    'SELECT status, error FROM engine_jobs WHERE job_id = $1 AND brand_id = $2',
    [jobId, brandId]
  );
  assert.equal(stored.rows[0].status, 'failed');
  assert.equal(stored.rows[0].error, 'workflow execution failed');
});
