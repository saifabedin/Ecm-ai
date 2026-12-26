const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveDatabaseConfig } = require('../backend/db/postgres.cjs');

const localTestEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/ecm_test',
  DB_SSL: 'false',
};

test('runtime services require DATABASE_URL', () => {
  assert.throws(() => resolveDatabaseConfig({ purpose: 'runtime', env: { NODE_ENV: 'production' } }), /Missing DATABASE_URL/);
});

test('runtime services use DATABASE_URL and strict TLS for remote production databases', () => {
  const config = resolveDatabaseConfig({
    purpose: 'runtime',
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://runtime:secret@runtime.example/db',
      NEON_DATABASE_URL: 'postgresql://direct:secret@direct.example/db',
    },
  });
  assert.match(config.connectionString, /runtime\\.example/);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
  assert.equal(config.max, 5);
});

test('production migrations require NEON_DATABASE_URL rather than silently using a pooler', () => {
  assert.throws(() => resolveDatabaseConfig({
    purpose: 'migration',
    env: { NODE_ENV: 'production', DATABASE_URL: 'postgresql://pooler.example/db' },
  }), /Missing NEON_DATABASE_URL/);
});

test('migrations may use the loopback disposable database in CI only', () => {
  const config = resolveDatabaseConfig({ purpose: 'migration', env: localTestEnv });
  assert.match(config.connectionString, /127\\.0\\.0\\.1/);
  assert.equal(config.ssl, false);
  assert.equal(config.max, 1);
});

test('test migrations reject remote DATABASE_URL even when TLS is enabled', () => {
  assert.throws(() => resolveDatabaseConfig({
    purpose: 'migration',
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://remote.example/ecm',
    },
  }), /Test migrations may only use loopback PostgreSQL databases/);
});

test('test migrations reject a remote NEON_DATABASE_URL as well', () => {
  assert.throws(() => resolveDatabaseConfig({
    purpose: 'migration',
    env: {
      NODE_ENV: 'test',
      NEON_DATABASE_URL: 'postgresql://direct.neon.example/ecm',
      DATABASE_URL: 'postgresql://127.0.0.1/ecm_test',
    },
  }), /Test migrations may only use loopback PostgreSQL databases/);
});

test('migrations prefer the direct Neon URL when configured', () => {
  const config = resolveDatabaseConfig({
    purpose: 'migration',
    env: {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://pooler.example/db',
      NEON_DATABASE_URL: 'postgresql://direct.example/db',
    },
  });
  assert.match(config.connectionString, /direct\\.example/);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
});

test('local seed may use DATABASE_URL but remains subject to the local mutation guard', () => {
  const config = resolveDatabaseConfig({
    purpose: 'seed',
    env: { NODE_ENV: 'development', DATABASE_URL: 'postgresql://test:test@localhost:5432/ecm' },
  });
  assert.equal(config.ssl, false);
  assert.equal(config.max, 1);
});

test('remote production databases cannot disable TLS verification', () => {
  assert.throws(() => resolveDatabaseConfig({
    purpose: 'runtime',
    env: { NODE_ENV: 'production', DATABASE_URL: 'postgresql://db.example/ecm', DB_SSL: 'false' },
  }), /only allowed for loopback databases/);
});

test('pool overrides cannot replace the selected URL or weaken TLS', () => {
  const config = resolveDatabaseConfig({
    purpose: 'runtime',
    env: { NODE_ENV: 'production', DATABASE_URL: 'postgresql://db.example/ecm' },
    overrides: { ssl: false, connectionString: 'postgresql://other.example/ecm', max: 8 },
  });
  assert.match(config.connectionString, /db\\.example/);
  assert.deepEqual(config.ssl, { rejectUnauthorized: true });
  assert.equal(config.max, 8);
  assert.throws(() => resolveDatabaseConfig({
    purpose: 'runtime',
    env: { NODE_ENV: 'test', DATABASE_URL: 'postgresql://127.0.0.1/ecm' },
    overrides: { max: 0 },
  }), /max must be an integer/);
});

test('test processes also cannot disable TLS for a remote database', () => {
  assert.throws(() => resolveDatabaseConfig({
    purpose: 'runtime',
    env: { NODE_ENV: 'test', DATABASE_URL: 'postgresql://db.example/ecm', DB_SSL: 'false' },
  }), /only allowed for loopback databases/);
});

test('invalid URLs and unsupported connection purposes fail closed', () => {
  assert.throws(() => resolveDatabaseConfig({ purpose: 'runtime', env: { DATABASE_URL: 'not-a-url' } }), /Database connection URL is invalid/);
  assert.throws(() => resolveDatabaseConfig({ purpose: 'runtime', env: { DATABASE_URL: 'https://db.example/ecm' } }), /must use PostgreSQL protocol/);
  assert.throws(() => resolveDatabaseConfig({ purpose: 'admin', env: localTestEnv }), /Unsupported database connection purpose/);
});

test('API, worker, active migration, seed and legacy migration CLIs share the contract module', () => {
  const files = [
    'src/config/db.js',
    'backend/db/client.cjs',
    'src/database/migrate.js',
    'src/database/seed.js',
    'backend/db/migrate.cjs',
    'backend/db/migrate-shared-memory.cjs',
    'backend/db/migrate-auth.cjs',
    'backend/db/migrate-saas.cjs',
    'backend/db/migrate-brand-kit.cjs',
  ];
  for (const relativePath of files) {
    const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    assert.match(source, /postgres\\.cjs/, relativePath);
    assert.doesNotMatch(source, /new Pool\\s*\\(/, relativePath);
  }
});
