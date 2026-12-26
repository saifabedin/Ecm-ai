const dotenv = require('dotenv');
const { join } = require('path');

// Load .env from backend directory FIRST
dotenv.config({ path: join(__dirname, '../.env') });

const { createDatabasePool } = require('./postgres.cjs');
const { assertLegacyIntegerMigrationAllowed } = require('./legacy-migration-guard.cjs');
const pool = createDatabasePool({ purpose: 'migration' });
const { hasLegacyIntegerIdentitySchema, hasLegacyMemoryOwnershipSchema } = require('./schema-guard.cjs');

async function migrate() {
  assertLegacyIntegerMigrationAllowed();
  if (!pool) {
    console.log("⚠️ Database disabled - skipping migration");
    return;
  }

  const client = await pool.connect();
  let transactionStarted = false;
  try {
    // These legacy tables reference integer users/tenants. Check the full
    // prerequisite shape before issuing any DDL to avoid partial schema damage.
    const schema = await client.query(`
      SELECT table_name, column_name, data_type, udt_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('users', 'tenants', 'memory')
    `);
    const columns = new Map();
    for (const row of schema.rows) {
      if (!columns.has(row.table_name)) columns.set(row.table_name, new Set());
      columns.get(row.table_name).add(row.column_name);
    }
    const users = columns.get('users');
    const tenants = columns.get('tenants');
    if (!users || !users.has('id') || !users.has('tenant_id') || users.has('user_id') || users.has('brand_id') || !tenants || !tenants.has('id') || !hasLegacyIntegerIdentitySchema(schema.rows)) {
      throw new Error('Blocked legacy migration: expected PostgreSQL integer/int4 types for users.id, users.tenant_id, and tenants.id, with no UUID-brand identity columns. Inspect and reconcile the live schema before migrating.');
    }

    // Existing memory rows must resolve to a real integer tenant before any DDL.
    // Never let legacy, unknown, blank, or sentinel tenant values survive into a migration.
    const memoryColumns = schema.rows.filter(row => row.table_name === 'memory');
    if (memoryColumns.length) {
      if (!hasLegacyMemoryOwnershipSchema(memoryColumns)) {
        throw new Error('Blocked legacy migration: existing memory table has an incompatible identity/ownership schema. Reconcile it before migration.');
      }
      const unownedMemory = await client.query(`
        SELECT COUNT(*)::int AS count
        FROM memory m
        WHERE m.tenant_id IS NULL
          OR BTRIM(m.tenant_id::text) = ''
          OR LOWER(BTRIM(m.tenant_id::text)) IN ('global', 'default')
          OR NOT EXISTS (
            SELECT 1 FROM tenants t
            WHERE t.id::text = BTRIM(m.tenant_id::text)
          )
      `);
      if (unownedMemory.rows[0].count > 0) {
        throw new Error('Blocked legacy migration: memory contains tenant IDs without a matching public.tenants.id. Quarantine and reconcile ownership from trusted evidence before migration.');
      }
    }

    const logsTenant = await client.query(`
      SELECT column_default
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'logs'
        AND column_name = 'tenant_id'
    `);
    if (logsTenant.rows[0]?.column_default &&
        /default/i.test(logsTenant.rows[0].column_default)) {
      throw new Error('Blocked legacy migration: logs.tenant_id has a fallback default. Reconcile log ownership and remove the default before migration.');
    }
    if (logsTenant.rows.length) {
      const unownedLogs = await client.query(`
        SELECT COUNT(*)::int AS count
        FROM logs
        WHERE tenant_id IS NULL OR LOWER(tenant_id::text) IN ('global', 'default')
      `);
      if (unownedLogs.rows[0].count > 0) {
        throw new Error('Blocked legacy migration: logs contains unowned/null/global/default tenant rows. Quarantine and reconcile them before migration.');
      }
    }

    console.log("🔄 Running database migration...");
    await client.query("BEGIN");
    transactionStarted = true;

    // Create agent_runs table
    await client.query(`
      CREATE TABLE IF NOT EXISTS agent_runs (
        id SERIAL PRIMARY KEY,
        job_id TEXT NOT NULL,
        input JSONB,
        output JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Create memory table
    await client.query(`
      CREATE TABLE IF NOT EXISTS memory (
        id SERIAL PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        type TEXT NOT NULL,
        data JSONB,
        key TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`ALTER TABLE memory ALTER COLUMN tenant_id DROP DEFAULT;`);
    await client.query(`ALTER TABLE memory ALTER COLUMN tenant_id SET NOT NULL;`);
    await client.query(`
      DO $
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.memory'::regclass
            AND conname = 'memory_tenant_id_real_check'
        ) THEN
          ALTER TABLE public.memory
            ADD CONSTRAINT memory_tenant_id_real_check
            CHECK (BTRIM(tenant_id) <> '' AND LOWER(BTRIM(tenant_id)) NOT IN ('global', 'default'));
        END IF;
      END $;
    `);

    await client.query(`CREATE EXTENSION IF NOT EXISTS vector;`);
// Create logs table
    await client.query(`
      CREATE TABLE IF NOT EXISTS logs (
        id SERIAL PRIMARY KEY,
        job_id TEXT NOT NULL,
        engine TEXT NOT NULL,
        status TEXT NOT NULL,
        tenant_id TEXT,
        input JSONB,
        output JSONB,
        error TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Add tenant_id column if it doesn't exist (for existing tables)
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='logs' AND column_name='tenant_id') THEN
          ALTER TABLE logs ADD COLUMN tenant_id TEXT;
        END IF;
      END $$;
    `);
    
    // Create scheduled_posts table
    await client.query(`
      CREATE TABLE IF NOT EXISTS scheduled_posts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        platform VARCHAR(50) NOT NULL CHECK (platform IN ('instagram', 'tiktok', 'facebook')),
        caption TEXT NOT NULL,
        scheduled_date DATE NOT NULL,
        scheduled_time TIME NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'published', 'failed', 'cancelled')),
        media_url TEXT,
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    
    // Create content_drafts table
    await client.query(`
      CREATE TABLE IF NOT EXISTS content_drafts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        platform VARCHAR(50) NOT NULL CHECK (platform IN ('instagram', 'tiktok', 'facebook')),
        caption TEXT NOT NULL,
        hook TEXT,
        body TEXT,
        cta TEXT,
        hashtags TEXT,
        script TEXT,
        hook_variations JSONB DEFAULT '[]',
        clinic_name VARCHAR(255),
        location VARCHAR(255),
        audience VARCHAR(50),
        goal VARCHAR(50),
        tone VARCHAR(50),
        avatar_image TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'archived')),
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Create indexes for scheduled_posts
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_scheduled_posts_user_date ON scheduled_posts(user_id, scheduled_date);
      CREATE INDEX IF NOT EXISTS idx_scheduled_posts_status ON scheduled_posts(status);
      CREATE INDEX IF NOT EXISTS idx_scheduled_posts_platform ON scheduled_posts(platform);
    `);

    // Create campaigns table
    await client.query(`
      CREATE TABLE IF NOT EXISTS campaigns (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        platform VARCHAR(50) NOT NULL CHECK (platform IN ('instagram', 'tiktok', 'facebook', 'google')),
        budget DECIMAL(10, 2) DEFAULT 0.00,
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'archived')),
        start_date DATE,
        end_date DATE,
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Create indexes for campaigns
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_campaigns_user_status ON campaigns(user_id, status);
      CREATE INDEX IF NOT EXISTS idx_campaigns_platform ON campaigns(platform);
      CREATE INDEX IF NOT EXISTS idx_campaigns_created ON campaigns(created_at DESC);
    `);

    await client.query("COMMIT");
    transactionStarted = false;
    console.log("✅ Migration completed successfully");
  } catch (err) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        err.rollbackError = rollbackError;
      }
    }
    console.error("❌ Migration failed:", err.message);
    throw err;
  } finally {
    client.release();
  }
}

// Run migration if called directly
if (require.main === module) {
  migrate()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}

module.exports = { migrate };
