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


## Post-merge and P1 audit checkpoint (2026-12-26)

### P0 post-merge verification

- PR #1 is merged into `main` at `9b19bd5b3d44485f4491182512d2843770ad8674`.
- Post-merge `main` CI run [51933545763](https://github.com/saifabedin/Ecm-ai/actions/runs/51933545763) completed successfully: lint, syntax, test, and build all PASS.
- No production migration or deployment was run.

### P1 branch state

- Working branch: `repair/phase-1-db-architecture`.
- Latest audited code HEAD: `62b33133058e83cd7c232668a9c7a6612b4f2385`.
- The branch is 78 commits ahead of `main`, 0 behind, across 26 changed files.
- No P1 pull request is open. Do not merge until the remaining operational/configuration gates are resolved and a final review is complete.

### P1 code audit fixes

- Found that `NODE_ENV=test` previously allowed migration configuration to select a remote `DATABASE_URL` or `NEON_DATABASE_URL` when TLS was enabled.
- The shared connection factory now rejects every non-loopback migration target in test mode, regardless of which URL variable selected it.
- Added two regression tests covering remote `DATABASE_URL` and remote `NEON_DATABASE_URL` in test mode.
- Removed the duplicate `migrate:shared-memory` package script entry.

### Exact-head verification

- CI run [51954096164](https://github.com/saifabedin/Ecm-ai/actions/runs/51954096164) on exact HEAD `62b33133058e83cd7c232668a9c7a6612b4f2385` completed successfully.
- Lint, syntax, PostgreSQL-backed test job, frontend build, and Docker build all PASS.
- Test output: 120 tests, 120 pass, 0 fail, 0 skipped.
- Both migration families ran twice against disposable CI PostgreSQL; schema verification passed after both runs.
- The latest run is green for the exact audited code head. Documentation-only follow-up commits, if any, must still receive their own CI run.

### Neon control-plane observations (read-only metadata only)

- Confirmed project ID: `winter-mud-56640157` (project display name: `Content systm`).
- Only one branch is listed: `production` (`br-rough-lab-a9d5g250`), marked primary/default and currently ready.
- The production branch is not protected in Neon.
- Its read-write endpoint reports `pooler_enabled=false`; the repository's `.env.example` currently describes runtime `DATABASE_URL` as a pooler URL. This configuration assumption must be reconciled with the actual deployment environment.
- No Neon snapshots were listed. The project reports six-hour history retention.
- The compute was idle/suspended when inspected. No SQL was run because a live read-only query would wake the compute and could incur usage. No secret values were read.

### Repository protection observations

- GitHub reports `main` as unprotected.
- No branch protection or ruleset changes were made.

### Remaining P1 / production-readiness blockers

1. Obtain an operator-confirmed mapping of each deployed API/worker/MCP service to the exact Neon project, branch, database, and schema/search_path. Record environment-variable names and target host class only; do not expose secret values.
2. Resolve whether runtime `DATABASE_URL` should use a direct or pooled endpoint; align Neon endpoint settings, deployment variables, and documentation.
3. Review all API/worker/MCP pool lifecycle and startup/readiness behavior against the shared connection contract.
4. Establish an isolated Neon test branch or other approved production-like disposable target for schema-only verification and recovery rehearsal. No branch was created.
5. Define and verify backup/restore and recovery evidence before any production migration.
6. Review and separately approve GitHub `main` and Neon `production` protection settings.
7. Perform live schema-contract verification only after an isolated test target is available or the operator explicitly approves waking the production compute and any associated usage.

**Current decision:** P1 code changes and exact-head CI are green, but P1 is not signed off. Production runtime mapping, pooler configuration, isolation/recovery evidence, and branch protection remain open. No production database writes, migrations, deployments, or infrastructure changes were performed.


## Project scope correction (2026-12-26)

The project owner confirmed ECM-AI has never been deployed and is not currently hosted; deployment is explicitly out of scope for the current development phase. The Neon branch named `production` referenced in the read-only inspection is a database branch label only, not proof of an application deployment or a live runtime connection. Hosting discovery, runtime endpoint mapping, and production readiness must not block repository-only development work. The schema mismatch remains relevant only as a warning against running migrations against that separately configured Neon database until the intended schema family is decided. All development verification must use GitHub Actions disposable PostgreSQL/Redis services or another explicitly isolated local test environment. Dairybuy infrastructure and credentials are strictly out of scope and must never be reused.
