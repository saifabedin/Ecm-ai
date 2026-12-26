const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { steps } = require('../src/database/migrate.js');
const { migrationChecksum, runMigrationRegistry } = require('../backend/db/migration-registry.cjs');

function getDisposableCiDatabaseUrl() {
  if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) return null;
  try {
    const url = new URL(process.env.DATABASE_URL);
    if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname) || url.pathname !== '/ecm_test') return null;
    return process.env.DATABASE_URL;
  } catch {
    return null;
  }
}

test('active UUID-brand migration is registered with a stable checksum and is idempotently skipped', {
  skip: !getDisposableCiDatabaseUrl() ? 'requires the isolated CI ecm_test PostgreSQL service' : false,
}, async () => {
  const pool = new Pool({ connectionString: getDisposableCiDatabaseUrl(), ssl: false, max: 1 });
  const client = await pool.connect();
  try {
    const registered = await client.query(
      'SELECT version, name, checksum FROM public.schema_migrations WHERE family = $1 AND version = $2',
      ['uuid-brand', 1],
    );
    assert.equal(registered.rows.length, 1);
    assert.equal(registered.rows[0].name, 'uuid-brand-baseline');
    assert.equal(registered.rows[0].checksum, migrationChecksum({
      family: 'uuid-brand',
      version: 1,
      name: 'uuid-brand-baseline',
      steps,
    }));

    const result = await runMigrationRegistry(client, [
      { family: 'uuid-brand', version: 1, name: 'uuid-brand-baseline', steps },
    ]);
    assert.deepEqual(result, { applied: [], skipped: [1] });
  } finally {
    client.release();
    await pool.end();
  }
});
