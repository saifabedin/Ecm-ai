# FixMyLeads / ECM-AI — development context

This repository is `saifabedin/Ecm-ai`. The public dashboard is branded FixMyLeads. Older DenMatrix/EC2/BullMQ architecture notes are historical and must not be treated as current deployment instructions.

## Source of truth

Read `AGENTS.md` before changing code. It documents the active runtime, tenant/security rules, migration process, and verification commands.

## Current architecture

- API: `server.js` → `src/app.js`.
- Frontend: React/Vite in `frontend/`.
- Tenant key: UUID `brand_id`.
- Database: Neon PostgreSQL.
- Engine dispatch: database-backed jobs + configured external webhooks and authenticated callbacks.
- Meta: tenant-scoped OAuth, encrypted server-side tokens, read-only permissions by default.
- Legacy BullMQ worker is quarantined; PM2 and default Docker Compose must not start it.
- No active MCP tools/service.

## Non-negotiable safeguards

- Preserve tenant isolation and existing security controls.
- Do not log or expose secrets, access tokens, OAuth codes, or raw provider payloads.
- Do not enable campaign writes until Meta permission review is complete and the platform flag is explicitly enabled.
- Never mutate production as part of staging work.
- Never rewrite an applied migration. Reconcile historical checksums only with explicit schema verification.
- Distinguish implemented APIs from frontend screens whose backend routes are not yet mounted.

## Verification

Run backend tests/lint/syntax checks and the frontend build/lint checks. Validate staging deployments and database schema before claiming success. See `AGENTS.md` for exact commands and environment contracts.
