# ECM-AI Remaining Work Audit — 2026-12-29

Repository: `saifabedin/Ecm-ai`
Branch: `feature/tenant-scoped-oauth-integrations`
Audited HEAD: `7a965cf1da8b41754e40481e803d3d1e19bd5828`
PR: #17
Scope: active ECM-AI repository only. AI-Team and Video-Engine are explicitly out of scope.

## Executive decision

The active API security foundation and automated CI are substantially implemented, but ECM-AI is not a complete SaaS product. The current release is a secure foundation / Meta read-only integration slice, not the full marketing operating system. Do not describe hidden or gated dashboard modules as working.

Latest GitHub Actions run #52559675875 passed all five jobs (test, syntax, lint, build, staging-smoke). The latest live Render staging deployment is still commit `5fb49dbccf684886bb2e47beee312938e42a8828`, while the audited branch HEAD is `7a965cf1da8b41754e40481e803d3d1e19bd5828`. Therefore CI is green, but staging does not yet run the exact audited HEAD. The staging smoke job validates the currently deployed service, not the code SHA under test.

## P0 — Must close before calling the current release complete

### P0.1 Exact-head staging parity
- Evidence: Render service `srv-dco417l6e07s739jjn5g` is configured for `feature/tenant-scoped-oauth-integrations`, auto-deploy yes; latest live deploy `dep-dcp0ttrtqb8s739cv460` runs commit `5fb49db...`.
- Evidence: GitHub PR #17 HEAD is `7a965cf...`; exact-head CI run #52559675875 is green.
- Impact: runtime verification is not against the latest OAuth nonce/single-flight fixes.
- Action: deploy the exact audited SHA to staging only, confirm deploy SHA, then rerun health, unauthenticated-route, credentialed-CORS and browser workflow smoke checks. Do not deploy production.

### P0.2 Real Meta OAuth E2E
- Evidence: CI contains mocked/provider-contract and tenant-isolation tests; CI staging-smoke only checks API readiness, dashboard availability, unauthenticated 401s and CORS.
- Impact: real Facebook authorization, code exchange, provider scopes, token persistence, ad-account discovery and reconnect behavior remain unverified.
- Action: use an authorized Meta app-role test user and two separate test business tenants. Verify callback, completion, encrypted token persistence, selected assets, read-only campaigns/insights, disconnect, deauthorization and data-deletion callbacks. Never expose tokens or app secrets.

### P0.3 Migration/runtime operational contract
- Evidence: Render logs show earlier staging startup attempts failing on migration drift in `zz-hybrid-ads` and `zzz-oauth-browser-binding`, followed by a later successful deploy applying two migrations and reporting five already current.
- Impact: the repo has schema verifiers and migration registry, but deploy history shows that schema drift can still prevent startup. Current Dockerfile starts `node server.js`; Render service config and any pre-deploy migration hook must be documented unambiguously.
- Action: verify the exact staging migration ledger and schema contract read-only; identify the configured migration execution hook; ensure migrations run once with direct migration credentials and never from concurrent API instances. Add a documented forward-recovery procedure. Never overwrite applied checksums or mutate production.

### P0.4 Production data and identity sign-off
- Evidence: existing P0/Phase-3 audit documents mixed historical schema/identity families, 31 globally-scoped shared-memory rows and six unassigned memory rows; no trusted mapping or data disposition is documented as complete.
- Impact: legacy knowledge, graph and collaboration domains must remain disabled. Passing source CI does not establish production data ownership, backup/restore readiness or runtime-to-database identity.
- Action: retain quarantine/fail-closed behavior until trusted evidence, schema/runtime mapping, backup/restore and a signed disposition exist. No guessed backfill.

## P1 — Required to deliver a useful SaaS MVP

### P1.1 Engine execution is a configured integration contract, not a working engine fleet
- Evidence: `src/services/engineJobs.js` persists jobs and dispatches HTTPS webhooks from `ENGINE_WEBHOOKS_JSON`; `src/utils/engineWebhook.js` reports configured endpoints as `unverified` and does not execute health probes.
- Impact: a slug registered in `WEBHOOK_MAP` is not proof that its workflow exists or works. Missing webhook config makes dispatch fail. There is no evidence in this repo of 15 live external workflow definitions.
- Action: choose and configure the workflow provider, implement one flow per enabled engine, validate `X-ECM-ENGINE-SECRET`, use `job_id` idempotency, return authenticated callbacks, and exercise timeout/retry/duplicate callback cases. Hide unconfigured engines in UI/API or mark them unavailable.

### P1.2 Frontend/API feature completeness
The capability matrix explicitly lists these modules as disabled because active APIs are missing or incompatible:
- CRM/leads, lead enrichment/scoring, funnel and research
- Outreach/SDR, voice calls and meetings
- Content discovery, content generation UX, publishing calendar/scheduling
- Image Studio and Video Studio
- AI chat and autopilot
- Team/agent activity and collaboration
- Client success and proposals/documents
- Billing/subscriptions and admin/user management
- Executive dashboard/system health and tenant-safe knowledge graph/memory

Action: implement in dependency order: engine job client + drafts/content workflow; CRM/lead core; publishing/provider connections; team/RBAC; billing/entitlements; admin; then tenant-safe knowledge features. Each module needs DB schema, migration, API contract, auth/role/tenant checks, frontend loading/empty/error states and end-to-end tests before enabling its route.

### P1.3 Hybrid SaaS commercial model
- Evidence: Meta code stores customer/agency ad-account preferences and agency assignment boundaries; docs explicitly say this is not a full agency operator membership/access model and agency-paid mode requires verified business/billing configuration.
- Action: complete operator membership, client assignment lifecycle, per-client account mapping, entitlement/billing ownership and audit trails before selling agency-managed/agency-paid service. Do not enable campaign writes until Meta permission review and separate release authorization.

### P1.4 Publishing and OAuth provider coverage
- Meta is read-only by default. Google Ads OAuth is out of scope. Publishing integrations are not implemented as active API contracts.
- Action: keep platform permissions minimal; add provider connections and scheduled publishing only with token storage, revoke/reconnect, webhook verification, retry and tenant isolation.

## P2 — Reliability, product quality and operations

- Add webhook delivery outbox/retry policy, bounded backoff, idempotency and stuck-job reconciliation. Distinguish dispatch accepted from job actually running/completed.
- Add per-engine readiness contract that does not execute jobs; current health result `unverified` is honest but not operational readiness.
- Add observability for queue latency, provider latency, failure classes, OAuth reconnect rates, cost/usage and tenant-level limits without logging secrets or sensitive payloads.
- Add backup/restore drill, migration forward-recovery rehearsal and documented rollback/disable plan.
- Add rate limits and resource/credit quotas per tenant, with abuse protection for expensive generation workflows.
- Review frontend token storage/XSS exposure and implement a CSP compatible with the app; do not weaken API auth or CORS.
- Ensure production-grade error handling does not return provider internals, secrets, raw SQL or webhook URLs.
- Reconcile README, capability matrix, environment contract and actual Render service configuration after each release.

## Verified strengths

- JWT verification is followed by DB-backed user/brand/active-workspace lookup.
- Engine routes enforce JWT, UUID brand ownership and rate limiting; campaign mutation engines are disabled by default and require admin role.
- Meta OAuth includes encrypted server-side tokens, one-time state, browser-bound completion, expiry, replay/race tests, tenant-scoped assets, disconnect and callbacks.
- Content draft CRUD is tenant-scoped and has cross-tenant integration coverage.
- Legacy BullMQ worker is quarantined; default API runtime is not supposed to start it.
- CI exact-head run #52559675875: test, syntax, lint, build and staging-smoke all passed.

## Scope and release policy

- AI-Team and Video-Engine are out of scope for this audit and should remain untouched.
- PR #17 remains open and unmerged.
- Production remains untouched.
- No real Meta user authorization or full engine workflow execution is claimed.
- A green CI run is not equivalent to production readiness or a complete SaaS product.
