// backend/db/migrate-saas.cjs
const dotenv = require('dotenv');
const { join } = require('path');
dotenv.config({ path: join(__dirname, '../.env') });

const { createDatabasePool } = require('./postgres.cjs');
const { assertLegacyIntegerMigrationAllowed } = require('./legacy-migration-guard.cjs');
const pool = createDatabasePool({ purpose: 'migration' });
const { isPostgresIntegerColumn } = require('./schema-guard.cjs');

async function migrateSaas() {
  assertLegacyIntegerMigrationAllowed();
  if (!pool) {
    console.log('⚠️ Database disabled - skipping migration');
    return;
  }
  // Refuse incompatible UUID brand/user databases before opening a DDL transaction.
  const schema = await pool.query(`
    SELECT table_name, column_name, data_type, udt_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN ('users', 'tenants')
  `);
  const byTable = new Map();
  for (const row of schema.rows) {
    if (!byTable.has(row.table_name)) byTable.set(row.table_name, new Set());
    byTable.get(row.table_name).add(row.column_name);
  }
  const users = byTable.get('users');
  const tenants = byTable.get('tenants');
  // Keep actual PostgreSQL types, not only column names, in the preflight.
  const columns = new Map();
  for (const row of schema.rows) {
    if (!columns.has(row.table_name)) columns.set(row.table_name, new Map());
    columns.get(row.table_name).set(row.column_name, row);
  }
  const userColumns = columns.get('users');
  const tenantColumns = columns.get('tenants');
  if (!users || !users.has('id') || !users.has('tenant_id') || users.has('user_id') || users.has('brand_id') ||
      !tenants || !tenants.has('id') ||
      !isPostgresIntegerColumn(userColumns?.get('id')) || !isPostgresIntegerColumn(userColumns?.get('tenant_id')) || !isPostgresIntegerColumn(tenantColumns?.get('id'))) {
    throw new Error('Blocked legacy SaaS migration: expected integer users(id, tenant_id) and tenants(id) schema. Inspect and reconcile the live schema before migrating.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Add columns to tenants
    await client.query(`
      ALTER TABLE tenants
        ADD COLUMN IF NOT EXISTS business_name TEXT,
        ADD COLUMN IF NOT EXISTS niche TEXT DEFAULT 'general'
          CHECK (niche IN ('dental','real_estate','agency','general')),
        ADD COLUMN IF NOT EXISTS whatsapp_number TEXT,
        ADD COLUMN IF NOT EXISTS cal_link TEXT,
        ADD COLUMN IF NOT EXISTS subscription_status TEXT DEFAULT 'trial'
          CHECK (subscription_status IN ('trial','active','cancelled','suspended')),
        ADD COLUMN IF NOT EXISTS razorpay_subscription_id TEXT,
        ADD COLUMN IF NOT EXISTS plan_id TEXT DEFAULT 'starter',
        ADD COLUMN IF NOT EXISTS onboarding_complete BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '14 days')
    `);

    // Add is_super_admin to users
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN DEFAULT FALSE
    `);

    // Plans table (idempotent)
    await client.query(`
      CREATE TABLE IF NOT EXISTS plans (
        id SERIAL PRIMARY KEY,
        plan_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        price_monthly INTEGER NOT NULL,
        razorpay_plan_id TEXT,
        features JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Subscriptions table
    await client.query(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        plan_id TEXT NOT NULL,
        razorpay_subscription_id TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'created',
        start_date TIMESTAMPTZ,
        end_date TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Billing events (webhook log)
    await client.query(`
      CREATE TABLE IF NOT EXISTS billing_events (
        id SERIAL PRIMARY KEY,
        tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
        event_type TEXT NOT NULL,
        razorpay_event_id TEXT UNIQUE,
        payload JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await client.query(`CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant ON subscriptions(tenant_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_billing_events_tenant ON billing_events(tenant_id)`);

    await client.query('COMMIT');
    console.log('✅ SaaS migration completed');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ SaaS migration failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  migrateSaas().then(() => process.exit(0)).catch(() => process.exit(1));
}

module.exports = { migrateSaas };
