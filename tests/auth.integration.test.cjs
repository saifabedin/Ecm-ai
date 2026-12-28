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

test('engine routes reject a JWT whose user identity is absent from the database', async () => {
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
  assert.equal(response.status, 401);
  assert.equal(response.body.error_code, 'INVALID_TOKEN');
});

test('engine routes reject a JWT for a non-existent user before evaluating caller-supplied tenant headers', async () => {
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
  assert.equal(response.status, 401);
  assert.equal(response.body.error_code, 'INVALID_TOKEN');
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
  assert.equal(missingBrand.status, 401);
  assert.equal(missingBrand.body.error_code, 'INVALID_TOKEN');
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
  assert.equal(response.status, 401);
  assert.equal(response.body.error_code, 'INVALID_TOKEN');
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


test('authenticated session endpoint returns database-authoritative identity and role', async () => {
  const email = `session-current-${Date.now()}@example.test`;
  const registration = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Session Current Role Workspace', email, password: 'Session-Current-123!' }
  });
  assert.equal(registration.status, 201);

  const initial = await request('/api/auth/me', { token: registration.body.token });
  assert.equal(initial.status, 200);
  assert.equal(initial.body.user.role, 'admin');
  assert.equal(initial.body.user.brand_id, registration.body.user.brand_id);

  await pool.query("UPDATE users SET role = 'user' WHERE user_id = $1", [registration.body.user.user_id]);
  const changed = await request('/api/auth/me', { token: registration.body.token });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.user.role, 'user');

  await pool.query('UPDATE brands SET is_active = FALSE WHERE brand_id = $1', [registration.body.user.brand_id]);
  const revoked = await request('/api/auth/me', { token: registration.body.token });
  assert.equal(revoked.status, 401);
  assert.equal(revoked.body.error_code, 'SESSION_REVOKED');
  await pool.query('UPDATE brands SET is_active = TRUE WHERE brand_id = $1', [registration.body.user.brand_id]);
});

test('database-revoked non-admin cannot run paid-media engine or privileged commands', async () => {
  const email = `revoked-role-${Date.now()}@example.test`;
  const registration = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Revoked Role Workspace', email, password: 'Revoked-Role-123!' }
  });
  assert.equal(registration.status, 201);
  const { user, token } = registration.body;
  await pool.query("UPDATE users SET role = 'user' WHERE user_id = $1", [user.user_id]);

  const onboarding = await request('/api/onboarding/connections', {
    method: 'POST', token, brandId: user.brand_id,
    body: { whatsapp_number: '+910000000000' }
  });
  assert.equal(onboarding.status, 403);
  assert.equal(onboarding.body.error_code, 'FORBIDDEN');

  const engine = await request('/api/engines/campaign-activate/run', {
    method: 'POST',
    token,
    brandId: user.brand_id,
    body: { input: { campaign_id: 'should-not-run', action: 'activate' } }
  });
  assert.equal(engine.status, 403);
  assert.equal(engine.body.error_code, 'FORBIDDEN');

  const deploy = await request('/api/command', {
    method: 'POST',
    token,
    brandId: user.brand_id,
    body: { command: '/deploy', args: { engine_id: 'campaign-activate' } }
  });
  assert.equal(deploy.status, 403);
  assert.equal(deploy.body.error_code, 'FORBIDDEN');

  const optimize = await request('/api/command', {
    method: 'POST',
    token,
    brandId: user.brand_id,
    body: { command: '/optimize' }
  });
  assert.equal(optimize.status, 403);
  assert.equal(optimize.body.error_code, 'FORBIDDEN');
});
