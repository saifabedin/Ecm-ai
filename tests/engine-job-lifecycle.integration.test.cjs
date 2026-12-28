'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { closeTestResources } = require('./helpers/close-resources.cjs');

const CALLBACK_SECRET = 'end-to-end-callback-secret-at-least-32-chars';
const WEBHOOK_SECRET = 'end-to-end-webhook-secret-at-least-32-chars';
let apiServer;
let mockEngineServer;
let apiBaseUrl;
let originalEnv;

before(async () => {
  originalEnv = {
    ENGINE_WEBHOOKS_JSON: process.env.ENGINE_WEBHOOKS_JSON,
    ENGINE_WEBHOOK_SECRET: process.env.ENGINE_WEBHOOK_SECRET,
    ENGINE_CALLBACK_SECRET: process.env.ENGINE_CALLBACK_SECRET,
    JWT_SECRET: process.env.JWT_SECRET,
    NODE_ENV: process.env.NODE_ENV,
  };

  process.env.ENGINE_CALLBACK_SECRET = CALLBACK_SECRET;
  process.env.ENGINE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.JWT_SECRET = 'ci-jwt-secret-for-engine-lifecycle-test';
  process.env.NODE_ENV = 'test';

  apiServer = app.listen(0);
  await new Promise((resolve, reject) => {
    apiServer.once('listening', resolve);
    apiServer.once('error', reject);
  });
  apiBaseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  mockEngineServer = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/webhook/brand-knowledge') {
      res.writeHead(404).end();
      return;
    }

    try {
      assert.equal(req.headers['x-ecm-engine-secret'], WEBHOOK_SECRET);
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);

      const persisted = await pool.query(
        'SELECT status FROM engine_jobs WHERE job_id = $1 AND brand_id = $2',
        [body.job_id, body.brand_id]
      );
      if (!persisted.rows.length || persisted.rows[0].status !== 'queued') {
        res.writeHead(409).end('Job was not persisted before dispatch');
        return;
      }

      const running = await fetch(`${apiBaseUrl}/api/internal/engine-callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ecm-callback-secret': CALLBACK_SECRET,
        },
        body: JSON.stringify({
          job_id: body.job_id,
          brand_id: body.brand_id,
          status: 'running',
        }),
      });
      if (!running.ok) throw new Error('Running callback rejected: ' + running.status);

      const done = await fetch(`${apiBaseUrl}/api/internal/engine-callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ecm-callback-secret': CALLBACK_SECRET,
        },
        body: JSON.stringify({
          job_id: body.job_id,
          brand_id: body.brand_id,
          status: 'done',
          result: { simulated: true, output: 'CI workflow completed' },
        }),
      });
      if (!done.ok) throw new Error('Completion callback rejected: ' + done.status);

      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted: true }));
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: error.message }));
    }
  });

  mockEngineServer.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    mockEngineServer.once('listening', resolve);
    mockEngineServer.once('error', reject);
  });
  process.env.ENGINE_WEBHOOKS_JSON = JSON.stringify({
    'brand-knowledge': `http://127.0.0.1:${mockEngineServer.address().port}/webhook/brand-knowledge`
  });
});

after(async () => {
  for (const server of [mockEngineServer, apiServer]) {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
  }
  for (const [key, value] of Object.entries(originalEnv || {})) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await closeTestResources();
});

test('engine dispatch persists first and completes through authenticated provider callback', async () => {
  const brandResult = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['End-to-End Engine Brand']
  );
  const brandId = brandResult.rows[0].brand_id;

  const userId = require('node:crypto').randomUUID();
  await pool.query(
    "INSERT INTO users (user_id, brand_id, email, password_hash, role) VALUES ($1, $2, $3, 'test-only', 'admin')",
    [userId, brandId, `engine-dispatch-${userId}@example.test`]
  );
  const token = jwt.sign(
    { user_id: userId, brand_id: brandId, role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
  const response = await fetch(`${apiBaseUrl}/api/engines/brand-knowledge/run`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-brand-id': brandId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ input: { prompt: 'CI-only test' } }),
  });
  const dispatched = await response.json();

  assert.equal(response.status, 202);
  assert.equal(dispatched.success, true);
  assert.equal(dispatched.status, 'queued');
  assert.match(dispatched.job_id, /^[0-9a-f-]{36}$/i);

  const stored = await pool.query(
    'SELECT status, result, error FROM engine_jobs WHERE job_id = $1 AND brand_id = $2',
    [dispatched.job_id, brandId]
  );
  assert.equal(stored.rows[0].status, 'done');
  assert.deepEqual(stored.rows[0].result, {
    simulated: true,
    output: 'CI workflow completed',
  });
  assert.equal(stored.rows[0].error, null);
});


test('engine job history is read-only, bounded and isolated to the authenticated tenant', async () => {
  const brandAResult = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Engine History Tenant A']
  );
  const brandBResult = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Engine History Tenant B']
  );
  const brandA = brandAResult.rows[0].brand_id;
  const brandB = brandBResult.rows[0].brand_id;
  const userA = require('node:crypto').randomUUID();
  const userB = require('node:crypto').randomUUID();
  await pool.query(
    "INSERT INTO users (user_id, brand_id, email, password_hash, role) VALUES ($1, $2, $3, 'test-only', 'admin'), ($4, $5, $6, 'test-only', 'admin')",
    [userA, brandA, `engine-history-a-${userA}@example.test`, userB, brandB, `engine-history-b-${userB}@example.test`]
  );
  const jobA = require('node:crypto').randomUUID();
  const jobB = require('node:crypto').randomUUID();

  await pool.query(
    "INSERT INTO engine_jobs (job_id, brand_id, engine_slug, status, payload, created_at, updated_at) VALUES ($1, $2, 'brand-knowledge', 'queued', '{}'::jsonb, NOW(), NOW()), ($3, $4, 'brand-knowledge', 'queued', '{}'::jsonb, NOW(), NOW())",
    [jobA, brandA, jobB, brandB]
  );

  const tokenA = jwt.sign(
    { user_id: userA, brand_id: brandA, role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
  const tokenB = jwt.sign(
    { user_id: userB, brand_id: brandB, role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );

  const ownResponse = await fetch(`${apiBaseUrl}/api/engines/jobs?limit=10`, {
    headers: { Authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
  });
  const ownBody = await ownResponse.json();
  assert.equal(ownResponse.status, 200);
  assert.ok(ownBody.jobs.some(job => job.job_id === jobA));
  assert.ok(ownBody.jobs.every(job => job.job_id !== jobB));
  assert.equal(ownBody.jobs.some(job => Object.hasOwn(job, 'payload') || Object.hasOwn(job, 'error')), false);

  const crossTenantResponse = await fetch(`${apiBaseUrl}/api/engines/jobs`, {
    headers: { Authorization: `Bearer ${tokenA}`, 'x-brand-id': brandB },
  });
  assert.equal(crossTenantResponse.status, 403);

  const otherTenantResponse = await fetch(`${apiBaseUrl}/api/engines/jobs`, {
    headers: { Authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB },
  });
  const otherTenantBody = await otherTenantResponse.json();
  assert.equal(otherTenantResponse.status, 200);
  assert.ok(otherTenantBody.jobs.some(job => job.job_id === jobB));
  assert.ok(otherTenantBody.jobs.every(job => job.job_id !== jobA));

  const invalidLimit = await fetch(`${apiBaseUrl}/api/engines/jobs?limit=500`, {
    headers: { Authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
  });
  assert.equal(invalidLimit.status, 400);
});
