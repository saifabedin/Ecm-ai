# Frontend ↔ API capability matrix

Audit date: 2026-12-27
Repository: saifabedin/Ecm-ai
Branch: feature/tenant-scoped-oauth-integrations

## Verified active API surface

The active Express application is server.js → src/app.js → src/routes/index.js. It mounts:

| API group | Active endpoints | Frontend consumer |
|---|---|---|
| Health | GET /health | Operational smoke only |
| Auth | POST /api/auth/register, POST /api/auth/login, POST /api/auth/change-password | Register, Login, Settings |
| Onboarding | GET /api/onboarding/status, POST /api/onboarding/niche, POST /api/onboarding/connections, POST /api/onboarding/complete | Onboarding, Connections, Dashboard |
| Command | POST /api/command | No primary dashboard page currently uses it |
| Meta integration | POST /api/integrations/meta/start, GET /api/integrations/meta/callback, POST /api/integrations/meta/complete, GET /api/integrations/meta/status, GET/PUT /api/integrations/meta/assets, GET /api/integrations/meta/campaigns, GET /api/integrations/meta/insights, DELETE /api/integrations/meta/connections/:connectionId | Connections |
| Meta callbacks | POST /api/integrations/meta/deauthorize, POST /api/integrations/meta/data-deletion | Meta server-to-server |
| Engine jobs | POST /api/engines/:slug/run, GET /api/engines/:slug/status/:job_id, GET /api/engines/jobs?limit=1..50 | Dashboard recent activity (read-only) |
| Content drafts | GET/POST /api/content/drafts, GET/PUT/DELETE /api/content/drafts/:id | API foundation only; creation UI remains gated |
| Engine callback | POST /api/internal/engine-callback | External engine provider |

Protected workspace APIs require a verified JWT and UUID brand_id ownership. Historical backend routes are not mounted.

## Enabled frontend routes

| Route | Status | API |
|---|---|---|
| /login, /register | Enabled | /api/auth/login, /api/auth/register |
| /onboarding | Enabled | /api/onboarding/niche, connections, complete |
| / | Enabled; dashboard shows live workspace status and recent jobs | /api/onboarding/status, /api/integrations/meta/status, /api/engines/jobs |
| /connections | Enabled | Onboarding connection settings and Meta integration APIs |
| /settings | Enabled; password security only | /api/auth/change-password |
| /help | Enabled as static help content | No backend mutation |
| /privacy/data-deletion | Public status page | Meta data-deletion callback result |

## Temporarily disabled routes

| Route | Missing or incompatible API contract |
|---|---|
| /content/discover | Hard-coded sample trends/content; no live research provider API |
| /knowledge-graph | /api/knowledge-graph |
| /agent-memory | /api/shared-memory* |
| /knowledge-galaxy | /api/galaxy/* |
| /agent-collaboration | /api/collaboration/*, /api/agents/activity |
| /self-learning | /api/lessons/* |
| /executive-dashboard, /system-health | /api/executive/overview |
| /content/create, /chat, /autopilot | Legacy /api/orchestrator and /api/jobs/:id are not supported; tenant-scoped draft CRUD now exists at /api/content/drafts, but generation UI still needs wiring to engine run/status |
| /content/ads | Legacy /api/campaigns CRUD; Meta currently exposes read-only assets, campaigns and insights |
| /content/schedule | /api/scheduled-posts, /api/drafts |
| /crm, /funnel, /leads/intel, /research | /api/team/api/lead-intel/* |
| /leads/outreach | /api/team/api/sdr/* |
| /leads/voice, /meetings | /api/team/api/voice/* |
| /documents, /proposals | /api/team/api/proposal/* |
| /ai-team | /api/team/api/dashboard/* |
| /clients | /api/team/api/success/* |
| /studio/image, /studio/video | Legacy /api/orchestrator and job polling |
| /billing | /api/billing/status, /api/billing/plans |
| /admin | /api/admin/* |

The active /api/engines/:slug/run and status/:job_id contracts are not interchangeable with legacy /api/orchestrator and /api/jobs.

## UI safety changes

- One central feature registry controls route rendering and sidebar visibility.
- Direct navigation to a disabled module shows an unavailable page; legacy components do not mount.
- Dashboard no longer invents suggestions or sample performance metrics; it shows live onboarding, Meta connection status and a tenant-scoped recent-job list.
- Engine history returns only job ID, engine slug, status and timestamps; it does not expose stored payloads or raw provider errors. Limit is bounded to 1–50.
- Content draft CRUD is tenant-scoped by UUID brand_id, validates platform/status/JSON shape and payload size, limits list size, and returns 404 for cross-tenant IDs. Draft deletion only deletes a saved draft; it does not publish or delete external social content.
- Content draft schema is tracked in the `zzzz-content-workflows` migration family and included in the schema contract.
- Settings no longer reports localStorage-only profile/API/notification changes as server-saved. Only the backed password-change action remains.
- Disabled screens explain the missing contract and state workspace data is unchanged.

## Re-enable criteria

1. Implement the API route and request/response schema in the active src/routes stack.
2. Add database migrations and schema contract coverage.
3. Enforce JWT, role authorization and UUID brand_id scoping on every operation.
4. Pass same-tenant success and cross-tenant denial tests.
5. Wire the frontend to the active contract with loading, empty, error and retry states.
6. Prove the complete user workflow in staging.
7. Add explicit authorization and confirmation boundaries for destructive, billing, publishing and ad-spend actions.

## Next implementation order

1. Engine run/status frontend client and job history (read-only, tenant scoped).
2. Content drafts and scheduled publishing data model, provider permissions and publishing safety.
3. Lead/CRM core: lead CRUD, import/source, enrichment and scoring.
4. Team/RBAC and agency membership before collaboration, SDR and voice workflows.
5. Billing and admin after entitlement, audit and operator authorization design.
6. Knowledge/memory/graph APIs after data ownership, retention and deletion policies are specified.