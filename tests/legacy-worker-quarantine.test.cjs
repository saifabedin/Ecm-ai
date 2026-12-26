'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('legacy BullMQ worker fails closed unless explicitly enabled', () => {
  const workerPath = path.resolve(__dirname, '../backend/queues/worker.cjs');
  const result = spawnSync(process.execPath, [workerPath], {
    encoding: 'utf8',
    timeout: 5000,
    env: {
      ...process.env,
      ECM_ENABLE_LEGACY_BULLMQ_WORKER: 'false'
    }
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /LEGACY_BULLMQ_WORKER_QUARANTINED/);
  assert.match(result.stderr, /legacy tenant_id\/logs\/memory contracts/);
});
