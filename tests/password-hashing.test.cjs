'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { hashPassword, verifyPassword } = require('../src/routes/auth');

test('versioned password hashes preserve characters beyond bcrypt 72-byte limit', async () => {
  const password = 'A'.repeat(72) + 'correct-suffix';
  const hash = await hashPassword(password);
  assert.ok(hash.startsWith('bcrypt-sha256:$2'));
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('A'.repeat(72) + 'wrong-suffix', hash), false);
});

test('passwords with identical first 72 bytes remain distinguishable', async () => {
  const prefix = 'B'.repeat(72);
  const hashA = await hashPassword(prefix + 'alpha');
  const hashB = await hashPassword(prefix + 'bravo');
  assert.equal(await verifyPassword(prefix + 'alpha', hashA), true);
  assert.equal(await verifyPassword(prefix + 'bravo', hashA), false);
  assert.equal(await verifyPassword(prefix + 'bravo', hashB), true);
  assert.equal(await verifyPassword(prefix + 'alpha', hashB), false);
});

test('existing raw bcrypt hashes remain verifiable during migration', async () => {
  const password = 'Existing-Bcrypt-Password-123!';
  const hash = await bcrypt.hash(password, 12);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('incorrect-password', hash), false);
});

test('legacy scrypt seed hashes remain verifiable during migration', async () => {
  const password = 'Legacy-Seed-Password-123!';
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  const hash = `scrypt:${salt}:${digest}`;
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('incorrect-password', hash), false);
});

test('password verification rejects non-string inputs and unknown hash formats', async () => {
  assert.equal(await verifyPassword({}, 'invalid'), false);
  assert.equal(await verifyPassword('password', null), false);
  assert.equal(await verifyPassword('password', 'unknown:format'), false);
});


test('legacy raw bcrypt rejects passwords exceeding its 72-byte limit', async () => {
  const legacyPassword = 'C'.repeat(72);
  const hash = await bcrypt.hash(legacyPassword, 12);
  assert.equal(await verifyPassword(legacyPassword, hash), true);
  assert.equal(await verifyPassword(legacyPassword + 'unverifiable-suffix', hash), false);
});
