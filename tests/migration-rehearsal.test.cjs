const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Pool } = require('pg');
const { runMigrationSteps } = require('../src/database/migrate.js');

function getDisposableCiDatabaseUrl() {
  if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) return null;
  let parsed;
  try {
    parsed = new URL(process.env.DATABASE_URL);
  } catch {
    return null;
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) ||
      parsed.pathname !== '/ecm_test') return null;
  return process.env.DATABASE_URL;
}

test('disposable PostgreSQL migration rehearsal verifies commit, rollback, and schema reconciliation', {
  skip: !getDisposableCiDatabaseUrl()
    ? 'requires the isolated CI ecm_test PostgreSQL service'
    : false,
}, async () => {
  const pool = new Pool({
    connectionString: getDisposableCiDatabaseUrl(),
    ssl: false,
    max: 1,
  });
  const schema = 'migration_rehearsal_' + randomBytes(6).toString('hex');
  const client = await pool.connect();

  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);

    await runMigrationSteps(client, [
      { name: 'create rehearsal table', sql: 'CREATE TABLE committed_probe (id integer PRIMARY KEY)' },
      { name: 'add rehearsal column', sql: 'ALTER TABLE committed_probe ADD COLUMN tenant_id text NOT NULL' },
    ]);

    const committed = await client.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = 'committed_probe'
      ORDER BY ordinal_position
    `, [schema]);
    assert.deepEqual(committed.rows, [
      { column_name: 'id', data_type: 'integer' },
      { column_name: 'tenant_id', data_type: 'text' },
    ]);

    await assert.rejects(runMigrationSteps(client, [
      { name: 'create object before failure', sql: 'CREATE TABLE rollback_probe (id integer)' },
      { name: 'simulate DDL failure', sql: 'ALTER TABLE rollback_probe ADD COLUMN broken integer NOT NULL; ALTER TABLE missing_rehearsal_table ADD COLUMN broken integer' },
    ]), /does not exist/i);

    const rolledBack = await client.query(
      'SELECT to_regclass($1) AS relation',
      [schema + '.rollback_probe'],
    );
    assert.equal(rolledBack.rows[0].relation, null,
      'DDL preceding a failed migration step must be rolled back');

    // Re-running the same committed migration is expected to fail rather than
    // silently mask a duplicate; the CI workflow separately runs the real
    // idempotent migration twice against the disposable database.
  } finally {
    try {
      await client.query('RESET search_path');
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      client.release();
      await pool.end();
    }
  }
});
