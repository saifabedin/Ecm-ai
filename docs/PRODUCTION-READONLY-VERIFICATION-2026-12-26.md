# ECM-AI production read-only verification — 2026-12-26

**Repository:** `saifabedin/Ecm-ai`  
**Branch reviewed:** `repair/phase-1-db-architecture`  
**Neon project:** `winter-mud-56640157`  
**Branch/database:** `production` / `neondb`  
**Inspection mode:** read-only catalog inspection and aggregate SELECTs only.

## Executive decision

**Do not merge P1 or run any migration against the current Neon production branch yet.** The live schema is not the schema assumed by the active UUID-brand API migration or by the P1 schema contract. The migration preflights should fail closed; this is the correct safety behavior. CI passing against a fresh disposable PostgreSQL database does not demonstrate compatibility with this existing production database.

No production DDL, DML, migration, deployment, branch setting, or environment variable was changed during this inspection.

## Production facts verified

- Database: `neondb`; PostgreSQL 18.7.
- Connection default: `current_schema() = public`; `search_path = "$user", public`.
- 196 non-system tables/views were enumerated.
- `public.tenants`: 28 rows; integer `id`; 8 rows have `owner_id`.
- `public.users`: 24 rows; integer `id` and integer `tenant_id`; all 24 point to an existing `public.tenants.id`.
- `public.brands`: 1 row; UUID `brand_id`. The current table has only `brand_id, name, domain, is_active, created_at`; it does not currently have `business_name, niche, whatsapp_number, cal_link,` or `onboarding_complete`. `is_active` is nullable in the live catalog.
- `ecm.tenants` and `ecm.users`: UUID-shaped tables, both currently empty.
- `public.memory` and `public.shared_memory`: both 0 rows. Both have non-null concrete tenant IDs and constraints rejecting blank/`global`/`default` sentinels.
- `public.schema_migrations`: 4 rows, legacy shape `(filename, ran_at)`.
- `public.migrations`: 143 rows.
- `public.schema_versions`: 1 row.
- `drizzle.__drizzle_migrations`: 1 row.
- RLS is disabled on the six inspected tables: `public.memory`, `public.shared_memory`, `public.tenants`, `public.users`, `ecm.tenants`, `ecm.users`. No policies were found for those tables.
- Neon endpoint metadata previously inspected for this project reports `pooler_enabled=false`. The repository environment example describes runtime `DATABASE_URL` as a pooler URL. The actual runtime URL/host cannot be confirmed from the available hosting account.

Only aggregate counts, catalog metadata, and schema definitions were read; no customer row bodies, emails, names, password hashes, API keys, or connection secrets were selected.

## Critical incompatibilities

### 1. Active API identity model does not match the live public schema

The active entrypoint is `server.js -> src/app.js -> src/routes/index.js`. The active auth routes use the UUID-brand model:

- Registration inserts `brands(name, business_name)`, then inserts `users(brand_id, email, password_hash, role)` and expects `users.user_id`.
- Login selects `users.user_id`, `users.brand_id`, and `brands.business_name`.

The live `public.users` table instead has integer `id` and integer `tenant_id`, with no `user_id` or `brand_id`. The live `public.brands` table has no `business_name` column. Therefore the active API's registration/login SQL is incompatible with the inspected production schema and will fail if it reaches this database in its current shape.

The UUID-shaped `ecm.users/tenants` tables do not resolve this: they are empty, the API uses unqualified table names, and the observed search path resolves those names to `public`, not `ecm`.

### 2. P1 UUID-brand migration must refuse this production schema

`src/database/migrate.js` expects an existing `public.users` table to have UUID `user_id` and UUID `brand_id`, with no legacy `id` or `tenant_id`. The live table has the opposite identity columns. The migration's explicit preflight must therefore stop before DDL.

The live `public.brands` table is also missing additive onboarding fields expected by API routes; the P1 migration would normally add them, but the user-table identity preflight blocks the migration first. Do not bypass or weaken this guard.

### 3. P1 migration ledger is incompatible with the existing ledger

P1's registry expects `public.schema_migrations(family, version, name, checksum, applied_at)`. Production already has `public.schema_migrations(filename, ran_at)`. Because the registry uses `CREATE TABLE IF NOT EXISTS`, it will not transform the existing ledger; subsequent registry queries would be incompatible. The schema-contract preflight should detect this. A safe migration design must preserve the existing history and introduce an explicitly versioned ledger strategy rather than overwriting or assuming a fresh table.

### 4. API and worker currently use different identity contexts

The API's active routes/auth use `brand_id` UUID claims. The queue worker validates and propagates `tenant_id`; its DB logging and legacy memory helpers query tenant-scoped legacy tables. The repository does not establish a trusted, complete mapping between the API's brand UUID and the worker's integer/text tenant identity. Do not infer or synthesize that mapping from names or payload fields.

### 5. MCP service is currently a placeholder, not a database-backed tool server

`backend/mcp/server.cjs` authenticates a static bearer key, but its `/v1/tools/call` handler only echoes the requested tool and arguments. It does not execute database tools, use a DB pool, or enforce tenant context. Its advertised `search/generate/analyze` list is not backed by implementations in this file. Do not treat MCP DB connectivity or MCP tenant isolation as implemented.

## Hosting/runtime mapping

- The connected Vercel account lists projects for Dairybuy and related work, but no ECM-AI project. No Dairybuy project was inspected for ECM secrets or treated as ECM infrastructure.
- Repository deployment artifacts describe PM2 and Docker Compose. The deployment script assumes an already-provisioned host and runs `pm2 startOrReload`; it does not identify a surviving production host or provide a live service-to-Neon mapping.
- The historical infrastructure notes in `CLAUDE.md` mention AWS hosts that the existing audit record says were deleted. They are not evidence of a currently deployed runtime.
- No production service environment variable values or secrets were read.

## Required next actions before P1 sign-off

1. Establish the actual surviving hosting/runtime provider and map API, worker, and MCP service instances to environment-variable names, Neon project, branch, database, and endpoint host class. Never record secret values.
2. Choose and document the canonical tenant identity model: integer `tenant_id`, UUID `brand_id`, or a formally linked model with explicit constraints and verified ownership mapping.
3. Align API auth, worker job context, memory/log access, and migration family with that canonical model.
4. Design a non-destructive migration-ledger transition that preserves the four existing `filename/ran_at` records and all other migration history.
5. Resolve the pooler contract using the actual runtime endpoint metadata and the provider's documented connection mode. Do not guess or copy a connection URL from another project.
6. Run migration and recovery rehearsals against a disposable environment representative of the chosen production schema. Do not clone customer data into a new environment without a documented data-handling decision.
7. Add an integration fixture representing the exact observed production schema and prove all migrations fail closed before any DDL when the schema family is incompatible.
8. Only after these gates, prepare a P1 PR for final review. Do not merge or deploy based solely on green fresh-install CI.

## Change log

- This file records findings only; it does not modify runtime code or production data.
- Read-only SQL and schema/catalog inspection completed on the Neon production branch.
- No live deployment, production migration, data mutation, or branch-protection change was performed.
