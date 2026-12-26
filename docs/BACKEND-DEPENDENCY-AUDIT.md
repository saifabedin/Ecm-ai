# Backend dependency security audit

**Audit date:** 2026-12-27  
**Scope:** root `package.json` and `package-lock.json`  
**Verification:** Node 22 CI runner, `npm audit --json` and `npm audit --omit=dev --json`

## Result

- Initial production dependency audit: 33 findings — 1 critical, 25 high, 7 moderate.
- Final full dependency audit: **0 vulnerabilities**.
- Final production-only audit: **0 vulnerabilities**.
- No `npm audit fix --force` was used.

## Main remediations

- Express pinned to 4.22.3; resolved `proxy-addr` is 2.0.8, addressing the critical proxy IP parsing advisory.
- Updated Axios to 1.23.0, body-parser to 1.20.9 and qs to 6.16.3.
- BullMQ 6.9.2 and ioredis 5.10.1 moved to devDependencies. The legacy BullMQ worker remains quarantined and disabled because it still uses the old tenant schema.
- Removed nodemon and replaced the development scripts with Node 22's built-in `--watch`.
- Removed the unused HyperFrames producer from the installed dependency tree. Its render-composition module remains isolated future integration code and is not called by the active API; HyperFrames was not enabled for live jobs. This avoids shipping an unconfigured browser-rendering stack in the production image.

## Production impact

The Docker image installs with `npm ci --omit=dev`, so BullMQ/ioredis and future-only worker/render tooling are not installed in the API runtime. The active API uses the supported Redis client and provider-neutral engine webhook dispatcher.

## Verification still required

The regenerated lockfile has a zero-finding npm audit report. Full repository CI (lint, syntax, migrations/schema checks, tests, frontend build and Docker build) must pass before merging this dependency update.
