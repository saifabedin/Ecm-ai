function isPostgresIntegerColumn(column) {
  return Boolean(column && column.data_type === 'integer' && column.udt_name === 'int4');
}

function hasLegacyIntegerIdentitySchema(rows) {
  if (!Array.isArray(rows)) return false;
  const required = new Set(['users.id', 'users.tenant_id', 'tenants.id']);
  for (const column of rows) {
    if (!column || !required.has(`${column.table_name}.${column.column_name}`)) continue;
    if (!isPostgresIntegerColumn(column)) return false;
    required.delete(`${column.table_name}.${column.column_name}`);
  }
  return required.size === 0;
}

function isTenantOwnershipValue(value) {
  if (value === null || value === undefined) return false;
  const normalized = String(value).trim().toLowerCase();
  return normalized.length > 0 && normalized !== 'global' && normalized !== 'default';
}


const SHARED_MEMORY_COLUMN_TYPES = Object.freeze({
  id: ['uuid', 'uuid'],
  agent_id: ['text', 'text'],
  agent_name: ['text', 'text'],
  memory_type: ['text', 'text'],
  title: ['text', 'text'],
  content: ['jsonb', 'jsonb'],
  confidence: ['numeric', 'numeric'],
  related_graph_nodes: ['ARRAY', '_text'],
  tags: ['ARRAY', '_text'],
  parent_id: ['uuid', 'uuid'],
  embedding: ['USER-DEFINED', 'vector'],
  tenant_id: ['text', 'text'],
  created_at: ['timestamp with time zone', 'timestamptz'],
  updated_at: ['timestamp with time zone', 'timestamptz'],
});

function hasCompatibleSharedMemorySchema(rows) {
  if (!Array.isArray(rows)) return false;
  const columns = new Map(rows.map(column => [column.column_name, column]));
  return Object.entries(SHARED_MEMORY_COLUMN_TYPES).every(([name, [dataType, udtName]]) => {
    const column = columns.get(name);
    return Boolean(column && column.data_type === dataType && column.udt_name === udtName);
  });
}


function hasLegacyMemoryOwnershipSchema(rows) {
  if (!Array.isArray(rows)) return false;
  const columns = new Map(rows.map(column => [column.column_name, column]));
  const id = columns.get('id');
  const tenantId = columns.get('tenant_id');
  const type = columns.get('type');
  const data = columns.get('data');
  return Boolean(
    id && isPostgresIntegerColumn(id) &&
    tenantId && tenantId.data_type === 'text' && tenantId.udt_name === 'text' &&
    type && type.data_type === 'text' && type.udt_name === 'text' &&
    data && data.data_type === 'jsonb' && data.udt_name === 'jsonb'
  );
}

module.exports = {
  isPostgresIntegerColumn,
  hasLegacyIntegerIdentitySchema,
  isTenantOwnershipValue,
  hasCompatibleSharedMemorySchema,
  hasLegacyMemoryOwnershipSchema,
};

