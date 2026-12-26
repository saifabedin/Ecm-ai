'use strict';

const { Pool } = require('pg');

function parseConnectionHost(connectionString) {
  let parsed;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('Database connection URL is invalid');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Database connection URL must use PostgreSQL protocol');
  }
  return parsed.hostname;
}

function isLocalHost(hostname) {
  return ['localhost', '127.0.0.1', '::1'].includes(hostname);
}

/**
 * One PostgreSQL connection contract for API, worker, migrations and local seed.
 *
 * Runtime services use DATABASE_URL (pooler/runtime endpoint).
 * Schema migrations prefer NEON_DATABASE_URL (direct endpoint); CI may use
 * DATABASE_URL only when NODE_ENV=test and the host is loopback.
 */
function resolveDatabaseConfig({
  purpose = 'runtime',
  env = process.env,
  overrides = {},
} = {}) {
  if (!['runtime', 'migration', 'seed'].includes(purpose)) {
    throw new Error(`Unsupported database connection purpose: ${purpose}`);
  }

  let connectionString;
  if (purpose === 'migration') {
    connectionString = env.NEON_DATABASE_URL || null;
    if (!connectionString && env.NODE_ENV === 'test') connectionString = env.DATABASE_URL;
    if (!connectionString && env.NODE_ENV === 'development' && env.DATABASE_URL && isLocalHost(parseConnectionHost(env.DATABASE_URL))) {
      connectionString = env.DATABASE_URL;
    }
  } else if (purpose === 'seed') {
    connectionString = env.NEON_DATABASE_URL || env.DATABASE_URL;
  } else {
    connectionString = env.DATABASE_URL;
  }

  if (!connectionString) {
    const required = purpose === 'runtime' ? 'DATABASE_URL' : 'NEON_DATABASE_URL';
    throw new Error(`Missing ${required} for database ${purpose}`);
  }

  const hostname = parseConnectionHost(connectionString);
  const local = isLocalHost(hostname);

  // NODE_ENV=test is not sufficient authorization to run migrations against
  // a remote database. CI/test migrations must always target disposable local
  // PostgreSQL, even if NEON_DATABASE_URL is accidentally present.
  if (purpose === 'migration' && env.NODE_ENV === 'test' && !local) {
    throw new Error('Test migrations may only use loopback PostgreSQL databases');
  }

  if (env.DB_SSL === 'false' && !local) {
    throw new Error('DB_SSL=false is only allowed for loopback databases');
  }

  const ssl = env.DB_SSL === 'false' || (local && env.DB_SSL !== 'true')
    ? false
    : { rejectUnauthorized: true };

  const max = overrides.max ?? (purpose === 'migration' || purpose === 'seed' ? 1 : 5);
  const idleTimeoutMillis = overrides.idleTimeoutMillis ?? 10000;
  const connectionTimeoutMillis = overrides.connectionTimeoutMillis ?? (purpose === 'runtime' ? 5000 : 10000);
  if (!Number.isSafeInteger(max) || max < 1 || max > 100) {
    throw new Error('Database pool max must be an integer between 1 and 100');
  }
  if (!Number.isSafeInteger(idleTimeoutMillis) || idleTimeoutMillis < 0 ||
      !Number.isSafeInteger(connectionTimeoutMillis) || connectionTimeoutMillis < 1) {
    throw new Error('Database pool timeouts must be valid non-negative/positive integers');
  }

  return {
    connectionString,
    ssl,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
  };
}

function createDatabasePool(options = {}) {
  const { purpose = 'runtime', env = process.env, overrides = {} } = options;
  return new Pool(resolveDatabaseConfig({ purpose, env, overrides }));
}

module.exports = {
  createDatabasePool,
  resolveDatabaseConfig,
  isLocalHost,
};
