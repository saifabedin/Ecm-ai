'use strict';

function requireTenantId(tenantId) {
  if (tenantId === undefined || tenantId === null) {
    throw new Error('A verified tenant identifier is required');
  }
  const value = String(tenantId).trim();
  if (!value || ['global', 'default'].includes(value.toLowerCase())) {
    throw new Error('A verified tenant identifier is required');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid tenant identifier');
  return value;
}

module.exports = { requireTenantId };
