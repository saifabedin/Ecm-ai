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

module.exports = { isPostgresIntegerColumn, hasLegacyIntegerIdentitySchema };
