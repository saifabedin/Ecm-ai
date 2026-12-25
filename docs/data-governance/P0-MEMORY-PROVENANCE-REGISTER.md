# P0 Memory Provenance Register and Quarantine Policy

**Status:** Implemented as a fail-closed application policy; production records are not modified.  
**Evidence date:** 2026-12-25  
**Source:** Read-only aggregate and metadata queries against the owner-confirmed Neon project `winter-mud-56640157`, database `neondb`. No memory content/value fields were selected.

## 1. Binding rules

1. No ownership is inferred from a row's `tenant_id`, `brand_id`, agent name, memory type, timestamp, slug, or generated-looking identifier alone.
2. A tenant-owned record requires a trusted source reference tying the record to the tenant, a named verifier, and a verification timestamp.
3. A platform-global record requires an authoritative public/platform source, explicit `non_customer_platform_knowledge` classification, evidence that customer data is excluded, and two-person approval (reviewer and separate approver).
4. Missing, contradictory, or unverifiable evidence means **QUARANTINED**. Quarantined records are not served to tenants, indexed for tenant retrieval, cited, referenced, used in conflict resolution, or copied to tenant vaults.
5. No record is deleted, backfilled, or assigned by this register. Release requires a reviewed, separately approved migration plan with before/after counts and rollback.

## 2. Legacy `public.memory` — six-record ownership register

Neon schema: `id int4`, `tenant_id text`, `brand_id varchar`, `type text`, `data jsonb`. Six rows exist. A read-only crosswalk against `public.tenants.id`, `public.users.id`, `public.users.tenant_id`, `public.brands.brand_id`, `public.ait_brands.brand_id`, `public.ait_agent_memory.brand_id`, `ecm.tenants.id`, and `public.auth_tenants.id` returned **zero matches** for all six rows. No trusted mapping is currently established.

| Legacy row ID | Stored tenant/brand token | Type | Disposition |
|---:|---|---|---|
| 2 | `brandX` | `typeY` | QUARANTINED — no identity crosswalk |
| 3 | `global` | `test` | QUARANTINED — global sentinel |
| 4 | `default-brand-1780536478723` | `strategy` | QUARANTINED — generated-looking token, no evidence |
| 5 | `default-brand-1780539111576` | `strategy` | QUARANTINED — generated-looking token, no evidence |
| 6 | `default-brand-1780539763800` | `strategy` | QUARANTINED — generated-looking token, no evidence |
| 7 | `default-brand-1780541262773` | `strategy` | QUARANTINED — generated-looking token, no evidence |

### Mapping workflow (one row at a time)

- Preserve the row ID and a restricted, redacted evidence packet; do not expose `data` contents in general logs or this register.
- Seek source-of-truth evidence from archived onboarding/audit events, signed tenant creation records, historical auth claims, or a documented owner confirmation tied to an immutable tenant/brand ID.
- Cross-check the candidate against the correct identity family (legacy integer `public.tenants`/users, UUID `ecm`/auth tables, or brand registry); require exactly one consistent match.
- Record source reference, exact canonical tenant ID, verifier, verification timestamp, and independent approver. Conflicts or no match remain quarantined.
- Only after all six have an evidence-backed decision should a separate migration be rehearsed on a disposable clone and reviewed for release. **Current mapped: 0/6.**

## 3. `public.shared_memory` — 31 global records

All 31 rows currently have `tenant_id='global'`; zero have a concrete tenant, and no matching platform/tenant identity crosswalk was found. The following register records identifiers and metadata only; it deliberately excludes content.

| Record UUID | Memory type | Agent | Created (UTC) | Disposition |
|---|---|---|---|---|
| `050ddcda-0fc7-495d-85d3-1f0e193d84aa` | research | agent-research | 2026-06-05 21:58 | QUARANTINED |
| `10ce0bfe-f712-4a7d-9daa-514186548959` | research | agent-research | 2026-06-05 22:20 | QUARANTINED |
| `130d90ea-5fd3-4108-921f-878e1ecbf8d2` | research | agent-sales | 2026-06-05 22:14 | QUARANTINED |
| `1b93f660-db36-4c59-951a-d6320d178f52` | architecture | agent-developer | 2026-06-05 21:58 | QUARANTINED |
| `22924f2f-5447-4eb1-8fc0-a602e88328e5` | research | agent-automation | 2026-06-05 22:20 | QUARANTINED |
| `3d8fc4cc-b0af-403a-9ae2-f9a18f0ed40c` | automation_knowledge | agent-automation | 2026-06-05 21:58 | QUARANTINED |
| `47e95138-5ad4-48e0-9895-56efc5610a50` | research | agent-developer | 2026-06-05 22:20 | QUARANTINED |
| `4da62d47-fdff-4f8b-8b22-746ae9dbbc4d` | research | agent-architecture | 2026-06-05 22:14 | QUARANTINED |
| `4f963635-053b-4aea-994e-046497a74704` | research | agent-research | 2026-06-05 22:14 | QUARANTINED |
| `56877937-eb87-4851-af3a-7ce8a02ddcb5` | research | agent-research | 2026-06-05 21:58 | QUARANTINED |
| `5cbcebd2-e753-449f-bdfd-4e491e294dc6` | research | agent-architecture | 2026-06-05 22:20 | QUARANTINED |
| `6227494f-cada-42d3-9b89-2a390be0c1a2` | research | agent-automation | 2026-06-05 22:14 | QUARANTINED |
| `632f9e76-a017-4ee8-ab16-b8a3225b7188` | customer_context | agent-sales | 2026-06-05 21:58 | QUARANTINED |
| `73ce4290-221c-4855-9d25-8526e5d65629` | automation_knowledge | agent-automation | 2026-06-05 21:56 | QUARANTINED |
| `84a44124-0343-46a5-adf2-358fc3840e1e` | decisions | agent-architecture | 2026-06-05 21:59 | QUARANTINED |
| `90e673c9-600f-4728-a3c9-3b3518442663` | research | agent-sales | 2026-06-05 22:20 | QUARANTINED |
| `9e5a332c-4d82-4075-97d8-fa74ae723049` | decisions | agent-architecture | 2026-06-05 21:58 | QUARANTINED |
| `a2f41488-b9ff-44be-bc93-4261656484c3` | architecture | agent-developer | 2026-06-05 21:58 | QUARANTINED |
| `ad2468cf-486f-437c-aa70-1cc576aeeabf` | customer_context | agent-sales | 2026-06-05 21:56 | QUARANTINED |
| `b4d97f8b-0cee-4dd8-8e50-f61b39c6d4a2` | customer_context | agent-sales | 2026-06-05 21:58 | QUARANTINED |
| `bbe14c9f-fe6f-4ecf-bf14-b2b7cf2ad2de` | research | agent-research | 2026-06-05 21:56 | QUARANTINED |
| `c57153e3-9d27-464c-9296-36abe9221eda` | decisions | agent-architecture | 2026-06-05 21:56 | QUARANTINED |
| `c57f72ae-211c-4eb2-a392-e39376898e71` | research | agent-research | 2026-06-05 21:57 | QUARANTINED |
| `de4239ad-a732-4fc1-bf8b-98e668e3e084` | decisions | agent-architecture | 2026-06-05 21:59 | QUARANTINED |
| `e14253c7-e54f-4086-8fb4-d6013fe1e2fe` | architecture | agent-developer | 2026-06-05 21:56 | QUARANTINED |
| `e5ffe28a-9e73-46c0-b65d-81b1e62046ce` | research | agent-developer | 2026-06-05 22:14 | QUARANTINED |
| `e9a93b2c-863e-45ba-9508-7a2d6053cc3e` | decisions | agent-architecture | 2026-06-05 21:56 | QUARANTINED |
| `e9ccf23c-bb80-4d08-b57a-6d3926fe0be9` | automation_knowledge | agent-automation | 2026-06-05 21:58 | QUARANTINED |
| `f0643a51-1c25-455b-9918-0f3893ed9429` | research | agent-research | 2026-06-05 22:14 | QUARANTINED |
| `f1a98cb4-eec8-4d12-a06b-6952d8b81428` | decisions | agent-architecture | 2026-06-05 21:58 | QUARANTINED |
| `fecbcd88-5b91-4364-a706-289d87836710` | research | agent-research | 2026-06-05 22:20 | QUARANTINED |

Type distribution: research 16, decisions 6, architecture 3, automation_knowledge 3, customer_context 3. The three `customer_context` rows and unknown source provenance make platform-global publication unsafe. **Approved platform-global: 0/31; quarantined: 31/31.**

### Row-level review and release

- Review each row's content in a restricted operator workflow; redact customer names, identifiers, credentials, campaign/account data, and derived confidential facts from evidence packets.
- Classify as (a) tenant-owned with exact tenant ID and source proof, (b) platform-global only if demonstrably generic/non-customer and approved by two distinct reviewers, or (c) remain quarantined.
- Keep the whole row hidden until the classification is approved. Do not promote based on `memory_type`, `agent_id`, tags, or timestamps.
- Preserve graph/reference/conflict edges only when both endpoints receive the same approved tenant scope. Otherwise keep the edge quarantined.
- Release through a separately reviewed, idempotent migration after dry-run counts, backup, tenant-isolation tests, and rollback proof.

## 4. Application enforcement implemented

- `backend/db/memory-provenance.cjs` centralizes concrete tenant normalization and fail-closed provenance checks.
- `backend/db/shared-memory.cjs` uses the centralized tenant validator. Global/default/blank contexts are rejected.
- Tenant visibility requires exact concrete tenant equality. Unverified ownership and global rows remain unavailable.
- Tenant-owned evidence requires source reference + verifier + timestamp. Platform-global evidence requires non-customer classification, explicit customer-data exclusion, source reference, timestamp, and two different people (reviewer and approver).
- Regression tests cover sentinel rejection, tenant cross-scope visibility, missing evidence, and two-person platform-global approval.

## 5. Outstanding approvals and P0 gates

- Historical evidence source access is not available in this repository/Neon schema crosswalk. The six legacy rows remain quarantined.
- The 31 global rows remain quarantined until content review and explicit row-level approval.
- No production DB rows were updated, deleted, backfilled, or moved. No production migration or deployment occurred.
- P0 remains OPEN until row-level decisions are evidence-backed and a representative disposable migration/recovery rehearsal passes.
