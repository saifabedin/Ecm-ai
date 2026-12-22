require('dotenv').config();
const { assertLocalDbMutationAllowed } = require('./db/mutation-safety.cjs');
assertLocalDbMutationAllowed('fix logs schema');
const pool = require("./db/client.cjs");

async function fixLogsSchema() {
  if (!pool) throw new Error("DATABASE_URL missing — cannot fix schema");
  try {
    console.log("🔧 Fixing logs table schema...");
    await pool.query(`ALTER TABLE logs ADD COLUMN IF NOT EXISTS job_id TEXT`);
    await pool.query(`ALTER TABLE logs ADD COLUMN IF NOT EXISTS tenant_id TEXT`);
    await pool.query(`ALTER TABLE logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()`);
    console.log("✅ Schema fixed successfully — job_id and tenant_id columns added to logs table");
  } finally {
    await pool.end();
  }
}
fixLogsSchema().catch(error => { console.error("❌ Schema fix failed:", error.message); process.exitCode = 1; });
