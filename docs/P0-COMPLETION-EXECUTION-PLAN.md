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


## Neon-confirmed evidence update (2026-12-25)

Owner confirmed `winter-mud-56640157` is the actual ECM-AI Neon production project. Read-only inspection is complete for the available `neondb` branch. CI run [51688664982](https://github.com/saifabedin/Ecm-ai/actions/runs/51688664982) passed all four jobs (test, build incl. Docker, syntax, lint) on exact HEAD `6ab085885526e995db48bf0fca6400e1898d0fd8`.

- Runtime target: Neon reports one active read-write compute on the `production` branch, despite the branch record's archived state. No snapshots are retained. This is not sufficient to identify which retired AWS runtime used the endpoint. AWS host recovery remains out of scope; surviving deployment config/operator records are the only acceptable runtime mapping evidence.
- `public.memory`: all six tenant/brand pairs fail exact or normalized matching against all inspected identity candidates, including legacy and auth tenant/user tables, AIT identities, UUID brands, brand profiles, logs/jobs, video performance, and agent-run JSON tenant values. Preserve as unassigned/quarantined; no tenant assignment is justified.
- `public.shared_memory`: all 31 rows are global. Their agent/type/date metadata suggests a shared knowledge corpus but is not an explicit global-sharing policy. Keep them out of tenant-private reads and do not expose cross-tenant retrieval until content/policy review.
- `public.agent_runs`: 38 inputs and 33 outputs carry JSON tenant_id; seven distinct values appear. Four distinct values match legacy integer tenants and one matches the UUID auth tenant table. None match the six `public.memory` tenant values. These payload values are corroborating historical clues only; they are not an authoritative ownership ledger, and `agent_runs` has no relational tenant column.
- P0 gate 3 remains PARTIAL/BLOCKED on runtime-to-branch mapping and canonical identity contract. Gate 4 remains BLOCKED on historical memory/global knowledge disposition. Gate 5 remains PARTIAL: disposable CI migration/rollback tests pass, but no retained snapshot or production-like clone exists for data reconciliation. Gate 6 remains OPEN.

The read-only SQL evidence pack now includes aggregate historical agent-run and memory candidate matching checks. No raw row content, personal identifiers, credentials, or secrets were queried. No production writes, migrations, snapshots, branch operations, deployment, or main merge were performed.


## Latest code-review and CI checkpoint (2026-12-25)

- A targeted review found that the shared-memory migration preflight rejected NULL and `global`/`default` tenant values but its SQL predicate did not explicitly reject blank/whitespace-only values, despite the error text claiming it did.
- Fixed `backend/db/migrate-shared-memory.cjs` to include `BTRIM(tenant_id::text) = ''` in the pre-DDL rejection predicate. Added regression coverage in `tests/legacy-schema-guard.test.cjs` to assert the blank and sentinel predicates remain present.
- Exact branch HEAD `842da17b4c441ee0049ba5aef85be66f8ad036a7`; CI [51690769085](https://github.com/saifabedin/Ecm-ai/actions/runs/51690769085) is fully green: test 75/75, 0 failed, 0 skipped; lint PASS; syntax PASS; frontend and Docker build PASS.
- This is a source-level safety fix only. It did not connect to or mutate Neon production.

### Updated gate decision

Gate 1: PASS on the exact HEAD above. Gate 2: PASS for the covered code paths, with the 75-test CI run. Gate 3: source-level incompatible migration guards PASS; historical runtime mapping remains unknown because AWS hosts were deleted and is not a recovery task. Gate 4: default quarantine disposition is documented for the six unmatched `public.memory` rows; all 31 global shared-memory rows remain disabled from tenant-facing retrieval pending explicit global-content policy. Gate 5: CI disposable PostgreSQL migration/idempotency/rollback tests PASS; production-like backup/restore and row-count reconciliation remain unproven because Neon reports zero retained snapshots and no clone was authorized. Gate 6 remains OPEN pending the external policy and recovery evidence above.

P0 remains OPEN; no P1 implementation, production write, migration, deployment, snapshot/branch operation, or merge to `main` was performed.
