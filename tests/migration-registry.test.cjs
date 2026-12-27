const test = require('node:test');
const assert = require('node:assert/strict');
const {
  migrationChecksum,
  validateMigrationList,
  runMigrationRegistry,
} = require('../backend/db/migration-registry.cjs');

function createMockClient() {
  const applied = new Map();
  const executed = [];
  let inTransaction = false;
  return {
    applied,
    executed,
    async query(sql, params = []) {
      const normalized = sql.trim();
      if (normalized.startsWith('CREATE TABLE IF NOT EXISTS public.schema_migrations')) return { rows: [] };
      if (normalized === 'BEGIN') { inTransaction = true; return { rows: [] }; }
      if (normalized === 'COMMIT') { inTransaction = false; return { rows: [] }; }
      if (normalized === 'ROLLBACK') { inTransaction = false; return { rows: [] }; }
      if (normalized.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [] };
      if (normalized.startsWith('SELECT name, checksum FROM public.schema_migrations')) {
        const row = applied.get(params[0] + ':' + params[1]);
        return { rows: row ? [{ ...row }] : [] };
      }
      if (normalized.startsWith('INSERT INTO public.schema_migrations')) {
        applied.set(params[0] + ':' + params[1], { name: params[2], checksum: params[3] });
        return { rows: [] };
      }
      if (normalized === 'INVALID DDL') throw new Error('simulated DDL failure');
      executed.push(normalized);
      return { rows: [] };
    },
    get inTransaction() { return inTransaction; },
  };
}

const baseline = {
  version: 1,
  family: 'uuid-brand',
  name: 'uuid-brand-baseline',
  steps: [
    { name: 'create tenant anchor', sql: 'CREATE TABLE brands (brand_id uuid PRIMARY KEY)' },
    { name: 'create user anchor', sql: 'CREATE TABLE users (user_id uuid PRIMARY KEY)' },
  ],
};

test('migration registry validates contiguous, unique, named versions', () => {
  assert.deepEqual(validateMigrationList([baseline]).map(item => item.version), [1]);
  assert.throws(() => validateMigrationList([{ ...baseline, version: 2 }]), /contiguous/);
  assert.throws(() => validateMigrationList([baseline, baseline]), /Duplicate migration version/);
  assert.throws(() => validateMigrationList([{ ...baseline, steps: [] }]), /named SQL steps/);
});

test('separate schema families may each start at version one', () => {
  const shared = { ...baseline, family: 'shared-memory', name: 'shared-memory-baseline' };
  assert.deepEqual(validateMigrationList([shared, baseline]).map(item => item.family), ['shared-memory', 'uuid-brand']);
});

test('migration checksum is deterministic and changes when SQL changes', () => {
  assert.equal(migrationChecksum(baseline), migrationChecksum({ ...baseline, steps: [...baseline.steps] }));
  assert.notEqual(migrationChecksum(baseline), migrationChecksum({
    ...baseline,
    steps: [{ ...baseline.steps[0], sql: 'CREATE TABLE changed (id integer)' }, baseline.steps[1]],
  }));
});

test('registry applies a version once and skips it on the next run', async () => {
  const client = createMockClient();
  const first = await runMigrationRegistry(client, [baseline]);
  const second = await runMigrationRegistry(client, [baseline]);
  assert.deepEqual(first, { applied: [1], skipped: [] });
  assert.deepEqual(second, { applied: [], skipped: [1] });
  assert.equal(client.executed.length, 2);
  assert.equal(client.applied.size, 1);
  assert.equal(client.inTransaction, false);
});

test('registry rejects edited checksum for an already applied version before running DDL', async () => {
  const client = createMockClient();
  await runMigrationRegistry(client, [baseline]);
  const changed = {
    ...baseline,
    steps: [{ ...baseline.steps[0], sql: 'CREATE TABLE brands (brand_id text)' }, baseline.steps[1]],
  };
  await assert.rejects(runMigrationRegistry(client, [changed]), /Migration drift detected in family uuid-brand at version 1/);
  assert.equal(client.executed.length, 2);
  assert.equal(client.inTransaction, false);
});

test('registry accepts an explicitly allowlisted historical checksum only after schema verification', async () => {
  const client = createMockClient();
  const historicalChecksum = 'a'.repeat(64);
  client.applied.set('uuid-brand:1', {
    name: baseline.name,
    checksum: historicalChecksum,
  });
  let verified = 0;
  const migration = {
    ...baseline,
    acceptedHistoricalChecksums: [historicalChecksum],
    verifyHistoricalState: async (dbClient, row) => {
      assert.equal(dbClient, client);
      assert.equal(row.checksum, historicalChecksum);
      verified += 1;
    },
  };

  const result = await runMigrationRegistry(client, [migration]);
  assert.deepEqual(result, { applied: [], skipped: [1] });
  assert.equal(verified, 1);
  assert.equal(client.executed.length, 0);
  assert.equal(client.inTransaction, false);
});

test('registry refuses a historical checksum when schema verification fails', async () => {
  const client = createMockClient();
  const historicalChecksum = 'b'.repeat(64);
  client.applied.set('uuid-brand:1', {
    name: baseline.name,
    checksum: historicalChecksum,
  });
  const migration = {
    ...baseline,
    acceptedHistoricalChecksums: [historicalChecksum],
    verifyHistoricalState: async () => {
      throw new Error('historical schema fingerprint mismatch');
    },
  };

  await assert.rejects(runMigrationRegistry(client, [migration]), /historical schema fingerprint mismatch/);
  assert.equal(client.executed.length, 0);
  assert.equal(client.inTransaction, false);
});

test('registry requires a schema verifier for accepted historical checksums', () => {
  assert.throws(() => validateMigrationList([{
    ...baseline,
    acceptedHistoricalChecksums: ['c'.repeat(64)],
  }]), /require a schema verification callback/);
});

test('registry rolls back a version when any SQL step fails and does not record it', async () => {
  const client = createMockClient();
  const broken = {
    ...baseline,
    steps: [
      { name: 'create first', sql: 'CREATE TABLE first_probe (id integer)' },
      { name: 'fail', sql: 'INVALID DDL' },
    ],
  };
  await assert.rejects(runMigrationRegistry(client, [broken]), /simulated DDL failure/);
  assert.equal(client.applied.size, 0);
  assert.equal(client.inTransaction, false);
});
