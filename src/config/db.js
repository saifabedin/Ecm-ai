const logger = require('../utils/logger');
const { createDatabasePool } = require('../../backend/db/postgres.cjs');

const pool = createDatabasePool({ purpose: 'runtime' });

pool.on('error', (err) => {
  logger.error('Unexpected PostgreSQL pool error', { error: err.message });
});

/**
 * Run a parameterised SQL query scoped to a brand_id.
 * Every query MUST include brand_id in the WHERE clause.
 */
async function query(sql, params = []) {
  const client = await pool.connect();
  try {
    return await client.query(sql, params);
  } finally {
    client.release();
  }
}

/**
 * Run multiple queries in a single transaction.
 */
async function transaction(queries) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const results = [];
    for (const { sql, params } of queries) {
      results.push(await client.query(sql, params || []));
    }
    await client.query('COMMIT');
    return results;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      err.rollbackError = rollbackError;
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { query, transaction, pool };
