const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveDatabaseConfig } = require('../backend/db/postgres.cjs');

const localTestEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/ecm_test',
  DB_SSL: 'false',
};

test('runtime services require DATABASE_URL', () => {
  assert.throws(
    () => resolveDatabaseConfig({ purpose: 'runtime', env: { NODE_ENV: 'production' } }),
    /Missing DATABASE_URL/,
  );
});

test('runtime services use DATABASE_URL even when a separate migration URL exists', () => {
  const config = resolveDatabaseConfig({
    purpose: 'runtime',
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://runtime:secret@runtime.example/db',
      NEON_DATABASE_URL: 'postgresql://direct:secret@direct.example/db',
    },
  });
  assert.match(config.connectionString, /runtime\.example/);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
  assert.equal(config.max, 5);
});

test('migrations require the direct URL in production', () => {
  assert.throws(
    () => resolveDatabaseConfig({
      purpose: 'migration',
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://pooler.example/db',
      },
    }),
    /Missing NEON_DATABASE_URL/,
  );
});

test('migrations may use the loopback disposable database in CI only', () => {
  const config = resolveDatabaseConfig({ purpose: 'migration', env: localTestEnv });
  assert.match(config.connectionString, /127\.0\.0\.1/);
  assert.equal(config.ssl, false);
  assert.equal(config.max, 1);
});

test('migrations prefer NEON_DATABASE_URL when both URLs exist', () => {
  const config = resolveDatabaseConfig({
    purpose: 'migration',
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://pooler.example/db',
      NEON_DATABASE_URL: 'postgresql://direct.example/db',
    },
  });
  assert.match(config.connectionString, /direct\.example/);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('local seed may use DATABASE_URL but remains subject to its separate mutation guard', () => {
  const config = resolveDatabaseConfig({
    purpose: 'seed',
    env: { NODE_ENV: 'development', DATABASE_URL: 'postgresql://test:test@localhost:5432/ecm' },
  });
  assert.equal(config.ssl, false);
  assert.equal(config.max, 1);
});

test('remote production database cannot disable TLS verification', () => {
  assert.throws(
    () => resolveDatabaseConfig({
      purpose: 'runtime',
      env: {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://db.example/ecm',
        DB_SSL: 'false',
      },
    }),
    /only allowed for loopback databases or NODE_ENV=test/,
  );
});

test('invalid connection URL and unsupported connection purpose fail closed', () => {
  assert.throws(
    () => resolveDatabaseConfig({ purpose: 'runtime', env: { DATABASE_URL: 'not-a-url' } }),
    /Database connection URL is invalid/,
  );
  assert.throws(
    () => resolveDatabaseConfig({ purpose: 'admin', env: localTestEnv }),
    /Unsupported database connection purpose/,
  );
});
