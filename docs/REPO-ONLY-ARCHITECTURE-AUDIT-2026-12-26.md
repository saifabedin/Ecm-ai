# ECM-AI repository-only architecture audit — 2026-12-26

## Scope and operating rules

- ECM-AI has never been deployed. Deployment and provisioning are out of scope for this development phase.
- All validation must use GitHub Actions disposable PostgreSQL/Redis services or isolated local test environments.
- Do not use Dairybuy's GitHub, VPS, Hostinger account, credentials, databases, hosting, or deployment configuration.
- No live database migration, production data mutation, deployment, or infrastructure change is part of this audit.

## Current code topology

### Active HTTP API

- Entrypoint: `server.js`.
- Loads the repository-root `.env`, then starts `src/app.js`.
- Routes are mounted from `src/routes/index.js`.
- Authentication uses JWT claims `user_id` and UUID `brand_id`.
- The canonical API schema expected by `src/database/migrate.js` uses UUID `brands.brand_id`, UUID `users.user_id/brand_id`, and brand-scoped `engine_jobs`, `agent_logs`, and `commands`.
- Engine routes call `src/utils/n8n.js`, which POSTs `brand_id`, engine slug, job ID, payload and timestamp to external n8n webhooks configured by environment variables.
- The API's engine execution path is therefore n8n-based, not BullMQ-based.

### BullMQ worker (legacy stack; not yet integrated with active API)

- Entrypoint: `backend/queues/worker.cjs`; queue name: `ai-jobs`.
- Worker jobs require `tenant_id` and are passed to the legacy `backend/agents/masterAgent.cjs` pipeline.
- Worker job logs call `backend/db/logs.cjs`, which writes to `public.logs`.
- Legacy memory helpers use `public.memory`; the legacy migration family also describes `agent_runs`, `tenants`, integer-keyed users and other legacy tables.
- The active UUID-brand migrations create `brands`, `users`, `engine_jobs`, `agent_logs`, `commands`, and the separate shared-memory family. They do not create the complete legacy worker schema.
- Legacy integer-tenant migration CLIs are deliberately quarantined to explicit loopback-only development use.
- `saveRun` in `backend/db/memory.cjs` is deliberately disabled because `agent_runs` has no trusted tenant ownership model.
- No trusted, tested mapping currently links active API `brand_id` UUIDs to the worker's legacy `tenant_id` identity.

**Conclusion:** the BullMQ worker and active API are two separate execution architectures today. The worker's full pipeline is not yet proven runnable against the canonical UUID-brand schema. Do not treat the worker as integrated just because its isolated queue-context tests pass.

### MCP-labelled service (placeholder; not protocol-complete)

- File: `backend/mcp/server.cjs`.
- The current service exposes custom REST paths `/health`, `/v1/tools`, and `/v1/tools/call`; it is not yet a standards-compliant MCP JSON-RPC/transport implementation.
- No real search, generate, or analyze tool implementations are registered.
- The previous implementation advertised fake tools and echoed arbitrary arguments. It has now been hardened to advertise an empty tool list and return HTTP 501 for unimplemented calls, with authentication and input validation.
- It does not currently connect to PostgreSQL or enforce database tenant scope because it executes no tools.

**Conclusion:** MCP transport and real tenant-aware tool implementations remain future engineering work; the placeholder must not be presented as functional MCP.

## Recent fixes on `repair/phase-1-db-architecture`

1. Corrected `src/database/seed.js` to load the repository-root `.env` path.
2. Added a seed configuration regression test.
3. Hardened the MCP placeholder: no fake tool inventory, no argument echo, constant-time equal-length API-key comparison, request-size limit, input validation, 501 for unimplemented tools, and app factory for isolated tests.
4. Added MCP HTTP/auth/fail-closed tests.
5. Fixed worker environment validation to accept either `REDIS_URL` or `REDIS_HOST`, matching `backend/config/redis.cjs`.
6. Added Redis environment validation tests.
7. Updated database inspection notes to state clearly that the application is undeployed and the Neon branch label is not evidence of a running service.


8. Fixed password hashing to avoid bcrypt's 72-byte input truncation: new passwords use a versioned SHA-256-prehash + bcrypt format, and existing raw bcrypt/scrypt hashes remain verifiable and are upgraded after successful login.
9. Added integration coverage for passwords that differ only after the old 72-byte boundary and for legacy raw-bcrypt hash upgrade.
10. Removed unsafe n8n health-check POSTs to execution webhooks. Health checks now return `unverified` until a dedicated read-only endpoint exists; `/test` cannot claim success for unverified engines.
11. Added production CORS allowlisting using `FRONTEND_URL` and comma-separated `ALLOWED_ORIGINS`; production denies unlisted browser origins, while local development remains usable.
12. Changed CORS fallback to allow arbitrary browser origins only when `NODE_ENV=development`; missing/unknown environment now fails closed.
13. Added a shared engine-job dispatcher used by API engine routes, `/deploy`, `/optimize`, Planner, Optimizer, and Builder. It validates the UUID brand and engine slug, requires n8n URL + callback secret, persists `engine_jobs` before webhook execution, and marks definite dispatch failures.
14. Added authenticated `/api/internal/engine-callback` (`X-ECM-CALLBACK-SECRET`) with brand-scoped updates, allowed states `running|done|failed`, idempotent terminal callbacks, and conflict handling.
15. Fixed n8n webhook URL resolution so a configured base ending in `/webhook` does not produce `/webhook/webhook/...`; internal webhook URLs are no longer exposed in command responses.
16. Scoped Tester job lookup by both `job_id` and `brand_id` to prevent cross-brand job-existence disclosure.
17. Added disposable-PostgreSQL integration tests with a local mock n8n server to verify job persistence precedes dispatch and callbacks complete the same job. Real external n8n workflows still need the callback header/URL configured; no external n8n account was changed.
18. Added a dedicated 300-requests/minute callback limiter and excluded only the authenticated callback path from the general API limiter so normal job completion traffic is not starved by the user-facing limit.
19. Legacy raw bcrypt inputs over 72 UTF-8 bytes are rejected rather than silently truncated; new SHA-256-prehashed bcrypt hashes support the full password policy, and existing supported hashes upgrade after login.
20. The local lifecycle integration test now exercises the authenticated HTTP engine route -> local mock n8n webhook -> authenticated callback -> persisted completed status path.
\n
## Engine job lifecycle contract

Every code path that triggers an n8n engine must use `src/services/engineJobs.js`. The dispatcher validates `brand_id` and engine slug, resolves the webhook URL, requires `N8N_CALLBACK_SECRET` (at least 32 characters), inserts the tenant-owned `engine_jobs` row first, and only then POSTs to n8n with the same `job_id`.

Each n8n workflow must call the API callback endpoint using HTTPS:

- URL: `POST /api/internal/engine-callback`
- Header: `X-ECM-CALLBACK-SECRET: <same secret configured in API and n8n credentials>`
- Running: `{ "job_id": "...", "brand_id": "...", "status": "running" }`
- Success: `{ "job_id": "...", "brand_id": "...", "status": "done", "result": { ... } }`
- Failure: `{ "job_id": "...", "brand_id": "...", "status": "failed", "error": "..." }`

Do not place the callback secret in workflow payloads or query strings. Terminal callbacks are idempotent; conflicting terminal transitions are rejected. The callback endpoint checks both job and brand IDs. The local CI mock n8n workflow exercises this contract without external services.

**External integration still pending:** this repository now contains the API-side dispatcher and callback receiver, but actual n8n workflow definitions are not stored/managed in this repository. Before using real workflows, configure each n8n workflow to send these callbacks and store the same secret in n8n credentials. This is not a deployment and has not been performed.

## CI contract

- Workflow: `.github/workflows/ci.yml`.
- Push and pull-request checks run lint, syntax, tests, frontend build, and Docker image build.
- The test job provisions disposable pgvector/PostgreSQL and Redis service containers, applies both canonical migration families twice, verifies schema, and runs the Node test suite.
- The workflow builds a Docker image only; it does not push or deploy it.
- The latest CI run for a commit must be checked before accepting any code change. A prior failed run exposed an assertion mismatch in the new seed-path regression test; the test was corrected to match the explicit `path.resolve` implementation and is being re-run.

## Next engineering sequence (repository-only)

1. Finalize canonical identity: UUID `brand_id` as the primary application tenant identity, or document a formally linked identity model. Do not infer mappings.
2. Decide whether BullMQ worker is still a required execution path. If yes, refactor it to use the canonical identity and canonical schema, or add a separately reviewed tenant-safe worker schema family. Do not unquarantine integer migrations as a shortcut.
3. Define one job contract across API, n8n/BullMQ, worker, status polling, retries, and idempotency. Avoid two disconnected job systems.
4. Refactor worker persistence and memory access to the chosen schema and prove tenant-A cannot read/write tenant-B records in real PostgreSQL integration tests.
5. Implement proper MCP protocol transport and register only real tools with per-request authenticated tenant context, input schemas, timeouts, and audit logging.
6. Add end-to-end CI tests that exercise registration -> authenticated API request -> queued/engine execution -> status/result retrieval -> tenant-isolation checks using disposable services.
7. Keep deployment, production credentials, external provider provisioning, and infrastructure changes out of scope until the owner explicitly changes that scope.


## Latest exact-code verification

GitHub Actions run [51959197735](https://github.com/saifabedin/Ecm-ai/actions/runs/51959197735) ran against code commit `46249f6c8061c920e5d5daf995b55a675635c304`:

- Lint: PASS.
- Syntax: PASS.
- PostgreSQL migration families: both ran twice; schema verification passed after each.
- Node test suite: 160 passed, 0 failed, 0 skipped.
- Frontend build: PASS.
- Docker image build: still running at the time this note was added; it is a CI-local build only and is not pushed or deployed.

## Current acceptance status

- P0 is merged on `main` and its post-merge CI passed.
- P1 remains an unmerged working branch.
- The recent code changes are in the P1 branch and must pass exact-head CI.
- No P1 PR has been opened, no merge has been performed, and no deployment has occurred.
