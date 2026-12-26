'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { closeTestResources } = require('./helpers/close-resources.cjs');

const CALLBACK_SECRET = 'end-to-end-callback-secret-at-least-32-chars';
let apiServer;
let n8nServer;
let apiBaseUrl;
let originalEnv;

before(async () => {
  originalEnv = {
    N8N_BASE_URL: process.env.N8N_BASE_URL,
    N8N_WEBHOOK_BASE_URL: process.env.N8N_WEBHOOK_BASE_URL,
    N8N_CALLBACK_SECRET: process.env.N8N_CALLBACK_SECRET,
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_SECRET: process.env.JWT_SECRET,
  };

  process.env.N8N_WEBHOOK_BASE_URL = '';
  process.env.N8N_CALLBACK_SECRET = CALLBACK_SECRET;
  process.env.JWT_SECRET = 'ci-jwt-secret-for-engine-lifecycle-test';

  apiServer = app.listen(0);
  await new Promise((resolve, reject) => {
    apiServer.once('listening', resolve);
    apiServer.once('error', reject);
  });
  apiBaseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  n8nServer = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/webhook/engine-1') {
      res.writeHead(404).end();
      return;
    }

    try {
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

  n8nServer.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    n8nServer.once('listening', resolve);
    n8nServer.once('error', reject);
  });
  process.env.N8N_BASE_URL = `http://127.0.0.1:${n8nServer.address().port}`;
});

after(async () => {
  for (const server of [n8nServer, apiServer]) {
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

test('engine dispatch persists first and completes through authenticated callback', async () => {
  const brandResult = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['End-to-End Engine Brand']
  );
  const brandId = brandResult.rows[0].brand_id;

  const userId = require('node:crypto').randomUUID();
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
