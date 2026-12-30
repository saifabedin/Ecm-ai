'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  META_COOKIE_NAME,
  META_REQUIRED_SCOPES,
  getMetaConfig,
  getMetaStateCookieOptions,
  createOAuthState,
  hashOAuthState,
  safeStringEqual,
  readCookie,
  encryptAccessToken,
  decryptAccessToken,
  createAppSecretProof,
  graphError,
  verifyMetaSignedRequest,
  buildMetaAuthorizationUrl,
  normalizeMetaAccount,
  buildFrontendResultUrl,
  buildFrontendCompletionUrl,
} = require('../src/services/metaOAuth');

const key = crypto.randomBytes(32);

test('OAuth state is high entropy, URL-safe and stored only as a SHA-256 digest', () => {
  const first = createOAuthState();
  const second = createOAuthState();
  assert.equal(first.state.length, 43);
  assert.match(first.state, /^[A-Za-z0-9_-]+$/);
  assert.equal(first.stateHash, hashOAuthState(first.state));
  assert.notEqual(first.stateHash, first.state);
  assert.notEqual(first.state, second.state);
  assert.throws(() => hashOAuthState('short'), /Invalid OAuth state/);
});

test('OAuth state and browser cookie comparison is timing-safe and exact', () => {
  assert.equal(safeStringEqual('same-value', 'same-value'), true);
  assert.equal(safeStringEqual('same-value', 'other-value'), false);
  assert.equal(safeStringEqual('short', 'longer'), false);
  assert.equal(safeStringEqual(null, 'value'), false);
  const state = 'opaque+state/value=';
  const cookie = `other=x; ${META_COOKIE_NAME}=${encodeURIComponent(state)}; last=y`;
  assert.equal(readCookie(cookie, META_COOKIE_NAME), state);
  assert.equal(readCookie('other=x', META_COOKIE_NAME), null);
  assert.equal(readCookie(undefined, META_COOKIE_NAME), null);
});

test('AES-256-GCM token encryption uses unique IVs and authenticates ciphertext', () => {
  const first = encryptAccessToken('meta-access-token-secret', key);
  const second = encryptAccessToken('meta-access-token-secret', key);
  assert.equal(decryptAccessToken(first, key), 'meta-access-token-secret');
  assert.notDeepEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext.toString('hex'), 'meta-access-token-secret');
  const tampered = { ...first, ciphertext: Buffer.from(first.ciphertext) };
  tampered.ciphertext[0] ^= 1;
  assert.throws(() => decryptAccessToken(tampered, key));
  assert.throws(() => encryptAccessToken('token', Buffer.alloc(16)), /32-byte/);
  assert.throws(() => decryptAccessToken(first, Buffer.alloc(16)), /32-byte/);
});

test('AES-256-GCM token key rotation decrypts with the old key and re-encrypts with the new key', () => {
  const oldKey = crypto.randomBytes(32);
  const newKey = crypto.randomBytes(32);
  const original = encryptAccessToken('rotation-test-token', oldKey);

  // Rotation must first authenticate/decrypt the old ciphertext, then encrypt
  // with a fresh IV under the new key. Never attempt in-place key substitution.
  const plaintext = decryptAccessToken(original, oldKey);
  const rotated = encryptAccessToken(plaintext, newKey);

  assert.equal(decryptAccessToken(rotated, newKey), 'rotation-test-token');
  assert.notDeepEqual(rotated.iv, original.iv);
  assert.throws(() => decryptAccessToken(original, newKey));
  assert.throws(() => decryptAccessToken(rotated, oldKey));
});

test('Meta OAuth configuration fails closed unless explicitly enabled and complete', () => {
  assert.deepEqual(getMetaConfig({ META_OAUTH_ENABLED: 'false' }), { enabled: false, version: 'v27.0' });
  const complete = {
    META_OAUTH_ENABLED: 'true',
    META_APP_ID: '123456789',
    META_APP_SECRET: 'server-secret',
    META_LOGIN_CONFIG_ID: 'config-123',
    META_OAUTH_REDIRECT_URI: 'https://api.example.test/api/integrations/meta/callback',
    OAUTH_FRONTEND_URL: 'https://app.example.test',
    // OAUTH_FRONTEND_URL is itself the canonical, validated callback destination.
    OAUTH_TOKEN_ENCRYPTION_KEY: key.toString('hex'),
    META_GRAPH_API_VERSION: 'v27.0',
    NODE_ENV: 'production',
  };
  const config = getMetaConfig(complete);
  assert.equal(config.enabled, true);
  assert.equal(config.encryptionKey.length, 32);
  assert.equal(config.appSecret, 'server-secret');
  assert.equal(config.secureCookie, true);
  assert.deepEqual(getMetaStateCookieOptions(config, 600000), {
    httpOnly: true, secure: true, sameSite: 'none',
    path: '/api/integrations/meta/callback', maxAge: 600000,
  });
  assert.equal(getMetaConfig({ ...complete, META_AGENCY_BUSINESS_ID: '1234567890' }).agencyBusinessId, '1234567890');
  assert.throws(() => getMetaConfig({ ...complete, META_AGENCY_BUSINESS_ID: 'not-a-business-id' }), /numeric Meta Business ID/);
  assert.deepEqual(getMetaStateCookieOptions({ secureCookie: false }), {
    httpOnly: true, secure: false, sameSite: 'lax',
    path: '/api/integrations/meta/callback',
  });
  assert.throws(() => getMetaConfig({ ...complete, OAUTH_TOKEN_ENCRYPTION_KEY: 'bad' }), /configuration is missing/);
  assert.throws(() => getMetaConfig({ ...complete, META_OAUTH_REDIRECT_URI: 'http://api.example.test/callback' }), /HTTPS/);
  assert.throws(() => getMetaConfig({ ...complete, META_GRAPH_API_VERSION: 'latest' }), /v27.0/);
});

test('Meta Login for Business URL uses authorization code, config ID and opaque state only', () => {
  const config = {
    enabled: true,
    version: 'v27.0',
    appId: '123456789',
    appSecret: 'never-in-url',
    loginConfigId: 'business-login-config',
    redirectUri: 'https://api.example.test/api/integrations/meta/callback',
  };
  const url = new URL(buildMetaAuthorizationUrl(config, 'opaque-state-value'));
  assert.equal(url.origin, 'https://www.facebook.com');
  assert.equal(url.pathname, '/v27.0/dialog/oauth');
  assert.equal(url.searchParams.get('client_id'), config.appId);
  assert.equal(url.searchParams.get('config_id'), config.loginConfigId);
  assert.equal(url.searchParams.get('redirect_uri'), config.redirectUri);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('override_default_response_type'), 'true');
  assert.equal(url.searchParams.get('state'), 'opaque-state-value');
  assert.equal(url.toString().includes(config.appSecret), false);
});

test('Meta Graph requests use appsecret_proof HMAC-SHA256', () => {
  const expected = crypto.createHmac('sha256', 'app-secret').update('access-token').digest('hex');
  assert.equal(createAppSecretProof('access-token', 'app-secret'), expected);
});

test('Meta Graph errors preserve safe provider diagnostics without leaking authorization values', () => {
  const error = graphError({
    response: {
      status: 400,
      data: {
        error: {
          code: 1,
          error_subcode: 123,
          type: 'OAuthException',
          message: 'Exchange failed code=private-code&client_secret=private-secret&access_token=private-token',
          fbtrace_id: 'trace-example-123',
        },
      },
    },
  });
  assert.equal(error.status, 502);
  assert.equal(error.upstreamStatus, 400);
  assert.equal(error.metaCode, 1);
  assert.equal(error.metaSubcode, 123);
  assert.equal(error.metaType, 'OAuthException');
  assert.equal(error.fbtraceId, 'trace-example-123');
  assert.match(error.metaMessage, /code=\[REDACTED\]/);
  assert.match(error.metaMessage, /client_secret=\[REDACTED\]/);
  assert.match(error.metaMessage, /access_token=\[REDACTED\]/);
  assert.equal(error.metaMessage.includes('private-secret'), false);
  assert.equal(error.metaMessage.includes('private-token'), false);
  assert.equal(error.metaMessage.includes('private-code'), false);
});

test('Meta transport timeout errors are distinguishable from Graph API responses', () => {
  const error = graphError({ code: 'ECONNABORTED' });
  assert.equal(error.status, 502);
  assert.equal(error.upstreamStatus, null);
  assert.equal(error.transportCode, 'TIMEOUT');
  assert.equal(error.metaCode, undefined);
});

test('Meta signed_request verification authenticates deauthorization and data-deletion callbacks', () => {
  const secret = 'meta-app-secret-test';
  const payload = Buffer.from(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: 'meta-user-123' })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const signedRequest = signature + '.' + payload;
  assert.deepEqual(verifyMetaSignedRequest(signedRequest, secret), { userId: 'meta-user-123' });
  assert.throws(() => verifyMetaSignedRequest(signedRequest, 'wrong-secret'), /Invalid Meta signed request/);
  assert.throws(() => verifyMetaSignedRequest('broken', secret), /Invalid Meta signed request/);
});

test('Meta account normalization keeps bounded fields and does not retain access tokens', () => {
  const result = normalizeMetaAccount({
    id: 'act_123456',
    name: 'Test Ad Account',
    account_status: 1,
    currency: 'INR',
    timezone_name: 'Asia/Kolkata',
    business: { id: 'biz_1', name: 'Test Business' },
    access_token: 'must-not-be-stored',
  });
  assert.deepEqual(result, {
    providerAssetId: 'act_123456',
    assetType: 'ad_account',
    name: 'Test Ad Account',
    currency: 'INR',
    timezoneName: 'Asia/Kolkata',
    providerStatus: 1,
    metadata: { business_id: 'biz_1', business_name: 'Test Business' },
  });
  assert.equal(JSON.stringify(result).includes('must-not-be-stored'), false);
  assert.deepEqual(META_REQUIRED_SCOPES, ['ads_read', 'business_management', 'pages_show_list', 'pages_read_engagement', 'instagram_basic']);
});

test('OAuth completion ticket returns to the SPA without exposing provider tokens', () => {
  const ticket = 'a'.repeat(43);
  const url = new URL(buildFrontendCompletionUrl({ frontendUrl: 'https://app.example.test' }, ticket));
  assert.equal(url.origin, 'https://app.example.test');
  assert.equal(url.hash, '#/connections?meta=complete&ticket=' + ticket);
  assert.throws(() => buildFrontendCompletionUrl({ frontendUrl: 'https://app.example.test' }, 'short'), /Invalid OAuth completion ticket/);
});

test('OAuth callback returns to the SPA hash route with encoded result parameters', () => {
  const url = new URL(buildFrontendResultUrl({ frontendUrl: 'https://app.example.test' }, 'error', 'invalid_state'));
  assert.equal(url.origin, 'https://app.example.test');
  assert.equal(url.pathname, '/');
  assert.equal(url.hash, '#/connections?meta=error&reason=invalid_state');
});
