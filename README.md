# FixMyLeads — ECM-AI platform

Multi-tenant sales and marketing automation platform. This repository contains the FixMyLeads React dashboard and its Express API.

## Current runtime architecture

```
React/Vite dashboard
        │
        ▼
Express API (server.js → src/app.js)
        │
        ├── JWT authentication + UUID brand_id isolation
        ├── Neon PostgreSQL (users, brands, jobs, audit, OAuth assets)
        ├── Meta OAuth (server-side encrypted tokens; read-only by default)
        └── Engine job dispatcher → configured external webhooks → signed callbacks
```

The active API does not start a BullMQ worker or Redis. The old BullMQ worker uses a legacy tenant contract and is quarantined. The old placeholder API server and MCP stub have been removed.

## Implemented foundations

- JWT authentication and tenant-scoped UUID `brand_id`.
- Onboarding and command/engine job APIs.
- Database-backed engine job tracking with external webhook dispatch and callback handling.
- Meta OAuth with one-time state, browser-bound completion, encrypted tokens, tenant-scoped assets and disconnect/deauthorization handling.
- Customer-owned and agency-managed ad-account preference model. Agency billing/operator access still requires business-level configuration and verification.
- Campaign write engines are disabled by default until the required Meta permissions are approved.

## Important feature-status note

The dashboard contains additional CRM, billing, admin, content, analytics and knowledge-graph screens. Not all of their historical API endpoints are mounted in the active API yet. Treat those modules as incomplete until their API/database contracts and end-to-end tests are implemented. Do not infer backend functionality from a visible menu item.

## Requirements

- Node.js 22+
- Neon PostgreSQL
- Configured external engine webhook provider for engine execution

Redis is not required by the default API runtime. The legacy worker profile is intentionally excluded from the default Docker Compose stack.

## Setup

Backend:

```bash
npm ci
cp .env.example .env
# Configure secrets locally; never commit .env
npm run migrate
npm run migrate:shared-memory
npm run seed
npm run dev
```

Frontend (separate terminal):

```bash
cd frontend
npm ci
# Set VITE_API_URL to the API base URL in a local .env file
npm run dev
```

## Environment contract

Backend runtime typically requires:

- `DATABASE_URL` — Neon pooled runtime connection.
- `JWT_SECRET` — strong signing secret.
- `FRONTEND_URL` / `ALLOWED_ORIGINS` — exact allowed dashboard origins.
- `ENGINE_WEBHOOKS_JSON`, `ENGINE_WEBHOOK_SECRET`, `ENGINE_CALLBACK_SECRET` — external engine dispatch/callback.
- `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `META_GRAPH_API_VERSION`, `META_OAUTH_REDIRECT_URI`, `META_OAUTH_ENABLED`, `OAUTH_TOKEN_ENCRYPTION_KEY` — Meta OAuth.
- `OAUTH_FRONTEND_URL` — dashboard completion URL.
- `META_AGENCY_BUSINESS_ID` — optional agency portfolio identifier.
- `META_CAMPAIGN_WRITES_ENABLED` — defaults to false; do not enable before Meta review.

Migrations require a direct Neon connection in `NEON_DATABASE_URL`. Keep this privileged URL out of the API runtime service; use a secure one-off migration runner. Frontend build uses `VITE_API_URL`.

## Verification

```bash
npm test
npm run lint
npm run check:syntax
npm run db:verify-schema
cd frontend && npm run build
```

CI also runs frontend undefined-global lint, high/critical dependency audit gates and staging smoke checks.

## Deployment

Render staging dashboard and API are separate services. Changes are verified on staging first. Production must remain untouched until a separate release approval. PM2 configuration starts only the API; the legacy worker must not be enabled until it is migrated to UUID `brand_id` and covered by tenant-isolation tests.

## Migrations

Migrations are forward-only and tracked in `schema_migrations`. Never edit an already-applied migration. Historical checksum exceptions require a matching domain schema contract. `migrate:saas` is legacy integer-tenant code and must not be run against the active UUID-brand schema.

## License

Private — All rights reserved.
