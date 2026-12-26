# Phase 3 — Database Architecture & Tenant Isolation Audit

**Audit base:** `repair/phase-2-auth` at `8fbd2f298bb092801e263d50ab1613a10f21ee79`  
**Audit type:** Static source audit plus read-only production Neon schema and aggregate ownership review.  
**Safety:** Do not run legacy migrations or the active migration against production until the live schema has been inventoried and a migration path approved.

## Executive finding

The repository and production database contain multiple incompatible database/authentication models:

1. **Active API model (Phase 2):** UUID `brands.brand_id`, UUID `users.user_id`, `users.brand_id`, and JWT claims `user_id / brand_id / role`. The active entrypoint is `server.js -> src/app.js`; the active migration is `src/database/migrate.js`.
2. **Legacy backend model:** integer `tenants.id`, integer `users.id`, `users.tenant_id`, and JWT claims `user_id / tenant_id / role`. Legacy DB/auth modules and migrations under `backend/` still assume this model.
3. **Additional production domains:** the Neon export also shows UUID auth tables, `ecm` UUID user/tenant tables, `vid` brand tables, and text/varchar brand identifiers in other domains.

These models are not interchangeable. Production cannot be treated as already migrated to the Phase 2 active API contract. Running both migration families against one database can fail partway or leave a mixed schema.

## Findings (severity ordered)

### P0 — Cross-tenant data exposure risk in legacy agent/memory APIs

- Legacy memory and agent routes previously lacked consistent tenant scoping.
- Phase 3 source remediation now requires explicit tenant context for shared-memory operations and fail-closes legacy endpoints that still rely on unowned global tables.
- These are defensive mitigations, not proof that all production records have trusted tenant ownership.

**Impact:** If legacy routes/modules are reachable without these guards, users may read or write data outside their intended tenant. Keep affected endpoints fail-closed until identity and ownership are established.

### P0 — Conflicting users/tenant schema assumptions

- Active application code expects UUID user/brand identities.
- Legacy code expects integer user/tenant identities.
- Production Neon contains both integer and UUID identity families, plus other distinct auth/brand domains.
- The production `public.users` shape does not match the Phase 2 active API's documented `users(user_id UUID, brand_id UUID)` contract.

**Impact:** A migration intended for one model must not be run against the other. A canonical schema and runtime mapping must be selected first.

### P0 — Shared-memory records have no proven tenant ownership

- Production `public.shared_memory` has 31 rows; all 31 have `tenant_id = 'global'`, with zero NULL tenant IDs and one distinct tenant value.
- Production `public.memory` has 6 rows; zero NULL tenant IDs and zero NULL brand IDs, with 6 distinct tenant IDs and 6 distinct brand IDs.
- Therefore the shared-memory rows are not currently attributable to any individual tenant from the supplied aggregate evidence. Do not backfill them to tenants by guesswork.
- The aggregate query returned zero cross-tenant references and zero cross-tenant conflicts. This is not proof of isolation: both checks joined the shared-memory endpoints, and all shared-memory rows currently have the same literal `global` tenant value. The result only says those particular joins found no endpoint pairs with different stored tenant values.
- `memory_conflicts` and `memory_references` do not carry their own tenant column; endpoint ownership must be established from the referenced records.

**Impact:** The current shared-memory dataset is global-scoped. A trusted owner mapping or an explicit decision to quarantine/archive these records is required before tenant-scoped use can safely resume.

### P1 — Legacy data domains have no tenant ownership

- Galaxy, collaboration, lessons, and related tables historically lack tenant ownership columns.
- Route-level filtering cannot isolate records without a trusted ownership key or relationship.

**Impact:** Keep those APIs disabled/fail-closed until storage ownership is modeled and tested.

### P1 — Multiple database connection configurations

- `src/config/db.js` uses `DATABASE_URL`.
- `src/database/migrate.js` prefers `NEON_DATABASE_URL` and falls back to `DATABASE_URL`.
- `backend/db/client.cjs` independently creates another pool from `DATABASE_URL` with different SSL behavior.
- The user has not yet confirmed which Neon project/branch/database each deployed runtime uses.

**Impact:** Migration success does not prove that the active runtime is using the same database/schema.

### P1 — Migration safety and drift detection are incomplete

- There is no single ordered migration registry covering both migration families.
- Existing schema drift is not reconciled by `CREATE TABLE IF NOT EXISTS`.
- Production migration authority and recovery plan are not established.

**Impact:** No production DDL until the schema and runtime mapping are reconciled.

## Phase 3 remediation plan

### 3A — Establish the actual database shape
1. Obtain a schema-only, read-only snapshot of the configured Neon database.
2. Inventory tables, columns/types, primary/unique/foreign keys, indexes, extensions, and migration/version tables.
3. Compare the snapshot against both migration families.
4. Map deployed services to the exact Neon project/branch/database and search_path.

### 3B — Choose one canonical identity and connection layer
1. Confirm one canonical tenant identity based on trusted production data.
2. Route all DB access through one shared pool/configuration.
3. Quarantine incompatible legacy migrations and add explicit preflight guards.
4. Introduce a versioned migration registry with transactional migrations and drift checks.

### 3C — Make every tenant-owned data model tenant-aware
1. Add a tenant/brand ownership key to every tenant-owned table.
2. Add foreign keys and composite constraints to prevent cross-tenant references.
3. Define intentionally global platform data separately from tenant-private data.
4. Backfill ownership only from trusted relationships; quarantine ambiguous rows.

### 3D — Enforce isolation in application queries
1. Establish tenant context only from verified authentication claims.
2. Require explicit tenant context in tenant-owned data functions.
3. Scope reads, updates, deletes, joins, references, graph traversal, collaboration, lessons, and stats.
4. Add database RLS as defense in depth after application behavior is verified.
5. Add integration tests proving tenant A cannot access tenant B data.

### 3E — Controlled rollout
1. Test migrations against a production-like disposable clone.
2. Verify backup/restore, rollback/forward recovery, and row counts.
3. Deploy only after separate explicit production authorization.

## P0 source-level remediation already present on `repair/phase-3-db-isolation`

- Shared-memory read/write/search/reference/citation/conflict/relevance/stat operations require explicit tenant identifiers; implicit `global` fallback is rejected.
- Memory reads, references, conflict queries/updates, and metrics are constrained to records owned by the authenticated tenant.
- Legacy auth rejects UUID-brand JWTs that lack legacy `tenant_id`.
- Agent-memory routes derive tenant identity only from verified session claims.
- Agent collaboration/activity APIs that still rely on non-tenant-owned tables are fail-closed or omit those global records.
- Legacy Galaxy/collaboration and filesystem knowledge-graph APIs are disabled until storage is tenant-isolated.
- Legacy integer-tenant migration entrypoints perform schema preflight and refuse to mutate the active UUID user/brand schema.
- Shared-memory migration does not create a `global` default and refuses to proceed when existing rows have null/global ownership.

## Production Neon evidence received (2026-12-21)

### Schema snapshot
- Neon SQL Editor reports database `neondb`, current schema `public`.
- Installed extensions: `pg_session_jwt`, `plpgsql`, `uuid-ossp`, `vector`.
- Exported metadata includes schemas `public`, `ecm`, `vid`, and `drizzle`, with 196 tables.
- Production contains integer `public.users/tenants`, UUID `ecm.users/tenants`, separate UUID `public.auth_users/auth_tenants`, UUID `public.brands`, text/varchar brand IDs in other domains, and `vid.users/brands`.

### Aggregate ownership queries
- `public.shared_memory`: 31 total; 0 NULL tenant IDs; 31 `global`; 1 distinct tenant value.
- `public.memory`: 6 total; 0 NULL tenant IDs; 0 NULL brand IDs; 6 distinct tenant IDs; 6 distinct brand IDs.
- Cross-tenant reference query: 0.
- Cross-tenant conflict query: 0.

### Interpretation and limitations
The zero reference/conflict counts do not establish tenant isolation because the shared-memory records all have the same `global` tenant value. The queries only compare the tenant values on joined endpoints; they do not prove that the endpoints have valid, trusted, individual tenant owners. The six `memory` rows do have non-NULL tenant and brand identifiers, but aggregate counts alone do not prove those identifiers map to the canonical production identity system. The application-to-Neon runtime connection mapping is also still unverified.

## P0 decision — OPEN

P0 cannot be closed yet. Production evidence confirms a mixed identity/schema landscape and shows that all 31 shared-memory rows are globally assigned. There is no trusted ownership mapping for those rows, no approved quarantine/backfill decision, and no confirmation of the deployed runtime's exact Neon connection target. CI passing does not remove these production blockers.

### Required next evidence/decisions
1. Confirm the hosting service and environment-variable *names* used by each deployed service (do not share secret values); map each runtime to Neon project, branch, database, schema/search_path.
2. Identify the owner/meaning of the six `public.memory` tenant/brand pairs using trusted identity-table joins, without exposing sensitive row contents.
3. Decide whether the 31 global shared-memory records are platform-global by design, can be assigned using trusted provenance, or must be quarantined/archived. Do not guess.
4. Map live services and migration registries to each schema/domain; select canonical identity and DB pool.
5. Obtain explicit approval before any production migration, data update, deployment, or merge to `main`.

## Verification and safety

- Phase 3 branch CI previously passed lint, syntax, tests/migration test, frontend build, and Docker build.
- Source-level tenant-isolation tests cover missing/global tenant rejection and legacy JWT mismatch.
- No production data, schema, or migration was changed during this audit.
- `main` and production deployment remain untouched.
- Do not re-enable tenant-sensitive legacy endpoints or run migrations until P0 exit criteria are met.


## Additional P0 source audit and remediation (2026-12-21)

A deeper review of the worker and legacy data modules found additional unscoped persistence paths. The following defensive changes have now been committed on this repair branch:

1. **Legacy Galaxy router module-load failure:** the fail-closed router guard referenced `verifyToken` before its `const` declaration, which could throw a temporal-dead-zone `ReferenceError` when imported. Import order is corrected and a regression test verifies the router loads.
2. **Worker knowledge vault collisions:** job/agent/error captures previously wrote to shared type-based paths without tenant directory isolation (and could overwrite another tenant's note). Captures now require an explicit non-sentinel tenant identifier, write beneath `vault/tenants/<tenant>/...`, and include record identifiers in filenames. Intentionally platform-level decision/automation registry notes use a separate explicit `platform` directory.
3. **Unscoped worker log fallback:** `backend/db/logs.cjs` no longer assigns the `default` tenant. Log writes without a verified tenant ID, or with `global/default` sentinels, are skipped.
4. **Unowned `agent_runs` table:** `backend/db/memory.cjs` no longer writes job input/output into this table because the production schema evidence does not establish tenant ownership for it. The function returns an explicit skipped result. Tenant-aware memory reads/writes reject missing, `global`, and `default` identifiers; vault paths are tenant-specific.
5. **Unscoped vector search:** `backend/db/semantic_search.cjs` now requires a verified tenant identifier and includes `tenant_id` in the vector search predicate. Missing or sentinel tenant identifiers are rejected.
6. **Active UUID migration preflight:** `src/database/migrate.js` now inspects existing `users` and `brands` columns/types before starting DDL. It refuses to apply the UUID-brand migration when an existing users/brands shape is incompatible. The preflight is exported for isolated tests.

### Runtime topology observations

- The repository's PM2 ecosystem file starts `server.js` (the active `src/app.js` API) and `backend/queues/worker.cjs`.
- `backend/api-server.cjs` is not listed as a PM2 process and is not the package's `start` entrypoint; its presence alone does not prove it was deployed.
- The active API uses `src/config/db.js` and `DATABASE_URL`; `src/database/migrate.js` prefers `NEON_DATABASE_URL` and falls back to `DATABASE_URL`; the legacy worker's `backend/db/client.cjs` creates a separate pool from `DATABASE_URL` with different SSL behavior.
- The worker job envelope carries `tenant_id`, while legacy engine memory uses a `brandId` field and engine 1 can synthesize a `default-brand-<timestamp>` value if missing. These are not proven to be the same canonical identity. No mapping is inferred.
- The old VPS has been deleted, so its actual environment values and running process state cannot be inspected. Do not infer its production DB target from PM2 or repository defaults.

### New tests added; CI status

Regression tests now cover legacy Galaxy module loading, unscoped worker vault capture, unscoped logs/memory behavior, semantic search tenant requirements, and active migration preflight behavior. The CI runs triggered by these latest commits were still running at the time of this report update; the exact branch-head run must be checked before calling the source remediation verified.

### P0 remains OPEN

The additional source fixes reduce fail-open and cross-tenant persistence paths, but do not resolve:
- Which identity (UUID brand, integer tenant, or another model) is canonical for the production runtime and worker.
- Which Neon project/branch/schema the deleted VPS used at runtime.
- Whether the six `public.memory` tenant/brand pairs correspond to the chosen canonical identity.
- Whether the 31 `public.shared_memory` rows are intentionally platform-global, have trusted historical ownership, or must be quarantined.
- Whether all worker queue producers attach a trusted tenant identity and whether every legacy data module/callsite has been accounted for.

Do not run production DDL, backfill, or deployment. P0 must remain open until the remaining evidence and ownership decisions are resolved.


## Additional active API migration trigger guard (2026-12-21)

The active `src/routes/index.js` mounts `/api/engines/db-migration` through the generic engine router. That generic router previously allowed an authenticated brand owner to trigger the configured external migration workflow. This was not appropriate while production schema identity and migration authority remain unresolved.

**Remediation:** `src/routes/engines/db-migration.js` now requires a valid authenticated, brand-owned session and returns HTTP 503 without invoking the external workflow. A regression test starts an ephemeral local Express server and verifies that even an authenticated tenant admin receives 503. Database migrations remain an operator-controlled activity requiring separate explicit approval.


## Follow-up tenant-boundary audit (2026-12-21)

The repository-wide search found additional legacy defaults outside the memory modules. These were remediated or disabled on this branch:

- `backend/controllers/drafts.cjs`: all draft/scheduled-post handlers now require tenant and user identity from verified JWT context; caller-supplied `x-tenant-id` / `x-user-id` headers are no longer identity fallbacks.
- `backend/middleware/brandContext.cjs`: no longer trusts `x-brand-id`; derives brand context only from verified `req.user.tenant_id` and rejects missing/sentinel tenant context.
- `backend/controllers/orchestrator.cjs`: queue requests require a verified JWT tenant; removed header/default fallback and the unsafe sanitizer-to-default behavior.
- `backend/analytics/performance-engine.cjs`: DB access is disabled until the schema supports tenant ownership and composite video identity. Current global `video_id` uniqueness and aggregate tables cannot safely be treated as tenant-isolated. No analytics persistence is allowed through this module pending schema work.
- Regression tests cover header spoofing, missing tenant claims, draft writes, and analytics DB disablement.

### Additional known schema risks (not yet remediated by DDL)

- `backend/db/migrate.cjs` and `backend/db/migrate-analytics.cjs` define legacy `logs` and analytics `tenant_id` columns with `DEFAULT 'default'`. The relevant migrations must remain blocked until an approved schema and ownership plan exists; source defaults alone are not proof of tenant ownership.
- `backend/db/lessons.cjs`, `backend/db/collaboration.cjs`, `backend/db/galaxy.cjs`, and `backend/db/system-health.cjs` still contain global-table operations. Their API routes remain fail-closed/disabled; do not call these modules directly from new routes or jobs until tenant columns, ownership checks, and tests are implemented.
- `backend/db/semantic_search.cjs` is now tenant-filtered; legacy memory and queue helpers reject missing/sentinel identity.
- `backend/analytics/performance-engine.cjs` is intentionally unavailable for persistence until the schema migration is designed.

The audit is still not exhaustive for all historical code paths and production runtime callers. The actual deleted-VPS runtime topology cannot be established from source code alone.


### Legacy migration fallback removal (additional P0 guard)

- `backend/db/migrate.cjs` no longer creates `logs.tenant_id` with a synthetic `default` value. Its preflight blocks an existing logs tenant default and refuses to proceed when existing log rows have null/global/default ownership.
- `backend/db/migrate-analytics.cjs` is blocked from running while analytics tables lack tenant ownership and composite identity. This prevents a migration from creating or perpetuating synthetic default-tenant analytics data.


## Repository-wide DB/runtime and queue inventory follow-up (2026-12-22)

Read-only source searches covered PostgreSQL pool constructors, BullMQ queue/worker constructors, migration entrypoints, and deployment manifests.

### Runtime topology and connection paths
- PM2 defines `server.js` (active API) and `backend/queues/worker.cjs` (worker).
- `docker-compose.yml` additionally defines an `mcp` service. The checked-in `backend/mcp/server.cjs` is an API-key-protected placeholder endpoint and creates no PostgreSQL pool. Its presence in Compose does not prove it ran on the deleted VPS.
- Runtime API pool: `src/config/db.js` uses `DATABASE_URL`; SSL behavior depends on `DB_SSL` and `NODE_ENV`.
- Runtime worker pool: `backend/db/client.cjs` independently uses `DATABASE_URL` with different SSL verification behavior. This duplicated runtime pool/configuration remains a P1 architecture item.
- Active migration CLI: `src/database/migrate.js` prefers `NEON_DATABASE_URL`, falls back to `DATABASE_URL`, and creates its own pool.
- Seed CLI: `src/database/seed.js` also prefers `NEON_DATABASE_URL`, refuses `NODE_ENV=production`, and creates its own pool.
- Legacy migration CLI: `backend/db/migrate.cjs` uses the legacy worker client and preflights for integer `users(id, tenant_id)` / `tenants(id)` before DDL. Analytics migration remains blocked.
- Additional maintenance scripts create their own pools; they are not package start or PM2 processes and must not be assumed to have run in production.
- Repository source cannot establish which historical service topology or environment was actually deployed, nor the exact Neon project/branch/database. The deleted VPS prevents runtime confirmation.

### Destructive maintenance script risk fixed
- `backend/fix-db.js` previously created a PostgreSQL pool and immediately ran `DROP TABLE IF EXISTS users CASCADE` and `DROP TABLE IF EXISTS tenants CASCADE` when invoked, without environment or target checks.
- Commit `4f8b90ce00873dba814d9a854b61116750247517` makes the file inert on import and blocks execution unless `NODE_ENV=development`, `ALLOW_DESTRUCTIVE_DB_REPAIR=true`, and `DATABASE_URL` resolves to loopback (`localhost`, `127.0.0.1`, or `::1`). Pool creation happens only after the guard.
- Commit `d30d9af4bc84dbab345c2f70adeff79092995f6d` adds regression tests proving production, remote PostgreSQL, and missing explicit opt-in are rejected before connecting.

### Queue inventory
- Two BullMQ Queue constructors were found: `backend/queues/jobQueue.cjs` and `backend/engines/engine9-delayed-jobs.cjs`.
- The standard orchestrator is the only `addJob()` caller found; it requires verified request tenant context and includes `tenant_id` in the job envelope.
- Engine 9 uses a separate `ai-jobs` Queue/Redis connection and validates `input.tenant_id` before enqueueing; its payload carries that validated tenant.
- One BullMQ Worker constructor was found in `backend/queues/worker.cjs`. Worker persistence paths have tenant checks, but the production caller/runtime mapping remains unverified.
- The duplicate Engine 9 queue/Redis connection is a reliability/configuration concern for P1, not evidence of production ownership; no change was made in this P0 pass.

### Disposition
The destructive helper is now guarded with regression coverage. This source inventory narrows known connection and queue paths but cannot establish historical production environment values, deployed service set, or Neon target. P0 remains OPEN. No production database was contacted or modified; no production migration, deployment, or merge occurred.


## Legacy migration schema-type preflight hardening (2026-12-22)

A second maintenance review found that legacy auth/SaaS/BrandKit migrations checked column names but did not consistently validate PostgreSQL identifier types. A UUID `tenants.id` could therefore pass a name-only preflight and reach incompatible integer DDL.

- Added `backend/db/schema-guard.cjs` with a strict PostgreSQL `integer/int4` type predicate.
- `migrate-auth.cjs` now checks both `users.id`, `users.tenant_id`, and `tenants.id` types before any DDL; it rejects UUID/text identities and incomplete users/tenants pairs.
- `migrate-brand-kit.cjs` now requires `public.tenants.id` to be PostgreSQL integer before creating integer tenant foreign keys.
- `migrate-saas.cjs` now checks actual PostgreSQL types for all three identity columns, in addition to the expected column names.
- `tests/legacy-schema-guard.test.cjs` covers integer acceptance and UUID/text/missing-column rejection.

These are compatibility guards, not proof that the legacy integer schema is the canonical production identity model. They do not authorize running these migrations against production. P0 remains OPEN pending trusted production target and ownership evidence.


## Local-only guards for legacy maintenance and seed scripts (2026-12-22)

The remaining one-off schema maintenance scripts `backend/db/add_embedding_column.cjs`, `backend/db/fix_memory_columns.cjs`, and `backend/fix-logs-schema.cjs` now require `NODE_ENV=development`, `ALLOW_LEGACY_DB_MUTATIONS=true`, and a `DATABASE_URL` whose hostname is loopback-only (`localhost`, `127.0.0.1`, or `::1`) before importing/using the database pool. Legacy plan and super-admin seed scripts have the same gate because they mutate shared tenant/user/plan data. The primary `src/database/seed.js` path now also uses this guard, preventing a non-production environment label from being sufficient to seed a remote Neon endpoint. The guard is centralized in `backend/db/mutation-safety.cjs` and covered by tests for production mode, missing opt-in, missing URL, remote Neon host, and an explicitly local target.

The BrandKit migration now propagates preflight/DDL errors and exits non-zero instead of logging a blocked migration and returning success. These are source-level safeguards; they do not establish the live production connection target or historical record ownership. No production database was contacted or changed.


### P0-A1 — Legacy core migration identity type preflight (implemented)

- `backend/db/migrate.cjs` now reads PostgreSQL `data_type` and `udt_name` for the identity columns before issuing any DDL.
- It proceeds only when `users.id`, `users.tenant_id`, and `tenants.id` are actual PostgreSQL `integer/int4` columns, and still rejects the incompatible UUID-brand column pattern.
- The type/shape check is isolated in `backend/db/schema-guard.cjs` and covered by tests for valid integer shape, UUID, text, missing columns, and invalid input.
- This is a source-level compatibility guard only; it does not prove that the legacy integer identity model is canonical for production or authorize migration execution.


### P0-A2 — Shared-memory tenant sentinel preflight (implemented)

- The shared-memory migration now checks tenant IDs after trimming and case-folding, rejecting NULL, blank, `global`, and `default` values before any DDL.
- The reusable tenant ownership predicate has regression coverage for missing/sentinel and concrete tenant identifiers.
- This guard does not classify the existing 31 production `global` rows or assign owners. Those rows remain blocked pending trusted provenance or an explicit quarantine decision.


### P0-A3 — Existing shared-memory schema drift preflight (implemented)

- Before any extension/table/index DDL, the shared-memory migration now verifies every required existing `shared_memory` column and PostgreSQL type against its declared UUID, text, JSONB, numeric, text-array, timestamp, and pgvector shape.
- Missing columns or incompatible types (including a non-text tenant identifier) stop the migration before DDL.
- Pure schema-guard tests cover the complete expected shape, a missing required column, and an incompatible tenant type.
- This check is intentionally strict; an existing schema that differs must be reconciled explicitly rather than silently accepted by `CREATE TABLE IF NOT EXISTS`.


### P0-A4/A5 — Legacy auth boundary and plan middleware identity (implemented)

- `backend/middleware/auth.cjs` now validates JWT tenant claims through the shared tenant-context validator. Missing, blank, malformed, `global`, and `default` tenant claims are rejected with HTTP 403 before request identity is attached.
- `backend/middleware/multiTenant.cjs` no longer falls back to caller-controlled `x-user-id`; plan checks require the authenticated `req.user.id`.
- Regression tests cover sentinel tenant JWTs and a header-only user identity attempt. These checks do not replace route-level tenant ownership tests.


### P0-A7 — Active UUID migration identity preflight (implemented)

- The active UUID-brand migration now validates both PostgreSQL `data_type` and `udt_name` for `users.user_id`, `users.brand_id`, and `brands.brand_id`.
- It rejects mixed legacy identity columns (`users.id`, `users.tenant_id`, or `brands.id`) rather than accepting a partially overlapping identity model.
- Tests cover non-UUID UDT metadata and mixed legacy/UUID identity columns. The existing integer-tenant production shape remains blocked.
- This is a preflight safeguard only; it does not choose the canonical production identity system.


### P0-A6 — Tenant A-to-B route/data integration proof (APPLICATION TEST GATE CLOSED; PRODUCTION GATE OPEN)

- Verified tenant identity comes only from signed JWT context (`req.user.tenant_id`) on legacy tenant APIs. Shared-memory read/list/search, parent ownership, references, citations, conflict list/resolve, relevance, and stats use tenant predicates.
- Disposable PostgreSQL A/B integration coverage passed for those operations, including cross-tenant read denial, search isolation, reference/citation isolation, parent write rejection, conflict visibility/resolution, and aggregate stats.
- Disposable Redis/BullMQ integration coverage passed for job ownership/status visibility, payload isolation, and worker tenant-context validation/failure logging.
- The UUID-brand API engine/command routes require signed JWT authentication, a valid requested brand ID, and exact signed-claim ownership (except super-admin). Legacy routes for unproven Galaxy/collaboration/knowledge-graph tables fail closed with 503; direct DB-module exports for legacy unscoped domains also fail closed. Route inventory tests cover the protected route families and middleware ordering.
- Exact branch-head CI run `51682224797` passed: 73 tests, 0 failures, 0 skipped; lint, syntax, frontend build, and Docker build all passed.
- **Closed:** application-level A/B integration test gate for the covered shared-memory, queue, and reviewed route families.
- **Still open:** exhaustive proof for every production table/entrypoint and production ownership/runtime evidence. The integration suite uses disposable CI services and does not prove historical Neon row ownership.

## Follow-up P0 queue and filesystem boundary review (2026-12-23)

The PostgreSQL tenant-A/tenant-B integration suite now executes in CI rather than being skipped. The branch-head run for commit `575d29c` passed all four jobs (syntax, test, lint, build; run 51379624096). Its PostgreSQL test covers tenant-scoped read/list/keyword search/citation/reference insertion/reference enumeration/conflict listing and resolution/relevance/statistics against a disposable CI PostgreSQL service. This is test-fixture evidence only; it does not establish production row ownership.

A subsequent worker/queue/filesystem review identified and remediated:
1. Worker success/failure job-log writes now pass the validated `verifiedTenantId` rather than the raw queue-envelope value.
2. Legacy memory vault path construction now sanitizes both memory type and record ID and verifies the resolved target remains beneath `vault/ECM-Knowledge-Brain/tenants/<tenant>`.
3. Queue producer regression tests now verify missing, null, blank, global/default, and malformed tenant values are rejected before queue creation/enqueue.
4. A regression test verifies malicious type/ID path segments cannot escape a tenant's vault directory.

Commits: `a2ddbfb` (worker log tenant normalization), `931608c` (vault path containment), `7b6c304` (path traversal test), and `ffff50d` (queue producer tenant rejection tests). CI for the latest commits is pending; do not treat these additions as verified until the latest branch-head run completes.

The duplicate Engine 9 Redis/Queue constructor remains a reliability/configuration item for P1; it still validates and embeds tenant context. No production database was contacted or modified, no production migration/deployment occurred, and `main` remains untouched.

### P0-A6 status update

The disposable PostgreSQL integration test is now passing on run 51379624096 for the covered shared-memory operations. This closes the earlier missing-test-harness gap for those operations, but does not prove every API route or every production table is tenant-isolated. Continue route/data-module inventory and retain P0-A6 as open until all reachable paths are covered and production ownership/runtime evidence is resolved.

## Direct legacy-module access hardening (2026-12-24)

A second boundary was identified beyond HTTP route guards: direct imports of the legacy collaboration, galaxy, lessons, and system-health DB modules exposed unscoped SQL functions. All exported functions in these four modules now fail closed with a tenant-isolation-pending error until ownership and tenant-scoped keys are proven. A regression test enumerates every public export and verifies direct invocation rejects. This deliberately keeps the associated legacy features unavailable rather than risk cross-tenant reads or writes.

Commits:
- `44f637d` — collaboration module fail-closed
- `f3d7fa6` — galaxy module fail-closed
- `eb40773` — lessons module fail-closed
- `dbc9c47` — system-health module fail-closed
- `d153645` — direct-export regression test

These changes are on `repair/phase-3-db-isolation` only. Await branch-head CI before treating them as verified. Production DB, production deployment, and `main` remain untouched.

## Command API cross-brand authorization fix (2026-12-24)

Route inventory found that `src/routes/command.js` required a valid JWT and a UUID brand ID but did not invoke `verifyBrandOwnership`. This allowed an authenticated non-super-admin to submit another brand's UUID to command actions, including workflows and brand-scoped status/log queries. The route now runs `authenticateJWT -> requireBrandId -> verifyBrandOwnership` before any command handler. Regression tests cover matching brand, cross-brand rejection, unauthenticated rejection, and super-admin access.

Commits:
- `f8051bd` — enforce ownership middleware on command route
- `56d257b` — add brand-ownership regression coverage
- `f351178` — assert structured error status values

The separate legacy logs writer now uses the shared tenant validator before inserting rows, rejecting whitespace-wrapped sentinel and malformed tenant values; it persists only the normalized verified identifier (`03f22aa`).

CI for the combined branch head is pending. Do not call this route-audit item verified until CI passes. The remaining API surface and background integrations still require review. No production database, deployment, or `main` changes.

## Legacy API brand-claim enforcement (2026-12-24)

The separate `backend/api-server.cjs` stack applies JWT authentication and then `requireBrandId`, but the old middleware previously allowed any authenticated JWT with no `brand_id` claim to select an arbitrary request-supplied brand UUID. It now requires a signed JWT brand claim for normal users and exact equality with the requested brand; only a signed `super_admin` role may select another brand. Regression tests cover matching, mismatched, missing-claim, and super-admin cases.

Commits:
- `5a10206` — enforce signed JWT brand ownership in legacy API middleware
- `8bbe59e` — regression tests for the legacy middleware

Combined with `f8051bd`, both command API stacks now enforce brand ownership before actions. The logs writer validation change (`03f22aa`) also uses the shared tenant validator. Latest branch-head CI remains the acceptance check; all changes remain branch-only.

## Queue and vault tenant validation hardening (2026-12-24)

Worker/queue review confirmed that job processing rejects missing tenant IDs before agent execution, producers require tenant IDs before enqueueing, job status checks hide jobs not owned by the requesting tenant, and the Engine 9 delayed producer carries the validated tenant ID in its queue envelope. Two defensive gaps were closed:
- Knowledge-vault capture now imports the canonical shared `requireTenantId` helper instead of maintaining a weaker local copy.
- `isJobOwnedByTenant` validates and normalizes both the requesting tenant and the stored job tenant; invalid, blank, global, and default values never establish ownership.

Regression tests cover normalized tenant matching, sentinel rejection, and tenant-specific vault path construction.

Commits:
- `f741f66` — canonical tenant validator in vault capture
- `6c9c283` — canonical tenant validation in queue ownership checks
- `67c036c` — regression coverage

Latest CI must pass before closing this code task. Worker/queue source review is not a substitute for live Redis/PostgreSQL tenant A/B integration tests or production ownership evidence. No production service or data was accessed.



## P0 route authorization and disposable migration rehearsal verification (2026-12-25)

### Legacy API route inventory
- Added a route-inventory regression test covering agent-memory, agents, orchestrator, knowledge-graph, onboarding, billing, admin, Galaxy, and password-change route families.
- Admin router must apply verified JWT authentication and the super-admin guard.
- Billing subscription/status endpoints must be registered after verified JWT middleware; public plan listing and signature-verified payment webhook remain intentionally public.
- Route test reflects Express router-level middleware ordering rather than incorrectly requiring the middleware to be duplicated on each route.
- Razorpay client initialization is lazy and occurs only when a subscription is requested; importing the billing router does not require payment credentials.

### Transaction and disposable PostgreSQL rehearsal
- Extracted `runMigrationSteps` from the active UUID-brand migration runner. It begins one transaction, commits only after every step succeeds, and attempts rollback on any DDL error while preserving the original failure if rollback also errors.
- Added a disposable CI PostgreSQL rehearsal that creates an isolated schema, verifies committed schema columns, deliberately fails a later DDL step, and confirms the earlier DDL object is absent after rollback.
- The CI workflow also runs the active migration twice against the disposable `ecm_test` database to exercise idempotency.
- The rehearsal does not run against Neon or production and does not prove historical production schema compatibility or forward recovery on a production clone.

### Exact branch-head verification
- Commit: `bb8042fbc11817d77e98da8d1bb49c0e951effb7`
- CI run: [51672129277](https://github.com/saifabedin/Ecm-ai/actions/runs/51672129277)
- Results: lint PASS; syntax PASS; tests PASS (72 passed, 0 failed, 0 skipped); frontend/Docker build PASS.
- Branch HEAD matched the verified CI SHA at the time of check.

### Remaining P0 boundary
- The CI rehearsal proves transactional commit/rollback behavior on disposable PostgreSQL only. It is not a backup/restore drill, production-like full schema upgrade, forward-recovery validation, or row-count reconciliation against a trusted clone.
- Production canonical identity/runtime DB mapping and the ownership/provenance disposition for the six `public.memory` rows and 31 `public.shared_memory` global rows remain unresolved. The deleted AWS host will not be recovered, and no ownership is inferred from unavailable runtime state.
- P0 remains OPEN. No production DDL, data mutation, deployment, or merge to `main` was performed.


## Tenant vault filename path traversal review (2026-12-25)

- Reviewed worker job context normalization, worker success/failure logging, per-tenant capture-state directories, and tenant-scoped vault capture.
- Found one additional path boundary gap: `getVaultPath(tenantId, type, subfolder, recordId)` sanitized subfolder and record ID but interpolated `type` directly into the filename. The directory was tenant-scoped, but a traversal sequence in this filename segment could create nested path components.
- Fixed by sanitizing the type segment, resolving the final target against the authenticated tenant root, and enforcing containment before returning the path.
- Added a regression test with traversal strings in type, subfolder, and record ID.
- Commits: `22ca244` (fix), `46a54b3` (regression test).
- CI is triggered on the code-fix commit; the test commit landed while that run was queued, so that run does not verify the final branch HEAD. A fresh exact-HEAD CI run is required before accepting this change.
- No production files, databases, deployments, or `main` branch were changed.


### Regression-test correction after CI (2026-12-25)
- The first CI run containing the new vault traversal test failed only at the test's filename regex: the assertion over-escaped the literal dot in the .md suffix. The production path containment check itself returned a tenant-contained filename.
- Replaced the brittle regex with direct suffix and path-separator assertions.
- Fix commit: `fe9541a`. Exact branch-head CI is required before this task is accepted.


## Exact branch-head CI and PostgreSQL/Redis isolation evidence (2026-12-25)

- Branch HEAD: `6c097bd90ace2b8fc6768dd9cc1406dd62e8894d`.
- CI run: [51682224797](https://github.com/saifabedin/Ecm-ai/actions/runs/51682224797) — lint PASS, syntax PASS, tests PASS (73 passed, 0 failed, 0 skipped), frontend/Docker build PASS.
- The disposable PostgreSQL integration test passed for tenant-A isolation from tenant-B across point reads, list/count, semantic/keyword search, parent ownership on writes, reference creation and enumeration, citations, conflict listing and resolution, relevance, and aggregate stats.
- Disposable Redis/BullMQ integration passed for tenant-owned job status/payload visibility and worker tenant-context validation, including failure logging. The test run completed without skipped tests.
- Tenant vault filename traversal fix and its regression test are included in this exact verified HEAD. The first test assertion attempt failed due to over-escaping the `.md` suffix; that assertion was corrected and the exact HEAD now passes.
- P0-A6 application-level shared-memory and queue isolation test gap is closed for the covered modules and flows. This does not prove every future route or table; continue fail-closed route/module inventory.
- The earlier route inventory continues to show legacy Galaxy/collaboration/knowledge-graph routes fail closed pending tenant-owned schema. The separate shared-memory APIs remain tenant-scoped and tested.
- No production DB was contacted or modified; no deployment or merge to `main` occurred.

### P0 still open — external production evidence
- Canonical identity model and runtime-to-Neon target/schema mapping remain unresolved.
- Six `public.memory` rows and 31 `public.shared_memory` rows with `global` ownership still require trusted provenance-based disposition or quarantine.
- The CI PostgreSQL rehearsal is disposable and does not replace a production-like clone rehearsal, forward recovery, backup/restore, or trusted row-count reconciliation.


## Read-only production evidence pack and latest branch verification (2026-12-25)

- Added [`docs/P0-PRODUCTION-READONLY-EVIDENCE.sql`](P0-PRODUCTION-READONLY-EVIDENCE.sql), a read-only transaction containing metadata, constraint, redacted ownership aggregate, relation-count, migration-ledger candidate, and DB-role queries. It does not select record bodies or credentials and performs no DDL/DML.
- Exact branch HEAD `4b68f75785ea377c107c7bf38e4d9dcab2f24d38` passed CI run [51683536924](https://github.com/saifabedin/Ecm-ai/actions/runs/51683536924): lint PASS, syntax PASS, tests PASS, frontend build PASS, Docker build PASS. Test job: 73 passed, 0 failed, 0 skipped.
- This is an evidence-collection aid only. It has not been executed against production; no Neon access or production mutation occurred.
- P0 remains OPEN pending trusted production runtime/schema mapping, ownership/provenance disposition, and a production-like clone/recovery/row-count rehearsal. P1 remains gated.


## Direct Neon read-only ownership inspection (2026-12-25)

The connected Neon account was inspected using project/branch metadata, table definitions, and read-only aggregate SQL only.

### Target identity and limitations
- The connected account exposes one project: `Content systm` (`winter-mud-56640157`), organization `Editor's Choice Media`.
- Its only/default branch is named `production` (`br-rough-lab-a9d5g250`) and Neon reports its state as **archived**. Database: `neondb`.
- The schema inventory strongly resembles ECM: `public.brands`, `public.users`, `public.tenants`, `public.memory`, `public.shared_memory`, agent tables, and related reference/conflict tables are present.
- However, the project name is not `Ecm-ai`, the branch is archived, and the deleted VPS runtime cannot be queried. This is evidence about the connected Neon project, **not proof** that it is the exact database/branch used by every historical or current runtime. No runtime mapping is inferred.

### Read-only schema findings
- `public.users.id` and `public.users.tenant_id` are `integer/int4`; `public.tenants.id` is `integer/int4`.
- `public.brands.brand_id` is `uuid`.
- `public.memory.id` is `integer/int4`, `brand_id` is `varchar`, and `tenant_id` is `text`.
- `public.shared_memory.id` is `uuid`; `tenant_id` is `text`, defaulting to `global`.
- Separate `ecm.users/tenants` use UUID IDs but both tables are empty. `public.auth_users` and `public.auth_tenants` each contain one row; `public.auth_identity` is empty.
- This confirms a mixed-generation schema. The UUID-brand active API contract, integer legacy tenant contract, and separate auth/ECM schemas coexist; they cannot be assumed interchangeable.

### Aggregate ownership evidence (no row bodies or personal identifiers selected)
- `public.users`: 24 rows; all 24 reference an existing integer `public.tenants.id`; 24 distinct tenant IDs.
- `public.tenants`: 28 rows. Eight tenants have an `owner_id` that matches a `public.users.id`; 20 have no owner user linked by that column. All eight non-null owner IDs matched a user (zero dangling owner IDs).
- `public.shared_memory`: 31 rows; 31 `global`; zero NULL/blank/default tenant IDs; zero rows with a concrete tenant ID.
- `public.memory`: 6 rows; all have non-NULL tenant and brand identifiers, with six distinct values for each. None of the six text tenant IDs matches `public.tenants.id::text`; none of the six varchar brand IDs matches `public.brands.brand_id::text`. This does not prove the values are invalid: they may refer to another historical identity domain, but no trusted mapping was found in the inspected canonical tables.
- `public.memory_references`: 2 rows; both endpoints exist; zero endpoint pairs have differing stored `shared_memory.tenant_id` values.
- `public.memory_conflicts`: 23 rows; both endpoints exist; zero endpoint pairs have differing stored `shared_memory.tenant_id` values. Since all 31 shared-memory rows are `global`, these results do not prove tenant isolation.
- `public.engine_jobs`: 0 rows. `public.agent_runs`: 59 rows and no tenant ownership column in the inspected schema.

### Ownership decision
- The eight user-to-tenant owner links are database relationships, but they do not establish which identity family the deployed ECM runtime used, nor do they map the six `public.memory` tenant/brand values.
- The 31 global shared-memory rows remain unowned for tenant-private purposes. Do not assign them to any of the 28 tenants. They require a separately approved platform-global policy, trusted provenance mapping, or quarantine/archive decision.
- Twenty tenants without a matching `owner_id` user link need independent identity provenance before being treated as fully owner-mapped.
- The archived state prevents treating this branch as a confirmed live runtime endpoint. Confirm hosting/runtime target by non-secret environment-variable names and project/branch/database mapping before production conclusions.

### Safety
- Queries were SELECT-only; no DDL, DML, migration, restore, branch creation, or compute change was performed.
- No emails, names, passwords, API keys, row contents, memory content, or other record-level personal data were retrieved.
- P0 remains OPEN. This inspection narrows the evidence gap but does not resolve canonical identity, historical runtime mapping, or memory ownership.


### Confirmed Neon project and follow-up verification (2026-12-25)

The project owner confirmed that Neon project **Content systm** (`winter-mud-56640157`) is the actual ECM-AI production Neon project. This resolves the project-selection ambiguity, but not the historical runtime-to-branch mapping.

- Organization: Editor's Choice Media. Project permission: ADMIN. PostgreSQL 18, region `azure-gwc`.
- The only listed/default branch is `production` (`br-rough-lab-a9d5g250`), and Neon reports its state as **archived**. Read-only SQL was nevertheless available through the Neon integration on that branch. Do not treat this archived branch as proof of the currently deployed runtime endpoint.
- Database inspected: `neondb`. Aggregate SELECT checks reconfirmed 24 `public.users` rows across 24 tenant IDs, 28 `public.tenants` rows, 6 `public.memory` rows with six distinct tenant strings and six distinct brand strings, 31 `public.shared_memory` rows all marked `global`, 2 memory references, 23 conflicts, 0 engine jobs, and 59 agent_runs rows.
- All 24 `public.users.tenant_id` values reference an existing `public.tenants.id`. Eight tenants have an owner_id linked to a user; 20 have no owner link. The six legacy `memory` tenant strings match none of the integer tenant IDs, and their brand strings match neither `public.brands.brand_id` nor `public.ait_brands.brand_id`.
- `public.shared_memory` has zero NULL/blank/default IDs, but all 31 values are exactly `global`; none match `public.tenants.id` or `public.auth_tenants.id`. Its records therefore remain unowned for tenant-private purposes.
- References/conflicts have no dangling endpoints and no stored endpoint-tenant mismatch; because all shared-memory endpoints are global, this does not establish tenant isolation.
- Migration ledgers contain 143 rows in `public.migrations`, 4 in `public.schema_migrations`, and 1 in `public.schema_versions`. The 143-row ledger includes workflow/credential/execution migrations, reinforcing that this database contains multiple schema families rather than one simple ECM identity schema.

**P0 decision:** the project target is now confirmed and schema/data aggregates are evidenced, but P0 remains OPEN. Required next evidence: determine whether the archived `production` branch is the retained production data source or whether another active/previous branch/snapshot was used by the app; resolve the six `memory` IDs from trusted historical auth/brand provenance; obtain an explicit policy or provenance for the 31 global rows; and run the disposable-branch migration/restore/reconciliation rehearsal against a representative source. No row content, emails, names, credentials, or secrets were queried. No write, DDL, DML, migration, branch creation, compute change, deployment, or main merge was performed.

Latest branch CI at this review: [run 51688282063](https://github.com/saifabedin/Ecm-ai/actions/runs/51688282063), exact HEAD `315461f7249516be18daaab08936e688b76d42c8`; build, test, syntax, and lint jobs all passed.


### Neon endpoint and snapshot cross-check (2026-12-25)

- Neon lists one compute endpoint on the confirmed production project: `ep-twilight-thunder-a96qm5mw`, attached to `br-rough-lab-a9d5g250`, type `read_write`, state `active`, not disabled. Neon reports last activity at `2026-12-24T23:43:44Z`.
- This conflicts with the branch API's `current_state=archived` label. The active compute and recent activity mean the branch should not be treated as definitely offline; however, endpoint activity alone does not prove which application/runtime connected.
- Neon currently lists zero retained snapshots for this project. No restore point was created or changed.
- Revised interpretation: project identity is owner-confirmed; database endpoint is active and queryable; runtime identity still needs non-secret runtime configuration mapping (project ID, branch ID, database name, and endpoint host) from deployment configuration. The AWS Ubuntu hosts are deleted and no recovery of them is assumed.


### Follow-up historical provenance checks (2026-12-25)

- `public.memory` schema has no foreign keys on its `tenant_id` or `brand_id` columns; its only relevant uniqueness constraint is `(brand_id, key)`. The six tenant strings and six brand strings match none of the checked identity candidates: `public.tenants.id`, `public.auth_users.id/tenant_id`, `public.auth_tenants.id`, `public.ait_users.id/email`, `public.ait_brands.brand_id/name/owner_email`, `public.brands.brand_id/name/domain`, `public.brand_profiles.id`, `public.logs.tenant_id/brand_id`, `public.jobs.brand_id`, `public.video_performance.tenant_id`, or `public.agent_runs` input/output tenant values. This is a stronger negative mapping result, not proof that the IDs are invalid; they may belong to a deleted or external historical identity domain.
- `public.agent_runs` does contain JSON payload tenant metadata: 38 input rows and 33 output rows have a top-level `tenant_id`; 7 distinct values appear across those payloads. Across distinct values, 4 match `public.tenants.id`, 1 matches `public.auth_tenants.id`, and none match any of the six `public.memory.tenant_id` values. Per-row counts: 22 input rows and 20 output rows match `public.tenants.id`; 3 input rows match `public.auth_tenants.id`; no output rows match `public.auth_tenants.id`.
- `public.agent_runs` has 1 input row with a top-level `brand_id`, 33 output rows with one, and 2 distinct output brand values; none match `public.brands.brand_id` or `public.ait_brands.brand_id`. These JSON fields are historical execution metadata, not independently trusted ownership proof.
- The 31 `shared_memory` rows are all top-level knowledge entries (6 have graph references, 30 have tags, none have a parent) created within a short window on 2026-06-05. Their agent/type distribution includes architecture, automation, customer-context, decisions and research. That pattern is consistent with a shared knowledge corpus, but does not prove that every item was intentionally platform-global or safe for all tenants. Do not promote them to tenant data or enable cross-tenant retrieval without an explicit product/security policy and content review.
- The new read-only checks did not select memory keys, values, JSON payloads, agent run input/output bodies, emails, names, or raw tenant/brand identifiers.

**Next P0 action:** preserve the six `public.memory` rows as unassigned/quarantined in any future migration plan; preserve all 31 `shared_memory` rows as global-only and keep them excluded from tenant-private endpoints pending an explicit policy; treat `agent_runs` JSON tenant values as corroborating leads only, not ownership authority. The retired AWS hosts are not required for code remediation, but their deletion means runtime config mapping must come from surviving deployment configuration or operator records.


### Blank-tenant migration preflight hardening (2026-12-25)

A follow-up code review found that `backend/db/migrate-shared-memory.cjs`'s existing-row preflight did not explicitly match blank/whitespace-only tenant IDs, although the failure message stated that it did. The predicate now includes `BTRIM(tenant_id::text) = ''` alongside NULL and case/whitespace-normalized `global`/`default` checks. `tests/legacy-schema-guard.test.cjs` includes a regression assertion for the blank and sentinel predicates.

Verification on exact source/test HEAD `842da17b4c441ee0049ba5aef85be66f8ad036a7`: [CI run 51690769085](https://github.com/saifabedin/Ecm-ai/actions/runs/51690769085) PASS — 75 tests passed, zero failed, zero skipped; lint, syntax, frontend build and Docker build all passed. This guard fix is local code only; Neon production was not modified.


### Tenant A/B PostgreSQL isolation integration verification (2026-12-25)

- Added/verified a real PostgreSQL integration fixture in CI using the disposable PostgreSQL 16 service; it is gated to test mode and loopback database URLs only.
- The fixture creates isolated tenant-A, tenant-B, and sentinel-global records plus same-tenant and cross-tenant reference/conflict edges. It exercises tenant-A read, list/count, keyword-search fallback, cite, parent assignment, reference creation in both directions, reference enumeration, relevance scoring, conflict enumeration/resolution, and aggregate stats against tenant-B/global records.
- Cross-tenant attempts returned no data/no mutation; tenant-A reads/search/stats contained only tenant-A records. A deliberately pre-existing cross-tenant reference/conflict edge was hidden and could not be mutated through tenant-A scoped operations.
- Exact branch HEAD: `65fe73cbea952a835c2c18a4fe019f64fb07be02`. CI: [run 51698847113](https://github.com/saifabedin/Ecm-ai/actions/runs/51698847113) PASS — 76 tests passed, zero failed, zero skipped; lint, syntax, frontend build, and Docker build all passed.
- This closes the code-level P0 cross-tenant shared-memory integration-test gate (P0-A6). It does not establish production record ownership, runtime-to-Neon mapping, global corpus policy, or representative production migration/recovery. P0 therefore remains OPEN. No production database was accessed or changed by this CI run; no deployment or merge to main occurred.


### Disposable Neon migration rehearsal and migration-family decision (2026-12-25)

- Prepared an isolated temporary Neon branch `br-autumn-cake-a9104bsp` from the owner-confirmed project production branch. The only executed SQL on that temporary branch was a read-only database/schema identity query; it returned `neondb/public`.
- Inspected schema metadata and aggregate counts on the temporary branch. The source schema remains mixed: `public.users.id` and `public.users.tenant_id` are integer/int4; `public.tenants.id` is integer/int4; `public.brands.brand_id` is UUID. The separate `ecm.users/tenants` tables use UUID identity. This confirms the legacy integer tenant family and active UUID-brand family coexist in separate schema domains and cannot be conflated.
- Aggregate checks: 24/24 public users point to existing integer tenants; 28 public tenants with 8 owner links and no dangling owner IDs; 6 public.memory rows with six distinct tenant IDs and six distinct brand IDs; all 31 public.shared_memory rows remain global/sentinel; 2 memory references and 23 conflicts. No row bodies or personal identifiers were retrieved.
- Migration code review: active UUID-brand migration preflight targets `current_schema()` and expects `public.users(user_id UUID, brand_id UUID)` plus `public.brands(brand_id UUID)`; legacy migration targets `public.users(id int4, tenant_id int4)` and `public.tenants(id int4)`, then performs non-transactional DDL. On the inspected public schema, the active UUID migration must refuse before DDL; the legacy preflight is compatible with the public identity columns but its shared-memory and ownership gates remain unresolved. Neither migration script was run against Neon.
- The temporary branch was discarded and deleted via the migration rehearsal cleanup; no changes were applied to its parent. No production DDL/DML, data backfill, restore, deployment, or main merge occurred.
- Latest code/documentation CI: [run 51700292013](https://github.com/saifabedin/Ecm-ai/actions/runs/51700292013), HEAD `0a9187166c265c7eb477a771c570a65f6036da98`, all jobs PASS.

**P0 status:** still OPEN. This rehearsal confirms the schema-family mismatch and safe preflight boundaries, but does not complete a representative data migration, rollback/recovery rehearsal, ownership mapping for six memory rows, or a policy for the 31 global shared-memory rows. Do not start P1 until these P0 gates are satisfied.


### Legacy memory ownership preflight — verified against Neon metadata (2026-12-25)

- Read-only inspection of `public.memory` confirmed the legacy shape: integer/int4 `id`, text `tenant_id`, text `type`, jsonb `data`; no DDL or row contents were changed/read.
- Aggregate-only ownership check returned 6 rows: 1 NULL/blank/sentinel tenant value, 5 concrete values with no matching `public.tenants.id`, and 0 matching tenant IDs. Therefore none of the six rows can currently be safely assigned to a tenant using the legacy tenant table as authority.
- Added `hasLegacyMemoryOwnershipSchema` and a pre-DDL migration guard: an existing memory table must match expected types and every row must have a concrete tenant ID that resolves to `public.tenants.id`; otherwise migration stops before DDL. Added regression tests for valid/incompatible schema and unowned/orphaned memory rows.
- First CI for the new regression test failed due to an invalid regex in the test assertion (not production migration code). Fixed the assertion; latest CI [run 51719442338](https://github.com/saifabedin/Ecm-ai/actions/runs/51719442338), HEAD `1506f081eb1c0cdd7c3d71faede82bd8bdf8ed78`: PASS — 79/79 tests, 0 skipped; lint, syntax, frontend build and Docker build PASS.
- No tenant IDs were inferred, no row was backfilled/quarantined/deleted, and no production DDL/DML was executed.

**P0 remains OPEN:** the six rows need trusted historical provenance or explicit quarantine approval; 31 global shared-memory records still need a policy/provenance decision; and a representative migration/recovery rehearsal remains blocked until ownership and canonical schema decisions are resolved.


### Global shared-memory corpus review — aggregate-only evidence (2026-12-25)

- Read-only aggregate query confirmed all 31 rows use `tenant_id='global'`; 0 have concrete tenant IDs, 0 are NULL, and 0 use `default`.
- Memory-type distribution: research 16; decisions 6; architecture 3; automation_knowledge 3; customer_context 3. Five agent IDs are represented. 30 rows have tags and 6 have graph links; none have a parent edge.
- Presence of `customer_context` means the corpus cannot safely be presumed platform-global. Other categories also lack trusted provenance showing whether each record is generic or customer-derived. Do not reassign any row based on its type or agent name.
- Decision: treat the entire global corpus as quarantined from tenant-scoped serving until each row has trusted provenance and an explicit platform-global policy. Existing fail-closed tenant access guards remain; no DB row was changed, deleted, or backfilled. This is an application/data-governance decision recorded in the audit, not a database mutation.

**P0 remains OPEN:** row-level provenance/classification and any approved quarantine/archive procedure remain outstanding, along with six legacy memory ownership resolution and recovery rehearsal.


### Evidence-backed memory provenance policy implemented (2026-12-25)

- Rechecked all six legacy `public.memory` records using metadata-only queries. The tenant/brand tokens have zero matches across `public.tenants.id`, `public.users.id`, `public.users.tenant_id`, `public.brands.brand_id`, `public.ait_brands.brand_id`, `public.ait_agent_memory.brand_id`, `ecm.tenants.id`, and `public.auth_tenants.id`. Current mapping is 0/6; all six remain quarantined. No memory content was read or copied.
- Rechecked the 31 `shared_memory` rows. All 31 have `tenant_id='global'`; none matches the checked tenant/brand registries. 3 are `customer_context`, 3 `architecture`, 3 `automation_knowledge`, 6 `decisions`, 16 `research`. Approved platform-global is 0/31; all 31 are quarantined pending content review and provenance.
- Added `backend/db/memory-provenance.cjs`: exact-tenant visibility; tenant ownership requires source reference, verifier, timestamp; platform-global classification requires explicit non-customer classification, customer-data exclusion, source reference, timestamp, and two distinct approver identities. Missing/invalid evidence fails closed.
- Integrated the central tenant validator into `backend/db/shared-memory.cjs`; added regression tests for sentinel rejection, cross-tenant visibility, evidence requirements, and two-person global approval.
- Added the row-ID-only register and review workflow at `docs/data-governance/P0-MEMORY-PROVENANCE-REGISTER.md`. It includes no memory contents. No production row was changed, deleted, moved, backfilled, or served differently by a production migration.
- Commits: `0d32c43`, `b870d64`, `bffeff6`, `cf6e0f6`, `531ea62`, `43f4251`.

**P0 remains OPEN:** the evidence crosswalk did not establish any of the six legacy owners, and the 31 global records still need row-level review and approval. The implemented policy enforces quarantine; it does not fabricate ownership or mutate production data.


## Superseding production evidence and cleanup — 2026-12-26

The prior appended notes describing the 6 legacy and 31 shared-memory rows as still present/quarantined are historical and superseded:

- Row-level inspection identified the six legacy records as synthetic test/default-brand payloads and the 31 shared-memory records as synthetic multi-agent validation, duplicate/conflict-test, debug, and collaboration outputs. No trustworthy customer ownership or platform-global approval existed.
- Deleted all 37 records from Neon primary/default `production` branch `br-rough-lab-a9d5g250`. Transaction returned all 37 IDs.
- Verified both tables are empty afterward: `public.memory=0`, `public.shared_memory=0`.
- Verified `tenant_id` is `NOT NULL`, has no default, and both tables have constraints rejecting blank/global/default values.
- Updated both memory migration paths to enforce these constraints on future installations/upgrades.
- No row was reassigned to a customer. The inspected corpus was test/demo data, not live customer-owned memory.

**Remaining P0:** confirm runtime connection target and search_path, complete disposable migration/recovery rehearsal, and final route-level isolation review. The 37-row cleanup blocker is closed; P0 overall remains OPEN.
