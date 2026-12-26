require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const { createDatabasePool } = require('../../backend/db/postgres.cjs');
const { assertDatabaseSchemaContract } = require('../../backend/db/schema-contract.cjs');

async function verifySchema() {
  const pool = createDatabasePool({ purpose: 'migration' });
  const client = await pool.connect();
  try {
    await assertDatabaseSchemaContract(client);
    console.log('[schema] Required tables, columns, types, tenant constraints, foreign keys and indexes verified.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  verifySchema().catch(error => {
    console.error('[schema] Verification failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { verifySchema };
