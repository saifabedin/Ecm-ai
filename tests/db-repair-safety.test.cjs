const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const script = path.resolve(__dirname, '../backend/fix-db.js');

test('destructive DB repair refuses production even with explicit opt-in', () => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      ALLOW_DESTRUCTIVE_DB_REPAIR: 'true',
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/test'
    }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /NODE_ENV must be exactly 'development'/);
});

test('destructive DB repair refuses remote PostgreSQL targets in development', () => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      ALLOW_DESTRUCTIVE_DB_REPAIR: 'true',
      DATABASE_URL: 'postgres://user:pass@example.neon.tech:5432/app'
    }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /only a loopback\/local PostgreSQL target is allowed/);
});

test('destructive DB repair requires explicit local opt-in', () => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      ALLOW_DESTRUCTIVE_DB_REPAIR: 'false',
      DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/test'
    }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ALLOW_DESTRUCTIVE_DB_REPAIR=true/);
});


const { assertLocalDbMutationAllowed } = require('../backend/db/mutation-safety.cjs');

test('legacy DB mutations require development mode and explicit opt-in', () => {
  assert.throws(() => assertLocalDbMutationAllowed('test', {
    NODE_ENV: 'production', ALLOW_LEGACY_DB_MUTATIONS: 'true',
    DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db'
  }), /NODE_ENV must be exactly 'development'/);
  assert.throws(() => assertLocalDbMutationAllowed('test', {
    NODE_ENV: 'development', ALLOW_LEGACY_DB_MUTATIONS: 'false',
    DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db'
  }), /ALLOW_LEGACY_DB_MUTATIONS=true/);
});

test('legacy DB mutations reject remote hosts and missing URLs', () => {
  assert.throws(() => assertLocalDbMutationAllowed('test', {
    NODE_ENV: 'development', ALLOW_LEGACY_DB_MUTATIONS: 'true',
    DATABASE_URL: 'postgres://u:p@db.neon.tech:5432/db'
  }), /loopback\/local PostgreSQL target/);
  assert.throws(() => assertLocalDbMutationAllowed('test', {
    NODE_ENV: 'development', ALLOW_LEGACY_DB_MUTATIONS: 'true'
  }), /DATABASE_URL is required/);
});

test('legacy DB mutations allow explicit local development target', () => {
  assert.equal(assertLocalDbMutationAllowed('test', {
    NODE_ENV: 'development', ALLOW_LEGACY_DB_MUTATIONS: 'true',
    DATABASE_URL: 'postgres://u:p@localhost:5432/db'
  }), true);
});
