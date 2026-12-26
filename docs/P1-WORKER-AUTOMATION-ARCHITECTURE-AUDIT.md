# P1 Worker and Automation Architecture Audit

Date: 2026-12-26
Repository: `saifabedin/Ecm-ai`
Working branch: `repair/phase-1-db-architecture`

## Current verified state

- The working branch is 150 commits ahead of `main` and 0 behind.
- Latest branch commit `ad0e321370854cd8a667059d409aa641d9c48202` has GitHub Actions run `51959357946` completed successfully.
- The immediately preceding code commit `46249f6c8061c920e5d5daf995b55a675635c304` has CI run `51959197735` completed successfully.
- No P1 pull request is open. P1 has not been merged.
- No application deployment or external automation account changes were made.

## Legacy BullMQ worker: not integrated with the active UUID-brand API

Inspected:
- `backend/queues/worker.cjs`
- `backend/queues/worker-job-context.cjs`
- `backend/db/logs.cjs`
- `backend/db/memory.cjs`
- `backend/agents/masterAgent.cjs`
- `backend/db/migrate-saas.cjs`
- `src/database/migrate.js`

Findings:

1. The active API's canonical identity is `brands.brand_id UUID`; `engine_jobs` and its callback lifecycle are scoped by `brand_id UUID`.
2. The BullMQ worker's job context still requires `tenant_id` as a legacy string and passes that value into legacy agent, memory, log, and vault paths.
3. The worker writes to legacy `logs` and `memory` tables. The active UUID-brand baseline defines `agent_logs` and `engine_jobs`; it does not define the worker's legacy `logs` table.
4. `backend/db/migrate-saas.cjs` is intentionally guarded for the old integer `users(id, tenant_id)` + `tenants(id)` schema. It must not be run against the active UUID-brand schema.
5. `backend/db/memory.cjs` explicitly disables `agent_runs` persistence because tenant ownership is not modeled, but its other DB methods still target the legacy `memory(tenant_id, ...)` shape.
6. The worker invokes `runMasterAgent(data)` without passing a verified canonical UUID-brand context through the agent tree. The worker's vault capture also expects the legacy tenant identifier.
7. Therefore the worker must not be described as integrated or production-ready against the active UUID-brand API. It has not been run against any live database.

### Required safe resolution

Do not perform an automatic `tenant_id` to `brand_id` cast or copy. First define an explicit, authenticated mapping from the JWT-derived `brand_id` to the worker job payload and carry that immutable context through every DB, agent, memory, log, and vault call. Then migrate each query to the canonical schema and add integration tests that prove cross-brand isolation. Until that work is complete, keep the legacy worker quarantined from the active API path.

## Automation provider replacement

The current active engine dispatcher is coupled to `src/utils/n8n.js` and a 15-entry webhook route map. The repository contains the dispatcher and callback contract, but the actual external workflow definitions were not found in the inspected repository paths. A replacement provider therefore needs both endpoint configuration and recreated/imported workflow definitions.

### Recommended quickest visual replacement: Activepieces Cloud

- Activepieces provides a cloud-hosted visual flow builder and a Catch Webhook trigger with a unique URL.
- Its published Free plan currently lists 100 credits/day, unlimited flows, and no credit card requirement; each flow run consumes a credit. This is suitable for a low-volume proof of concept, not a guarantee of production capacity.
- A flow can receive the existing job payload, perform its workflow, and make an HTTP request to the existing authenticated ECM callback endpoint.
- Keep tenant identity in the validated job payload; never trust a caller-selected tenant value from a flow UI or public webhook.
- This is the closest low-friction visual replacement for n8n. It still requires rebuilding the missing engine flows and configuring their unique webhook URLs.

Official references:
- https://www.activepieces.com/pricing
- https://www.activepieces.com/pieces/webhook
- https://www.activepieces.com/docs/build-pieces/piece-reference/triggers/webhook-trigger

### Code-first alternative: Inngest

Inngest fits Node.js/Express durable orchestration and offers a published Free tier of 50,000 monthly executions. It requires implementing workflows as application code rather than recreating them in a visual canvas. It is a stronger long-term option if ECM-AI should own orchestration inside the codebase, but it is not the fastest drop-in n8n visual replacement.

Official references:
- https://www.inngest.com/docs/durable-execution/quick-start
- https://www.inngest.com/docs/durable-execution/limits
- https://www.inngest.com/pricing

### Do not choose Pipedream Workflows for a new integration

Pipedream's official documentation says Workflows were deprecated effective December 17, 2026. Pipedream Connect is a separate product and is not a drop-in workflow runner replacement.

Official reference:
- https://pipedream.com/docs/workflows

## Next implementation sequence

1. Keep P1 unmerged.
2. Quarantine the legacy BullMQ worker until its tenant identity and DB schema are migrated deliberately.
3. Make the engine webhook dispatcher provider-neutral while preserving the existing persist-before-dispatch and authenticated callback guarantees.
4. Use Activepieces Cloud for a small proof-of-concept flow first; do not claim all engines work until each required flow has been rebuilt and exercised end-to-end.
5. Add provider-specific integration tests using a local HTTP mock; do not require an external account or deploy for CI.
6. Only after the worker blocker, provider adapter, and regression tests are complete, perform final P1 review.

## Repository visibility observation

The GitHub API response for this repository reported `private: false` (public). No visibility setting was changed. If private visibility is intended, it requires an explicit owner decision because changing visibility affects repository access.
