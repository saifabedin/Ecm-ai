// Analytics persistence is intentionally disabled until every analytics table
// has tenant ownership, tenant-aware unique keys, and a reviewed data backfill.
//
// Do not add DDL here until the tenant-isolation migration plan is approved.
async function migrateAnalytics() {
  throw new Error(
    '[Analytics] Migration blocked: tenant ownership and composite keys are not yet defined'
  );
}

if (require.main === module) {
  migrateAnalytics()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}

module.exports = { migrateAnalytics };
