'use strict';

const { isLocalHost } = require('./postgres.cjs');

/**
 * The integer users(id, tenant_id)/tenants(id) migration family is retained
 * only for explicit local legacy-schema repair. It must never run against a
 * remote Neon/production database or the canonical UUID-brand runtime.
 */
function assertLegacyIntegerMigrationAllowed(env = process.env) {
  if (env.NODE_ENV !== 'development') {
    throw new Error('Blocked legacy integer migration: NODE_ENV must be development.');
  }
  if (env.ALLOW_LEGACY_INTEGER_MIGRATIONS !== 'true') {
    throw new Error('Blocked legacy integer migration: set ALLOW_LEGACY_INTEGER_MIGRATIONS=true for an intentional local repair.');
  }
  const connectionString = env.NEON_DATABASE_URL || env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Blocked legacy integer migration: a local database URL is required.');
  }
  let hostname;
  try {
    hostname = new URL(connectionString).hostname;
  } catch {
    throw new Error('Blocked legacy integer migration: database URL is invalid.');
  }
  if (!isLocalHost(hostname)) {
    throw new Error('Blocked legacy integer migration: only loopback PostgreSQL is allowed.');
  }
  return true;
}

module.exports = { assertLegacyIntegerMigrationAllowed };
