# P0 Completion Execution Plan

Status: ACTIVE — execute sequentially on `repair/phase-3-db-isolation` only.

## Scope decision

The deleted AWS Ubuntu host will not be recovered. It is retired infrastructure, not a P0 dependency. No SSH access, AMI recovery, disk recovery, DNS reconstruction, or production secret retrieval is planned.

P0 will establish a safe, reproducible application/database boundary for a future clean environment. Historical data whose owner cannot be proven will not be assigned by inference. Any future import must quarantine ambiguous rows and keep affected legacy features disabled until reviewed. No production database write, migration, deployment, or merge is authorized by this plan.

## Ordered P0 gates

### Gate 1 — Green, deterministic CI
- Fix Redis/BullMQ teardown and rerun the full workflow.
- Require lint, syntax, unit/integration tests, frontend build, and Docker build to pass on the exact branch head.
- No skipped tenant-isolation tests in CI.

### Gate 2 — Tenant boundary regression coverage
- PostgreSQL disposable-service tests: tenant A/B read, list, search, reference insertion/listing, citation, parent/reference validation, conflict read/resolve, update, relevance, and statistics.
- Redis disposable-service tests: tenant B cannot read tenant A job status, payload, result, or failure details; owner tenant can.
- Worker tests: missing, blank, malformed, global/default tenant envelope is rejected before agent invocation; valid tenant is preserved in success/failure logs and vault capture paths.
- Route tests: all reachable tenant/brand-sensitive route families enforce verified JWT identity and ownership before handler execution.
- Filesystem tests: tenant path traversal and cross-tenant path resolution are denied.

### Gate 3 — Identity/schema contract and fail-closed migration selection
- Inventory every DB pool constructor, environment-variable *name*, schema/search_path assumption, and migration entrypoint.
- Document the two currently incompatible schema families (active UUID brand model and legacy integer tenant model).
- Keep incompatible migration families blocked before DDL; never allow a partial hybrid schema.
- Do not choose a production identity mapping from guessed historical data.
- Future clean environment must select one explicit identity contract before enabling any tenant-sensitive feature.

### Gate 4 — Legacy data disposition without server recovery
- Retired AWS runtime remains out of scope.
- Existing audit evidence identifies 31 `shared_memory` rows with `tenant_id='global'` and six `public.memory` rows with distinct tenant/brand identifiers. These are not proof of ownership.
- Default disposition for every unverified historical row is quarantine/archive, not tenant assignment.
- Legacy graph/collaboration/knowledge routes remain disabled until a trusted owner mapping and tenant-safe schema exist.
- No row content or secrets should be exposed in the audit report.

### Gate 5 — Reproducible disposable migration rehearsal
- Use CI PostgreSQL and, if a future Neon test branch is provisioned, an isolated schema-only/test branch. Never use the production branch for rehearsal.
- Test fresh install, each supported migration family, incompatible-schema refusal, rerun/idempotency, failure cleanup, rollback or forward-recovery procedure, and row-count reconciliation.
- Keep production DB unchanged.

### Gate 6 — Evidence and sign-off
- Update the audit report with file paths, test names, CI run IDs, exact pass/fail status, disabled legacy feature list, and remaining external dependencies.
- P0 can be marked code-complete only when Gates 1–6 are evidenced and all ambiguous historical data is explicitly quarantined by policy.
- If no authorized database snapshot or trusted ownership export exists, state that production data is not imported and retain that limitation; do not claim production data reconciliation.

## P0 exit / P1 entry

P1 may begin only after the branch has green CI and all code-level P0 gates pass. P1 will then consolidate DB pools, choose the canonical identity model for the clean deployment, and establish one authoritative migration registry. That architecture work must not be mislabeled as completed P0.

## Research basis

- PostgreSQL Row Security Policies: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
  - RLS is default-deny once enabled without a matching policy; table owners and BYPASSRLS roles can bypass policies unless configured carefully. RLS is defense-in-depth, not a replacement for application authorization.
- PostgreSQL CREATE POLICY: https://www.postgresql.org/docs/current/sql-createpolicy.html
  - `USING` controls visible/targeted existing rows; `WITH CHECK` controls inserted/updated rows.
- PostgreSQL ALTER TABLE: https://www.postgresql.org/docs/current/sql-altertable.htm
  - Constraints can require scans and locks; `NOT VALID` followed by `VALIDATE CONSTRAINT` can separate enforcement of new writes from validation of existing rows.
- Neon branching: https://neon.com/docs/introduction/branching
  - Isolated copy-on-write branches support safe schema/query rehearsal without changing the parent branch.

## Explicit prohibitions

- No production ALTER/UPDATE/DELETE/DROP or migration.
- No guessed mapping of global rows to tenants.
- No enabling legacy graph/collaboration/knowledge features before isolation proof.
- No merge to `main`, staging deployment, production deployment, or new infrastructure provisioning without separate approval.


## Gate status update (2026-12-25)

| Gate | Status | Evidence / remaining work |
|---|---|---|
| 1 — Green deterministic CI | PASS | Exact branch HEAD `094cb5cc03235127b8b1f6195d47c5982a475119`; CI [51683800702](https://github.com/saifabedin/Ecm-ai/actions/runs/51683800702): lint, syntax, test, frontend build, Docker build all PASS. The preceding exact code/test HEAD recorded 73/73 tests, zero skipped. |
| 2 — Tenant boundary regression coverage | PASS for reviewed code paths | PostgreSQL tenant A/B, Redis/BullMQ job visibility/worker context, route authorization, queue rejection, and tenant-vault traversal tests pass in disposable CI services. See audit report. |
| 3 — Identity/schema contract | PARTIAL / BLOCKED | Repository inventory documents UUID-brand and integer-tenant migration families and multiple pool constructors. Production runtime-to-Neon mapping and canonical identity selection still require trusted operator evidence. Read-only query pack: `P0-PRODUCTION-READONLY-EVIDENCE.sql`. |
| 4 — Legacy data disposition | BLOCKED on trusted evidence | Six `public.memory` tenant/brand pairs and 31 `public.shared_memory` global rows remain unclassified by trusted provenance. No assignment is inferred; affected legacy graph/collaboration/knowledge APIs remain disabled. |
| 5 — Migration rehearsal | PARTIAL | Disposable PostgreSQL migration idempotency and transaction rollback rehearsal pass in CI. No production-like clone/Neon branch rehearsal, backup/restore drill, forward-recovery proof, or trusted row-count reconciliation has been performed. |
| 6 — Evidence and sign-off | OPEN | Code-level evidence is documented. External production schema/runtime/provenance evidence and sign-off remain outstanding. |

P0 is **not complete**. Do not begin P1 implementation until the blocked production evidence and recovery/disposition gates are resolved. No production DB access or writes, deployment, or merge to `main` occurred during this update.
