# ecm-security

Use for security reviews and changes in the active FixMyLeads / ECM-AI runtime.

## Active authentication and tenancy

- JWT authentication lives in `src/middleware/auth.js`.
- Tenant resolution and ownership checks live in `src/middleware/brandId.js`.
- Tenant key is UUID `brand_id`; protected routes must use verified `req.brand_id`.
- Never treat caller-supplied `X-Brand-ID`, body/query tenant IDs or client IP headers as authorization evidence.
- The active app entrypoint is `server.js` → `src/app.js`; old backend middleware and API-server files are not the active runtime.

## Rate limiting

- Global and auth limits use Express's proxy-validated `req.ip`.
- Engine limits use authenticated tenant identity after middleware verification.
- Do not reintroduce caller-controlled rate-limit buckets.
- Render trust proxy is explicitly configured for one trusted hop; do not set trust proxy to `true`.

## Meta OAuth

- Access tokens remain encrypted server-side.
- Never log access tokens, app secrets, authorization codes or raw Graph responses.
- Safe diagnostics may include provider error code/type, redacted/truncated message and `fbtrace_id`.
- Meta connection is read-only by default.
- Campaign write engines require `META_CAMPAIGN_WRITES_ENABLED=true` and workspace-admin role. Keep the default false until Meta grants required permissions.

## Engine callbacks and jobs

- Engine dispatch is tenant-scoped and persists jobs before webhook execution.
- Callback requests require the configured callback secret.
- Validate payload size, tenant/job ownership and state transitions.
- Do not enable the legacy BullMQ worker; it is quarantined pending UUID-brand migration.

## Security rules

- Keep secrets out of Git, frontend bundles, logs, responses and screenshots.
- Validate input shape and size at API boundaries.
- Preserve CORS allowlists, Helmet headers, JWT checks and tenant-scoped queries.
- Return safe error messages; retain detailed diagnostics only in redacted server logs.
- Add cross-tenant denial tests for every new tenant-owned route.
- Production changes require explicit user approval; use staging for verification.
