'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateRequiredEnv } = require('../backend/utils/env-validator.cjs');

const baseEnv = {
  DATABASE_URL: 'postgresql://local:local@127.0.0.1:5432/ecm_test',
  JWT_SECRET: 'ci-test-secret',
};

test('worker environment validation accepts REDIS_URL without REDIS_HOST', () => {
  const result = validateRequiredEnv({
    ...baseEnv,
    REDIS_URL: 'redis://127.0.0.1:6379',
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
});

test('worker environment validation accepts REDIS_HOST when REDIS_URL is absent', () => {
  const result = validateRequiredEnv({
    ...baseEnv,
    REDIS_HOST: '127.0.0.1',
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
});

test('worker environment validation requires one Redis connection method', () => {
  const result = validateRequiredEnv(baseEnv);
  assert.equal(result.ok, false);
  assert.equal(result.missing.length, 1);
  assert.match(result.missing[0], /REDIS_URL or REDIS_HOST/);
});

test('worker environment validation still requires database and JWT configuration', () => {
  const result = validateRequiredEnv({ REDIS_URL: 'redis://127.0.0.1:6379' });
  assert.equal(result.ok, false);
  assert.ok(result.missing.some(item => item.includes('DATABASE_URL')));
  assert.ok(result.missing.some(item => item.includes('JWT_SECRET')));
});
