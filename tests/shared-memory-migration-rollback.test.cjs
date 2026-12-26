'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { migrateSharedMemory } = require('../backend/db/migrate-shared-memory.cjs');

test('shared-memory migration rolls back and releases client when DDL fails', async () => {
  const statements = [];
  let released = false;
  const injectedFailure = new Error('simulated disposable-schema DDL failure');
  const client = {
    async query(sql) {
      statements.push(String(sql).trim());
      if (/information_schema\.columns/.test(sql)) return { rows: [] };
      if (/CREATE TABLE IF NOT EXISTS shared_memory/.test(sql)) throw injectedFailure;
      return { rows: [] };
    },
    release() { released = true; },
  };
  const fakePool = { async connect() { return client; } };

  await assert.rejects(() => migrateSharedMemory(fakePool), injectedFailure);
  assert.ok(statements.some(sql => sql === 'BEGIN'));
  assert.ok(statements.some(sql => sql === 'ROLLBACK'));
  assert.equal(statements.includes('COMMIT'), false);
  assert.equal(released, true);
});
