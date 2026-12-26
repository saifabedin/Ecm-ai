'use strict';

// This historical migration creates platform-global graph/collaboration tables
// without a reviewed tenant ownership model. It is intentionally quarantined.
// Do not re-enable it by adding a database connection or bypassing this guard.
async function migrateGalaxy() {
  throw new Error(
    'Blocked legacy Galaxy migration: global graph/collaboration schema has no approved tenant-aware migration. Use a versioned, tenant-safe schema family instead.',
  );
}

if (require.main === module) {
  migrateGalaxy()
    .then(() => process.exit(0))
    .catch(error => {
      console.error(error.message);
      process.exit(1);
    });
}

module.exports = { migrateGalaxy };
