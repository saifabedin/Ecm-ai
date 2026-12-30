const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CORE_CONTRACT,
  REQUIRED_INDEXES,
  REQUIRED_CONSTRAINTS,
  REQUIRED_DEFINITIONS,
  validateSchemaSnapshot,
  assertExistingColumnTypes,
  assertExistingConstraintContract,
} = require('../backend/db/schema-contract.cjs');

function validSnapshot() {
  const columns = [];
  for (const [table_name, fields] of Object.entries(CORE_CONTRACT)) {
    for (const [column_name, [data_type, udt_name, is_nullable]] of Object.entries(fields)) {
      columns.push({ table_name, column_name, data_type, udt_name, is_nullable });
    }
  }
  const constraints = REQUIRED_CONSTRAINTS.map(item => ({
    table_name: item.table,
    constraint_name: item.name,
    definition: item.name === 'shared_memory_tenant_id_real_check'
      ? "CHECK (btrim(tenant_id) <> '' AND lower(btrim(tenant_id)) NOT IN ('global', 'default'))"
      : 'PRIMARY KEY (id)',
  }));
  for (const item of REQUIRED_DEFINITIONS) {
    constraints.push({
      table_name: item.table,
      constraint_name: 'fixture_' + constraints.length,
      definition: item.contains,
    });
  }
  return { columns, indexes: [...REQUIRED_INDEXES], constraints };
}

test('schema contract accepts required column types, nullability, indexes and tenant constraints', () => {
  assert.deepEqual(validateSchemaSnapshot(validSnapshot()), []);
});

test('schema contract can verify one migration domain without requiring unrelated tables', () => {
  const snapshot = validSnapshot();
  const uuidTables = ['brands', 'users', 'engine_jobs', 'agent_logs', 'commands'];
  snapshot.columns = snapshot.columns.filter(column => uuidTables.includes(column.table_name));
  snapshot.constraints = snapshot.constraints.filter(item => uuidTables.includes(item.table_name));
  snapshot.indexes = snapshot.indexes.filter(name =>
    name.startsWith('idx_brands_') || name.startsWith('idx_users_') ||
    name.startsWith('idx_engine_jobs_') || name.startsWith('idx_agent_logs_') ||
    name.startsWith('idx_commands_'));
  assert.deepEqual(validateSchemaSnapshot(snapshot, uuidTables), []);
});

test('domain schema verification still detects missing indexes within the selected domain', () => {
  const snapshot = validSnapshot();
  const uuidTables = ['brands', 'users', 'engine_jobs', 'agent_logs', 'commands'];
  snapshot.indexes = snapshot.indexes.filter(name => name !== 'idx_engine_jobs_status');
  const errors = validateSchemaSnapshot(snapshot, uuidTables);
  assert.ok(errors.some(error => error.includes('Missing required index idx_engine_jobs_status')));
});

test('schema contract detects missing columns, incompatible types and nullable tenant IDs', () => {
  const snapshot = validSnapshot();
  snapshot.columns = snapshot.columns.filter(column => column.table_name !== 'users' || column.column_name !== 'brand_id');
  snapshot.columns.find(column => column.table_name === 'shared_memory' && column.column_name === 'tenant_id').is_nullable = 'YES';
  snapshot.columns.find(column => column.table_name === 'brands' && column.column_name === 'brand_id').udt_name = 'text';
  const errors = validateSchemaSnapshot(snapshot);
  assert.ok(errors.some(error => error.includes('Missing required column users.brand_id')));
  assert.ok(errors.some(error => error.includes('Incompatible column shared_memory.tenant_id')));
  assert.ok(errors.some(error => error.includes('Incompatible column brands.brand_id')));
});

test('schema contract detects missing indexes, foreign keys and global/default tenant check', () => {
  const snapshot = validSnapshot();
  snapshot.indexes = snapshot.indexes.filter(name => name !== 'idx_shared_memory_tenant');
  snapshot.constraints = snapshot.constraints.filter(item =>
    !(item.table_name === 'memory_references' && item.definition.includes('UNIQUE')));
  snapshot.constraints.find(item => item.constraint_name === 'shared_memory_tenant_id_real_check').definition = "CHECK (btrim(tenant_id) <> '')";
  const errors = validateSchemaSnapshot(snapshot);
  assert.ok(errors.some(error => error.includes('Missing required index idx_shared_memory_tenant')));
  assert.ok(errors.some(error => error.includes('Missing required constraint definition on memory_references')));
  assert.ok(errors.some(error => error.includes('does not reject both global and default')));
});


test('pre-DDL drift preflight rejects incompatible existing PostgreSQL column types', async () => {
  const client = {
    async query() {
      return { rows: [
        { table_name: 'brands', column_name: 'brand_id', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
      ] };
    },
  };
  await assert.rejects(assertExistingColumnTypes(client), /preflight failed before DDL/);
});

test('pre-DDL drift preflight allows absent tables and additive columns for migrations to create', async () => {
  const client = {
    async query() {
      return { rows: [
        { table_name: 'brands', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
        { table_name: 'brands', column_name: 'name', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
        { table_name: 'brands', column_name: 'domain', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'YES' },
        { table_name: 'brands', column_name: 'is_active', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
        { table_name: 'brands', column_name: 'created_at', data_type: 'timestamp with time zone', udt_name: 'timestamptz', is_nullable: 'NO' },
      ] };
    },
  };
  await assert.doesNotReject(assertExistingColumnTypes(client));
});


test('pre-DDL constraint preflight rejects missing tenant foreign keys on existing tables', async () => {
  const client = { async query() { return { rows: [
    { table_name: 'users', constraint_name: 'users_pkey', definition: 'PRIMARY KEY (user_id)' },
  ] }; } };
  await assert.rejects(assertExistingConstraintContract(client, ['users']), /constraint preflight failed before DDL/);
});

test('pre-DDL constraint preflight rejects an existing weak global-memory check', async () => {
  const client = { async query() { return { rows: [
    { table_name: 'shared_memory', constraint_name: 'shared_memory_tenant_id_real_check', definition: "CHECK (btrim(tenant_id) <> '' AND lower(tenant_id) <> 'global')" },
  ] }; } };
  await assert.rejects(assertExistingConstraintContract(client, ['shared_memory']), /does not reject global and default/);
});
