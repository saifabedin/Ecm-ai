const test = require('node:test');
const assert = require('node:assert/strict');
const { runMigrationSteps } = require('../src/database/migrate.js');

test('active migration commits only after every step succeeds', async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      return { rows: [] };
    },
  };

  await runMigrationSteps(client, [
    { name: 'create first object', sql: 'CREATE TABLE rehearsal_one (id integer)' },
    { name: 'create second object', sql: 'CREATE TABLE rehearsal_two (id integer)' },
  ]);

  assert.deepEqual(statements, [
    'BEGIN',
    'CREATE TABLE rehearsal_one (id integer)',
    'CREATE TABLE rehearsal_two (id integer)',
    'COMMIT',
  ]);
});

test('active migration rolls back the complete transaction after a failed step', async () => {
  const statements = [];
  const failure = new Error('simulated DDL failure');
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql === 'INVALID DDL FOR REHEARSAL') throw failure;
      return { rows: [] };
    },
  };

  await assert.rejects(
    runMigrationSteps(client, [
      { name: 'create first object', sql: 'CREATE TABLE rehearsal_one (id integer)' },
      { name: 'failing DDL', sql: 'INVALID DDL FOR REHEARSAL' },
      { name: 'must not execute', sql: 'CREATE TABLE rehearsal_three (id integer)' },
    ]),
    (error) => error === failure,
  );

  assert.deepEqual(statements, [
    'BEGIN',
    'CREATE TABLE rehearsal_one (id integer)',
    'INVALID DDL FOR REHEARSAL',
    'ROLLBACK',
  ]);
});

test('active migration preserves the original DDL error if rollback also fails', async () => {
  const failure = new Error('simulated DDL failure');
  const rollbackFailure = new Error('simulated rollback connection failure');
  const client = {
    async query(sql) {
      if (sql === 'INVALID DDL FOR REHEARSAL') throw failure;
      if (sql === 'ROLLBACK') throw rollbackFailure;
      return { rows: [] };
    },
  };

  await assert.rejects(
    runMigrationSteps(client, [{ name: 'failing DDL', sql: 'INVALID DDL FOR REHEARSAL' }]),
    (error) => {
      assert.equal(error, failure);
      assert.equal(error.rollbackError, rollbackFailure);
      return true;
    },
  );
});
