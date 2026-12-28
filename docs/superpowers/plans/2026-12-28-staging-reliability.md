# Staging Reliability and OAuth UI Hardening Plan

> Execution method: inline implementation in the existing feature branch; one consolidated implementation batch, then full CI and staging verification.

**Goal:** Make staging smoke checks resilient to Render Free cold starts, eliminate duplicate staging runs, and make the agency connection retry UI safe and testable.

**Architecture:** Keep the API health endpoint lightweight and unauthenticated. Move staging smoke logic into a reusable shell script with a bounded readiness deadline and explicit HTTP/JSON validation. Run staging smoke once per PR update rather than on both push and pull_request events. Preserve the current tenant-scoped OAuth and agency access model.

**Tech Stack:** Node.js 22, Express, GitHub Actions, Bash, Render.

## Phase 1 — Forensic diagnosis (completed)
- Read the exact failing Actions job log: nine consecutive HTTP 502 responses from GET /health over about 84 seconds.
- Confirmed build, lint, syntax, backend tests and Docker build jobs succeeded.
- Render service configuration: Free web service, one instance, health path /health, Docker runtime, port 4000.
- Render app logs show the deployed server port was detected after deploy; no app/request logs were present during the later failing smoke window.
- Render CPU/memory metrics stop after 08:05 UTC; failing smoke ran at 10:58 UTC.
- Render documents Free services spin down after 15 minutes idle and take about one minute to spin up. This is the strongest explanation for a cold-start readiness race, but the exact 502 edge response is not independently proven by Render logs.
- Compared 5fb49dbc..f9da5a4: only frontend/src/components/Connections.jsx changed. The API staying on 5fb49dbc was correct; prior claim of API commit mismatch was incorrect.
- Found CI triggers both push and pull_request for feature branches, creating duplicate full runs and duplicate staging smoke requests.

## Phase 2 — Consolidated implementation batch
1. Extract staging smoke into scripts/staging-smoke.sh.
2. Use condition-based readiness polling with a bounded six-minute deadline; log each attempt and validate /health JSON status.
3. Preserve auth boundary checks (401), dashboard HEAD check, and credentialed CORS preflight.
4. Run the staging smoke job only for the target PR event; remove feature branches from push triggers to avoid duplicate runs.
5. Add a static regression test for the workflow and smoke script contract.
6. Preserve the existing agency retry UI change; do not broaden scope into unrelated refactors.

## Phase 3 — Verification
- Run focused regression test, full backend tests, lint, syntax, frontend build, dependency audits and Docker build through the repository CI runner.
- Read job logs and exit codes; no success claims from commit presence alone.
- Any failure: inspect exact failing command, fix root cause, rerun the relevant complete gate.

## Phase 4 — Staging verification
- Deploy the dashboard/API only where relevant; verify Render deploy commit against the latest relevant source change.
- Run smoke once with the extended readiness window.
- Verify /health JSON, dashboard HEAD, unauthenticated endpoints (401), and CORS credentials.
- Production remains untouched. PR #17 remains unmerged until the final review and staging evidence are complete.

## Explicit constraints
- No production deploy, production migration, data deletion, live account connection, campaign write or ad spend.
- Do not weaken auth, CORS, tenant isolation, token encryption, or migration safeguards to make smoke pass.
- Do not rerun unchanged failed smoke jobs repeatedly; fix the underlying gate first.
