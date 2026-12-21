# Phase 3 — Database Architecture & Tenant Isolation Audit

**Audit base:** `repair/phase-2-auth` at `8fbd2f298bb092801e263d50ab1613a10f21ee79`  
**Audit type:** Static source audit only. No live Neon connection or production database inspection was performed.  
**Safety:** Do not run legacy migrations or the active migration against production until the live schema has been inventoried and a migration path approved.

## Executive finding

The repository currently contains two incompatible database/authentication models:

1. **Active API model (Phase 2):** UUID `brands.brand_id`, UUID `users.user_id`, `users.brand_id`, and JWT claims `user_id / brand_id / role`. The active entrypoint is `server.js -> src/app.js`; the active migration is `src/database/migrate.js`.
2. **Legacy backend model:** integer `tenants.id`, integer `users.id`, `users.tenant_id`, and JWT claims `user_id / tenant_id / role`. Legacy DB/auth modules and migrations under `backend/` still assume this model.

These models are not interchangeable. The active schema's `users` table does not provide the legacy `id` or `tenant_id` columns, while legacy migrations/controllers expect them. Running both migration families against one database can fail partway or leave a mixed schema.

## Findings (severity ordered)

### P0 — Cross-tenant data exposure risk in legacy agent/memory APIs

- `backend/routes/agents.cjs` verifies a token but does not pass a tenant identifier to memory, collaboration, or lessons operations.
- `backend/db/shared-memory.cjs` defaults tenant context to the literal `global` in write/list/search helpers. The agent routes invoke these helpers without an explicit tenant.
- `readMemory(memoryId)`, `getReferences(memoryId)`, `citeMemory(memoryId)`, and related reference/conflict operations are keyed by record ID without consistently enforcing tenant ownership.
- `backend/db/collaboration.cjs`, `backend/db/lessons.cjs`, and `backend/db/system-health.cjs` operate on global tables without tenant predicates.
- `backend/middleware/auth.cjs` reads `decoded.tenant_id`, but Phase 2's active JWT contains `brand_id`, not `tenant_id`. A brand-scoped token therefore has no legacy tenant context; the current helper defaults can silently route work into shared/global data.

**Impact:** If these legacy routes/modules are reachable in a deployment, users may read or write data outside their intended tenant. The correct immediate posture is fail-closed access until a single tenant identity and schema are established.

### P0 — Conflicting users/tenant schema assumptions

- `src/database/migrate.js` creates UUID `brands` and `users(user_id UUID, brand_id UUID, ...)`.
- `backend/db/migrate-auth.cjs` creates integer `tenants(id SERIAL)` and `users(id SERIAL, tenant_id INTEGER, ...)` only when those tables do not already exist.
- `backend/controllers/auth.cjs` queries `users.id`, `users.tenant_id`, and `tenants`.
- `backend/db/migrate.cjs` creates tables with foreign keys to `users(id)` and `tenants(id)`.

**Impact:** On a database initialized by the active UUID migration, legacy auth and migration code will not find the columns/tables it expects. `CREATE TABLE IF NOT EXISTS` does not reconcile an existing table's shape.

### P1 — Legacy data domains have no tenant ownership

- `backend/db/migrate-galaxy.cjs` creates `galaxy_nodes`, `galaxy_edges`, `collaboration_chains`, `collaboration_step_logs`, `lessons_learned`, `system_health_snapshots`, and `agent_activity_log` without tenant keys.
- `backend/db/galaxy.cjs` queries and mutates graph data globally.
- `backend/db/lessons.cjs` and `backend/db/collaboration.cjs` also read/write globally.

**Impact:** Adding tenant filtering in route code alone cannot isolate records that have no tenant ownership column or trusted ownership relationship.

### P1 — Multiple database connection configurations

- `src/config/db.js` uses `DATABASE_URL`.
- `src/database/migrate.js` prefers `NEON_DATABASE_URL` and falls back to `DATABASE_URL`.
- `backend/db/client.cjs` independently creates another pool from `DATABASE_URL` with different SSL behavior.
- The migration and runtime can therefore connect to different endpoints or behave differently under SSL configuration.

**Impact:** Migration success does not prove that the active runtime is using the same database/schema.

### P1 — Migration safety and drift detection are incomplete

- The active migration is transactional and uses `IF NOT EXISTS`, but it does not validate existing column types, constraints, or incompatible table shapes before proceeding.
- Several legacy migrations execute DDL without a consistent transaction or a central migration ledger.
- There is no single ordered migration registry or schema-version preflight covering both migration families.
- No automated test currently proves that all tenant-owned tables have tenant keys, composite ownership constraints, and tenant-filtered access paths.

**Impact:** Existing production schema drift can be silently preserved or fail only after deployment.

### P2 — Missing/inefficient integrity and isolation controls

- Tenant ownership is not consistently enforced through composite foreign keys or database row-level security.
- Some tables have global unique constraints (for example `users.email`) while tenant-level uniqueness expectations are not documented.
- Tenant-aware indexes and cascade behavior are inconsistent across the legacy domain tables.
- No documented backup/restore or rollback procedure exists for a schema consolidation.

## Phase 3 remediation plan

### 3A — Establish the actual database shape (BLOCKING before production DDL)
1. Obtain a schema-only, read-only snapshot of the configured Neon database.
2. Inventory tables, columns/types, primary/unique/foreign keys, indexes, extensions, and migration/version tables.
3. Compare the snapshot against both migration families.
4. Decide whether production is currently UUID-brand, integer-tenant, or mixed. Do not infer this from repository files.

### 3B — Choose one canonical identity and connection layer
1. Confirm one canonical tenant identity (likely the active UUID `brand_id`, subject to production data evidence).
2. Route all DB access through one shared pool/configuration.
3. Remove or quarantine incompatible legacy migrations; add explicit preflight guards so the wrong migration family cannot run.
4. Introduce a versioned migration registry with transactional, idempotent migrations and drift checks.

### 3C — Make every tenant-owned data model tenant-aware
1. Add a tenant/brand ownership key to every tenant-owned table.
2. Add foreign keys and, where appropriate, composite constraints to prevent cross-tenant references.
3. Define which data is intentionally global (platform-level) versus tenant-private; never use implicit `global` as a fallback for an authenticated tenant request.
4. Backfill ownership only from trusted relationships; quarantine ambiguous rows instead of guessing.

### 3D — Enforce isolation in application queries
1. Establish a single authenticated tenant context from verified JWT claims.
2. Require explicit tenant context in all tenant-owned data functions; remove unsafe default tenant values.
3. Scope reads, updates, deletes, joins, references, graph traversal, collaboration, lessons, and stats by tenant.
4. Add database RLS as defense in depth after application-level behavior is verified.
5. Add integration tests proving tenant A cannot read, mutate, cite, reference, search, or infer tenant B's records.

### 3E — Controlled rollout
1. Test migrations against a production-like disposable clone.
2. Verify backup and restore, migration rollback/forward recovery, and row counts.
3. Deploy only after a separate explicit production authorization.

## Required read-only schema snapshot

Run the following on the Neon database using a read-only account/session and share only the output. Do not share a connection string, password, API key, or any secret.

```sql
-- Database identity and installed extensions
SELECT current_database() AS database_name, current_schema() AS current_schema;
SELECT extname, extversion FROM pg_extension ORDER BY extname;

-- Tables and columns
SELECT table_schema, table_name, ordinal_position, column_name,
       data_type, udt_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY table_schema, table_name, ordinal_position;

-- Constraints
SELECT tc.table_schema, tc.table_name, tc.constraint_name, tc.constraint_type,
       kcu.column_name, ccu.table_name AS foreign_table_name,
       ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON tc.constraint_schema = kcu.constraint_schema
 AND tc.constraint_name = kcu.constraint_name
 AND tc.table_name = kcu.table_name
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_schema = ccu.constraint_schema
 AND tc.constraint_name = ccu.constraint_name
WHERE tc.table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position;

-- Index definitions
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
ORDER BY schemaname, tablename, indexname;
```

## Phase 3 exit criteria

- One documented canonical schema and connection configuration.
- All production schema differences are accounted for before any DDL.
- No tenant-owned API path can fall back to a global tenant.
- Tenant isolation tests pass for reads and writes across all covered domains.
- Migration preflight, rollback/recovery notes, and CI verification are green.
- No production migration or deployment is performed without explicit approval.


---

## P0 remediation status (2026-12-21)

The following P0 source-level mitigations have been committed on `repair/phase-3-db-isolation`:

- Shared-memory read/write/search/reference/citation/conflict/relevance/stat operations now require an explicit tenant identifier; the implicit `global` fallback is rejected.
- Memory reads, references, conflict queries/updates, and metrics are constrained to records owned by the authenticated tenant.
- The legacy auth middleware rejects UUID-brand JWTs that do not carry a legacy `tenant_id`; a missing tenant is an authorization failure.
- Agent-memory routes derive tenant identity only from the verified session, never from request body/query parameters.
- Agent collaboration/activity APIs that still rely on non-tenant-owned tables are fail-closed or omit those global records.
- Legacy Galaxy/collaboration and filesystem knowledge-graph APIs are temporarily disabled until their storage is tenant-isolated.
- Legacy integer-tenant migration entrypoints now perform schema preflight checks and refuse to mutate the active UUID user/brand schema.
- The shared-memory migration no longer creates a `global` default and refuses to proceed when existing rows have null/global ownership. Tenant-synced vault files are stored under a tenant-specific directory.

### P0 remains open — external schema evidence required

These changes are defensive source-level mitigations, not proof that production data is correctly assigned. The actual Neon schema and existing row ownership are still unknown. Do not re-enable the disabled knowledge/collaboration APIs or run production migrations until the schema-only snapshot in this report has been reviewed and a trusted ownership/backfill plan exists.

### Verification

- CI lint and syntax jobs passed for the initial P0 implementation commits.
- A first tenant-isolation test run exposed a test-only OpenAI client initialization dependency; the test now supplies a non-used CI placeholder key. The corrected run and latest branch-head CI must be green before P0 source remediation is marked verified.
- Production DB, `main`, and deployments remain untouched.
