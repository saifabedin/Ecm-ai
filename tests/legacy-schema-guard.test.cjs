const test = require('node:test');
const assert = require('node:assert/strict');
const { isPostgresIntegerColumn } = require('../backend/db/schema-guard.cjs');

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
