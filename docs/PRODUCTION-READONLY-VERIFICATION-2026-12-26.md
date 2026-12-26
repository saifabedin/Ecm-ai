# ECM-AI database schema inspection — 2026-12-26

> **Scope clarification from the project owner:** ECM-AI has never been deployed and is not currently hosted. No deployment is planned at this stage. The Neon branch named `production` is only a database branch label; it is not evidence of a deployed ECM-AI service or a verified runtime connection. This document records a read-only inspection of that separately configured Neon project, not a live application production audit. Do not use Dairybuy hosting, VPS, GitHub, credentials, databases, or other infrastructure for ECM-AI.


**Repository:** `saifabedin/Ecm-ai`  
**Branch reviewed:** `repair/phase-1-db-architecture`  
**Neon project:** `winter-mud-56640157`  
**Branch/database:** `production` / `neondb`  
**Inspection mode:** read-only catalog inspection and aggregate SELECTs only.

## Executive decision

**Do not merge P1 or run any migration against the current Neon production branch yet.** The live schema is not the schema assumed by the active UUID-brand API migration or by the P1 schema contract. The migration preflights should fail closed; this is the correct safety behavior. CI passing against a fresh disposable PostgreSQL database does not demonstrate compatibility with this existing production database.

No database DDL, DML, migration, deployment, branch setting, or environment variable was changed during this inspection.

## Previously inspected Neon database facts (not deployed-runtime facts)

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

## Hosting/runtime mapping (not applicable yet)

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


## Follow-up verification — exact P1 head and API/worker route review (2026-12-26)

### Exact-head CI after this verification record

- Documentation commit: `5c92038d88c5b143ed4f1d2a741d431d080e3532`.
- GitHub Actions run [51955165610](https://github.com/saifabedin/Ecm-ai/actions/runs/51955165610) completed successfully on that exact commit.
- Jobs: lint PASS; syntax PASS; PostgreSQL/Redis-backed tests PASS; frontend build PASS; Docker build PASS.
- Test summary from job logs: 120 passed, 0 failed, 0 skipped.
- The CI database was a disposable pgvector PostgreSQL 16 service with loopback connection only. Both migration families ran twice and schema verification passed. This is fresh-install/idempotency evidence, not proof of compatibility with the live production schema described above.

### API route-level review

- `src/utils/engineHandler.js` applies JWT authentication, UUID brand validation, and JWT brand ownership verification before engine run/status handlers. Status lookup includes both `job_id` and `brand_id`.
- `src/routes/command.js` applies the same authentication/brand ownership stack and scopes command audit rows and optimizer/status queries by `brand_id`.
- `src/routes/engines/db-migration.js` is intentionally fail-closed and returns HTTP 503 after authentication/ownership checks; tenant users cannot run migrations through this route.
- These checks are code-level route evidence only. They do not overcome the live API/schema mismatch: active auth and runtime SQL still expect UUID `users.user_id/brand_id` and `brands.business_name`, while the inspected `public` tables use integer tenant identity and a reduced brands table.

### Worker and MCP review

- The queue worker creates a verified tenant context before processing and rejects missing, malformed, or sentinel tenant identifiers. Its DB log and legacy memory helpers still use the tenant-ID schema family. No verified mapping from API JWT `brand_id` UUID to worker `tenant_id` was found.
- `backend/mcp/server.cjs` remains a placeholder: it authenticates a bearer key and echoes tool names/arguments; it does not call a database or implement the advertised search/generate/analyze operations. MCP database access and tenant isolation are therefore not verified or implemented in this server file.

### Protection settings attempt

- Attempted to enable protection on Neon branch `production` using Neon control-plane metadata. Neon rejected the change with HTTP 422: branch protection is unavailable on the current plan. No protection setting changed.
- GitHub `main` was previously observed unprotected. A GitHub ruleset/protection change was not made in this step.
- Operational implication: branch protection needs a supported plan or an alternative manual release-control procedure; do not assume protected-branch enforcement is active.

### Updated decision

P1's exact-head CI is green, and the API engine/command route middleware review is positive. **P1 remains blocked from merge and deployment** by the confirmed production identity-schema mismatch, migration-ledger incompatibility, unresolved API-to-worker identity mapping, unavailable runtime hosting configuration, and MCP placeholder implementation. No production DDL/DML, migration, deployment, or service configuration change was performed.

---

## Follow-up: actual Render deployment and production verification — 2026-12-27

The original sections above record a historical inspection of the separate Neon project `winter-mud-56640157`. That project is **not** the database provisioned for the current Render deployment. The application was subsequently provisioned against a new, dedicated Neon project. Do not conflate the two projects.

### Current deployed infrastructure

- Render API: `ecm-ai-api` — `https://ecm-ai-api.onrender.com`, Free plan, Singapore.
- Render dashboard: `ecm-ai-dashboard` — `https://ecm-ai-dashboard.onrender.com`, Free plan, Singapore.
- API deployed commit: `baf3b76fa4df131733327be5aa345a1a8997bd5a` (PR #9).
- Dashboard deployed commit: `bf150d80563e9d36310062bc32cddb788c43b240` (PR #12).
- Neon project: `ECM-AI-Production`, project ID `muddy-pine-56407159`, PostgreSQL 17, Singapore region, database `ecm_ai`.
- Runtime DB role: `ecm_ai_runtime`. Read-only role metadata checks found no elevated role flags and no CREATE privilege on the public schema/database.
- The canonical UUID-brand schema, indexes, constraints, extensions and migration registry were checked against the runtime role. No missing contract items were found. Application tables were empty at the time of verification.
- Upstash Redis: `ecmairedis`, Singapore; TLS connection and `PING -> PONG` verified.

No credentials or secret values are recorded in this document.

### Production smoke checks

GitHub Actions run 52008640639 (temporary verification branch) passed:

- `GET /health`: HTTP 200 and `status=ok`.
- Invalid/empty `POST /api/auth/login`: expected HTTP 400 validation response; no account or database row was created.
- CORS preflight from the deployed dashboard origin: allowed.
- Dashboard root: HTTP 200 with HTML.
- Dashboard entry JavaScript asset: HTTP 200.
- Full CI on the same run: lint, syntax, disposable PostgreSQL/Redis migrations and schema checks, Node tests, frontend build, Docker build all passed.

The live smoke workflow was run from a temporary feature branch and was not merged into the production CI workflow.

### Frontend security and performance

- Vite upgraded to 6.4.6.
- React Router upgraded to 7.18.8.
- Vulnerable transitive packages were updated with non-forced npm remediation.
- CI `npm audit --json` returned **0 vulnerabilities** across 202 dependencies; Render's production build also reported 0 vulnerabilities.
- Route-level lazy loading reduced the initial JavaScript entry from 647.69 KB to 216.19 KB (69.70 KB gzip). The previous >500 KB chunk warning no longer appears.
- Dashboard production deployment is live on the PR #12 merge commit.

### API rate-limit corrections

- `/health` is excluded from the global API rate limiter. This addresses the recorded Render health-check HTTP 429 event.
- IP-based rate-limit keys use a validated `CF-Connecting-IP` value when present, falling back to the socket/request IP; brand-scoped engine limits remain brand-scoped.
- Regression tests and full CI passed. The live health endpoint returned HTTP 200 after deployment.

### Still blocked / intentionally disabled

- `ENGINE_WEBHOOKS_JSON={}`: all 15 engine webhook URLs remain unconfigured. The API dispatcher and authenticated callback receiver are implemented and covered by local mock integration tests, but real external workflow definitions are not present in the repository.
- Activepieces project currently contains one **disabled, validation-only** ECM-AI webhook test flow. It is not published. No app connections are configured. It must not be published as-is: it has no shared-secret authentication, no AI/business action, and no callback step.
- The existing unrelated n8n Render service was not touched or reused.
- Legacy BullMQ worker remains disabled (`ECM_ENABLE_LEGACY_BULLMQ_WORKER=false)); it still uses the old tenant-ID schema and is not safe to enable against the UUID-brand database.
- MCP endpoint remains a fail-closed placeholder with no real MCP protocol tools; it is not a production-ready tool server.
- No custom domain is configured in Render. The tested URLs are the Render subdomains. `FRONTEND_URL` still references `https://editorschoicemedia.in` and is used by the CORS allowlist; confirm domain intent/DNS before changing that origin.
- Render Free services sleep after idle periods and have no uptime guarantee.
- Render's service metadata has auto-deploy enabled, but GitHub merges did not trigger deployments in this run. The API and dashboard were manually deployed and verified. The GitHub-to-Render auto-deploy webhook/integration remains to be investigated.

### Scope and safety

- No customer data was migrated or created in the live database during these checks.
- All CI database writes were confined to disposable PostgreSQL/Redis service containers.
- No paid plan upgrades were made.
- No unrelated Render services or the historical Neon project were modified.
