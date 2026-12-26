'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const app = require('../src/app');
const { pool } = require('../src/config/db');
const { closeTestResources } = require('./helpers/close-resources.cjs');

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
      server.close(error => error ? reject(error) : resolve());
    });
  }
  await closeTestResources();
});

test('successful login upgrades an existing raw bcrypt hash to the versioned format', async () => {
  const email = `legacy-bcrypt-${Date.now()}@example.test`;
  const password = 'Existing-Raw-Bcrypt-Password-123!';
  const brand = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Raw Bcrypt Upgrade Workspace']
  );
  const rawHash = await bcrypt.hash(password, 12);
  await pool.query(
    "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, $3, 'admin')",
    [brand.rows[0].brand_id, email, rawHash]
  );

  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200);

  const stored = await pool.query('SELECT password_hash FROM users WHERE email = $1', [email]);
  assert.ok(stored.rows[0].password_hash.startsWith('bcrypt-sha256:$2'));
});
