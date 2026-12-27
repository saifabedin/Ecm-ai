'use strict';

const CORE_CONTRACT = {
  brands: {
    brand_id: ['uuid', 'uuid', 'NO'],
    name: ['character varying', 'varchar', 'NO'],
    is_active: ['boolean', 'bool', 'NO'],
    domain: ['character varying', 'varchar', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    business_name: ['character varying', 'varchar', 'YES'],
    niche: ['character varying', 'varchar', 'NO'],
    whatsapp_number: ['character varying', 'varchar', 'YES'],
    cal_link: ['text', 'text', 'YES'],
    onboarding_complete: ['boolean', 'bool', 'NO'],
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
    engine_slug: ['character varying', 'varchar', 'NO'],
    payload: ['jsonb', 'jsonb', 'YES'],
    result: ['jsonb', 'jsonb', 'YES'],
    error: ['text', 'text', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    updated_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  agent_logs: {
    log_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    agent_type: ['character varying', 'varchar', 'NO'],
    input: ['jsonb', 'jsonb', 'YES'],
    output: ['jsonb', 'jsonb', 'YES'],
    tokens_used: ['integer', 'int4', 'NO'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  commands: {
    cmd_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    command: ['character varying', 'varchar', 'NO'],
    args: ['jsonb', 'jsonb', 'YES'],
    status: ['character varying', 'varchar', 'NO'],
    result: ['jsonb', 'jsonb', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  shared_memory: {
    id: ['uuid', 'uuid', 'NO'],
    agent_id: ['text', 'text', 'NO'],
    agent_name: ['text', 'text', 'NO'],
    memory_type: ['text', 'text', 'NO'],
    title: ['text', 'text', 'NO'],
    content: ['jsonb', 'jsonb', 'NO'],
    confidence: ['numeric', 'numeric', 'YES'],
    related_graph_nodes: ['ARRAY', '_text', 'YES'],
    tags: ['ARRAY', '_text', 'YES'],
    parent_id: ['uuid', 'uuid', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    updated_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    tenant_id: ['text', 'text', 'NO'],
    embedding: ['USER-DEFINED', 'vector', 'YES'],
  },
  memory_conflicts: {
    id: ['uuid', 'uuid', 'NO'],
    memory_a_id: ['uuid', 'uuid', 'NO'],
    memory_b_id: ['uuid', 'uuid', 'NO'],
    conflict_type: ['text', 'text', 'NO'],
    severity: ['text', 'text', 'NO'],
    resolution: ['text', 'text', 'YES'],
    resolved_by: ['text', 'text', 'YES'],
    resolved_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'YES'],
  },
  memory_references: {
    id: ['uuid', 'uuid', 'NO'],
    source_memory_id: ['uuid', 'uuid', 'NO'],
    referenced_memory_id: ['uuid', 'uuid', 'NO'],
    reference_type: ['text', 'text', 'NO'],
    context: ['text', 'text', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'YES'],
  },
  schema_migrations: {
    family: ['text', 'text', 'NO'],
    version: ['integer', 'int4', 'NO'],
    name: ['text', 'text', 'NO'],
    checksum: ['character', 'bpchar', 'NO'],
    applied_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  oauth_states: {
    state_hash: ['character', 'bpchar', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    user_id: ['uuid', 'uuid', 'NO'],
    browser_nonce_hash: ['character', 'bpchar', 'YES'],
    provider: ['character varying', 'varchar', 'NO'],
    expires_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    consumed_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  oauth_connections: {
    id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    provider: ['character varying', 'varchar', 'NO'],
    provider_user_id: ['character varying', 'varchar', 'NO'],
    provider_user_name: ['character varying', 'varchar', 'YES'],
    access_token_ciphertext: ['bytea', 'bytea', 'NO'],
    access_token_iv: ['bytea', 'bytea', 'NO'],
    access_token_tag: ['bytea', 'bytea', 'NO'],
    token_expires_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    granted_scopes: ['ARRAY', '_text', 'NO'],
    status: ['character varying', 'varchar', 'NO'],
    connected_by_user_id: ['uuid', 'uuid', 'YES'],
    connected_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    last_verified_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    revoked_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    updated_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  oauth_assets: {
    id: ['uuid', 'uuid', 'NO'],
    connection_id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    provider_asset_id: ['character varying', 'varchar', 'NO'],
    asset_type: ['character varying', 'varchar', 'NO'],
    name: ['character varying', 'varchar', 'NO'],
    currency: ['character varying', 'varchar', 'YES'],
    timezone_name: ['character varying', 'varchar', 'YES'],
    provider_status: ['integer', 'int4', 'YES'],
    selected: ['boolean', 'bool', 'NO'],
    metadata: ['jsonb', 'jsonb', 'NO'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    updated_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  content_drafts: {
    id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    created_by_user_id: ['uuid', 'uuid', 'YES'],
    platform: ['character varying', 'varchar', 'NO'],
    title: ['character varying', 'varchar', 'NO'],
    caption: ['text', 'text', 'NO'],
    content: ['jsonb', 'jsonb', 'NO'],
    status: ['character varying', 'varchar', 'NO'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    updated_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  oauth_pending_connections: {
    id: ['uuid', 'uuid', 'NO'],
    ticket_hash: ['character', 'bpchar', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    user_id: ['uuid', 'uuid', 'NO'],
    browser_nonce_hash: ['character', 'bpchar', 'NO'],
    provider: ['character varying', 'varchar', 'NO'],
    provider_user_id: ['character varying', 'varchar', 'NO'],
    provider_user_name: ['character varying', 'varchar', 'YES'],
    access_token_ciphertext: ['bytea', 'bytea', 'NO'],
    access_token_iv: ['bytea', 'bytea', 'NO'],
    access_token_tag: ['bytea', 'bytea', 'NO'],
    token_expires_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    granted_scopes: ['ARRAY', '_text', 'NO'],
    assets: ['jsonb', 'jsonb', 'NO'],
    expires_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    consumed_at: ['timestamp with time zone', 'timestamptz', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  oauth_ad_account_preferences: {
    id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    connection_id: ['uuid', 'uuid', 'NO'],
    provider_asset_id: ['character varying', 'varchar', 'NO'],
    management_mode: ['character varying', 'varchar', 'NO'],
    billing_owner: ['character varying', 'varchar', 'NO'],
    agency_business_id: ['character varying', 'varchar', 'YES'],
    created_by_user_id: ['uuid', 'uuid', 'YES'],
    updated_by_user_id: ['uuid', 'uuid', 'YES'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
    updated_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
  oauth_audit_events: {
    id: ['uuid', 'uuid', 'NO'],
    brand_id: ['uuid', 'uuid', 'NO'],
    user_id: ['uuid', 'uuid', 'YES'],
    provider: ['character varying', 'varchar', 'NO'],
    event_type: ['character varying', 'varchar', 'NO'],
    outcome: ['character varying', 'varchar', 'NO'],
    metadata: ['jsonb', 'jsonb', 'NO'],
    created_at: ['timestamp with time zone', 'timestamptz', 'NO'],
  },
};

const ADDITIVE_COLUMNS = new Set([
  'brands.business_name',
  'brands.niche',
  'brands.whatsapp_number',
  'brands.cal_link',
  'brands.onboarding_complete',
  'oauth_states.browser_nonce_hash',
]);

const REQUIRED_INDEXES = [
  'idx_brands_created_at',
  'idx_brands_is_active',
  'idx_users_brand_id',
  'idx_users_brand_created_at',
  'idx_users_email',
  'idx_engine_jobs_brand_id',
  'idx_engine_jobs_brand_created_at',
  'idx_engine_jobs_status',
  'idx_engine_jobs_engine_slug',
  'idx_engine_jobs_brand_status',
  'idx_agent_logs_brand_id',
  'idx_agent_logs_brand_created_at',
  'idx_agent_logs_brand_agent',
  'idx_commands_brand_id',
  'idx_commands_brand_created_at',
  'idx_commands_brand_status',
  'idx_shared_memory_agent',
  'idx_shared_memory_type',
  'idx_shared_memory_tenant',
  'idx_shared_memory_tags',
  'idx_shared_memory_graph_nodes',
  'idx_shared_memory_created',
  'idx_conflicts_memory_a',
  'idx_conflicts_memory_b',
  'idx_conflicts_severity',
  'idx_refs_source',
  'idx_refs_target',
  'idx_oauth_states_expiry',
  'idx_oauth_connections_brand_provider',
  'idx_oauth_assets_brand_selected',
  'idx_oauth_audit_brand_created',
  'idx_oauth_ad_account_preferences_brand',
  'idx_oauth_pending_connections_expiry',
  'idx_content_drafts_brand_updated',
  'idx_content_drafts_brand_platform_status',
];

const REQUIRED_CONSTRAINTS = [
  { table: 'brands', name: 'brands_pkey' },
  { table: 'users', name: 'users_pkey' },
  { table: 'shared_memory', name: 'shared_memory_pkey' },
  { table: 'shared_memory', name: 'shared_memory_tenant_id_real_check' },
  { table: 'memory_conflicts', name: 'memory_conflicts_pkey' },
  { table: 'memory_references', name: 'memory_references_pkey' },
  { table: 'schema_migrations', name: 'schema_migrations_pkey' },
  { table: 'oauth_states', name: 'oauth_states_pkey' },
  { table: 'oauth_connections', name: 'oauth_connections_pkey' },
  { table: 'oauth_assets', name: 'oauth_assets_pkey' },
  { table: 'oauth_assets', name: 'oauth_assets_connection_brand_fk' },
  { table: 'oauth_audit_events', name: 'oauth_audit_events_pkey' },
  { table: 'oauth_ad_account_preferences', name: 'oauth_ad_account_preferences_pkey' },
  { table: 'oauth_ad_account_preferences', name: 'oauth_ad_account_preferences_connection_brand_fk' },
  { table: 'oauth_ad_account_preferences', name: 'oauth_ad_account_preferences_asset_fk' },
  { table: 'oauth_ad_account_preferences', name: 'oauth_ad_account_preferences_tenant_account_unique' },
  { table: 'oauth_ad_account_preferences', name: 'oauth_ad_account_preferences_provider_asset_unique' },
  { table: 'oauth_pending_connections', name: 'oauth_pending_connections_pkey' },
  { table: 'oauth_pending_connections', name: 'oauth_pending_connections_ticket_hash_key' },
  { table: 'content_drafts', name: 'content_drafts_pkey' },
  { table: 'content_drafts', name: 'content_drafts_brand_id_fkey' },
  { table: 'content_drafts', name: 'content_drafts_created_by_user_id_fkey' },
  { table: 'content_drafts', name: 'content_drafts_platform_check' },
  { table: 'content_drafts', name: 'content_drafts_content_check' },
  { table: 'content_drafts', name: 'content_drafts_status_check' },
  { table: 'content_drafts', name: 'content_drafts_id_brand_id_key' },
  { table: 'oauth_ad_account_preferences', name: 'oauth_ad_account_preferences_agency_billing_check' },
 ];

const REQUIRED_DEFINITIONS = [
  { table: 'shared_memory', contains: 'FOREIGN KEY (parent_id) REFERENCES shared_memory(id)' },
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
  { table: 'oauth_states', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'oauth_states', contains: 'FOREIGN KEY (user_id) REFERENCES users(user_id)' },
  { table: 'oauth_connections', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'oauth_assets', contains: 'FOREIGN KEY (connection_id, brand_id) REFERENCES oauth_connections(id, brand_id)' },
  { table: 'oauth_audit_events', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'oauth_ad_account_preferences', contains: 'FOREIGN KEY (connection_id, brand_id) REFERENCES oauth_connections(id, brand_id)' },
  { table: 'oauth_ad_account_preferences', contains: 'FOREIGN KEY (connection_id, provider_asset_id) REFERENCES oauth_assets(connection_id, provider_asset_id)' },
  { table: 'oauth_pending_connections', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'oauth_pending_connections', contains: 'FOREIGN KEY (user_id) REFERENCES users(user_id)' },
  { table: 'content_drafts', contains: 'FOREIGN KEY (brand_id) REFERENCES brands(brand_id)' },
  { table: 'content_drafts', contains: 'FOREIGN KEY (created_by_user_id) REFERENCES users(user_id)' },
  { table: 'oauth_pending_connections', contains: 'jsonb_typeof(assets) = \'array\'' },
];

async function readSchemaSnapshot(client, tables = Object.keys(CORE_CONTRACT)) {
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

async function assertExistingConstraintContract(client, tables = Object.keys(CORE_CONTRACT)) {
  const result = await client.query(
    `SELECT rel.relname AS table_name, con.conname AS constraint_name,
            pg_get_constraintdef(con.oid) AS definition
     FROM pg_constraint con
     JOIN pg_class rel ON rel.oid = con.conrelid
     JOIN pg_namespace ns ON ns.oid = rel.relnamespace
     WHERE ns.nspname = 'public' AND rel.relname = ANY($1::text[])`,
    [tables],
  );
  const existingTables = new Set(result.rows.map(row => row.table_name));
  const errors = [];

  for (const required of REQUIRED_CONSTRAINTS) {
    if (!tables.includes(required.table) || !existingTables.has(required.table)) continue;
    if (required.table === 'shared_memory' && required.name === 'shared_memory_tenant_id_real_check') continue;
    if (!result.rows.some(row => row.table_name === required.table && row.constraint_name === required.name)) {
      errors.push('Missing existing constraint ' + required.table + '.' + required.name);
    }
  }

  for (const required of REQUIRED_DEFINITIONS) {
    if (!tables.includes(required.table) || !existingTables.has(required.table)) continue;
    if (!result.rows.some(row => row.table_name === required.table && row.definition.includes(required.contains))) {
      errors.push('Incompatible or missing existing constraint on ' + required.table + ': ' + required.contains);
    }
  }

  const tenantCheck = result.rows.find(row =>
    row.table_name === 'shared_memory' && row.constraint_name === 'shared_memory_tenant_id_real_check');
  if (tenantCheck && (!/global/.test(tenantCheck.definition) || !/default/.test(tenantCheck.definition))) {
    errors.push('Existing shared_memory tenant check does not reject global and default sentinels');
  }

  if (errors.length) {
    throw new Error('Database constraint preflight failed before DDL: ' + errors.join('; '));
  }
  return result.rows;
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

const INDEX_TABLE_PREFIXES = {
  brands: ['idx_brands_'],
  users: ['idx_users_'],
  engine_jobs: ['idx_engine_jobs_'],
  agent_logs: ['idx_agent_logs_'],
  commands: ['idx_commands_'],
  shared_memory: ['idx_shared_memory_'],
  memory_conflicts: ['idx_conflicts_'],
  memory_references: ['idx_refs_'],
  oauth_states: ['idx_oauth_states_'],
  oauth_connections: ['idx_oauth_connections_'],
  oauth_assets: ['idx_oauth_assets_'],
  oauth_audit_events: ['idx_oauth_audit_'],
  oauth_ad_account_preferences: ['idx_oauth_ad_account_preferences_'],
  oauth_pending_connections: ['idx_oauth_pending_connections_'],
  content_drafts: ['idx_content_drafts_'],
};

function validateSchemaSnapshot(snapshot, tables = Object.keys(CORE_CONTRACT)) {
  const selectedTables = new Set(tables);
  const errors = [];
  const columns = new Map(snapshot.columns.map(column => [
    column.table_name + '.' + column.column_name,
    column,
  ]));

  for (const [table, expectedColumns] of Object.entries(CORE_CONTRACT)) {
    if (!selectedTables.has(table)) continue;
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
  const requiredIndexes = REQUIRED_INDEXES.filter(indexName =>
    Object.entries(INDEX_TABLE_PREFIXES).some(([table, prefixes]) =>
      selectedTables.has(table) && prefixes.some(prefix => indexName.startsWith(prefix))));
  for (const indexName of requiredIndexes) {
    if (!indexes.has(indexName)) errors.push('Missing required index ' + indexName);
  }

  const constraints = new Set(snapshot.constraints.map(item => item.table_name + '.' + item.constraint_name));
  for (const required of REQUIRED_CONSTRAINTS) {
    if (!selectedTables.has(required.table)) continue;
    if (!constraints.has(required.table + '.' + required.name)) {
      errors.push('Missing required constraint ' + required.table + '.' + required.name);
    }
  }

  for (const required of REQUIRED_DEFINITIONS) {
    if (!selectedTables.has(required.table)) continue;
    const found = snapshot.constraints.some(item =>
      item.table_name === required.table && item.definition.includes(required.contains));
    if (!found) errors.push('Missing required constraint definition on ' + required.table + ': ' + required.contains);
  }

  if (selectedTables.has('shared_memory')) {
    const tenantCheck = snapshot.constraints.find(item =>
      item.table_name === 'shared_memory' && item.constraint_name === 'shared_memory_tenant_id_real_check');
    if (tenantCheck && (!/global/.test(tenantCheck.definition) || !/default/.test(tenantCheck.definition))) {
      errors.push('shared_memory tenant constraint does not reject both global and default sentinels');
    }
  }

  return errors;
}

async function assertDatabaseSchemaContract(client, tables = Object.keys(CORE_CONTRACT)) {
  const snapshot = await readSchemaSnapshot(client, tables);
  const errors = validateSchemaSnapshot(snapshot, tables);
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
  assertExistingConstraintContract,
  validateSchemaSnapshot,
  assertDatabaseSchemaContract,
};
