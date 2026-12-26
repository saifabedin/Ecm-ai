'use strict';

const { before, after, test } = require('node:test');
const { closeTestResources } = require('./helpers/close-resources.cjs');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const app = require('../src/app');
const { pool } = require('../src/config/db');

let server;
let baseUrl;

before(async () => {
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
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  await closeTestResources();
});

async function request(path, { method = 'GET', body, token, brandId } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (brandId) headers['x-brand-id'] = brandId;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}

test('register, login, onboard, change password and reject invalid credentials', async () => {
  const email = `phase2-${Date.now()}@example.test`;
  const password = 'Original-Pass-123!';

  const registration = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Phase Two Test Workspace', email, password }
  });
  assert.equal(registration.status, 201);
  assert.ok(registration.body.token);
  assert.ok(registration.body.user.brand_id);
  assert.equal(registration.body.user.onboarding_complete, false);

  const wrongPassword = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'Wrong-Pass-123!' }
  });
  assert.equal(wrongPassword.status, 401);

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);
  assert.equal(login.body.user.brand_id, registration.body.user.brand_id);

  const brandId = login.body.user.brand_id;
  const niche = await request('/api/onboarding/niche', {
    method: 'POST',
    token: login.body.token,
    brandId,
    body: { niche: 'dental', business_name: 'Phase Two Dental' }
  });
  assert.equal(niche.status, 200);

  const connections = await request('/api/onboarding/connections', {
    method: 'POST',
    token: login.body.token,
    brandId,
    body: { whatsapp_number: '+919876543210', cal_link: 'https://cal.com/phase-two' }
  });
  assert.equal(connections.status, 200);

  const complete = await request('/api/onboarding/complete', {
    method: 'POST',
    token: login.body.token,
    brandId
  });
  assert.equal(complete.status, 200);
  assert.equal(complete.body.onboarding_complete, true);

  const passwordChange = await request('/api/auth/change-password', {
    method: 'POST',
    token: login.body.token,
    body: { currentPassword: password, newPassword: 'New-Password-456!' }
  });
  assert.equal(passwordChange.status, 200);

  const newLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'New-Password-456!' }
  });
  assert.equal(newLogin.status, 200);
});

test('a user cannot submit onboarding changes for another brand', async () => {
  const suffix = Date.now();
  const first = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Workspace A', email: `workspace-a-${suffix}@example.test`, password: 'Workspace-A-123!' }
  });
  const second = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Workspace B', email: `workspace-b-${suffix}@example.test`, password: 'Workspace-B-123!' }
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const crossBrand = await request('/api/onboarding/niche', {
    method: 'POST',
    token: first.body.token,
    brandId: second.body.user.brand_id,
    body: { niche: 'agency', business_name: 'Unauthorized update' }
  });
  assert.equal(crossBrand.status, 403);
});

test('engine routes reject anonymous callers before workflow execution', async () => {
  const response = await request('/api/engines/brand-knowledge/run', {
    method: 'POST',
    body: { input: { prompt: 'must not run' } }
  });
  assert.equal(response.status, 401);
});

test('engine routes require a brand context after authentication', async () => {
  const jwt = require('jsonwebtoken');
  const token = jwt.sign(
    { user_id: 'route-test-user', brand_id: '11111111-1111-4111-8111-111111111111', role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
  const response = await request('/api/engines/brand-knowledge/run', {
    method: 'POST',
    token,
    body: { input: { prompt: 'must not run' } }
  });
  assert.equal(response.status, 400);
  assert.match(response.body.message, /brand_id/i);
});

test('engine routes reject caller-supplied brand headers that differ from signed JWT ownership', async () => {
  const jwt = require('jsonwebtoken');
  const brandA = '11111111-1111-4111-8111-111111111111';
  const brandB = '22222222-2222-4222-8222-222222222222';
  const token = jwt.sign(
    { user_id: 'route-test-user', brand_id: brandA, role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
  const response = await request('/api/engines/brand-knowledge/run', {
    method: 'POST',
    token,
    brandId: brandB,
    body: { input: { prompt: 'must not run' } }
  });
  assert.equal(response.status, 403);
});

test('command routes reject anonymous callers and requests without a brand context', async () => {
  const anonymous = await request('/api/command', {
    method: 'POST',
    body: { command: '/status' }
  });
  assert.equal(anonymous.status, 401);

  const jwt = require('jsonwebtoken');
  const token = jwt.sign(
    { user_id: 'command-test-user', brand_id: '11111111-1111-4111-8111-111111111111', role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
  const missingBrand = await request('/api/command', {
    method: 'POST',
    token,
    body: { command: '/status' }
  });
  assert.equal(missingBrand.status, 400);
  assert.match(missingBrand.body.message, /brand_id/i);
});

test('command routes reject a caller-selected brand outside signed JWT ownership', async () => {
  const jwt = require('jsonwebtoken');
  const brandA = '11111111-1111-4111-8111-111111111111';
  const brandB = '22222222-2222-4222-8222-222222222222';
  const token = jwt.sign(
    { user_id: 'command-test-user', brand_id: brandA, role: 'admin' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
  const response = await request('/api/command', {
    method: 'POST',
    token,
    brandId: brandB,
    body: { command: '/status' }
  });
  assert.equal(response.status, 403);
});

test('legacy scrypt seed credentials are accepted and upgraded to bcrypt', async () => {
  const email = `legacy-${Date.now()}@example.test`;
  const password = 'Legacy-Seed-123!';
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  const brand = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Legacy Seed Workspace']
  );
  await pool.query(
    "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, $3, 'admin')",
    [brand.rows[0].brand_id, email, `scrypt:${salt}:${digest}`]
  );

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
  assert.equal(login.status, 200);

  const stored = await pool.query('SELECT password_hash FROM users WHERE email = $1', [email]);
  assert.ok(stored.rows[0].password_hash.startsWith('bcrypt-sha256:$2'));
});


test('passwords differing only after bcrypt legacy 72-byte boundary remain distinct', async () => {
  const suffix = Date.now();
  const prefix = 'A'.repeat(72);
  const passwordA = prefix + 'x';
  const passwordB = prefix + 'y';
  const emailA = `long-a-${suffix}@example.test`;
  const emailB = `long-b-${suffix}@example.test`;

  const first = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Long Password A', email: emailA, password: passwordA }
  });
  const second = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Long Password B', email: emailB, password: passwordB }
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  const validA = await request('/api/auth/login', {
    method: 'POST', body: { email: emailA, password: passwordA }
  });
  const swappedA = await request('/api/auth/login', {
    method: 'POST', body: { email: emailA, password: passwordB }
  });
  const validB = await request('/api/auth/login', {
    method: 'POST', body: { email: emailB, password: passwordB }
  });
  assert.equal(validA.status, 200);
  assert.equal(swappedA.status, 401);
  assert.equal(validB.status, 200);
});

test('existing raw bcrypt password hashes remain verifiable', async () => {
  const bcrypt = require('bcrypt');
  const email = `raw-bcrypt-${Date.now()}@example.test`;
  const password = 'Existing-Bcrypt-Password-123!';
  const brand = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Existing Bcrypt Workspace']
  );
  const rawHash = await bcrypt.hash(password, 12);
  await pool.query(
    "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, $3, 'admin')",
    [brand.rows[0].brand_id, email, rawHash]
  );

  const login = await request('/api/auth/login', {
    method: 'POST', body: { email, password }
  });
  assert.equal(login.status, 200);
  const upgraded = await pool.query('SELECT password_hash FROM users WHERE email = $1', [email]);
  assert.ok(upgraded.rows[0].password_hash.startsWith('bcrypt-sha256:$2'));
});
