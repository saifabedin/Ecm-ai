const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CORE_CONTRACT,
  REQUIRED_INDEXES,
  REQUIRED_CONSTRAINTS,
  REQUIRED_DEFINITIONS,
  validateSchemaSnapshot,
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
    definition: 'PRIMARY KEY (id)',
  }));
  for (const item of REQUIRED_DEFINITIONS) {
    constraints.push({
      table_name: item.table,
      constraint_name: 'fixture_' + constraints.length,
      definition: item.contains,
    });
  }
  constraints.push({
    table_name: 'shared_memory',
    constraint_name: 'shared_memory_tenant_id_real_check',
    definition: "CHECK (btrim(tenant_id) <> '' AND lower(btrim(tenant_id)) NOT IN ('global', 'default'))",
  });
  return { columns, indexes: [...REQUIRED_INDEXES], constraints };
}

test('schema contract accepts required column types, nullability, indexes and tenant constraints', () => {
  assert.deepEqual(validateSchemaSnapshot(validSnapshot()), []);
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
