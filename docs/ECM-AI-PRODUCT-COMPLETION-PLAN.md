# ECM-AI Product Completion Plan

**Owner:** ECM-AI project
**Scope:** `saifabedin/Ecm-ai` only. AI-Team and Video-Engine remain out of scope.
**Execution rule:** Work in small independently testable slices. Every enabled feature must have tenant-scoped data access, role checks, API contract, UI states, observability and integration tests. No production deploys, production DB writes, live ad activation, client outreach or paid services without separate explicit authorization.

## Product outcome

Deliver a hybrid SaaS marketing operating system for direct SMB customers and agency-managed client workspaces. It should support secure onboarding, brand/workspace setup, content planning and generation, human approval, publishing, lead/CRM workflows, read-only analytics first, and paid-media controls only after explicit permissions and safeguards.

## Phase 0 — Stabilize the release foundation (P0)
1. Diagnose staging API HTTP 502 and restore reliable staging availability. Inspect Render service events/deploy logs, startup and migration logs, database connectivity and health endpoint. Do not change production.
2. Make GitHub CI staging smoke deterministic: capture response headers correctly, distinguish cold start, upstream unavailable, malformed health response and application failure; report useful diagnostics.
3. Deploy the exact branch HEAD to staging only after root cause is understood; verify the deployed SHA equals GitHub HEAD.
4. Verify migration ledger and schema contract read-only against staging; ensure migrations run once before serving, are idempotent, and support forward-only recovery. No editing applied migration checksums.
5. Complete Meta OAuth staging E2E with authorized app-role test accounts: state/nonce, callback, token encryption, ad-account discovery, read-only insights, reconnect/disconnect, callback replay, expiry, tenant isolation and deletion/deauthorization.
6. Document staging evidence, unresolved external dependencies, backup/restore proof and release gates. Production remains unchanged.

**Exit criteria:** staging health stable; exact SHA deployed; CI green including staging smoke; migration ledger/schema verified; Meta E2E evidence captured; no P0 security/data ownership gaps.

## Phase 1 — SaaS core and onboarding (P1)
1. Finalize workspace/brand/client membership model for direct and agency modes.
2. Role/permission matrix: owner/admin/operator/editor/analyst/client viewer; DB-backed revocation and tenant boundary tests.
3. Onboarding wizard: create workspace, brand profile, niche, location/timezone, brand assets, social connection status, goals and approval preferences.
4. Settings: profile, workspace, brand, security, notifications, usage and integration status.
5. Dashboard: real API-backed status, recent activity, content pipeline, connection health and usage; no fabricated metrics.
6. Billing/entitlements foundation: plan catalog, subscription state, feature/usage limits, agency billing ownership and invoice/payment provider adapter. Keep billing provider actions disabled until configured and tested.

**Exit criteria:** a new tenant can sign up, create a workspace and brand, invite members, set permissions and see only its own data; plan entitlements are enforced server-side.

## Phase 2 — Content operations MVP (P1)
1. Brand-aware content brief and content pillars.
2. AI generation job lifecycle: queued, running, succeeded, failed, cancelled; idempotency, timeout, retry and cost tracking.
3. Content editor with drafts, version history, asset attachments and approval states.
4. Calendar: schedule draft, approve, reschedule, cancel; timezone-aware.
5. Image/video generation adapters: provider configuration, secure credentials, job polling/callbacks, asset storage and failure handling. External Video-Engine remains separate and is not silently assumed available.
6. User-visible quota/credit checks and approval before publishing.

**Exit criteria:** user can create, edit, approve and schedule a content item; all generated assets and jobs are tenant-scoped and auditable.

## Phase 3 — Publishing and channel integrations (P1)
1. Meta Pages/Instagram connection and publishing permissions after app review; keep current ads integration read-only until separately approved.
2. Add other providers only behind documented OAuth scopes and test tenants.
3. Publishing outbox, retries, idempotency, rate-limit handling and reconciliation.
4. Per-channel connection health, reconnect and revoke.
5. End-to-end tests for publish success/failure, duplicate callbacks, token expiry and tenant isolation.

**Exit criteria:** approved content publishes to a connected test account and reconciles provider IDs/status; no duplicate posts after retries.

## Phase 4 — CRM and compliant lead workflows (P1)
1. Tenant-scoped leads, contacts, companies, source, consent/legal basis, lifecycle stage, owner and notes.
2. CSV import with preview, validation, deduplication and suppression-list enforcement.
3. Lead enrichment via permitted providers; record source and freshness.
4. Pipeline, tasks, reminders, activity timeline and demo booking integration.
5. Outreach templates and sequences with unsubscribe/suppression, bounce handling, sending limits and human approval.
6. Reply classification and notifications; never auto-message opted-out or suppressed contacts.

**Exit criteria:** users can manage their own pipeline, import compliant leads and run controlled opt-in/approved sequences with auditable suppression.

## Phase 5 — Analytics and paid media (P1)
1. Meta/Google reporting connectors with tenant-safe account mapping and normalized metrics.
2. Campaign/creative dashboards with freshness and attribution caveats.
3. Recommendations in read-only mode with evidence and confidence.
4. Draft campaign creation, budget guardrails, role approvals and change previews.
5. Campaign activation remains disabled until provider permissions, audit logs, billing guardrails and explicit user approval are proven.

**Exit criteria:** reliable reporting first; no automated spend or budget mutation without explicit approvals and hard caps.

## Phase 6 — AI assistant and autopilot (P1/P2)
1. Chat assistant grounded in tenant brand, content and analytics data.
2. Tool permission registry and scoped execution identities.
3. Autopilot proposes plans and actions; approval required for external side effects.
4. Tenant-safe memory/knowledge with retention, deletion and export controls.
5. Evaluation suite for prompt injection, cross-tenant leakage, tool misuse, hallucinated metrics and unsafe campaign actions.

**Exit criteria:** AI can recommend and prepare work safely, and only execute approved, scoped actions.

## Phase 7 — Team, agency operations and admin (P1)
1. Agency workspace, client assignment lifecycle, operator membership and client access.
2. Multi-client overview with explicit client context switching.
3. Audit trail, support tooling and break-glass access with justification.
4. Admin user/workspace management, suspension, role changes and entitlement overrides.
5. Agency billing owner and per-client charge allocation.

**Exit criteria:** agency operator can manage assigned clients without seeing or mutating unassigned tenants; every privileged action is audited.

## Phase 8 — Hardening and release readiness (P2)
- OWASP/API security review, dependency review and secret scan.
- Performance/load tests, query/index review, caching and tenant quotas.
- Backup/restore drill, migration forward-recovery rehearsal and incident runbooks.
- Accessibility, responsive UI, browser coverage and error/empty/loading state review.
- Monitoring: API availability, queue age, provider failures, OAuth reconnects, cost, quota and tenant-level errors.
- Production launch checklist and rollback/disable plan.

## Execution gates and reporting

For each slice, report:
- exact files and behavior changed;
- migration impact and rollback/forward recovery;
- tests run and exact pass/fail results;
- staging deployment SHA and runtime evidence;
- remaining manual/provider prerequisites.

**Do not mark a module complete** because a screen exists, a route returns 200, or CI passes. Complete means authenticated end-to-end workflow, correct tenant boundaries, failure/retry handling and real staging evidence.

## First implementation batch (start now)
- Investigate staging 502 and startup/migration state.
- Fix CI smoke diagnostics and make its failure classification actionable.
- Add a release-readiness checklist and keep the current PR unmerged until P0 evidence is complete.
