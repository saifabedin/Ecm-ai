# Deep System Audit — 2026-12-27

## Scope and method

Repository: `saifabedin/Ecm-ai`  
Audit branch: `feature/tenant-scoped-oauth-integrations`  
Audit baseline: commit `d19d6a06654d4ce8a317add174916f8441f3ce61`  
Scope: repository inventory, active API entrypoints, route mounts, auth/tenant middleware, OAuth callback and completion flow, migration registry/schema contracts, staging Neon schema/ledger, frontend API calls, CI, Render service configuration, PM2 and Docker Compose.

This is a focused deep audit of the active runtime and all identified legacy/runtime boundaries. It is not a claim that every line of every legacy AI engine has been functionally tested.

## Executive summary

The repository has a useful UUID-brand foundation and tenant-scoped Meta OAuth building blocks, but the product surface is ahead of the active backend. The highest risks are:

1. Meta OAuth token exchange fails at the provider exchange stage; the old logs discarded the upstream error details.
2. Applied migration checksums in staging differ from current source. The schema itself validates, but historical migration identity must be preserved and verified.
3. Many frontend screens call API routes that are not mounted by the active Express app.
4. The active runtime uses external webhook dispatch; the internal BullMQ worker is legacy/quarantined, but deployment configuration previously tried to start it.
5. Authentication, rate-limit identity and role handling need stronger consistency.

Production was not accessed for mutation and remains untouched.

## Critical findings

### P0 — Meta OAuth callback failure

Staging OAuth audit aggregates showed three failed callbacks, three consumed OAuth states, zero pending connections, zero connected Meta connections and zero saved assets. The callback failure stage was `authorization_code_exchange`; Meta error code was `1`.

The old error normalization retained only a generic status and code. It discarded provider message/type and `fbtrace_id`, preventing reliable diagnosis.

Remediation:
- Preserve sanitized upstream status, provider code/subcode, type, truncated/redacted message, trace ID and transport error code.
- Never log access tokens, app secrets, authorization codes or full provider payloads.
- Add tests for provider errors and transport timeouts.
- Perform another real authorization only after the diagnostic build is deployed.

### P0 — Migration history drift

The staging `schema_migrations` ledger contains historical checksums that do not match current source for UUID-brand, Shared Memory and OAuth migrations. Hybrid Ads and browser-binding schema objects were already present but their migration-family ledger rows were missing.

Read-only schema validation against staging returned zero contract errors for:
- UUID-brand tables
- OAuth and Hybrid Ads tables
- Shared Memory tables

The missing Hybrid Ads and browser-binding ledger entries were recorded only after verifying their tables, columns, indexes, constraints, triggers and grants were already present. Existing historical checksums were not overwritten.

Remediation in code:
- The migration registry can accept an explicitly allowlisted historical checksum only when a domain-specific schema contract verifier succeeds.
- UUID-brand, OAuth and Shared Memory have separate domain verifiers.
- Unknown checksum drift still fails closed.
- Applied migration SQL remains immutable; future changes require new versions.

Operational note: the Render API service intentionally does not contain a privileged direct `NEON_DATABASE_URL`. Migrations must use a secure one-off migration runner, not the API runtime credential.

### P0 — Frontend/backend API contract mismatch

The active server starts `server.js → src/app.js → src/routes/index.js`. It mounts auth, onboarding, command, internal callback, integrations and engine routes.

Frontend components call historical endpoints including `/api/billing`, `/api/admin`, `/api/drafts`, `/api/scheduled-posts`, `/api/jobs`, `/api/orchestrator`, `/api/campaigns`, `/api/galaxy` and `/api/team/api`, which are not mounted in the active API.

The old `backend/routes` and `backend/controllers` code uses a different legacy contract and is not mounted by the active server.

Remediation:
- Build a screen → API → database contract matrix.
- Implement missing APIs on the UUID-brand schema, or hide/disable the corresponding screens until implemented.
- Do not mount old integer-tenant routes directly into the active server.

## High-priority findings

### P1 — Rate-limit identity spoofing

The previous global limiter used caller-controlled `X-Brand-ID` before authentication, allowing callers to rotate buckets. It also trusted `CF-Connecting-IP` without an explicit trusted-ingress contract.

Fix: global/auth limits now use Express's proxy-validated IP identity; engine limits use authenticated `req.brand_id`.

### P1 — Incorrect 401 session handling

The frontend previously cleared the FixMyLeads JWT on every HTTP 401. A Meta provider reauthorization failure could therefore log out the whole application user.

Fix: only explicit app-session error codes clear the app session; provider 401 responses remain provider errors.

### P1 — Campaign write boundary

The UI promises read-only Meta access while several engine slugs can represent campaign writes.

Fix: `ads-management`, `campaign-creator`, `campaign-activate` and `optimization-spider` are blocked by default. They require `META_CAMPAIGN_WRITES_ENABLED=true` and a workspace admin role before dispatch. The default remains false.

### P1 — Split execution architecture

The active API persists jobs and dispatches configured external webhooks. The internal BullMQ worker uses a legacy tenant/log/memory contract and is quarantined. The previous PM2 config still started it, despite its incompatible contract and production dependency mismatch.

Fix:
- PM2 now starts only the active API.
- Default Docker Compose no longer requires Redis for the API.
- The worker remains quarantined until it is migrated and reviewed.

### P1 — Hybrid Ads is not yet a complete agency operating model

The code stores customer/agency account preferences and enforces unique provider ad-account assignment across tenants. However, it does not yet provide a full agency operator membership/access model. Agency-paid mode also requires `META_AGENCY_BUSINESS_ID` and verified business/billing configuration.

Remediation:
- Customer-owned: customer owns and pays; grants FixMyLeads authorized access.
- Agency-managed: dedicated ad account per customer, with verified agency partner access and operator permissions.
- Agency-paid: only after verified agency ownership and billing configuration.
- Preserve global ad-account uniqueness across customer workspaces.

## P2 — Quality and cleanup findings

- Knowledge Galaxy had an undefined `setError` reference and inconsistent edge response handling. The active component now handles errors and both supported edge shapes.
- An unused duplicate Knowledge Galaxy dashboard was removed.
- Unused Vite starter files, old vanilla frontend assets, an unused environment validator, an unused placeholder API server and a broken unused frontend Dockerfile were removed after reference checks.
- PM2 and Docker Compose were aligned with the active API-only runtime.
- README, AGENTS, CLAUDE and backend skill instructions were rewritten to describe the active runtime rather than the obsolete EC2/BullMQ architecture.

## CI and deployment quality

Changes added:
- Frontend undefined-global lint.
- High/critical dependency audit gates.
- Staging smoke execution on pull requests from the staging feature branch.
- Migration-registry tests for allowlisted historical checksums and schema-verifier failures.
- OAuth diagnostic tests, rate-limit spoofing tests, frontend 401 classification tests and campaign-write authorization tests.

Latest verified CI: 193/193 tests passed; backend/frontend lint, syntax, frontend build, high/critical dependency audit gates and staging smoke passed. Both Render staging services are live on commit `bf4ae7710195a13763204a7c5227b84f014cb330`.

## P0-C frontend/API contract remediation — first batch complete

A route-by-route capability matrix is recorded in `docs/FRONTEND-API-CAPABILITY-MATRIX.md`. Twenty-eight frontend modules with missing or incompatible backend APIs are now centrally gated: their sidebar entries are hidden and direct navigation shows a clear unavailable state instead of mounting a broken legacy screen. Login, registration, onboarding, workspace dashboard, Connections, password security, Help and Meta data-deletion status remain available.

The dashboard now reads only live onboarding and Meta connection status; sample suggestions and fabricated performance claims were removed. Settings now exposes only the server-backed password change action. WhatsApp number and Cal.com URL copy now explicitly says these are saved workspace values, not live integrations. Automated tests verify the route registry and sidebar gating.

A tenant-scoped read-only `GET /api/engines/jobs?limit=1..50` endpoint is now implemented and mounted. It returns only job ID, engine slug, status and timestamps; stored payloads and raw provider errors are excluded. Dashboard displays the latest eight jobs. An integration test verifies same-tenant visibility, cross-tenant denial and limit validation. This endpoint is deployed to staging.

The next P0-C stage is implementing the actual API contracts in priority order, beginning with content/CRM data models. The gating is a safety measure, not a claim that those modules have been implemented. Latest feature verification: 193 tests pass, and both staging services are live.

## Remediation roadmap

1. **P0-A — OAuth diagnosis:** deploy sanitized diagnostics, inspect the next provider trace, fix the exact app/redirect/token exchange cause, add full mocked callback/completion tests.
2. **P0-B — Migration safety:** preserve historical checksums, verify each domain schema, reconcile staging, and establish a secure one-off migration runner.
3. **P0-C — API contract:** inventory every frontend screen/API/table; implement supported modules or disable unsupported screens.
4. **P1-A — Security:** finish role matrix, invite/team membership, secure session rotation/cookie strategy, trusted proxy and audit-log redaction.
5. **P1-B — Runtime consolidation:** keep one API entrypoint and one job dispatch path; migrate or retire the BullMQ worker only after dependency and data-contract review.
6. **P1-C — Hybrid Ads:** implement agency operator access, verified business relationship, agency billing ownership and two-tenant isolation tests.
7. **P2-A — Cleanup:** remove only code proven unused by import/runtime/script/deployment analysis; update all docs.
8. **P2-B — Reliability:** outbox/retry/idempotency for webhook dispatch, readiness checks for DB/dependencies, frontend tests and performance work.
9. **Release gate:** full CI, staging smoke, two-tenant tests, OAuth E2E, rollback rehearsal; production only after explicit release approval.

## Current release boundary

- Staging is the only deployment target for this work. API deploy `dep-dcoat9ec6qcc73fkita0` and dashboard deploy `dep-dcoata6c6qcc73fkivtg` are LIVE.
- Production remains untouched.
- Meta OAuth real-account connection is still not verified as successful.
- Campaign writes remain disabled by default.
- Unsupported dashboard modules must not be described as complete until their API contracts and E2E tests exist.
