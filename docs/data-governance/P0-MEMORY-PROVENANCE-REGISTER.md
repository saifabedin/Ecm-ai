# P0 Memory Provenance and Cleanup Register

**Status:** Historical unowned test/demo rows removed; future tenant ownership is enforced in application and database layers.  
**Evidence date:** 2026-12-26  
**Database:** Neon project `winter-mud-56640157`, primary/default branch `production` (`br-rough-lab-a9d5g250`).

## 1. What the rows were

A row-level, restricted inspection was performed before cleanup.

### Legacy `public.memory` (6 rows)

- IDs 2 and 3 contained synthetic test values (`brandX/typeY`, and `global/test`).
- IDs 4–7 used generated-looking `default-brand-<timestamp>` tokens and repeated generic marketing-strategy payloads.
- None of the six tokens matched the checked tenant/user/brand identity registries. No trustworthy tenant owner could be established.
- These were not reassigned to customers.

### `public.shared_memory` (31 rows)

- The corpus consisted of repeated multi-agent architecture validation, implementation, research, conflict-test, debug-test and collaboration outputs.
- Five synthetic agent identities were represented. Timestamps clustered in short batches on 2026-06-05.
- The content was test/demo-style, not an authoritative platform knowledge corpus. Three rows were tagged `customer_context`, which is another reason not to republish them as global knowledge.
- All 31 used the `global` sentinel. No tenant owner or platform-global approval evidence existed.
- These were not reassigned to customers or promoted into shared platform knowledge.

## 2. Cleanup performed

After inspecting the records and confirming no trusted owner mapping, the 37 test/demo rows were deleted from the Neon primary/default `production` branch in a single transaction:

- `public.memory`: IDs 2–7, 6 deleted.
- `public.shared_memory`: 31 UUIDs deleted.
- Transaction returned all 37 deleted IDs.
- Follow-up verification returned `public.memory = 0` rows and `public.shared_memory = 0` rows.
- No tenant backfill, customer reassignment, or content migration was performed.

**Operational impact assessment:** the inspected rows were synthetic validation/test records, not live customer memory. Their removal should not affect customer-owned memory. The two tables are now empty on this database branch; future writes are constrained to concrete tenant IDs. The application must still be deployed against this same database branch for runtime behavior to match this verified state.

## 3. Future-write rules enforced

- `backend/db/shared-memory.cjs` requires a concrete tenant ID for every read/write/search/reference/citation/conflict/stat operation.
- `backend/db/memory.cjs` requires verified tenant context for legacy memory reads and writes.
- Agent-memory routes derive tenant context from verified JWT claims, not caller-supplied headers.
- The shared-memory and legacy-memory migrations remove tenant defaults, require `tenant_id NOT NULL`, and add a check rejecting blank, `global`, and `default` values.
- Database backstop constraints were applied and verified on the Neon production branch:
  - `shared_memory_tenant_id_real_check`
  - `memory_tenant_id_real_check`
- A future tenant record is stored under the authenticated tenant ID. No automatic global bucket or default tenant assignment is permitted.

## 4. Remaining P0 gates

- Verify the active application runtime's connection target and `search_path` against this Neon project/branch.
- Run the updated migration on a disposable PostgreSQL database and verify forward/rollback recovery.
- Complete route-level tenant isolation review and CI verification.
- Keep P0 open until those gates are evidenced. The 37-row provenance/cleanup blocker is resolved by deletion, not by assigning ownership.
