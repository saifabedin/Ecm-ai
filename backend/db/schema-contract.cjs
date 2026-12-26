'use strict';

const CORE_CONTRACT = {
  brands: {
    brand_id: ['uuid', 'uuid', 'NO'],
    name: ['character varying', 'varchar', 'NO'],
    is_active: ['boolean', 'bool', 'NO'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  users: {
    user_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    email: ['character varying', 'varchar', 'NO'],
    password_hash: ['text', 'text', 'NO'],
    role: ['USER-DEFINED', 'user_role', 'NO'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  engine_jobs: {
    job_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    status: ['USER-DEFINED', 'job_status', 'NO'],
  },
  agent_logs: {
    log_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
  },
  commands: {
    cmd_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
  },
  shared_memory: {
    id: ['uuid', 'uuid', 'NO'],
    agent_id: ['text', 'text', 'NO'],
    memory_type: ['text', 'text', 'NO'],
    content: ['jsonb', 'jsonb', 'NO'],
    tenant_id: ['text', 'text', 'NO'],
    embedding: ['USER-DEFINED', 'vector', 'YES'],
  },
  memory_conflicts: {
    id: ['uuid', 'uuid', 'NO'],
    memory_a_id: ['uuid', 'uuid', 'NO'],
    memory_b_id: ['uuid', 'uuid', 'NO'],
  },
  memory_references: {
    id: ['uuid', 'uuid', 'NO'],
    source_memory_id: ['uuid', 'uuid', 'NO'],
    referenced_memory_id: ['uuid', 'uuid', 'NO'],
  },
  schema_migrations: {
    family: ['text', 'text', 'NO'],
    version: ['integer', 'int4', 'NO'],
    name: ['text', 'text', 'NO'],
    checksum: ['character', 'bpchar', 'NO'],
    applied_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
};

const ADDITIVE_COLUMNS = new Set([
  'brands.business_name',
  'brands.niche',
  'brands.whatsapp_number',
  'brands.cal_link',
  'brands.onboarding_complete',
]);

const REQUIRED_INDEXES = [
  'idx_users_brand_id',
  'idx_engine_jobs_brand_id',
  'idx_agent_logs_brand_id',
  'idx_commands_brand_id',
  'idx_shared_memory_agent',
  'idx_shared_memory_type',
  'idx_shared_memory_tenant',
  'idx_shared_memory_tags',
  'idx_shared_memory_graph_nodes',
  'idx_conflicts_memory_a',
  'idx_conflicts_memory_b',
  'idx_refs_source',
  'idx_refs_target',
];

const REQUIRED_CONSTRAINTS = [
  { table: 'brands', name: 'brands_pkey' },
  { table: 'users', name: 'users_pkey' },
  { table: 'shared_memory', name: 'shared_memory_tenant_id_real_check' },
  { table: 'schema_migrations', name: 'schema_migrations_pkey' },
 ];

const REQUIRED_DEFINITIONS = [
  { table: 'users', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'engine_jobs', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'agent_logs', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'commands', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'schema_migrations', contains: 'PRIMARY KEY (family, version)' },
  { table: 'memory_conflicts', contains: 'FOREIGN KEY (memory_a_id) REFERENCES shared_memory(id)' },
  { table: 'memory_conflicts', contains: 'FOREIGN KEY (memory_b_id) REFERENCES shared_memory(id)' },
  { table: 'memory_references', contains: 'UNIQUE (source_memory_id, referenced_memory_id, reference_type)' },
  { table: 'memory_references', contains: 'FOREIGN KEY (source_memory_id) REFERENCES shared_memory(id)' },
  { table: 'memory_references', contains: 'FOREIGN KEY (referenced_memory_id) REFERENCES shared_memory(id)' },
];

async function readSchemaSnapshot(client) {
  const tables = Object.keys(CORE_CONTRACT);
  const [columns, indexes, constraints] = await Promise.all([
    client.query(
      `SELECT table_name, column_name, data_type, udt_name, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [tables],
    ),
    client.query(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
      [tables],
    ),
    client.query(
      `SELECT rel.relname AS table_name, con.conname AS constraint_name,
              con.contype AS constraint_type, pg_get_constraintdef(con.oid) AS definition
       FROM pg_constraint con
       JOIN pg_class rel ON rel.oid = con.conrelid
       JOIN pg_namespace ns ON ns.oid = rel.relnamespace
       WHERE ns.nspname = 'public' AND rel.relname = ANY($1::text[])`,
      [tables],
    ),
  ]);
  return {
    columns: columns.rows,
    indexes: indexes.rows.map(row => row.indexname),
    constraints: constraints.rows,
  };
}

async function assertExistingColumnTypes(client, tables = Object.keys(CORE_CONTRACT)) {
  const result = await client.query(
    `SELECT table_name, column_name, data_type, udt_name, is_nullable
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    [tables],
  );
  const actual = new Map(result.rows.map(row => [row.table_name + '.' + row.column_name, row]));
  const errors = [];

  for (const table of tables) {
    const tableExists = result.rows.some(row => row.table_name === table);
    if (!tableExists) continue;
    const expectedColumns = CORE_CONTRACT[table] || {};
    for (const [columnName, expected] of Object.entries(expectedColumns)) {
      const column = actual.get(table + '.' + columnName);
      if (!column) {
        if (!ADDITIVE_COLUMNS.has(table + '.' + columnName)) {
          errors.push('Missing required existing column ' + table + '.' + columnName);
        }
        continue;
      }
      if (column.data_type !== expected[0] || column.udt_name !== expected[1] ||
          (column.is_nullable === 'YES' && expected[2] === 'NO')) {
        errors.push('Existing schema drift at ' + table + '.' + columnName);
      }
    }
  }

  if (errors.length) {
    throw new Error('Database schema preflight failed before DDL: ' + errors.join('; '));
  }
  return result.rows;
}

function validateSchemaSnapshot(snapshot) {
  const errors = [];
  const columns = new Map(snapshot.columns.map(column => [
    column.table_name + '.' + column.column_name,
    column,
  ]));

  for (const [table, expectedColumns] of Object.entries(CORE_CONTRACT)) {
    for (const [columnName, expected] of Object.entries(expectedColumns)) {
      const key = table + '.' + columnName;
      const actual = columns.get(key);
      if (!actual) {
        errors.push('Missing required column ' + key);
        continue;
      }
      if (actual.data_type !== expected[0] || actual.udt_name !== expected[1] || actual.is_nullable !== expected[2]) {
        errors.push('Incompatible column ' + key + ': expected ' + expected.join('/') +
          ', received ' + [actual.data_type, actual.udt_name, actual.is_nullable].join('/'));
      }
    }
  }

  const indexes = new Set(snapshot.indexes);
  for (const indexName of REQUIRED_INDEXES) {
    if (!indexes.has(indexName)) errors.push('Missing required index ' + indexName);
  }

  const constraints = new Set(snapshot.constraints.map(item => item.table_name + '.' + item.constraint_name));
  for (const required of REQUIRED_CONSTRAINTS) {
    if (!constraints.has(required.table + '.' + required.name)) {
      errors.push('Missing required constraint ' + required.table + '.' + required.name);
    }
  }

  for (const required of REQUIRED_DEFINITIONS) {
    const found = snapshot.constraints.some(item =>
      item.table_name === required.table && item.definition.includes(required.contains));
    if (!found) errors.push('Missing required constraint definition on ' + required.table + ': ' + required.contains);
  }

  const tenantCheck = snapshot.constraints.find(item =>
    item.table_name === 'shared_memory' && item.constraint_name === 'shared_memory_tenant_id_real_check');
  if (tenantCheck && (!/global/.test(tenantCheck.definition) || !/default/.test(tenantCheck.definition))) {
    errors.push('shared_memory tenant constraint does not reject both global and default sentinels');
  }

  return errors;
}

async function assertDatabaseSchemaContract(client) {
  const snapshot = await readSchemaSnapshot(client);
  const errors = validateSchemaSnapshot(snapshot);
  if (errors.length) {
    throw new Error('Database schema drift detected: ' + errors.join('; '));
  }
  return snapshot;
}

module.exports = {
  CORE_CONTRACT,
  ADDITIVE_COLUMNS,
  REQUIRED_INDEXES,
  REQUIRED_CONSTRAINTS,
  REQUIRED_DEFINITIONS,
  readSchemaSnapshot,
  assertExistingColumnTypes,
  validateSchemaSnapshot,
  assertDatabaseSchemaContract,
};
