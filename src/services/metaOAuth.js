'use strict';

const crypto = require('node:crypto');
const axios = require('axios');

const META_COOKIE_NAME = 'ecm_meta_oauth_tx';
const META_REQUIRED_SCOPES = ['ads_read', 'business_management', 'pages_show_list', 'pages_read_engagement', 'instagram_basic'];
const META_ALLOWED_DATE_PRESETS = new Set(['today', 'yesterday', 'last_7d', 'last_30d']);

function getMetaConfig(env = process.env) {
  const enabled = env.META_OAUTH_ENABLED === 'true';
  const version = env.META_GRAPH_API_VERSION || 'v27.0';
  if (!/^v\d+\.\d+$/.test(version)) throw new Error('META_GRAPH_API_VERSION must look like v27.0');

  const redirectUri = env.META_OAUTH_REDIRECT_URI || '';
  const frontendUrl = env.OAUTH_FRONTEND_URL || '';
  const encryptionKey = env.OAUTH_TOKEN_ENCRYPTION_KEY || '';

  if (!enabled) return { enabled: false, version };
  if (!env.META_APP_ID || !env.META_APP_SECRET || !env.META_LOGIN_CONFIG_ID ||
      !redirectUri || !frontendUrl || !/^[a-f0-9]{64}$/i.test(encryptionKey)) {
    throw new Error('Meta OAuth is enabled but required server configuration is missing');
  }

  const redirect = new URL(redirectUri);
  const frontend = new URL(frontendUrl);
  const production = env.NODE_ENV === 'production';
  const allowedOrigins = new Set([
    env.FRONTEND_URL,
    env.OAUTH_FRONTEND_URL,
    ...(typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS.split(',') : []),
  ].map(value => {
    try { return new URL(value.trim()).origin; } catch { return null; }
  }).filter(Boolean));
  if (production && (redirect.protocol !== 'https:' || frontend.protocol !== 'https:')) {
    throw new Error('Meta OAuth redirect and frontend URLs must use HTTPS in production');
  }
  if (redirect.username || redirect.password || redirect.hash || redirect.search ||
      frontend.username || frontend.password || frontend.hash ||
      redirect.pathname !== '/api/integrations/meta/callback' ||
      frontend.pathname !== '/' || !allowedOrigins.has(frontend.origin) ||
      !/^\d+$/.test(env.META_APP_ID)) {
    throw new Error('Meta OAuth URLs, app ID or frontend origin are invalid');
  }
  const agencyBusinessId = env.META_AGENCY_BUSINESS_ID || '';
  if (agencyBusinessId && !/^\d+$/.test(agencyBusinessId)) {
    throw new Error('META_AGENCY_BUSINESS_ID must be a numeric Meta Business ID');
  }
  return {
    enabled: true,
    version,
    appId: env.META_APP_ID,
    appSecret: env.META_APP_SECRET,
    loginConfigId: env.META_LOGIN_CONFIG_ID,
    agencyBusinessId: agencyBusinessId || null,
    redirectUri: redirect.toString(),
    frontendUrl: frontend.origin,
    encryptionKey: Buffer.from(encryptionKey, 'hex'),
    secureCookie: redirect.protocol === 'https:',
  };
}

function getMetaStateCookieOptions(config, maxAge) {
  const secure = config?.secureCookie === true;
  return {
    httpOnly: true,
    secure,
    // Meta Login can hand off through a cross-site embedded browser. SameSite=None
    // plus Secure preserves the one-time state cookie across that hand-off.
    sameSite: secure ? 'none' : 'lax',
    path: '/api/integrations/meta/callback',
    ...(Number.isFinite(maxAge) ? { maxAge } : {}),
  };
}

function createOAuthState() {
  const state = crypto.randomBytes(32).toString('base64url');
  return { state, stateHash: hashOAuthState(state) };
}

function hashOAuthState(state) {
  if (typeof state !== 'string' || state.length < 32 || state.length > 256) {
    throw new Error('Invalid OAuth state');
  }
  return crypto.createHash('sha256').update(state, 'utf8').digest('hex');
}

function safeStringEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readCookie(header, name) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try { return decodeURIComponent(value); } catch { return null; }
  }
  return null;
}

function encryptAccessToken(token, key) {
  if (typeof token !== 'string' || !token || !Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('A token and 32-byte encryption key are required');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return { ciphertext, iv, tag: cipher.getAuthTag() };
}

function decryptAccessToken(encrypted, key) {
  if (!encrypted || !Buffer.isBuffer(key) || key.length !== 32) {
    throw new Error('Encrypted token and 32-byte encryption key are required');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, encrypted.iv);
  decipher.setAuthTag(encrypted.tag);
  return Buffer.concat([
    decipher.update(encrypted.ciphertext),
    decipher.final(),
  ]).toString('utf8');
}

function verifyMetaSignedRequest(signedRequest, appSecret) {
  if (typeof signedRequest !== 'string' || signedRequest.length > 8192 ||
      typeof appSecret !== 'string' || !appSecret) {
    throw new Error('Invalid Meta signed request');
  }
  const parts = signedRequest.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error('Invalid Meta signed request');
  let signature;
  let payload;
  try {
    signature = Buffer.from(parts[0], 'base64url');
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid Meta signed request');
  }
  const expected = crypto.createHmac('sha256', appSecret).update(parts[1], 'utf8').digest();
  if (signature.length !== expected.length || !crypto.timingSafeEqual(signature, expected) ||
      payload?.algorithm !== 'HMAC-SHA256' || !payload.user_id) {
    throw new Error('Invalid Meta signed request');
  }
  return { userId: String(payload.user_id) };
}

function createAppSecretProof(accessToken, appSecret) {
  return crypto.createHmac('sha256', appSecret).update(accessToken, 'utf8').digest('hex');
}

function buildMetaAuthorizationUrl(config, state) {
  if (!config?.enabled || typeof state !== 'string') throw new Error('Meta OAuth is not configured');
  const url = new URL('https://www.facebook.com/' + config.version + '/dialog/oauth');
  url.searchParams.set('client_id', config.appId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  // Login for Business configurations otherwise fall back to their default response type.
  url.searchParams.set('override_default_response_type', 'true');
  url.searchParams.set('config_id', config.loginConfigId);
  url.searchParams.set('state', state);
  return url.toString();
}

function graphError(error) {
  const response = error?.response;
  const providerError = response?.data?.error || {};
  const upstreamStatus = Number.isInteger(response?.status) ? response.status : null;
  const metaCode = providerError.code;
  const subcode = providerError.error_subcode;
  const rawMessage = typeof providerError.message === 'string' ? providerError.message : null;
  // Provider messages are useful for diagnosis, but redact common credential/code
  // query parameters and cap length before they reach operational logs.
  const safeMessage = rawMessage
    ? rawMessage.replace(/(access_token|client_secret|code)=([^&\s]+)/gi, '$1=[REDACTED]').slice(0, 300)
    : null;
  const result = new Error('Meta API request failed');
  result.status = upstreamStatus === 401 || upstreamStatus === 403 ? upstreamStatus : 502;
  result.upstreamStatus = upstreamStatus;
  result.metaCode = Number.isInteger(metaCode) ? metaCode : undefined;
  result.metaSubcode = Number.isInteger(subcode) ? subcode : undefined;
  result.metaType = typeof providerError.type === 'string' ? providerError.type.slice(0, 80) : null;
  result.metaMessage = safeMessage;
  result.fbtraceId = typeof providerError.fbtrace_id === 'string'
    ? providerError.fbtrace_id.slice(0, 128)
    : null;
  if (!response && error?.code === 'ECONNABORTED') result.transportCode = 'TIMEOUT';
  else if (!response && typeof error?.code === 'string') result.transportCode = error.code.slice(0, 80);
  return result;
}

function createMetaClient(config, accessToken) {
  if (!config?.enabled || !accessToken) throw new Error('Meta API is not configured');
  const baseURL = 'https://graph.facebook.com/' + config.version + '/';
  const appsecretProof = createAppSecretProof(accessToken, config.appSecret);
  return {
    async get(path, params = {}) {
      try {
        const response = await axios.get(baseURL + path.replace(/^\/+/, ''), {
          params: { ...params, access_token: accessToken, appsecret_proof: appsecretProof },
          timeout: 12000,
          maxRedirects: 0,
          maxContentLength: 1024 * 1024,
          maxBodyLength: 1024 * 1024,
        });
        return response.data;
      } catch (error) {
        throw graphError(error);
      }
    },
  };
}

async function exchangeAuthorizationCode(config, code) {
  const baseURL = 'https://graph.facebook.com/' + config.version + '/oauth/access_token';
  try {
    const response = await axios.get(baseURL, {
      params: {
        client_id: config.appId,
        client_secret: config.appSecret,
        redirect_uri: config.redirectUri,
        code,
      },
      timeout: 12000,
      maxRedirects: 0,
      maxContentLength: 256 * 1024,
    });
    if (typeof response.data?.access_token !== 'string') throw new Error('Meta did not return an access token');
    return response.data;
  } catch (error) {
    if (error.message === 'Meta did not return an access token') throw error;
    throw graphError(error);
  }
}

async function exchangeLongLivedToken(config, shortLivedToken) {
  const baseURL = 'https://graph.facebook.com/' + config.version + '/oauth/access_token';
  try {
    const response = await axios.get(baseURL, {
      params: {
        grant_type: 'fb_exchange_token',
        client_id: config.appId,
        client_secret: config.appSecret,
        fb_exchange_token: shortLivedToken,
      },
      timeout: 12000,
      maxRedirects: 0,
      maxContentLength: 256 * 1024,
    });
    if (typeof response.data?.access_token !== 'string') throw new Error('Meta did not return a long-lived access token');
    return response.data;
  } catch (error) {
    if (error.message === 'Meta did not return a long-lived access token') throw error;
    throw graphError(error);
  }
}

async function inspectAccessToken(config, accessToken) {
  const appToken = config.appId + '|' + config.appSecret;
  try {
    const response = await axios.get('https://graph.facebook.com/' + config.version + '/debug_token', {
      params: { input_token: accessToken, access_token: appToken },
      timeout: 12000,
      maxRedirects: 0,
      maxContentLength: 256 * 1024,
    });
    const data = response.data?.data;
    if (!data?.is_valid || String(data.app_id) !== String(config.appId) || !data.user_id) {
      throw new Error('Meta returned an invalid token for this app');
    }
    const scopes = Array.isArray(data.scopes) ? data.scopes : [];
    const missing = META_REQUIRED_SCOPES.filter(scope => !scopes.includes(scope));
    if (missing.length) {
      const error = new Error('Meta permissions missing: ' + missing.join(', '));
      error.code = 'META_REQUIRED_PERMISSIONS_MISSING';
      throw error;
    }
    return {
      providerUserId: String(data.user_id),
      tokenType: typeof data.type === 'string' ? data.type.toUpperCase() : 'USER',
      scopes,
      expiresAt: Number(data.expires_at) > 0 ? new Date(Number(data.expires_at) * 1000) : null,
    };
  } catch (error) {
    if (error.code === 'META_REQUIRED_PERMISSIONS_MISSING' || error.message === 'Meta returned an invalid token for this app') throw error;
    throw graphError(error);
  }
}

async function getMetaProfile(config, accessToken) {
  const client = createMetaClient(config, accessToken);
  const profile = await client.get('/me', { fields: 'id,name' });
  if (!profile?.id) throw new Error('Meta profile could not be verified');
  return { id: String(profile.id), name: typeof profile.name === 'string' ? profile.name.slice(0, 255) : null };
}

async function getMetaAdAccounts(config, accessToken) {
  const client = createMetaClient(config, accessToken);
  const fields = 'id,name,account_status,currency,timezone_name,business{id,name}';
  const accounts = [];
  let after;
  for (let page = 0; page < 3; page += 1) {
    const result = await client.get('/me/adaccounts', { fields, limit: 100, ...(after ? { after } : {}) });
    if (!Array.isArray(result?.data)) throw new Error('Meta ad-account response was invalid');
    accounts.push(...result.data.filter(account =>
      typeof account.id === 'string' && /^act_\d+$/.test(account.id) &&
      typeof account.name === 'string'
    ));
    after = result.paging?.cursors?.after;
    if (!result.paging?.next || !after || accounts.length >= 300) break;
  }
  return accounts.slice(0, 300);
}


async function getBusinessOwnedAdAccounts(config, accessToken, businessId) {
  if (typeof businessId !== 'string' || !/^\\d+$/.test(businessId)) {
    throw new Error('A verified Meta Business ID is required');
  }
  const client = createMetaClient(config, accessToken);
  const owned = new Set();
  let after;
  for (let page = 0; page < 3; page += 1) {
    const result = await client.get(`/${businessId}/owned_ad_accounts`, {
      fields: 'id,name,account_status,currency,timezone_name,business{id,name}',
      limit: 100,
      ...(after ? { after } : {}),
    });
    if (!Array.isArray(result?.data)) throw new Error('Meta owned ad-account response was invalid');
    for (const account of result.data) {
      if (typeof account.id === 'string' && /^act_\\d+$/.test(account.id)) owned.add(account.id);
    }
    after = result.paging?.cursors?.after;
    if (!result.paging?.next || !after || owned.size >= 300) break;
  }
  return owned;
}

async function getMetaPageAssets(config, accessToken) {
  const client = createMetaClient(config, accessToken);
  const assets = [];
  let after;
  for (let page = 0; page < 3; page += 1) {
    const result = await client.get('/me/accounts', {
      fields: 'id,name,category,instagram_business_account{id,username}',
      limit: 100,
      ...(after ? { after } : {}),
    });
    if (!Array.isArray(result?.data)) throw new Error('Meta Page response was invalid');
    for (const item of result.data) {
      if (typeof item.id !== 'string' || !/^\d+$/.test(item.id) || typeof item.name !== 'string') continue;
      assets.push({
        providerAssetId: item.id,
        assetType: 'page',
        name: item.name.slice(0, 255),
        metadata: { category: typeof item.category === 'string' ? item.category.slice(0, 128) : null },
      });
      const instagram = item.instagram_business_account;
      if (instagram && typeof instagram.id === 'string' && /^\d+$/.test(instagram.id)) {
        assets.push({
          providerAssetId: instagram.id,
          assetType: 'instagram_account',
          name: typeof instagram.username === 'string' && instagram.username
            ? '@' + instagram.username.slice(0, 240)
            : 'Instagram account',
          metadata: { page_id: item.id },
        });
      }
    }
    after = result.paging?.cursors?.after;
    if (!result.paging?.next || !after || assets.length >= 300) break;
  }
  return assets.slice(0, 300);
}

function normalizeMetaAccount(account) {
  return {
    providerAssetId: account.id,
    assetType: 'ad_account',
    name: account.name.slice(0, 255),
    currency: typeof account.currency === 'string' ? account.currency.slice(0, 8) : null,
    timezoneName: typeof account.timezone_name === 'string' ? account.timezone_name.slice(0, 96) : null,
    providerStatus: Number.isInteger(account.account_status) ? account.account_status : null,
    metadata: {
      business_id: typeof account.business?.id === 'string' ? account.business.id : null,
      business_name: typeof account.business?.name === 'string' ? account.business.name.slice(0, 255) : null,
    },
  };
}

function buildFrontendCompletionUrl(config, ticket) {
  if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(ticket)) {
    throw new Error('Invalid OAuth completion ticket');
  }
  const url = new URL(config.frontendUrl);
  url.hash = '/connections?' + new URLSearchParams({ meta: 'complete', ticket }).toString();
  return url.toString();
}

function buildFrontendResultUrl(config, status, reason) {
  const url = new URL(config.frontendUrl);
  const params = new URLSearchParams({ meta: status });
  if (reason) params.set('reason', reason);
  url.hash = '/connections?' + params.toString();
  return url.toString();
}

module.exports = {
  META_COOKIE_NAME,
  META_REQUIRED_SCOPES,
  META_ALLOWED_DATE_PRESETS,
  getMetaConfig,
  getMetaStateCookieOptions,
  createOAuthState,
  hashOAuthState,
  safeStringEqual,
  readCookie,
  encryptAccessToken,
  decryptAccessToken,
  createAppSecretProof,
  verifyMetaSignedRequest,
  buildMetaAuthorizationUrl,
  graphError,
  createMetaClient,
  exchangeAuthorizationCode,
  exchangeLongLivedToken,
  inspectAccessToken,
  getMetaProfile,
  getMetaAdAccounts,
  getBusinessOwnedAdAccounts,
  getMetaPageAssets,
  normalizeMetaAccount,
  buildFrontendResultUrl,
  buildFrontendCompletionUrl,
};
