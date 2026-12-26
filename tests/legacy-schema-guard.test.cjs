const test = require('node:test');
const assert = require('node:assert/strict');
const { isPostgresIntegerColumn, hasLegacyIntegerIdentitySchema, isTenantOwnershipValue, hasCompatibleSharedMemorySchema, hasLegacyMemoryOwnershipSchema } = require('../backend/db/schema-guard.cjs');

test('legacy migration schema guard accepts PostgreSQL integer columns', () => {
  assert.equal(isPostgresIntegerColumn({ data_type: 'integer', udt_name: 'int4' }), true);
});

test('legacy migration schema guard rejects UUID tenant identifiers', () => {
  assert.equal(isPostgresIntegerColumn({ data_type: 'uuid', udt_name: 'uuid' }), false);
});

test('legacy migration schema guard rejects text and missing identifiers', () => {
  assert.equal(isPostgresIntegerColumn({ data_type: 'text', udt_name: 'text' }), false);
  assert.equal(isPostgresIntegerColumn(null), false);
  assert.equal(isPostgresIntegerColumn(undefined), false);
});

test('legacy migration identity preflight accepts the complete integer identity shape', () => {
  assert.equal(hasLegacyIntegerIdentitySchema([
    { table_name: 'users', column_name: 'id', data_type: 'integer', udt_name: 'int4' },
    { table_name: 'users', column_name: 'tenant_id', data_type: 'integer', udt_name: 'int4' },
    { table_name: 'tenants', column_name: 'id', data_type: 'integer', udt_name: 'int4' }
  ]), true);
});

test('legacy migration identity preflight rejects UUID, text, and incomplete identity shapes', () => {
  const valid = [
    { table_name: 'users', column_name: 'id', data_type: 'integer', udt_name: 'int4' },
    { table_name: 'users', column_name: 'tenant_id', data_type: 'integer', udt_name: 'int4' },
    { table_name: 'tenants', column_name: 'id', data_type: 'integer', udt_name: 'int4' }
  ];
  assert.equal(hasLegacyIntegerIdentitySchema(valid.map((column, index) =>
    index === 2 ? { ...column, data_type: 'uuid', udt_name: 'uuid' } : column
  )), false);
  assert.equal(hasLegacyIntegerIdentitySchema(valid.map((column, index) =>
    index === 1 ? { ...column, data_type: 'text', udt_name: 'text' } : column
  )), false);
  assert.equal(hasLegacyIntegerIdentitySchema(valid.slice(0, 2)), false);
  assert.equal(hasLegacyIntegerIdentitySchema(null), false);
});

test('tenant ownership guard rejects null, blank, global, and default sentinels', () => {
  for (const value of [null, undefined, '', '   ', 'global', ' GLOBAL ', 'default', ' Default ']) {
    assert.equal(isTenantOwnershipValue(value), false, String(value));
  }
});

test('tenant ownership guard accepts concrete tenant identifiers', () => {
  assert.equal(isTenantOwnershipValue(42), true);
  assert.equal(isTenantOwnershipValue('tenant-a'), true);
  assert.equal(isTenantOwnershipValue('brand_123'), true);
});

test('shared-memory schema guard accepts the complete required PostgreSQL shape', () => {
  const columns = [
    ['id', 'uuid', 'uuid'],
    ['agent_id', 'text', 'text'],
    ['agent_name', 'text', 'text'],
    ['memory_type', 'text', 'text'],
    ['title', 'text', 'text'],
    ['content', 'jsonb', 'jsonb'],
    ['confidence', 'numeric', 'numeric'],
    ['related_graph_nodes', 'ARRAY', '_text'],
    ['tags', 'ARRAY', '_text'],
    ['parent_id', 'uuid', 'uuid'],
    ['embedding', 'USER-DEFINED', 'vector'],
    ['tenant_id', 'text', 'text'],
    ['created_at', 'timestamp with time zone', 'timestamptz'],
    ['updated_at', 'timestamp with time zone', 'timestamptz']
  ].map(([column_name, data_type, udt_name]) => ({ column_name, data_type, udt_name }));
  assert.equal(hasCompatibleSharedMemorySchema(columns), true);
});

test('shared-memory schema guard rejects missing or incompatible column types', () => {
  const columns = [
    ['id', 'uuid', 'uuid'],
    ['agent_id', 'text', 'text'],
    ['agent_name', 'text', 'text'],
    ['memory_type', 'text', 'text'],
    ['title', 'text', 'text'],
    ['content', 'jsonb', 'jsonb'],
    ['confidence', 'numeric', 'numeric'],
    ['related_graph_nodes', 'ARRAY', '_text'],
    ['tags', 'ARRAY', '_text'],
    ['parent_id', 'uuid', 'uuid'],
    ['embedding', 'USER-DEFINED', 'vector'],
    ['tenant_id', 'text', 'text'],
    ['created_at', 'timestamp with time zone', 'timestamptz'],
    ['updated_at', 'timestamp with time zone', 'timestamptz']
  ].map(([column_name, data_type, udt_name]) => ({ column_name, data_type, udt_name }));
  assert.equal(hasCompatibleSharedMemorySchema(columns.slice(1)), false);
  assert.equal(hasCompatibleSharedMemorySchema(columns.map(column =>
    column.column_name === 'tenant_id' ? { ...column, data_type: 'uuid', udt_name: 'uuid' } : column
  )), false);
  assert.equal(hasCompatibleSharedMemorySchema(null), false);
});


test('shared-memory migration preflight rejects blank tenant IDs before DDL', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(
    path.join(__dirname, '../backend/db/migrate-shared-memory.cjs'),
    'utf8'
  );
  assert.match(migration, /BTRIM\(tenant_id::text\)\s*=\s*''/);
  assert.match(migration, /LOWER\(BTRIM\(tenant_id::text\)\)\s+IN\s*\('global',\s*'default'\)/);
});


test('legacy memory ownership guard accepts compatible tenant-owned memory schema', () => {
  assert.equal(hasLegacyMemoryOwnershipSchema([
    { column_name: 'id', data_type: 'integer', udt_name: 'int4' },
    { column_name: 'tenant_id', data_type: 'text', udt_name: 'text' },
    { column_name: 'type', data_type: 'text', udt_name: 'text' },
    { column_name: 'data', data_type: 'jsonb', udt_name: 'jsonb' }
  ]), true);
});

test('legacy memory ownership guard rejects missing or incompatible tenant identity columns', () => {
  const valid = [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4' },
    { column_name: 'tenant_id', data_type: 'text', udt_name: 'text' },
    { column_name: 'type', data_type: 'text', udt_name: 'text' },
    { column_name: 'data', data_type: 'jsonb', udt_name: 'jsonb' }
  ];
  assert.equal(hasLegacyMemoryOwnershipSchema(valid.filter(c => c.column_name !== 'tenant_id')), false);
  assert.equal(hasLegacyMemoryOwnershipSchema(valid.map(c => c.column_name === 'tenant_id' ? { ...c, data_type: 'uuid', udt_name: 'uuid' } : c)), false);
  assert.equal(hasLegacyMemoryOwnershipSchema(valid.map(c => c.column_name === 'id' ? { ...c, data_type: 'uuid', udt_name: 'uuid' } : c)), false);
});

test('legacy migration blocks existing memory rows without a matching tenant before DDL', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(path.join(__dirname, '../backend/db/migrate.cjs'), 'utf8');
  assert.ok(migration.includes('FROM memory m'));
  assert.ok(migration.includes('m.tenant_id IS NULL'));
  assert.ok(migration.includes('NOT EXISTS ('));
  assert.ok(migration.includes('SELECT 1 FROM tenants t'));
  assert.ok(migration.includes('Quarantine and reconcile ownership from trusted evidence before migration'));
});


test('legacy migration uses one checked-out client and rolls back DDL failures', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(path.join(__dirname, '../backend/db/migrate.cjs'), 'utf8');
  assert.ok(migration.includes('const client = await pool.connect()'));
  assert.ok(migration.includes('await client.query("BEGIN")'));
  assert.ok(migration.includes('await client.query("COMMIT")'));
  assert.ok(migration.includes('await client.query("ROLLBACK")'));
  assert.ok(migration.includes('client.release()'));
  assert.equal(migration.includes('await pool.query('), false);
});


test('shared-memory migration uses one transaction and rolls back DDL failures', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(path.join(__dirname, '../backend/db/migrate-shared-memory.cjs'), 'utf8');
  assert.ok(migration.includes('const client = await poolOverride.connect()'));
  assert.ok(migration.includes('await client.query("BEGIN")'));
  assert.ok(migration.includes('await client.query("COMMIT")'));
  assert.ok(migration.includes('await client.query("ROLLBACK")'));
  assert.ok(migration.includes('client.release()'));
  assert.equal(migration.includes('await pool.query('), false);
});


test('both memory migrations enforce concrete tenant IDs at the database layer', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const legacy = fs.readFileSync(path.join(__dirname, '../backend/db/migrate.cjs'), 'utf8');
  const shared = fs.readFileSync(path.join(__dirname, '../backend/db/migrate-shared-memory.cjs'), 'utf8');
  for (const migration of [legacy, shared]) {
    assert.match(migration, /ALTER COLUMN tenant_id DROP DEFAULT/);
    assert.match(migration, /ALTER COLUMN tenant_id SET NOT NULL/);
    assert.match(migration, /CHECK \(BTRIM\(tenant_id\) <> '' AND LOWER\(BTRIM\(tenant_id\)\) NOT IN \('global', 'default'\)\)/);
  }
});
