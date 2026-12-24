'use strict';

// Close database pools opened by imported application modules. Queue clients
// are created lazily by jobQueue and are not started by pure unit tests.
async function closeTestResources() {
  const dbPath = require.resolve('../../src/config/db.js');
  if (require.cache[dbPath]) {
    const { pool } = require(dbPath);
    if (pool && typeof pool.end === 'function') await pool.end();
  }

  const backendDbPath = require.resolve('../../backend/db/client.cjs');
  if (require.cache[backendDbPath]) {
    const backendPool = require(backendDbPath);
    if (backendPool && typeof backendPool.end === 'function') {
      await backendPool.end();
    } else if (backendPool?.pool && typeof backendPool.pool.end === 'function') {
      await backendPool.pool.end();
    }
  }

  // BullMQ opens Redis connections lazily; close them after integration tests
  // so the Node test runner can exit deterministically.
  const queuePath = require.resolve('../../backend/queues/jobQueue.cjs');
  if (require.cache[queuePath]) {
    const queueModule = require(queuePath);
    if (queueModule.aiJobsQueue) {
      // Disconnect first to interrupt any lingering Redis command, then run
      // BullMQ's normal close path so the test process cannot retain sockets.
      await queueModule.aiJobsQueue.disconnect();
      await queueModule.aiJobsQueue.close();
    }
  }
}

module.exports = { closeTestResources };
