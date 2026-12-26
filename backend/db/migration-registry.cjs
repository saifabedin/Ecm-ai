'use strict';

const { createHash } = require('node:crypto');

const MIGRATION_LOCK_KEY = '724011337';

function migrationChecksum(migration) {
  const canonical = {
    version: migration.version,
    name: migration.name,
    steps: migration.steps.map(({ name, sql }) => ({ name, sql })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function validateMigrationList(migrations) {
  if (!Array.isArray(migrations) || migrations.length === 0) {
    throw new TypeError('Migration registry must contain at least one migration');
  }
  const versions = new Set();
  for (const migration of migrations) {
    if (!Number.isSafeInteger(migration.version) || migration.version < 1) {
      throw new TypeError('Migration versions must be positive safe integers');
    }
    if (versions.has(migration.version)) {
      throw new TypeError('Duplicate migration version: ' + migration.version);
    }
    versions.add(migration.version);
    if (typeof migration.name !== 'string' || !migration.name.trim()) {
      throw new TypeError('Migration ' + migration.version + ' requires a name');
    }
    if (!Array.isArray(migration.steps) || migration.steps.length === 0 ||
        migration.steps.some(step => typeof step.name !== 'string' || typeof step.sql !== 'string' || !step.sql.trim())) {
      throw new TypeError('Migration ' + migration.version + ' requires named SQL steps');
    }
  }
  const ordered = [...migrations].sort((a, b) => a.version - b.version);
  for (let index = 0; index < ordered.length; index += 1) {
    if (ordered[index].version !== index + 1) {
      throw new Error('Migration versions must be contiguous and start at version 1');
    }
  }
  return ordered;
}

/**
 * Execute an ordered PostgreSQL migration registry. A version is immutable:
 * changing an already-applied migration checksum is treated as schema drift.
 * Each version is atomic and a transaction-scoped advisory lock serializes runners.
 */
async function runMigrationRegistry(client, migrations, onStep = () => {}) {
  const ordered = validateMigrationList(migrations);
  await client.query([
    'CREATE TABLE IF NOT EXISTS public.schema_migrations (',
    '  version INTEGER PRIMARY KEY,',
    '  name TEXT NOT NULL,',
    '  checksum CHAR(64) NOT NULL,',
    '  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()',
    ')',
  ].join('\n'));

  const applied = [];
  const skipped = [];

  for (const migration of ordered) {
    const checksum = migrationChecksum(migration);
    await client.query('BEGIN');
    try {
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [MIGRATION_LOCK_KEY]);
      const existing = await client.query(
        'SELECT name, checksum FROM public.schema_migrations WHERE version = $1 FOR UPDATE',
        [migration.version],
      );

      if (existing.rows.length) {
        const row = existing.rows[0];
        if (row.name !== migration.name || row.checksum.trim() !== checksum) {
          throw new Error(
            'Migration drift detected at version ' + migration.version +
            '; add a new version instead of editing an applied migration.',
          );
        }
        await client.query('COMMIT');
        skipped.push(migration.version);
        continue;
      }

      for (const step of migration.steps) {
        onStep(step, migration);
        await client.query(step.sql);
      }
      await client.query(
        'INSERT INTO public.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
        [migration.version, migration.name, checksum],
      );
      await client.query('COMMIT');
      applied.push(migration.version);
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        error.rollbackError = rollbackError;
      }
      throw error;
    }
  }

  return { applied, skipped };
}

module.exports = {
  migrationChecksum,
  validateMigrationList,
  runMigrationRegistry,
};
