const test = require('node:test');
const assert = require('node:assert/strict');
const { isPostgresIntegerColumn, hasLegacyIntegerIdentitySchema, isTenantOwnershipValue } = require('../backend/db/schema-guard.cjs');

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
