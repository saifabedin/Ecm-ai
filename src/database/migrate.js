/**
 * ECM AI Platform — Neon PostgreSQL Migration
 *
 * Uses NEON_DATABASE_URL (direct connection) not DATABASE_URL (pooler).
 * Pooler connections do not support DDL reliably — always migrate via direct.
 *
 * Run: npm run migrate
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const { createDatabasePool } = require('../../backend/db/postgres.cjs');
const { runMigrationRegistry } = require('../../backend/db/migration-registry.cjs');
const { assertExistingColumnTypes, assertExistingConstraintContract, assertDatabaseSchemaContract } = require('../../backend/db/schema-contract.cjs');
const { steps: oauthIntegrationSteps } = require('../../backend/db/oauth-migrations.cjs');
const { steps: hybridAdsSteps } = require('../../backend/db/hybrid-ads-migrations.cjs');
const { steps: oauthBrowserBindingSteps } = require('../../backend/db/oauth-browser-binding-migrations.cjs');
const { steps: contentWorkflowSteps } = require('../../backend/db/content-workflow-migrations.cjs');
const { steps: agencyAdsSteps, forwardSteps: agencyAdsForwardSteps } = require('../../backend/db/agency-ads-migrations.cjs');


// ─── Migration Steps ──────────────────────────────────────────────────────────
// Executed in order inside a single transaction. All idempotent (IF NOT EXISTS).

const steps = [

  // ── Extensions ──────────────────────────────────────────────────────────────
  {
    name: 'enable pgcrypto',
    sql: `CREATE EXTENSION IF NOT EXISTS "pgcrypto"`
  },

  // ── ENUM Types ───────────────────────────────────────────────────────────────
  {
    name: 'create enum user_role',
    sql: `DO $$ BEGIN
      CREATE TYPE user_role AS ENUM ('admin', 'user');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`
  },
  {
    name: 'create enum job_status',
    sql: `DO $$ BEGIN
      CREATE TYPE job_status AS ENUM ('queued', 'running', 'done', 'failed');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$`
  },

  // ── Table: brands ────────────────────────────────────────────────────────────
  // Root tenant anchor. Every other table FKs to this.
  {
    name: 'create table brands',
    sql: `CREATE TABLE IF NOT EXISTS brands (
      brand_id   UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
      name       VARCHAR(255) NOT NULL,
      domain     VARCHAR(255),
      is_active  BOOLEAN      NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    )`
  },

  {
    name: 'add onboarding fields to existing brands',
    sql: `ALTER TABLE brands
      ADD COLUMN IF NOT EXISTS business_name VARCHAR(255),
      ADD COLUMN IF NOT EXISTS niche VARCHAR(50) NOT NULL DEFAULT 'general',
      ADD COLUMN IF NOT EXISTS whatsapp_number VARCHAR(50),
      ADD COLUMN IF NOT EXISTS cal_link TEXT,
      ADD COLUMN IF NOT EXISTS onboarding_complete BOOLEAN NOT NULL DEFAULT false`
  },

  // ── Table: users ─────────────────────────────────────────────────────────────
  // Platform users scoped to a brand. Email is globally unique.
  {
    name: 'create table users',
    sql: `CREATE TABLE IF NOT EXISTS users (
      user_id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id      UUID        NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      email         VARCHAR(255) NOT NULL UNIQUE,
      password_hash TEXT        NOT NULL,
      role          user_role   NOT NULL DEFAULT 'user',
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  },

  // ── Table: engine_jobs ───────────────────────────────────────────────────────
  // Tracks every async engine run. Updated by n8n callback webhook.
  {
    name: 'create table engine_jobs',
    sql: `CREATE TABLE IF NOT EXISTS engine_jobs (
      job_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id    UUID        NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      engine_slug VARCHAR(100) NOT NULL,
      status      job_status  NOT NULL DEFAULT 'queued',
      payload     JSONB,
      result      JSONB,
      error       TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  },

  // ── Table: agent_logs ────────────────────────────────────────────────────────
  // Stores every agent invocation: input, output, token usage.
  {
    name: 'create table agent_logs',
    sql: `CREATE TABLE IF NOT EXISTS agent_logs (
      log_id      UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id    UUID        NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      agent_type  VARCHAR(100) NOT NULL,
      input       JSONB,
      output      JSONB,
      tokens_used INT         NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  },

  // ── Table: commands ──────────────────────────────────────────────────────────
  // Audit trail for all /plan /deploy /test /optimize /status invocations.
  {
    name: 'create table commands',
    sql: `CREATE TABLE IF NOT EXISTS commands (
      cmd_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id   UUID        NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      command    VARCHAR(50) NOT NULL,
      args       JSONB,
      status     VARCHAR(50) NOT NULL DEFAULT 'pending',
      result     JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  },

  // ── Trigger: engine_jobs updated_at ──────────────────────────────────────────
  {
    name: 'create update_updated_at function',
    sql: `CREATE OR REPLACE FUNCTION update_updated_at()
      RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        NEW.updated_at = NOW();
        RETURN NEW;
      END;
      $$`
  },
  {
    name: 'create engine_jobs updated_at trigger',
    sql: `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'engine_jobs_updated_at'
          AND tgrelid = 'engine_jobs'::regclass
      ) THEN
        CREATE TRIGGER engine_jobs_updated_at
          BEFORE UPDATE ON engine_jobs
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      END IF;
    END $$`
  },

  // ── Indexes: brands ──────────────────────────────────────────────────────────
  {
    name: 'index brands(created_at)',
    sql: `CREATE INDEX IF NOT EXISTS idx_brands_created_at ON brands(created_at DESC)`
  },
  {
    name: 'index brands(is_active)',
    sql: `CREATE INDEX IF NOT EXISTS idx_brands_is_active ON brands(is_active)`
  },

  // ── Indexes: users ───────────────────────────────────────────────────────────
  {
    name: 'index users(brand_id)',
    sql: `CREATE INDEX IF NOT EXISTS idx_users_brand_id ON users(brand_id)`
  },
  {
    name: 'index users(brand_id, created_at)',
    sql: `CREATE INDEX IF NOT EXISTS idx_users_brand_created_at ON users(brand_id, created_at DESC)`
  },
  {
    name: 'index users(email)',
    sql: `CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`
  },

  // ── Indexes: engine_jobs ─────────────────────────────────────────────────────
  {
    name: 'index engine_jobs(brand_id)',
    sql: `CREATE INDEX IF NOT EXISTS idx_engine_jobs_brand_id ON engine_jobs(brand_id)`
  },
  {
    name: 'index engine_jobs(brand_id, created_at)',
    sql: `CREATE INDEX IF NOT EXISTS idx_engine_jobs_brand_created_at ON engine_jobs(brand_id, created_at DESC)`
  },
  {
    name: 'index engine_jobs(status)',
    sql: `CREATE INDEX IF NOT EXISTS idx_engine_jobs_status ON engine_jobs(status)`
  },
  {
    name: 'index engine_jobs(engine_slug)',
    sql: `CREATE INDEX IF NOT EXISTS idx_engine_jobs_engine_slug ON engine_jobs(engine_slug)`
  },
  {
    name: 'index engine_jobs(brand_id, status)',
    sql: `CREATE INDEX IF NOT EXISTS idx_engine_jobs_brand_status ON engine_jobs(brand_id, status)`
  },

  // ── Indexes: agent_logs ──────────────────────────────────────────────────────
  {
    name: 'index agent_logs(brand_id)',
    sql: `CREATE INDEX IF NOT EXISTS idx_agent_logs_brand_id ON agent_logs(brand_id)`
  },
  {
    name: 'index agent_logs(brand_id, created_at)',
    sql: `CREATE INDEX IF NOT EXISTS idx_agent_logs_brand_created_at ON agent_logs(brand_id, created_at DESC)`
  },
  {
    name: 'index agent_logs(brand_id, agent_type)',
    sql: `CREATE INDEX IF NOT EXISTS idx_agent_logs_brand_agent ON agent_logs(brand_id, agent_type)`
  },

  // ── Indexes: commands ────────────────────────────────────────────────────────
  {
    name: 'index commands(brand_id)',
    sql: `CREATE INDEX IF NOT EXISTS idx_commands_brand_id ON commands(brand_id)`
  },
  {
    name: 'index commands(brand_id, created_at)',
    sql: `CREATE INDEX IF NOT EXISTS idx_commands_brand_created_at ON commands(brand_id, created_at DESC)`
  },
  {
    name: 'index commands(brand_id, status)',
    sql: `CREATE INDEX IF NOT EXISTS idx_commands_brand_status ON commands(brand_id, status)`
  }

];

// ─── Schema preflight ─────────────────────────────────────────────────────────

async function assertCompatibleSchema(client) {
  const result = await client.query(`
    SELECT table_name, column_name, data_type, udt_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name IN ('users', 'brands')
  `);
  const tables = new Map();
  for (const row of result.rows) {
    if (!tables.has(row.table_name)) tables.set(row.table_name, new Map());
    tables.get(row.table_name).set(row.column_name, { data_type: row.data_type, udt_name: row.udt_name });
  }

  const users = tables.get('users');
  const brands = tables.get('brands');

  if (users) {
    if (users.get('user_id')?.data_type !== 'uuid' || users.get('user_id')?.udt_name !== 'uuid' || users.get('brand_id')?.data_type !== 'uuid' || users.get('brand_id')?.udt_name !== 'uuid' || users.has('id') || users.has('tenant_id')) {
      throw new Error(
        'Blocked active UUID-brand migration: existing users table is not users(user_id UUID, brand_id UUID). Reconcile the production schema before running DDL.'
      );
    }
    if (!brands || brands.get('brand_id')?.data_type !== 'uuid' || brands.get('brand_id')?.udt_name !== 'uuid' || brands.has('id')) {
      throw new Error(
        'Blocked active UUID-brand migration: existing users table has no compatible brands(brand_id UUID) anchor.'
      );
    }
  }

  if (brands && (brands.get('brand_id')?.data_type !== 'uuid' || brands.get('brand_id')?.udt_name !== 'uuid' || brands.has('id'))) {
    throw new Error(
      'Blocked active UUID-brand migration: existing brands table does not use brand_id UUID.'
    );
  }
}

// ─── Runner ───────────────────────────────────────────────────────────────────


async function runMigrationSteps(client, migrationSteps, onStep = () => {}) {
  await client.query('BEGIN');
  try {
    for (const step of migrationSteps) {
      onStep(step);
      await client.query(step.sql);
    }
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }
    throw error;
  }
}

async function migrate() {
  const pool = createDatabasePool({ purpose: 'migration' });
  const client = await pool.connect();
  console.log('[migrate] Connected to Neon (direct). Running migrations...\n');

  try {
    // Validate existing identity tables before any DDL.
    await assertCompatibleSchema(client);
    await assertExistingColumnTypes(client);
    await assertExistingConstraintContract(client);
    const result = await runMigrationRegistry(client, [
      {
        family: 'uuid-brand',
        version: 1,
        name: 'uuid-brand-baseline',
        steps,
        // Preserve the exact historical checksum found in the staging ledger.
        // Accept it only when the complete UUID-brand schema is present.
        acceptedHistoricalChecksums: [
          '1ae39c111d20c9e8fdade6854f861db3a8c040780f5e767b86d90dbf39b908fe',
        ],
        verifyHistoricalState: async (dbClient) => {
          await assertDatabaseSchemaContract(dbClient, ['brands', 'users', 'engine_jobs', 'agent_logs', 'commands']);
        },
      },
      {
        family: 'z-oauth-integrations',
        version: 1,
        name: 'tenant-scoped-oauth-integrations',
        steps: oauthIntegrationSteps,
        // Preserve the exact historical checksum found in the staging ledger.
        // Accept it only when the OAuth schema is fully present and compatible.
        acceptedHistoricalChecksums: [
          '0118a4f820a1bd765f0bfb4a759abc329f7b0fd66bdef978a9f16bba35817c86',
        ],
        verifyHistoricalState: async (dbClient) => {
          await assertDatabaseSchemaContract(dbClient, [
            'oauth_states',
            'oauth_connections',
            'oauth_assets',
            'oauth_audit_events',
            'oauth_ad_account_preferences',
            'oauth_pending_connections',
          ]);
        },
      },
      {
        family: 'zz-hybrid-ads',
        version: 1,
        name: 'tenant-scoped-hybrid-ad-account-preferences',
        steps: hybridAdsSteps,
        // Staging already applied the original v1 checksum before the global
        // provider-asset uniqueness constraint was added. Accept that exact
        // historical checksum only after verifying the resulting constraint.
        acceptedHistoricalChecksums: [
          'e7b6661f8f6188505e8a25b0fdc042379469d943c397695824ae8b13079d149b',
        ],
        verifyHistoricalState: async (dbClient) => {
          const verified = await dbClient.query(
            `SELECT EXISTS (
               SELECT 1 FROM pg_constraint
               WHERE conrelid = 'public.oauth_ad_account_preferences'::regclass
                 AND conname = 'oauth_ad_account_preferences_provider_asset_unique'
                 AND contype = 'u'
             ) AS provider_asset_unique`,
          );
          if (!verified.rows[0]?.provider_asset_unique) {
            throw new Error('Historical hybrid ad preferences schema is missing provider-asset uniqueness');
          }
        },
      },
      {
        family: 'zzz-oauth-browser-binding',
        version: 1,
        name: 'browser-bound-oauth-completion-handoff',
        steps: oauthBrowserBindingSteps,
        // The original staging handoff schema is present; accept only its exact
        // recorded checksum after verifying the column, table, and expiry index.
        acceptedHistoricalChecksums: [
          'cad98da87a847012d34988522b95b47712a76966045df240f45cc242948af1e3',
        ],
        verifyHistoricalState: async (dbClient) => {
          const verified = await dbClient.query(
            `SELECT
               EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'oauth_states'
                   AND column_name = 'browser_nonce_hash') AS browser_nonce_hash,
               to_regclass('public.oauth_pending_connections') IS NOT NULL AS pending_table,
               to_regclass('public.idx_oauth_pending_connections_expiry') IS NOT NULL AS expiry_index`,
          );
          const state = verified.rows[0];
          if (!state?.browser_nonce_hash || !state?.pending_table || !state?.expiry_index) {
            throw new Error('Historical browser-bound OAuth handoff schema is incomplete');
          }
        },
      },
      { family: 'zzzz-content-workflows', version: 1, name: 'tenant-scoped-content-drafts', steps: contentWorkflowSteps },
      { family: 'zzzzz-agency-ads', version: 1, name: 'isolated-agency-meta-connections-and-client-assignments', steps: agencyAdsSteps },
      { family: 'zzzzz-agency-ads', version: 2, name: 'prevent-concurrent-pending-agency-ad-account-assignments', steps: agencyAdsForwardSteps },
    ], (step) => {
      process.stdout.write(`  ⏳  ${step.name} ... `);
    });
    console.log(`\n[migrate] ✅  Applied: ${result.applied.length}; already current: ${result.skipped.length}.`);
  } catch (err) {
    console.error('\n[migrate] ❌  Migration failed — transaction rolled back when begun.');
    console.error(`           Step: ${err.hint || ''}`);
    console.error(`           ${err.message}`);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) migrate();

module.exports = { migrate, assertCompatibleSchema, runMigrationSteps, runMigrationRegistry, steps };
