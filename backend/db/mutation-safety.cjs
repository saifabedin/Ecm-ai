function assertLocalDbMutationAllowed(action, env = process.env) {
  if (env.NODE_ENV !== 'development') {
    throw new Error(`Blocked ${action}: NODE_ENV must be exactly 'development'.`);
  }
  if (env.ALLOW_LEGACY_DB_MUTATIONS !== 'true') {
    throw new Error(`Blocked ${action}: set ALLOW_LEGACY_DB_MUTATIONS=true for an intentional local-only operation.`);
  }
  if (!env.DATABASE_URL) {
    throw new Error(`Blocked ${action}: DATABASE_URL is required to verify a local PostgreSQL target.`);
  }
  let hostname;
  try {
    hostname = new URL(env.DATABASE_URL).hostname.toLowerCase();
  } catch {
    throw new Error(`Blocked ${action}: DATABASE_URL is not a valid PostgreSQL URL.`);
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname)) {
    throw new Error(`Blocked ${action}: only a loopback/local PostgreSQL target is allowed (received host: ${hostname}).`);
  }
  return true;
}

module.exports = { assertLocalDbMutationAllowed };
