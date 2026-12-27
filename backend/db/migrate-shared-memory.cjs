const dotenv = require('dotenv');
const { join } = require('path');

dotenv.config({ path: join(__dirname, '../.env') });

const { createDatabasePool } = require('./postgres.cjs');
const { runMigrationRegistry } = require('./migration-registry.cjs');
const { hasCompatibleSharedMemorySchema } = require('./schema-guard.cjs');
const { assertExistingColumnTypes, assertExistingConstraintContract, assertDatabaseSchemaContract } = require('./schema-contract.cjs');

const steps = [
  {
    name: 'enable pgvector',
    sql: 'CREATE EXTENSION IF NOT EXISTS vector;',
  },
  {
    name: 'create shared_memory',
    sql: `CREATE TABLE IF NOT EXISTS shared_memory (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agent_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      memory_type TEXT NOT NULL CHECK (memory_type IN (
        'decisions', 'research', 'architecture', 'deployments',
        'customer_context', 'automation_knowledge'
      )),
      title TEXT NOT NULL,
      content JSONB NOT NULL,
      confidence DECIMAL(3,2) DEFAULT 0.80 CHECK (confidence >= 0 AND confidence <= 1),
      related_graph_nodes TEXT[] DEFAULT '{}',
      tags TEXT[] DEFAULT '{}',
      parent_id UUID REFERENCES shared_memory(id) ON DELETE SET NULL,
      embedding vector(1536),
      tenant_id TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );`,
  },
  {
    name: 'enforce concrete tenant ownership',
    sql: `ALTER TABLE shared_memory ALTER COLUMN tenant_id DROP DEFAULT;
      ALTER TABLE shared_memory ALTER COLUMN tenant_id SET NOT NULL;
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'public.shared_memory'::regclass
            AND conname = 'shared_memory_tenant_id_real_check'
        ) THEN
          ALTER TABLE public.shared_memory
            ADD CONSTRAINT shared_memory_tenant_id_real_check
            CHECK (BTRIM(tenant_id) <> '' AND LOWER(BTRIM(tenant_id)) NOT IN ('global', 'default'));
        END IF;
      END $$;`,
  },
  {
    name: 'index shared memory',
    sql: `CREATE INDEX IF NOT EXISTS idx_shared_memory_agent ON shared_memory(agent_id);
      CREATE INDEX IF NOT EXISTS idx_shared_memory_type ON shared_memory(memory_type);
      CREATE INDEX IF NOT EXISTS idx_shared_memory_tenant ON shared_memory(tenant_id);
      CREATE INDEX IF NOT EXISTS idx_shared_memory_created ON shared_memory(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_shared_memory_tags ON shared_memory USING GIN(tags);
      CREATE INDEX IF NOT EXISTS idx_shared_memory_graph_nodes ON shared_memory USING GIN(related_graph_nodes);`,
  },
  {
    name: 'create memory_conflicts',
    sql: `CREATE TABLE IF NOT EXISTS memory_conflicts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      memory_a_id UUID NOT NULL REFERENCES shared_memory(id) ON DELETE CASCADE,
      memory_b_id UUID NOT NULL REFERENCES shared_memory(id) ON DELETE CASCADE,
      conflict_type TEXT NOT NULL CHECK (conflict_type IN ('contradiction', 'duplication', 'outdated')),
      severity TEXT NOT NULL DEFAULT 'low' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
      resolution TEXT,
      resolved_by TEXT,
      resolved_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );`,
  },
  {
    name: 'index memory conflicts',
    sql: `CREATE INDEX IF NOT EXISTS idx_conflicts_memory_a ON memory_conflicts(memory_a_id);
      CREATE INDEX IF NOT EXISTS idx_conflicts_memory_b ON memory_conflicts(memory_b_id);
      CREATE INDEX IF NOT EXISTS idx_conflicts_severity ON memory_conflicts(severity);`,
  },
  {
    name: 'create memory_references',
    sql: `CREATE TABLE IF NOT EXISTS memory_references (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_memory_id UUID NOT NULL REFERENCES shared_memory(id) ON DELETE CASCADE,
      referenced_memory_id UUID NOT NULL REFERENCES shared_memory(id) ON DELETE CASCADE,
      reference_type TEXT NOT NULL CHECK (reference_type IN ('supports', 'contradicts', 'builds_on', 'cites', 'related')),
      context TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(source_memory_id, referenced_memory_id, reference_type)
    );`,
  },
  {
    name: 'index memory references',
    sql: `CREATE INDEX IF NOT EXISTS idx_refs_source ON memory_references(source_memory_id);
      CREATE INDEX IF NOT EXISTS idx_refs_target ON memory_references(referenced_memory_id);`,
  },
];

async function assertSharedMemoryPreflight(client) {
  const domainTables = ['shared_memory', 'memory_conflicts', 'memory_references'];
  await assertExistingColumnTypes(client, domainTables);
  await assertExistingConstraintContract(client, domainTables);
  const existing = await client.query(`
    SELECT column_name, data_type, udt_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'shared_memory'
  `);
  if (!existing.rows.length) return;

  const columns = new Set(existing.rows.map(row => row.column_name));
  if (!columns.has('tenant_id')) {
    throw new Error('Blocked shared-memory migration: existing table has no tenant_id column.');
  }
  if (!hasCompatibleSharedMemorySchema(existing.rows)) {
    throw new Error('Blocked shared-memory migration: existing shared_memory columns/types do not match the required UUID/text/JSONB/vector schema.');
  }
  const unowned = await client.query(
    `SELECT COUNT(*)::int AS count FROM public.shared_memory
     WHERE tenant_id IS NULL OR BTRIM(tenant_id::text) = ''
        OR LOWER(BTRIM(tenant_id::text)) IN ('global', 'default')`,
  );
  if (unowned.rows[0].count > 0) {
    throw new Error('Blocked shared-memory migration: unowned sentinel rows must be removed or reconciled before migration.');
  }
}

async function migrateSharedMemory(poolOverride) {
  const pool = poolOverride || createDatabasePool({ purpose: 'migration' });
  const client = await pool.connect();
  try {
    await assertSharedMemoryPreflight(client);
    const result = await runMigrationRegistry(client, [
      {
        family: 'shared-memory',
        version: 1,
        name: 'shared-memory-baseline',
        steps,
        // Preserve the exact historical checksum found in the existing staging
        // ledger; only accept it when this domain's full schema contract passes.
        acceptedHistoricalChecksums: [
          '1f517ae6461ede360b761db3b69b766990292891c1d3f7d4d46eabb68e0831d2',
        ],
        verifyHistoricalState: async (dbClient) => {
          await assertSharedMemoryPreflight(dbClient);
          await assertDatabaseSchemaContract(dbClient, ['shared_memory', 'memory_conflicts', 'memory_references']);
        },
      },
    ], step => console.log('[shared-memory] ' + step.name));
    return result;
  } finally {
    client.release();
    if (!poolOverride) await pool.end();
  }
}

if (require.main === module) {
  migrateSharedMemory()
    .then(result => {
      console.log('[shared-memory] Migration registry result:', result);
      process.exit(0);
    })
    .catch(error => {
      console.error('[shared-memory] Migration failed:', error.message);
      process.exit(1);
    });
}

module.exports = { migrateSharedMemory, assertSharedMemoryPreflight, steps };
