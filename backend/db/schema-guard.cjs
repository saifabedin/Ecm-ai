function isPostgresIntegerColumn(column) {
  return Boolean(column && column.data_type === 'integer' && column.udt_name === 'int4');
}

module.exports = { isPostgresIntegerColumn };
