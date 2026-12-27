'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { closeTestResources } = require('./helpers/close-resources.cjs');

let server;
let apiBaseUrl;
let brandA;
let brandB;
let userA;
let userB;
const JWT_SECRET = 'ci-content-drafts-secret-for-integration-tests';

function token(userId, brandId) {
  return jwt.sign({ user_id: userId, brand_id: brandId, role: 'admin' }, JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '5m',
  });
}

function headers(userId, brandId) {
  return {
    Authorization: 'Bearer ' + token(userId, brandId),
    'x-brand-id': brandId,
    'Content-Type': 'application/json',
  };
}

before(async () => {
  process.env.JWT_SECRET = JWT_SECRET;
  server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  apiBaseUrl = 'http://127.0.0.1:' + server.address().port;

  const a = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Content Draft Tenant A']
  );
  const b = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Content Draft Tenant B']
  );
  brandA = a.rows[0].brand_id;
  brandB = b.rows[0].brand_id;

  const ua = await pool.query(
    "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-hash', 'admin') RETURNING user_id",
    [brandA, 'content-a-' + brandA + '@example.test']
  );
  const ub = await pool.query(
    "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-hash', 'admin') RETURNING user_id",
    [brandB, 'content-b-' + brandB + '@example.test']
  );
  userA = ua.rows[0].user_id;
  userB = ub.rows[0].user_id;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (brandA) await pool.query('DELETE FROM brands WHERE brand_id = ANY($1::uuid[])', [[brandA, brandB]]);
  await closeTestResources();
});

test('content drafts support tenant-scoped create, read, update and delete', async () => {
  const draft = {
    platform: 'instagram',
    title: 'Spring launch',
    caption: 'A new season starts here.',
    content: { hook: 'Ready for a refresh?', body: 'Discover the collection.', hashtags: ['#spring'] },
  };

  const created = await fetch(apiBaseUrl + '/api/content/drafts', {
    method: 'POST',
    headers: headers(userA, brandA),
    body: JSON.stringify({ draft }),
  });
  const createdBody = await created.json();
  assert.equal(created.status, 201);
  assert.equal(createdBody.draft.platform, 'instagram');
  assert.equal(createdBody.draft.content.hook, draft.content.hook);
  const draftId = createdBody.draft.id;

  const own = await fetch(apiBaseUrl + '/api/content/drafts?limit=10', {
    headers: headers(userA, brandA),
  });
  const ownBody = await own.json();
  assert.equal(own.status, 200);
  assert.ok(ownBody.drafts.some(item => item.id === draftId));

  const otherTenantRead = await fetch(apiBaseUrl + '/api/content/drafts/' + draftId, {
    headers: headers(userB, brandB),
  });
  assert.equal(otherTenantRead.status, 404);

  const crossTenantUpdate = await fetch(apiBaseUrl + '/api/content/drafts/' + draftId, {
    method: 'PUT',
    headers: headers(userB, brandB),
    body: JSON.stringify({ draft: { ...draft, title: 'Tampered' } }),
  });
  assert.equal(crossTenantUpdate.status, 404);

  const updated = await fetch(apiBaseUrl + '/api/content/drafts/' + draftId, {
    method: 'PUT',
    headers: headers(userA, brandA),
    body: JSON.stringify({ draft: { ...draft, title: 'Updated launch', status: 'archived' } }),
  });
  const updatedBody = await updated.json();
  assert.equal(updated.status, 200);
  assert.equal(updatedBody.draft.title, 'Updated launch');
  assert.equal(updatedBody.draft.status, 'archived');

  const crossTenantDelete = await fetch(apiBaseUrl + '/api/content/drafts/' + draftId, {
    method: 'DELETE',
    headers: headers(userB, brandB),
  });
  assert.equal(crossTenantDelete.status, 404);

  const deleted = await fetch(apiBaseUrl + '/api/content/drafts/' + draftId, {
    method: 'DELETE',
    headers: headers(userA, brandA),
  });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).deleted, true);
});

test('content drafts reject invalid platforms, oversized content and unbounded limits', async () => {
  const invalidPlatform = await fetch(apiBaseUrl + '/api/content/drafts', {
    method: 'POST',
    headers: headers(userA, brandA),
    body: JSON.stringify({ draft: { platform: 'unsupported', title: '', caption: '', content: {} } }),
  });
  assert.equal(invalidPlatform.status, 400);

  const oversized = await fetch(apiBaseUrl + '/api/content/drafts', {
    method: 'POST',
    headers: headers(userA, brandA),
    body: JSON.stringify({ draft: { platform: 'instagram', title: '', caption: '', content: { body: 'x'.repeat(70 * 1024) } } }),
  });
  assert.equal(oversized.status, 400);

  const invalidLimit = await fetch(apiBaseUrl + '/api/content/drafts?limit=1000', {
    headers: headers(userA, brandA),
  });
  assert.equal(invalidLimit.status, 400);

  const invalidId = await fetch(apiBaseUrl + '/api/content/drafts/not-a-uuid', {
    headers: headers(userA, brandA),
  });
  assert.equal(invalidId.status, 400);

  const unauthenticated = await fetch(apiBaseUrl + '/api/content/drafts');
  assert.equal(unauthenticated.status, 401);
});
