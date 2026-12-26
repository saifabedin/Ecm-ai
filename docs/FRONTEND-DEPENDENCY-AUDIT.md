# Frontend dependency security audit

**Audit date:** 2026-12-27  
**Scope:** `frontend/package.json` and `frontend/package-lock.json`  
**Verification:** Node 22 CI runner, `npm audit --json`

## Result

- Before remediation (after Vite patch): 10 findings — 5 high, 4 moderate, 1 low.
- After remediation: **0 vulnerabilities** across 202 audited dependencies.
- No `npm audit fix --force` was used.

## Changes

- Vite: 5.4.21 → 6.4.6.
- React Router DOM: 6.30.3 → 7.18.8, with React Router 7.18.8.
- Updated vulnerable transitive packages including Babel core, Browserslist, baseline-browser-mapping, nanoid, PostCSS, semver and source-map-js.
- Removed the obsolete `@remix-run/router` 1.23.2 dependency from the resolved tree.

## Verification still required

The zero-finding npm audit report is generated from the regenerated lockfile. The full repository CI must still pass before merging this dependency update, and the production dashboard must be rebuilt from the merged commit.
