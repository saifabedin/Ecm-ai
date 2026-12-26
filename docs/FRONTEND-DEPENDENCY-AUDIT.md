# Frontend dependency audit

- Audit date: 2026-12-27
- Scope: `frontend/package.json` and `frontend/package-lock.json`
- Tool: `npm audit --json` from the Node 22 CI build
- Current baseline after the Vite 6.4.6 upgrade: 10 findings (1 low, 4 moderate, 5 high), based on the latest Render build.
- Status: exact package paths and recommended non-breaking remediations pending the CI JSON report.

This file will record the dependency-by-dependency triage and the verified fix status. Do not use `npm audit fix --force` without reviewing major-version changes and their impact.
