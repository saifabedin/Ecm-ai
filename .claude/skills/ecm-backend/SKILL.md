# ecm-backend

Use for backend tasks in the FixMyLeads / ECM-AI repository.

## Active structure

- `server.js` — API process entrypoint.
- `src/app.js` — Express app, middleware and route mounting.
- `src/routes/` — active API routes, including auth, onboarding, commands, integrations and engine routes.
- `src/services/` — active OAuth and engine-job services.
- `src/middleware/` — JWT, tenant, rate-limit and error handling.
- `backend/db/` — migration registry and schema contracts used by active migrations.
- `backend/queues/worker.cjs` — legacy BullMQ worker; quarantined, not part of the active runtime.
- `backend/routes/`, `backend/controllers/`, and much of `backend/ai/` and `backend/engines/` are legacy/worker-side code unless an active import proves otherwise.

## Required patterns

- Tenant identifier is UUID `brand_id`; use authenticated `req.brand_id`, never trust a client-supplied tenant header.
- Scope every tenant-owned query by `brand_id`.
- Engine dispatch persists `engine_jobs` before webhook dispatch; callbacks use the configured callback secret.
- OAuth tokens stay encrypted and server-side. Logs may contain safe Meta error code/type/message/trace ID only after redaction.
- Campaign write engines are disabled by default and require an explicit feature flag plus workspace-admin authorization.

## Commands

```bash
npm test
npm run lint
npm run check:syntax
npm run migrate
npm run migrate:shared-memory
npm run db:verify-schema
```

Migrations use direct `NEON_DATABASE_URL`; never place a privileged migration URL in the API runtime environment. Do not start the quarantined worker.
