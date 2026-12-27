# FixMyLeads / ECM-AI repository instructions

This file is the operational source of truth for AI-assisted changes in this repository. Repository: `saifabedin/Ecm-ai`.

## Active runtime

- API entrypoint: `server.js` → `src/app.js` → `src/routes/index.js`.
- Frontend entrypoint: `frontend/src/main.jsx` (React/Vite).
- Database: Neon PostgreSQL. Tenant identity is UUID `brand_id`.
- API execution: `src/services/engineJobs.js` persists jobs and dispatches configured provider webhooks through `ENGINE_WEBHOOKS_JSON`; callbacks update `engine_jobs`.
- Meta OAuth: `src/routes/integrations.js` and `src/services/metaOAuth.js`. Tokens are encrypted; do not log tokens, app secrets, authorization codes, or raw provider payloads.
- PM2 runs the API only. The legacy BullMQ worker is quarantined and must not be enabled until it is migrated to the UUID `brand_id` contract.
- There is no active MCP service.

## Tenant and security rules

- Every protected request must authenticate the JWT, resolve `req.brand_id`, and verify tenant ownership.
- Every tenant-owned database read/write must be scoped by `brand_id`.
- Never trust `X-Brand-ID`, query/body tenant IDs, or client IP headers as proof of identity.
- Campaign write engines remain disabled unless Meta permissions are approved and `META_CAMPAIGN_WRITES_ENABLED=true`; even then, only workspace admins may dispatch them.
- Keep OAuth tokens and credentials server-side. Never expose secrets in frontend code, responses, logs, commits, or screenshots.
- Do not broaden CORS, weaken auth, disable tenant checks, or remove migration/schema guards to make a test pass.

## Database and migrations

- Runtime uses `DATABASE_URL` (pooled connection).
- Schema migrations require a direct Neon connection via `NEON_DATABASE_URL`; do not put a privileged migration URL in the API runtime environment.
- Use forward-only migrations. Never edit a migration version already recorded in `schema_migrations`.
- Active migration commands: `npm run migrate` and `npm run migrate:shared-memory`.
- `migrate:saas` is legacy integer-tenant migration code; do not run it against the UUID-brand application schema.
- Verify schema contracts before reconciling historical checksums.

## Development and verification

```bash
npm ci
npm test
npm run lint
npm run check:syntax
npm run db:verify-schema
cd frontend && npm ci && npm run build
```

- CI must cover backend tests, frontend build, frontend undefined-global lint, dependency audit gates, and staging smoke checks.
- Keep customer/tenant data isolated. Add tests for both same-tenant access and cross-tenant denial.
- Use staging for verification. Production remains untouched unless the user explicitly authorizes a production release.

## Change discipline

- Audit before editing. Identify the active runtime path before modifying a file.
- Prefer small reversible changes with tests.
- Do not delete legacy code until import, runtime, script, Docker, and deployment references have been checked.
- Do not claim an endpoint, workflow, OAuth connection, or deployment works unless it was actually tested.
- Update this file and README when architecture or operational commands change.
