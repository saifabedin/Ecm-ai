# P1 Database Architecture — Execution Record

**Branch:** `repair/phase-1-db-architecture`  
**Baseline:** P0 merge `9b19bd5b3d44485f4491182512d2843770ad8674`  
**Status:** In progress; do not merge until all P1 gates and exact-head CI pass.

## P1 audit findings

### PostgreSQL connection construction before this phase

The repository had separate `pg.Pool` construction and SSL behavior in:
- `src/config/db.js` — API runtime pool from `DATABASE_URL`, TLS certificate verification disabled.
- `backend/db/client.cjs` — worker/legacy module pool from `DATABASE_URL`, separate SSL policy.
- `src/database/migrate.js` — active UUID/brand migration preferred `NEON_DATABASE_URL` but silently fell back to `DATABASE_URL`, with TLS verification disabled.
- `src/database/seed.js` — guarded local seed constructed another pool and always disabled TLS verification.

The worker and API run as separate processes under PM2/Compose; they cannot share one in-memory Pool object. They can and must share one configuration/factory contract. Local destructive repair scripts retain their separate local-only guard and are not runtime pools.

### Migration entrypoints before this phase

- Active UUID/brand migration: `src/database/migrate.js`.
- Legacy integer-tenant migration family: `backend/db/migrate.cjs`, `migrate-auth.cjs`, `migrate-saas.cjs`, `migrate-brand-kit.cjs`, and shared-memory migration.
- These families are mutually incompatible and remain guarded by schema preflights. No automatic identity-family selection is permitted.
- No authoritative migration ledger/checksum registry was found in the code search. Active migration currently runs an ordered list of idempotent SQL steps but has no persistent version/checksum ledger.

## Implemented in this P1 branch

1. Added `backend/db/postgres.cjs` as the shared PostgreSQL config/pool factory.
2. Runtime services require `DATABASE_URL`; production migration entrypoints require `NEON_DATABASE_URL`. The only fallback is CI's loopback `DATABASE_URL` when `NODE_ENV=test`.
3. Remote production connections enforce TLS certificate verification. `DB_SSL=false` is rejected for remote production hosts and allowed only for loopback/test.
4. API, worker, active migration, guarded seed, and the legacy migration CLIs now consume the shared factory. Separate processes still create their own bounded pools from the same contract.
5. Added unit tests for URL selection, missing/ambiguous migration configuration, strict TLS, local test behavior, and coverage of all supported pool entrypoints.

## Remaining P1 work

- Add one authoritative, ordered migration registry with checksums and explicit treatment of the two schema families.
- Make old migration entrypoints delegate to the registry or quarantine them as non-runnable compatibility tools.
- Add required-column/type/constraint/index drift checks to the canonical registry.
- Run fresh-install, supported-upgrade, idempotency, and drift tests against disposable PostgreSQL.
- Review connection ownership and pool lifecycle for API, worker, MCP, seed, and all migration CLIs.
- Update the environment contract docs and deployment manifests without deploying or provisioning infrastructure.

## Safety boundaries

- No production migration, production DB mutation, deployment, or infrastructure provisioning is performed in P1.
- The old AWS Ubuntu runtime was deleted and is out of scope. Historical environment values and historical DB target are unknown; no reconstruction is claimed.
- The 37 synthetic memory/test rows deleted in P0 must not be restored or reassigned.


## Additional P1 implementation

6. Added the authoritative `public.schema_migrations` ledger with independent, ordered schema families (`uuid-brand` and `shared-memory`), SHA-256 checksums, immutable applied versions, transaction-scoped advisory locking, and per-version rollback.
7. Registered the active UUID-brand baseline as family `uuid-brand` version 1.
8. Refactored the shared-memory migration into family `shared-memory` version 1; removed its standalone transaction runner and corrected its tenant constraint DO block.
9. Quarantined old integer-tenant migration CLIs behind `NODE_ENV=development`, `ALLOW_LEGACY_INTEGER_MIGRATIONS=true`, and a loopback-only database target. They cannot be run against remote production.
10. Added a schema drift contract covering core identity/data columns, PostgreSQL types/nullability, required indexes, tenant check constraints, foreign keys and reference uniqueness. `npm run db:verify-schema` verifies it.
11. CI now uses a pgvector-enabled disposable PostgreSQL service, runs both migration families twice, and verifies the schema contract after each pass.
12. Added unit and disposable-PostgreSQL integration coverage for URL/TLS resolution, legacy migration quarantine, registry ordering/checksum immutability, idempotency, rollback, and schema drift.

## Current P1 verification

- An earlier branch run had one assertion left over from the pre-registry shared-memory migration; it was replaced with an assertion for the central registry.
- The latest exact-head CI must pass all jobs after the schema contract and pgvector workflow changes before this P1 batch is accepted.
- P1 remains in progress until CI verifies both schema families and drift checks, followed by final review of all migration entrypoints and ownership boundaries.


### Final P1 review additions

- Added pre-DDL type/nullability and missing-column checks for every existing table covered by the contract. Only explicitly additive onboarding columns on `brands` may be absent before their migration steps.
- Expanded the schema contract to cover all migration-created core columns and indexes, migration-ledger shape, tenant sentinel checks, brand foreign keys, and memory conflict/reference foreign keys and uniqueness.
- Hardened the shared pool factory so overrides cannot replace the selected connection URL or weaken TLS; non-PostgreSQL URLs and remote `DB_SSL=false` are rejected in every environment.
- Added regression tests for these failure paths.

The latest exact-head CI is the acceptance gate for this batch. P1 is not marked complete or merged until it finishes green and the final diff review passes.


- Existing-table preflight now also validates primary keys, tenant/brand foreign keys, memory-reference uniqueness and existing tenant-sentinel checks before issuing DDL. Missing additive onboarding fields on `brands` remain explicitly allowed because the ordered migration adds them.
- The legacy Galaxy/global graph migration was reduced to a no-DB fail-closed stub; the analytics migration remains blocked. Neither can open a database connection.
- Exact-head CI run `51938323559` passed: 118 tests, 0 failures, 0 skipped; lint, syntax, frontend build and Docker build all green.
