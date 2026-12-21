'use strict';

function requireTenantId(tenantId) {
  if (tenantId === undefined || tenantId === null || tenantId === '' ||
      ['global', 'default'].includes(String(tenantId).toLowerCase())) {
    throw new Error('A verified tenant identifier is required');
  }
  const value = String(tenantId);
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid tenant identifier');
  return value;
}

module.exports = { requireTenantId };
