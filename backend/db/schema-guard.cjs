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

module.exports = { isPostgresIntegerColumn, hasLegacyIntegerIdentitySchema };
