# Meta OAuth integration — architecture and setup

## Scope and current release gate

The first Meta connector is deliberately read-only. It can discover authorized ad accounts and read campaign and Ads Insights data. It does not create, edit, pause, activate, or spend against campaigns. Google Ads is out of scope for this release.

The connector is feature-gated by `META_OAUTH_ENABLED=false`. It remains disabled until a Meta developer app, Login for Business configuration, staging callback URL, and server-only secrets are configured.

## User flow

1. A signed-in ECM-AI user selects **Connect Meta Business**.
2. The API creates a 256-bit random OAuth state, stores only its SHA-256 hash with the authenticated `brand_id` and `user_id`, and sets a short-lived HttpOnly/Secure/SameSite=Lax cookie.
3. The browser is redirected to Meta Login for Business using an authorization code and the configured `config_id`.
4. The callback verifies both the state cookie and one-time database state before exchanging the authorization code server-side.
5. The API validates the token belongs to the configured Meta app, checks the required read scopes, obtains the provider identity and authorized ad accounts, and encrypts the token before storing it.
6. The user selects which ad accounts ECM-AI may read.
7. Campaign and Insights endpoints only access selected accounts belonging to the authenticated brand.

## Security controls

- Provider tokens never reach the browser or Activepieces.
- Tokens are encrypted at rest with AES-256-GCM using a dedicated 32-byte key (`OAUTH_TOKEN_ENCRYPTION_KEY`, 64 hex characters).
- OAuth state is random, one-time, hashed in PostgreSQL, expires after 10 minutes, and is bound to an HttpOnly browser cookie.
- Callback URL and dashboard origin are explicit configuration; production requires HTTPS and an allowlisted dashboard origin.
- Meta API calls use a server-generated `appsecret_proof`, fixed HTTPS Graph API host, pinned API version, bounded response size and timeout, and no redirects.
- Database rows and every asset query are tenant-scoped by the verified JWT brand. A composite foreign key ties each asset to the same-brand connection.
- Only tenant admins can initiate OAuth, change selected ad accounts, or disconnect a Meta connection; other tenant members may read authorized reporting data.
- OAuth start is rate limited. Tokens and authorization codes are never written to logs or API responses.
- Campaign/insights APIs are GET-only and require a user-selected ad account.
- Disconnect deletes the tenant's local token and assets. The user is also directed to remove ECM-AI from Meta Business Integrations to revoke the grant.
- Expired/rejected tokens are marked as requiring reauthorization; there is no silent token exposure or automatic campaign write.

## Meta Developer setup required before staging OAuth can be exercised

Create or select a Meta Marketing app and configure **Facebook Login for Business**.

Create a Login for Business configuration that:
- Requests only `ads_read` and `business_management` for the read-only phase.
- Requests the appropriate business assets, including ad accounts.
- Preferably returns a system-user access token for continuous business-asset access where the Meta configuration supports it. If a user access token is used, it is exchanged for a long-lived token and will eventually require reconnection.
- Uses authorization-code response mode.

Add the exact staging API callback URI to the Meta app's Valid OAuth Redirect URIs:
`https://<staging-api-host>/api/integrations/meta/callback`

Set the staging-only server environment:
- `META_OAUTH_ENABLED=true`
- `META_APP_ID`
- `META_APP_SECRET`
- `META_LOGIN_CONFIG_ID`
- `META_GRAPH_API_VERSION=v27.0`
- `META_OAUTH_REDIRECT_URI` (exact callback above)
- `OAUTH_FRONTEND_URL` (exact staging dashboard origin)
- `OAUTH_TOKEN_ENCRYPTION_KEY` (64 hex characters generated from 32 random bytes)

The staging dashboard origin must also be present in `ALLOWED_ORIGINS`. Do not place any Meta secret or token in Vite variables, source code, GitHub, or a browser request body.

## Meta review and production readiness

Meta's documentation states that permissions without Advanced Access are generally limited to app-role users. Before onboarding customers outside app roles, request Advanced Access/App Review for the permissions the app actually uses and provide reviewer steps and screen recordings. Start with read-only permissions; request write permissions only when a separately reviewed campaign-management feature is ready.

Because ECM-AI is intended to connect assets owned by other businesses, verify the app-owning business as a Meta Tech Provider where Meta requires it. Tech Provider verification is separate from App Review/Advanced Access; a business-claimed app may otherwise be restricted to its own business or app-role users.

Before production:
- Publish Privacy Policy, Terms, data deletion instructions, and a verified support contact.
- Configure the implemented callbacks in Meta App Dashboard: `/api/integrations/meta/deauthorize` and `/api/integrations/meta/data-deletion`; test them with Meta's test users.
- Verify token expiration/reconnect behavior and tenant isolation with two distinct Meta test businesses.
- Complete Meta App Review/Advanced Access.
- Keep the production feature flag disabled until all approval gates pass.

## Known implementation boundaries

- Meta's business-asset selection and permission set are configured in the Meta app's Login for Business configuration; they cannot be fully tested without the real Meta App ID, App Secret, and Config ID.
- The current API reads up to 300 ad accounts per authorization and up to 100 campaign/insight rows per request. Cursor-based reporting pagination and scheduled sync are a later iteration.
- Google Ads OAuth is intentionally not included.
