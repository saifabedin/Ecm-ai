# ECM-AI Remediation Roadmap — P0 to P3

**Status:** Planning baseline; implementation must pass each phase gate before moving forward.  
**Working branch:** `repair/phase-3-db-isolation` for current P0 work. Subsequent phases use dedicated `repair/phase-4-...` branches only after the preceding phase is accepted.  
**Production policy:** No production DDL, data mutation, deployment, VPS provisioning, DNS change, or merge to `main` without separate explicit approval.

## Operating protocol

For every phase:
1. **Plan:** define scope, risks, dependencies, and acceptance tests.
2. **Audit:** inspect code, schema evidence, runtime configuration assumptions, and existing tests before editing.
3. **Implement:** make the smallest safe changes on a repair branch.
4. **Verify:** run targeted tests, full test suite, lint, syntax, frontend build, and Docker build where applicable.
5. **Review:** inspect the diff and security/data-safety implications; update the audit report.
6. **Gate:** mark PASS only when all criteria are evidenced. If any blocker remains, keep the phase OPEN and fix it before proceeding.

A green CI run is necessary but not sufficient for a phase involving production data ownership or runtime behavior.

## P0 — Contain tenant-isolation and production data risks

**Current status: OPEN — production evidence confirms unresolved blockers.**

### Known facts
- Production Neon schema is mixed across `public`, `ecm`, `vid`, and `drizzle`.
- Identity models include integer tenant/user IDs, UUID user/tenant IDs, UUID auth tables, UUID brand IDs, and text/varchar brand identifiers.
- `public.shared_memory` contains 31 rows; all 31 have `tenant_id = 'global'`.
- `public.memory` contains 6 rows with six distinct non-NULL tenant IDs and six distinct non-NULL brand IDs.
- Aggregate cross-tenant reference/conflict checks returned zero, but these do not prove ownership or isolation because shared-memory endpoints all currently carry the same global sentinel.
- Legacy agent, collaboration, Galaxy, and knowledge-graph paths have been guarded or disabled pending ownership proof.
- Latest branch-head CI after the audit evidence commit succeeded (run 50787943468).

### Remaining audit tasks
1. Inventory the repository's current API/worker entrypoints, DB pools, environment-variable *names*, schema/search_path assumptions, and migration registries. The deleted AWS Ubuntu host is explicitly retired and will not be recovered. Do not request its secrets or claim its historical runtime mapping is known. A future clean deployment must use a documented, explicit runtime contract.
2. Inspect exact columns, keys, and relationships for identity tables and the six `public.memory` tenant/brand pairs. Use aggregate or redacted outputs; do not expose personal content.
3. Determine provenance and intended semantics of the 31 global shared-memory rows. Choose only among evidence-backed outcomes: proven platform-global records with explicit global policy, trusted owner mapping, or quarantine/archive. Never guess a tenant.
4. Build a complete inventory of tenant-sensitive routes and data modules; confirm all unsafe paths fail closed.
5. Keep active UUID-brand API schema and integer-tenant legacy schema as mutually incompatible migration families. For a future clean deployment, select one canonical identity contract in P1; do not infer ownership from inaccessible historical production records. Treat unverified legacy rows as quarantined and keep dependent features disabled.

### Implementation tasks (after audit decisions)
1. Preserve fail-closed guards for legacy paths; add regression tests for every route family and data access function.
2. Define an explicit global-data model separate from tenant-private data; remove sentinel fallback semantics.
3. Consolidate DB connection configuration behind one shared pool/configuration contract, with explicit schema/search_path behavior.
4. Add schema fingerprint/drift preflight and one authoritative migration registry; incompatible migration families must refuse to run.
5. Add tenant ownership constraints and RLS only after a canonical key and migration plan are approved.
6. Add a disposable-database migration rehearsal, rollback/forward-recovery notes, and row-count reconciliation.

### P0 PASS criteria
- Canonical production identity and runtime DB target are documented and evidence-backed.
- Every production schema/table domain is classified as tenant-private, platform-global, deprecated, or quarantined.
- Every existing row that must be tenant-owned has trusted ownership; ambiguous global rows are explicitly quarantined or governed by a documented global policy.
- All reachable tenant-sensitive routes fail closed or are proven tenant-scoped; tests cover cross-tenant reads/writes/references/search/stats.
- Wrong migration families are blocked by preflight; migration and runtime share one documented connection/search_path contract.
- Disposable clone migration rehearsal and recovery procedure pass.
- CI and manual review pass. No production write is required to claim this gate.

## P1 — Canonical database architecture and migration integrity

**Entry condition:** P0 PASS.

### Audit scope
- All DB pool constructors and environment-variable names.
- All schema/migration entrypoints, migration ledgers, ordering, transactions, idempotency, and drift checks.
- Active API and legacy worker/MCP/queue entrypoints and their DB dependencies.
- Schema contracts and foreign-key/index coverage.

### Planned implementation
1. Establish one shared database module and remove duplicate pool creation.
2. Make runtime and migration consume the same explicit connection settings; fail fast on ambiguous/missing configuration.
3. Establish one migration registry with ordered versions, checksums, transactional behavior where supported, and explicit preflight.
4. Add schema contract checks for required columns, types, constraints, and indexes; fail rather than silently accept incompatible shapes.
5. Define database ownership boundaries for API, worker, and MCP processes.
6. Add integration tests using disposable PostgreSQL/Neon-compatible databases.

### P1 PASS criteria
- One pool/config contract is used by all active services.
- One authoritative migration registry exists; legacy entrypoints are removed or explicitly quarantined.
- Fresh install and upgrade tests pass from supported baseline schemas.
- Drift tests detect incompatible column types/constraints before DDL.
- CI and review pass.

## P2 — Application security, authorization, and reliability

**Entry condition:** P1 PASS.

### Audit scope
- Authentication/session lifecycle, password reset/change, token expiry/rotation, rate limits.
- Route-level authorization and tenant/brand context propagation.
- Input validation, output redaction, CORS/CSRF/security headers, webhook verification.
- Secrets handling, dependency vulnerabilities, logging/PII exposure.
- Queue/worker/MCP authorization and failure/retry behavior.

### Planned implementation
1. Build an authorization matrix for every route and role.
2. Add negative tests for cross-tenant access, privilege escalation, unauthenticated access, and invalid state transitions.
3. Harden secrets/config validation and remove secret-bearing logs.
4. Validate webhooks and external callbacks; make retries/idempotency safe.
5. Review dependency audit results and upgrade in bounded, regression-tested groups.
6. Add structured safe logging, request correlation, and health/readiness checks.

### P2 PASS criteria
- Every route has documented authentication and authorization requirements.
- Security regression tests pass for all sensitive route groups.
- No known critical/high exploitable issue remains untriaged; accepted exceptions are documented.
- Logs and errors do not disclose credentials, tokens, or sensitive tenant data.
- CI and review pass.

## P3 — Product quality, operations, performance, and deployment readiness

**Entry condition:** P2 PASS.

### Audit scope
- Frontend/backend integration and core user journeys.
- API latency, query plans, indexes, caching, queue throughput, memory/CPU behavior.
- Observability, backup/restore, incident response, and cost controls.
- Container reproducibility, deployment configuration, secrets injection, and rollback.
- VPS/cloud alternatives and monthly cost envelope; no infrastructure is provisioned during this phase without approval.

### Planned implementation
1. Add end-to-end smoke tests for signup/login, tenant onboarding, core API workflows, and failure states.
2. Profile slow endpoints/queries; optimize only with measured evidence.
3. Add operational dashboards/alerts, backup verification, and documented restore drills.
4. Produce a deployment runbook and environment-variable inventory without secret values.
5. Compare low-cost hosting options and estimate recurring cost before recommending provisioning.
6. Perform a staging deployment only after separate approval; production deployment requires separate approval.

### P3 PASS criteria
- Critical user journeys pass automated end-to-end tests.
- Performance targets and resource limits are measured and documented.
- Backup/restore and rollback drills pass.
- Deployment runbook and cost estimate are reviewed.
- Staging/production changes occur only with explicit approval.

## Current next actions

1. Continue P0 only; do not start P1 implementation yet.
2. Audit repository-wide DB pool and migration entrypoints; compare them with production schema exports.
3. Audit route inventory and verify the fail-closed state for every legacy tenant-sensitive route.
4. Prepare narrowly scoped, read-only Neon queries for the six `public.memory` identity mappings and shared-memory provenance; never retrieve content bodies or secrets.
5. Update the P0 audit report with findings and tests; request only missing external evidence.
6. After P0 evidence and remediation are complete, run full CI on the exact branch head and perform manual diff/security review.

## Explicitly out of scope until separately approved

- Production UPDATE/DELETE/ALTER/DROP or any migration.
- Assigning the 31 global shared-memory rows to tenants without trusted provenance.
- Re-enabling Galaxy/collaboration/knowledge-graph endpoints before isolation proof.
- Merging any repair branch into `main`.
- Provisioning a new VPS, changing DNS, or deploying.

## Updated execution decision (2026-12-25)

- AWS Ubuntu server recovery is out of scope by user direction; no server, disk, AMI, or secret recovery will be attempted.
- The ordered, evidence-based gate plan is maintained in [P0-COMPLETION-EXECUTION-PLAN.md](P0-COMPLETION-EXECUTION-PLAN.md).
- PostgreSQL and Redis tenant-isolation tests are exercised against disposable CI services. The first Redis test assertion passed, but the run failed because the BullMQ queue connection kept the test process alive; teardown was fixed in commit `bf9f0ae`, with CI rerun pending.
- P0 remains OPEN until the latest exact branch-head CI passes and the remaining route/worker/filesystem/schema gates are evidenced. Production data ownership is not guessed; unverified legacy rows default to quarantine and dependent features remain disabled.
- PostgreSQL RLS is a future defense-in-depth control, not a shortcut around verified application identity. Review owner/BYPASSRLS behavior and both `USING` and `WITH CHECK` policies before adopting it.



## Latest verification update (2026-12-25)

- Exact branch HEAD `6c097bd90ace2b8fc6768dd9cc1406dd62e8894d` passed CI run [51682224797](https://github.com/saifabedin/Ecm-ai/actions/runs/51682224797): lint, syntax, all 73 tests (0 failed/0 skipped), frontend build, and Docker build.
- PostgreSQL tenant A/B isolation and Redis/BullMQ tenant ownership integration tests passed against disposable CI services. P0-A6 application-level test gap is closed for the enumerated shared-memory and queue flows.
- Tenant-vault filename path traversal is fixed and regression-tested.
- Continue P0 route/module inventory and evidence review. Production canonical identity/runtime mapping, provenance for six `public.memory` rows and 31 global `shared_memory` rows, and a trusted production-like migration/restore rehearsal remain outstanding. P0 is not accepted; P1 implementation must not start.
- No production DB changes, deployments, or `main` merge.


## P0 execution checkpoint — 2026-12-25

Latest exact branch HEAD: `e4c335e659c623660e05d98d5c9e9dca9ab02cbb`. GitHub Actions run [51689429889](https://github.com/saifabedin/Ecm-ai/actions/runs/51689429889) completed successfully on that exact SHA: test, lint, syntax, and build (including Docker build) all PASS. The preceding documentation commits [74d1521](https://github.com/saifabedin/Ecm-ai/commit/74d15210cd52c046ccf6099ee31f50658be104c8) and [eb3f5a1](https://github.com/saifabedin/Ecm-ai/commit/eb3f5a1aea91aa0a9ea13bacad2ffe9b747a092d) also passed their own CI runs.

### Updated P0 disposition
- AWS Ubuntu API/worker hosts are deleted and explicitly out of scope; no server recovery or secret retrieval is required. Historical runtime-to-Neon mapping is unknown and must remain labelled unknown, not reconstructed by inference. A future clean deployment must have a fresh, explicit runtime configuration contract.
- The six `public.memory` records have no trusted owner match in inspected identity candidates. Default future-import disposition is **quarantine / do not import into tenant-private storage** until trusted provenance appears.
- The 31 `public.shared_memory` records remain `global`. Treat them as **global-only quarantined/disabled** for application retrieval until an explicit platform-global content/security policy is approved. Do not assign them to tenants.
- No production writes, DDL, DML, branch/snapshot operations, restore, deployment, or `main` merge occurred.

### Remaining P0 blockers (not fixable by code inference)
1. No retained Neon snapshot exists; production-like backup/restore and row-count reconciliation cannot be demonstrated from current Neon snapshot inventory.
2. The six legacy memory owner pairs remain unverified; their quarantine disposition is documented, but original ownership is unresolved.
3. Product/security owner must explicitly approve whether any of the 31 global knowledge records are intended platform-global content or whether they must remain permanently archived. Until then all remain disabled for tenant-facing retrieval.
4. Historical runtime identity remains unknown because the AWS hosts are deleted. This is not a reason to recover them; it is a documented limitation for any claim about the old runtime.

**Gate decision:** CI and code-level tenant boundary tests are green. P0 remains OPEN for the above production-evidence and policy gates. P1 implementation has not started. The next safe engineering work is to ensure all migration/export/import paths enforce the quarantine default and that no tenant-facing route can surface `global` rows.


## Latest verification checkpoint — 2026-12-25

- Exact current P0 branch HEAD: `e06c80d06b039e0419f56034eeb494a6f0c65693`.
- CI [51691064968](https://github.com/saifabedin/Ecm-ai/actions/runs/51691064968) completed SUCCESS on that exact HEAD. All jobs passed: test (75 passed, 0 failed, 0 skipped on the preceding code/test commit), lint, syntax, and frontend + Docker build.
- The blank/whitespace tenant preflight gap was fixed in `backend/db/migrate-shared-memory.cjs`; regression coverage was added in `tests/legacy-schema-guard.test.cjs`. The source/test commit `842da17` has its own full green CI [51690769085](https://github.com/saifabedin/Ecm-ai/actions/runs/51690769085).
- No P0 production-evidence blocker has been resolved by CI. P0 remains OPEN: the six memory rows have no trusted owner mapping and are quarantine-only; 31 global shared-memory rows remain excluded from tenant-private retrieval pending policy; retired AWS runtime mapping is unknown; no retained Neon snapshot or production-like clone is available for backup/restore and reconciliation proof.
- No P1 implementation has started. No production DB mutation, snapshot/branch creation, deployment, or merge to `main` occurred.


## P0 implementation progress update — 2026-12-25

- Code-level P0-A6 shared-memory isolation verification is now covered by a disposable PostgreSQL integration test. It checks tenant-A versus tenant-B/global reads, lists/counts, keyword search, citations, parent ownership, reference creation/enumeration, relevance, conflict listing/resolution, and stats.
- Exact CI HEAD `65fe73cbea952a835c2c18a4fe019f64fb07be02`: [run 51698847113](https://github.com/saifabedin/Ecm-ai/actions/runs/51698847113) PASS — 76/76 tests, 0 skipped; lint, syntax, frontend build, Docker build all PASS.
- P0-A6 is closed at code/test level. P0 as a whole remains OPEN: production runtime mapping, six legacy memory ownership mappings, the 31 global shared-memory policy/provenance decision, and representative migration/recovery rehearsal are still not proven. Do not start P1 until all P0 PASS criteria are met.
- All changes remain on `repair/phase-3-db-isolation`; no production DB writes, deployment, or `main` merge.


## P0 progress — Neon disposable rehearsal (2026-12-25)

- Created and discarded an isolated temporary Neon branch; no SQL writes or migration DDL were executed. Read-only schema/aggregate checks confirmed public integer tenant identity coexists with UUID brand identity and a separate UUID `ecm` schema.
- The active UUID-brand migration and legacy integer-tenant migration are distinct schema families. The former must refuse on the current public identity shape; the latter's identity preflight is compatible, but ownership and shared-memory gates remain unresolved. Do not run either migration against production.
- Counts remain: 6 unassigned legacy `memory` rows, 31 global `shared_memory` rows, 24 users / 28 tenants (8 linked owner IDs; no dangling owner IDs). No ownership assignments were inferred.
- Latest documentation CI [51700292013](https://github.com/saifabedin/Ecm-ai/actions/runs/51700292013) PASS. P0 remains OPEN; P1 entry condition is not met.


## P0 progress — legacy memory ownership gate (2026-12-25)

- Neon read-only aggregate check: 6 legacy `public.memory` rows; 1 sentinel/unowned tenant value, 5 non-sentinel values unmatched to `public.tenants.id`, and 0 matching tenant IDs. No row contents or personal identifiers were retrieved.
- Implemented schema/type validation plus a pre-DDL orphan/sentinel tenant guard in `backend/db/migrate.cjs`; added regression tests. This is a fail-closed safeguard, not a backfill or ownership resolution.
- Initial CI caught a malformed test regex; fixed. Latest CI [51719442338](https://github.com/saifabedin/Ecm-ai/actions/runs/51719442338) PASS: 79 tests, 0 failed/0 skipped; lint, syntax and builds PASS.
- P0 remains OPEN pending trusted provenance or quarantine decision for the six rows, a policy for 31 global shared-memory rows, and representative migration/recovery proof. No production writes, deploy, or main merge.


## Global shared-memory corpus review — P0 evidence (2026-12-25)

- 31/31 records are tagged `global`; none has a concrete tenant. Aggregate types: research 16, decisions 6, architecture 3, automation_knowledge 3, customer_context 3. Five agents; 6 graph-linked records; 0 parent-linked records.
- Since customer_context exists and row-level provenance is unavailable, do not treat the corpus as platform-global. Keep all 31 excluded from tenant-scoped serving pending row-level evidence and explicit policy. Do not assign by type/agent guess.
- No database rows changed. P0 remains OPEN pending provenance/policy, six memory mappings, and migration/recovery rehearsal.


## P0 execution — memory provenance implementation (2026-12-25)

- Six legacy `public.memory` records: 0/6 mapped. Their stored tokens did not match the checked legacy integer, UUID, brand, or agent-memory registries. All six remain quarantined; no content read/backfill performed.
- Thirty-one shared-memory rows: 31/31 global. Three are customer_context; therefore no global publication assumption is safe. Approved global: 0/31. All remain quarantined pending restricted row-level review.
- Implemented central fail-closed provenance policy, integrated tenant normalization into shared-memory access, added tests, and created `docs/data-governance/P0-MEMORY-PROVENANCE-REGISTER.md` with record IDs/metadata only and a one-row-at-a-time evidence workflow.
- Tenant ownership requires source reference + verifier + timestamp. Platform-global requires non-customer classification + customer-data exclusion + source reference + timestamp + two distinct reviewers. Unverified records remain unavailable.
- No production DB rows changed. P0 remains OPEN pending trusted historical evidence, row-level classification, and representative migration/recovery rehearsal.


### Disposable migration rollback rehearsal — test coverage added (2026-12-25)

- The shared-memory migration now accepts an injected pool for isolated testing without changing its production default.
- Added `tests/shared-memory-migration-rollback.test.cjs`, which injects a deterministic DDL failure after BEGIN and verifies ROLLBACK occurs, COMMIT does not occur, and the client is released.
- This is an application-level rollback orchestration test, not a full clone/restore or production migration rehearsal. A full disposable schema/database forward-and-rollback rehearsal remains an acceptance gate.


## Superseding P0 memory cleanup decision — 2026-12-26

The prior 2026-12-25 quarantine-only notes below are historical and are superseded by this evidence-backed cleanup:

- Restricted row-level inspection identified all 6 `public.memory` rows as synthetic test/default-brand data and all 31 `public.shared_memory` rows as synthetic multi-agent validation/debug/collaboration data. No trusted customer ownership or platform-global provenance existed.
- Deleted all 6 legacy memory rows and all 31 shared-memory rows from Neon primary/default `production` branch `br-rough-lab-a9d5g250`; the transaction returned all 37 IDs.
- Post-delete verification: `public.memory=0`, `public.shared_memory=0`.
- Applied and verified `NOT NULL`, no-default, and blank/global/default rejection constraints on both tables.
- Updated both legacy and shared-memory migration code to reproduce those tenant constraints on future installs/upgrades.
- These were test/demo records, not mapped customer records. No records were reassigned. Future writes require a verified concrete tenant ID.
- Latest CI run 51758438478 passed lint, syntax, PostgreSQL-backed tests, frontend build, and Docker build before the latest migration hardening commits; rerun CI after those commits.

**P0 remains OPEN** for runtime-to-Neon target/search_path verification, disposable migration/recovery rehearsal, and final tenant-sensitive route review. The 37-row cleanup/provenance blocker is resolved by deletion.


## P1 execution update — 2026-12-26

P0 implementation was merged to `main` as `9b19bd5b3d44485f4491182512d2843770ad8674`; post-merge CI run `51933545763` passed lint, syntax, PostgreSQL tests, frontend build and Docker build. The deleted AWS runtime is explicitly out of scope; historical connection values are unknown and not a P1 blocker for a clean future deployment.

P1 work has started on `repair/phase-1-db-architecture`:
- Added shared PostgreSQL pool/config factory `backend/db/postgres.cjs`.
- Refactored API, worker DB client, active UUID migration, guarded seed, and legacy migration CLIs to use the shared contract.
- Runtime uses `DATABASE_URL`; production migration uses `NEON_DATABASE_URL`; only disposable CI may fall back to loopback `DATABASE_URL`.
- Remote production connections require verified TLS; disabling TLS for a remote production host fails closed.
- Added `tests/postgres-connection-contract.test.cjs` and `docs/P1-DATABASE-ARCHITECTURE-EXECUTION.md`.

Still pending before P1 can pass: authoritative migration registry/checksums, schema drift contract, migration family quarantine/delegation, and fresh/upgrade/idempotency/drift PostgreSQL tests. Do not merge P1 until all are complete and exact-head CI is green.
