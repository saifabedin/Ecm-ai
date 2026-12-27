# Meta OAuth integration — architecture and setup

## Scope and current release gate

The first Meta connector is read-only for campaign delivery. It discovers authorized ad accounts, Facebook Pages and linked Instagram professional accounts, and reads campaign and Ads Insights data. It does not create, edit, pause, activate, or spend against campaigns until Meta grants the required Advanced Access and a separate write-scope release is approved. Google Ads is out of scope.

The connector is feature-gated by `META_OAUTH_ENABLED=false`. It remains disabled until a Meta developer app, Login for Business configuration, staging callback URL, and server-only secrets are configured.

## User flow

1. A signed-in ECM-AI user selects **Connect Meta Business**.
2. The API creates a 256-bit random OAuth state and stores only its SHA-256 hash with the authenticated `brand_id` and `user_id`.
3. The browser is redirected to Meta Login for Business using an authorization code and the configured `config_id`.
4. The callback verifies both the state cookie and one-time database state before exchanging the authorization code server-side.
5. The API validates the token belongs to the configured Meta app, checks required scopes, obtains the provider identity, ad accounts, Pages and linked Instagram professional accounts, and encrypts the token before storing it.
6. The customer selects ad accounts and chooses customer-managed or agency-managed operations per account.
7. Each selected account stores a separate tenant-scoped billing owner. Agency billing is accepted only when the account's Meta business ID matches `META_AGENCY_BUSINESS_ID`; a shared account cannot be assigned to multiple customers by this setting.
8. Campaign and Insights endpoints only access selected accounts belonging to the authenticated brand.

## Security controls

- Provider tokens never reach the browser or Activepieces. Pending tokens are encrypted at rest and are not promoted to a connection until the original browser proves possession of its nonce.
- Tokens are encrypted at rest with AES-256-GCM using a dedicated 32-byte key (`OAUTH_TOKEN_ENCRYPTION_KEY`, 64 hex characters).
- OAuth state is random, one-time, hashed in PostgreSQL, expires after 10 minutes, and is bound to the initiating tenant/user plus a browser-held nonce hash. The pending completion ticket is one-time and expires after 10 minutes.
- Callback URL and dashboard origin are explicit configuration; production requires HTTPS and an allowlisted dashboard origin.
- Meta API calls use a server-generated `appsecret_proof`, fixed HTTPS Graph API host, pinned API version, bounded response size and timeout, and no redirects.
- Database rows and every asset query are tenant-scoped by the verified JWT brand. A composite foreign key ties each asset to the same-brand connection.
- Only tenant admins can initiate OAuth, change selected ad accounts, or disconnect a Meta connection; other tenant members may read authorized reporting data.
- OAuth start is rate limited. Tokens and authorization codes are never written to logs or API responses.
- Campaign/insights APIs are GET-only and require a user-selected ad account.
- Hybrid account preferences are stored per brand + connection + ad account with composite foreign keys; agency billing requires a configured agency Business ID that matches the provider-reported owner.
- Disconnect deletes the tenant's local token and assets. The user is also directed to remove ECM-AI from Meta Business Integrations to revoke the grant.
- Expired/rejected tokens are marked as requiring reauthorization; there is no silent token exposure or automatic campaign write.

## Meta Developer setup required before staging OAuth can be exercised

Create or select a Meta Marketing app and configure **Facebook Login for Business**.

Create a Login for Business configuration that:
- Requests `ads_read`, `business_management`, `pages_show_list`, `pages_read_engagement`, and `instagram_basic` for read-only ad account, Page and linked Instagram discovery. Do not request `ads_management` until campaign-write functionality is separately reviewed.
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
- Optional `META_AGENCY_BUSINESS_ID` (numeric Business Portfolio ID; required to enable agency-paid mode)
- `META_GRAPH_API_VERSION=v27.0`
- `META_OAUTH_REDIRECT_URI` (exact callback above)
- `OAUTH_FRONTEND_URL` (exact staging dashboard origin)
- `OAUTH_TOKEN_ENCRYPTION_KEY` (64 hex characters generated from 32 random bytes)

`OAUTH_FRONTEND_URL` is also accepted as the canonical allowed origin by the backend CORS policy. The staging dashboard build must set `VITE_API_URL` to the exact staging API URL. Do not place any Meta secret or token in Vite variables, source code, GitHub, or a browser request body.

## Hybrid SaaS operating model

- Customer-managed: customer connects their own ad account and pays Meta directly.
- Agency-managed: FixMyLeads/agency operators manage a dedicated client ad account. The customer may still pay Meta; agency billing is separately allowed only for an ad account owned by the configured agency Business Portfolio.
- Do not use one shared ad account for multiple customers. Every client must have a distinct account mapping and tenant-scoped access.
- The current release records management/billing preferences; it does not create ad accounts or launch campaigns. Creating agency-owned accounts and writing campaigns require separate Meta permissions/review and explicit billing authorization.

## Meta review and production readiness

Meta's documentation states that permissions without Advanced Access are generally limited to app-role users. Before onboarding customers outside app roles, request Advanced Access/App Review for the permissions the app actually uses and provide reviewer steps and screen recordings. Start with read-only permissions; request write permissions only when a separately reviewed campaign-management feature is ready.

Because ECM-AI is intended to connect assets owned by other businesses, verify the app-owning business as a Meta Tech Provider where Meta requires it. Tech Provider verification is separate from App Review/Advanced Access; a business-claimed app may otherwise be restricted to its own business or app-role users.

Before production:
- Complete Meta App Review / Advanced Access for each permission needed by the production feature set. `ads_management` is required before campaign creation or edits.
- Publish Privacy Policy, Terms, data deletion instructions, and a verified support contact.
- Configure the implemented callbacks in Meta App Dashboard: `/api/integrations/meta/deauthorize` and `/api/integrations/meta/data-deletion`; test them with Meta's test users.
- Verify token expiration/reconnect behavior and tenant isolation with two distinct Meta test businesses.
- Complete Meta App Review/Advanced Access.
- Keep the production feature flag disabled until all approval gates pass.

## Meta Business Extension (future guided onboarding)

Meta Business Extension can provide a guided popup that helps merchants create/select Business Manager, ad account, Page, Pixel and other assets. It requires a Business app owned by a verified business; Meta's current guide also says partners must contact their Meta representative and be allowlisted before development. Integration Review approval is required before public launch; until then only app-role users can initiate the flow. Treat MBE as a later onboarding upgrade, not a blocker for the current Login for Business connector.

## Known implementation boundaries

- Meta's business-asset selection and permission set are configured in the Meta app's Login for Business configuration; they cannot be fully tested without the real Meta App ID, App Secret, and Config ID.
- The current API reads up to 300 ad accounts per authorization and up to 100 campaign/insight rows per request. Cursor-based reporting pagination and scheduled sync are a later iteration.
- Google Ads OAuth is intentionally not included.
