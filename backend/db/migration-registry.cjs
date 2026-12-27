'use strict';

const { createHash } = require('node:crypto');

const MIGRATION_LOCK_KEY = '724011337';

function migrationChecksum(migration) {
  const canonical = {
    family: migration.family || 'default',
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
  const versionsByFamily = new Map();
  for (const migration of migrations) {
    if (!Number.isSafeInteger(migration.version) || migration.version < 1) {
      throw new TypeError('Migration versions must be positive safe integers');
    }
    const family = migration.family || 'default';
    if (typeof family !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(family)) {
      throw new TypeError('Migration family must be a lowercase identifier');
    }
    if (migration.acceptedHistoricalChecksums !== undefined) {
      const accepted = migration.acceptedHistoricalChecksums;
      if (!Array.isArray(accepted) || accepted.some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))) {
        throw new TypeError('Accepted historical migration checksums must be SHA-256 hex strings');
      }
      if (accepted.length && typeof migration.verifyHistoricalState !== 'function') {
        throw new TypeError('Accepted historical checksums require a schema verification callback');
      }
    }
    if (!versionsByFamily.has(family)) versionsByFamily.set(family, new Set());
    const versions = versionsByFamily.get(family);
    if (versions.has(migration.version)) {
      throw new TypeError('Duplicate migration version in family ' + family + ': ' + migration.version);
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
  const ordered = [...migrations].sort((a, b) => {
    const familyOrder = (a.family || 'default').localeCompare(b.family || 'default');
    return familyOrder || a.version - b.version;
  });
  for (const [family, versions] of versionsByFamily) {
    const sorted = [...versions].sort((a, b) => a - b);
    for (let index = 0; index < sorted.length; index += 1) {
      if (sorted[index] !== index + 1) {
        throw new Error('Migration versions for family ' + family + ' must be contiguous and start at version 1');
      }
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
    '  family TEXT NOT NULL,',
    '  version INTEGER NOT NULL,',
    '  name TEXT NOT NULL,',
    '  checksum CHAR(64) NOT NULL,',
    '  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),',
    '  PRIMARY KEY (family, version)',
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
        'SELECT name, checksum FROM public.schema_migrations WHERE family = $1 AND version = $2 FOR UPDATE',
        [migration.family || 'default', migration.version],
      );

      if (existing.rows.length) {
        const row = existing.rows[0];
        const storedChecksum = row.checksum.trim();
        const checksumMatches = storedChecksum === checksum;
        const acceptedHistoricalChecksum = !checksumMatches &&
          Array.isArray(migration.acceptedHistoricalChecksums) &&
          migration.acceptedHistoricalChecksums.includes(storedChecksum);
        if (row.name !== migration.name || (!checksumMatches && !acceptedHistoricalChecksum)) {
          throw new Error(
            'Migration drift detected in family ' + (migration.family || 'default') + ' at version ' + migration.version +
            '; add a new version instead of editing an applied migration.',
          );
        }
        if (acceptedHistoricalChecksum) {
          await migration.verifyHistoricalState(client, row);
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
        'INSERT INTO public.schema_migrations (family, version, name, checksum) VALUES ($1, $2, $3, $4)',
        [migration.family || 'default', migration.version, migration.name, checksum],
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
