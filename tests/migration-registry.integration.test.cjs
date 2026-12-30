const test = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { steps: uuidSteps } = require('../src/database/migrate.js');
const { steps: sharedMemorySteps } = require('../backend/db/migrate-shared-memory.cjs');
const { migrationChecksum, runMigrationRegistry } = require('../backend/db/migration-registry.cjs');
const { steps: agencyAdsSteps, forwardSteps: agencyAdsForwardSteps } = require('../backend/db/agency-ads-migrations.cjs');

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
      steps: uuidSteps,
    }));

    const result = await runMigrationRegistry(client, [
      { family: 'uuid-brand', version: 1, name: 'uuid-brand-baseline', steps: uuidSteps },
    ]);
    assert.deepEqual(result, { applied: [], skipped: [1] });

    const shared = await client.query(
      'SELECT version, name, checksum FROM public.schema_migrations WHERE family = $1 AND version = $2',
      ['shared-memory', 1],
    );
    assert.equal(shared.rows.length, 1);
    assert.equal(shared.rows[0].name, 'shared-memory-baseline');
    assert.equal(shared.rows[0].checksum, migrationChecksum({
      family: 'shared-memory',
      version: 1,
      name: 'shared-memory-baseline',
      steps: sharedMemorySteps,
    }));
    const sharedResult = await runMigrationRegistry(client, [
      { family: 'shared-memory', version: 1, name: 'shared-memory-baseline', steps: sharedMemorySteps },
    ]);
    assert.deepEqual(sharedResult, { applied: [], skipped: [1] });
  } finally {
    client.release();
    await pool.end();
  }
});

test('agency Meta schema migration is registered, constrained and idempotent', {
  skip: !getDisposableCiDatabaseUrl() ? 'requires the isolated CI ecm_test PostgreSQL service' : false,
}, async () => {
  const pool = new Pool({ connectionString: getDisposableCiDatabaseUrl(), ssl: false, max: 1 });
  const client = await pool.connect();
  const migration = {
    family: 'zzzzz-agency-ads',
    version: 1,
    name: 'isolated-agency-meta-connections-and-client-assignments',
    steps: agencyAdsSteps,
  };
  try {
    const first = await runMigrationRegistry(client, [migration]);
    assert.deepEqual(first, { applied: [], skipped: [1] },
      'the full application migration must have registered the agency schema already');

    const registered = await client.query(
      'SELECT name, checksum FROM public.schema_migrations WHERE family = $1 AND version = 1',
      [migration.family],
    );
    assert.equal(registered.rows.length, 1);
    assert.equal(registered.rows[0].name, migration.name);
    assert.equal(registered.rows[0].checksum, migrationChecksum(migration));

    const tables = await client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [[
        'agency_workspaces',
        'agency_meta_connections',
        'agency_meta_oauth_states',
        'agency_meta_oauth_pending',
        'agency_meta_ad_accounts',
        'agency_ad_account_assignments',
        'agency_meta_audit_events',
      ]],
    );
    assert.deepEqual(tables.rows.map(row => row.table_name).sort(), [
      'agency_ad_account_assignments',
      'agency_meta_ad_accounts',
      'agency_meta_audit_events',
      'agency_meta_connections',
      'agency_meta_oauth_pending',
      'agency_meta_oauth_states',
      'agency_workspaces',
    ]);

    const indexes = await client.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = 'idx_agency_ad_account_one_active_client'`,
    );
    assert.equal(indexes.rowCount, 1);

    const agencyOAuthColumns = await client.query(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [['agency_meta_oauth_states', 'agency_meta_oauth_pending']],
    );
    const columnSet = new Set(agencyOAuthColumns.rows.map(row => `${row.table_name}.${row.column_name}`));
    for (const column of [
      'agency_meta_oauth_states.state_hash',
      'agency_meta_oauth_states.agency_id',
      'agency_meta_oauth_states.owner_brand_id',
      'agency_meta_oauth_states.user_id',
      'agency_meta_oauth_states.browser_nonce_hash',
      'agency_meta_oauth_states.consumed_at',
      'agency_meta_oauth_states.expires_at',
      'agency_meta_oauth_pending.ticket_hash',
      'agency_meta_oauth_pending.access_token_ciphertext',
      'agency_meta_oauth_pending.access_token_iv',
      'agency_meta_oauth_pending.access_token_tag',
      'agency_meta_oauth_pending.consumed_at',
      'agency_meta_oauth_pending.expires_at',
    ]) assert.equal(columnSet.has(column), true, `missing agency OAuth column: ${column}`);

    const second = await runMigrationRegistry(client, [migration]);
    assert.deepEqual(second, { applied: [], skipped: [1] });

    const forwardMigration = {
      family: 'zzzzz-agency-ads',
      version: 2,
      name: 'prevent-concurrent-pending-agency-ad-account-assignments',
      steps: agencyAdsForwardSteps,
    };
    const forward = await runMigrationRegistry(client, [migration, forwardMigration]);
    assert.deepEqual(forward, { applied: [], skipped: [1, 2] },
      'the full application migration must have registered agency assignment v2 already');
    const assignmentIndex = await client.query(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = 'idx_agency_ad_account_one_active_client'`,
    );
    assert.equal(assignmentIndex.rowCount, 1);
    const normalizedPredicate = assignmentIndex.rows[0].indexdef.toLowerCase();
    assert.match(normalizedPredicate, /pending/);
    assert.match(normalizedPredicate, /active/);
    assert.match(normalizedPredicate, /where/);
    const forwardAgain = await runMigrationRegistry(client, [migration, forwardMigration]);
    assert.deepEqual(forwardAgain, { applied: [], skipped: [1, 2] });
  } finally {
    client.release();
    await pool.end();
  }
});

