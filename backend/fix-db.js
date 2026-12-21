const { Pool } = require("pg");

function assertSafeRepairTarget(env = process.env) {
  if (env.NODE_ENV !== "development") {
    throw new Error("Blocked destructive DB repair: NODE_ENV must be exactly 'development'.");
  }
  if (env.ALLOW_DESTRUCTIVE_DB_REPAIR !== "true") {
    throw new Error("Blocked destructive DB repair: set ALLOW_DESTRUCTIVE_DB_REPAIR=true only for an intentional local reset.");
  }
  if (!env.DATABASE_URL) {
    throw new Error("Blocked destructive DB repair: DATABASE_URL is required.");
  }

  let target;
  try {
    target = new URL(env.DATABASE_URL);
  } catch (_error) {
    throw new Error("Blocked destructive DB repair: DATABASE_URL is invalid.");
  }

  if (!["localhost", "127.0.0.1", "::1"].includes(target.hostname)) {
    throw new Error("Blocked destructive DB repair: only a loopback/local PostgreSQL target is allowed.");
  }
}

async function fixDatabase(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // This legacy utility is destructive and is restricted to disposable local databases.
    await client.query("DROP TABLE IF EXISTS users CASCADE");
    await client.query("DROP TABLE IF EXISTS tenants CASCADE");
    await client.query(`
      CREATE TABLE auth_tenants (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE auth_users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID NOT NULL REFERENCES auth_tenants(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await client.query('CREATE INDEX idx_auth_users_email ON auth_users(email)');
    await client.query('CREATE INDEX idx_auth_users_tenant_id ON auth_users(tenant_id)');
    await client.query("COMMIT");
    console.log("Local database repair completed successfully");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Local database repair failed:", err.message);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  (async () => {
    let pool;
    try {
      assertSafeRepairTarget();
      pool = new Pool({ connectionString: process.env.DATABASE_URL });
      await fixDatabase(pool);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    } finally {
      if (pool) await pool.end();
    }
  })();
}

module.exports = { assertSafeRepairTarget, fixDatabase };
