require('../initEnv.cjs');
const { assertLocalDbMutationAllowed } = require('./mutation-safety.cjs');
assertLocalDbMutationAllowed('add embedding column');
const pool = require('./client.cjs');

async function addColumn() {
  if (!pool) return;
  await pool.query(
    `ALTER TABLE memory ADD COLUMN IF NOT EXISTS embedding vector(1536);`
  );
  console.log('✅ embedding column added');
  await pool.end();
}

addColumn().catch(async err => { console.error('❌ addColumn error:', err.message); if (pool) await pool.end().catch(() => {}); process.exitCode = 1; });
