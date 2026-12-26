const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertLegacyIntegerMigrationAllowed } = require('../backend/db/legacy-migration-guard.cjs');

const localEnv = {
  NODE_ENV: 'development',
  ALLOW_LEGACY_INTEGER_MIGRATIONS: 'true',
  DATABASE_URL: 'postgresql://local:local@127.0.0.1:5432/legacy_test',
};

test('legacy integer migration is allowed only with explicit local opt-in', () => {
  assert.equal(assertLegacyIntegerMigrationAllowed(localEnv), true);
});

test('legacy integer migration rejects production and missing opt-in', () => {
  assert.throws(
    () => assertLegacyIntegerMigrationAllowed({ ...localEnv, NODE_ENV: 'production' }),
    /NODE_ENV must be development/,
  );
  assert.throws(
    () => assertLegacyIntegerMigrationAllowed({ ...localEnv, ALLOW_LEGACY_INTEGER_MIGRATIONS: 'false' }),
    /ALLOW_LEGACY_INTEGER_MIGRATIONS=true/,
  );
});

test('legacy integer migration rejects remote Neon hosts even with explicit opt-in', () => {
  assert.throws(
    () => assertLegacyIntegerMigrationAllowed({
      ...localEnv,
      NEON_DATABASE_URL: 'postgresql://user:secret@ep-example.neon.tech/db',
    }),
    /only loopback PostgreSQL is allowed/,
  );
});

test('all integer-tenant migration CLIs invoke the local-only quarantine guard', () => {
  for (const relativePath of [
    'backend/db/migrate.cjs',
    'backend/db/migrate-auth.cjs',
    'backend/db/migrate-saas.cjs',
    'backend/db/migrate-brand-kit.cjs',
  ]) {
    const source = fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
    assert.match(source, /assertLegacyIntegerMigrationAllowed\(\)/, relativePath);
  }
});


test('global Galaxy migration is quarantined without opening a database connection', async () => {
  const migration = require('../backend/db/migrate-galaxy.cjs');
  await assert.rejects(migration.migrateGalaxy(), /Blocked legacy Galaxy migration/);
});
