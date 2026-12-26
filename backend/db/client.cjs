const { createDatabasePool } = require('./postgres.cjs');

const pool = createDatabasePool({ purpose: 'runtime' });

pool.on('error', (error) => {
  // Do not log connection strings, credentials, or query parameters.
  console.error('[db] Unexpected PostgreSQL pool error:', error.message);
});

module.exports = pool;
