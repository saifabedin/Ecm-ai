'use strict';

// Close resources created as import-time side effects by application modules.
// Tests must not leave BullMQ/ioredis or PostgreSQL handles keeping Node alive.
async function closeTestResources() {
  const queuePath = require.resolve('../../backend/queues/jobQueue.cjs');
  if (require.cache[queuePath]) {
    const { aiJobsQueue } = require(queuePath);
    if (aiJobsQueue && typeof aiJobsQueue.close === 'function') {
      await aiJobsQueue.close();
    }
  }

  const dbPath = require.resolve('../../src/config/db.js');
  if (require.cache[dbPath]) {
    const { pool } = require(dbPath);
    if (pool && typeof pool.end === 'function') {
      await pool.end();
    }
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
}

module.exports = { closeTestResources };
