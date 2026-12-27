'use strict';

const { Router } = require('express');
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const { pool, query } = require('../config/db');
const { authenticateJWT, requireAdmin } = require('../middleware/auth');
const { requireBrandId, verifyBrandOwnership } = require('../middleware/brandId');
const { createError } = require('../utils/response');
const {
  META_ALLOWED_DATE_PRESETS,
  getMetaConfig,
  createOAuthState,
  hashOAuthState,
  encryptAccessToken,
  decryptAccessToken,
  buildMetaAuthorizationUrl,
  exchangeAuthorizationCode,
  exchangeLongLivedToken,
  inspectAccessToken,
  getMetaProfile,
  getMetaAdAccounts,
  getBusinessOwnedAdAccounts,
  getMetaPageAssets,
  normalizeMetaAccount,
  createMetaClient,
  verifyMetaSignedRequest,
  buildFrontendResultUrl,
  buildFrontendCompletionUrl,
} = require('../services/metaOAuth');

const router = Router();
const MAX_SELECTED_ASSETS = 100;
const metaOAuthStartLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error_code: 'META_OAUTH_RATE_LIMIT', message: 'Too many Meta connection attempts. Please try again later.' },
});

function metaConfigOrNull() {
  try {
    const config = getMetaConfig();
    return config.enabled ? config : null;
  } catch {
    return null;
  }
}

function redirectFrontend(res, config, status, reason) {
  return res.redirect(303, buildFrontendResultUrl(config, status, reason));
}

async function recordAudit(brandId, userId, eventType, outcome, metadata = {}) {
  await query(
    `INSERT INTO oauth_audit_events (brand_id, user_id, provider, event_type, outcome, metadata)
     VALUES ($1, $2, 'meta', $3, $4, $5::jsonb)`,
    [brandId, userId || null, eventType, outcome, JSON.stringify(metadata)]
  );
}

async function getAgencyConnectionForClient(brandId, providerAssetId) {
  const result = await query(
    `SELECT c.id AS connection_id, c.agency_id AS brand_id,
            c.access_token_ciphertext, c.access_token_iv, c.access_token_tag,
            c.status AS connection_status, c.token_expires_at,
            a.id AS asset_id, a.provider_asset_id, a.name AS asset_name,
            TRUE AS agency_managed
     FROM agency_ad_account_assignments aa
     INNER JOIN agency_meta_ad_accounts a
       ON a.id = aa.agency_ad_account_id AND a.agency_id = aa.agency_id
     INNER JOIN agency_meta_connections c
       ON c.id = a.connection_id AND c.agency_id = a.agency_id
     INNER JOIN agency_workspaces w ON w.agency_id = aa.agency_id
     WHERE aa.client_brand_id = $1 AND aa.status = 'active'
       AND a.provider_asset_id = $2 AND a.ownership_verified_at IS NOT NULL
       AND c.provider = 'meta' AND c.status = 'connected'
       AND w.status = 'active'
     LIMIT 1`,
    [brandId, providerAssetId]
  );
  return result.rows[0] || null;
}

async function markAgencyConnectionReauthorizationRequired(connectionId) {
  if (!connectionId) return;
  await query(
    `UPDATE agency_meta_connections SET status = 'reauthorization_required', updated_at = NOW()
     WHERE id = $1 AND provider = 'meta'`,
    [connectionId]
  );
}

async function getConnectionAndToken(brandId, providerAssetId) {
  const result = await query(
    `SELECT c.id AS connection_id, c.brand_id, c.access_token_ciphertext,
            c.access_token_iv, c.access_token_tag, c.status AS connection_status, c.token_expires_at,
            a.id AS asset_id, a.provider_asset_id, a.name AS asset_name
     FROM oauth_assets a
     INNER JOIN oauth_connections c
       ON c.id = a.connection_id AND c.brand_id = a.brand_id
     WHERE a.brand_id = $1 AND c.brand_id = $1
       AND c.provider = 'meta' AND c.status IN ('connected', 'reauthorization_required')
       AND a.asset_type = 'ad_account' AND a.provider_asset_id = $2
       AND a.selected = TRUE
     LIMIT 1`,
    [brandId, providerAssetId]
  );
  return result.rows[0] || null;
}

function isMetaReauthorizationError(error) {
  return error?.status === 401 || error?.status === 403 || error?.metaCode === 190;
}

async function markConnectionReauthorizationRequired(brandId, connectionId) {
  if (!connectionId) return;
  await query(
    `UPDATE oauth_connections SET status = 'reauthorization_required', updated_at = NOW()
     WHERE brand_id = $1 AND id = $2 AND provider = 'meta'`,
    [brandId, connectionId]
  );
}

function publicConnection(row) {
  return {
    id: row.id,
    provider: row.provider,
    provider_user_name: row.provider_user_name,
    status: row.status,
    granted_scopes: row.granted_scopes,
    connected_at: row.connected_at,
    token_expires_at: row.token_expires_at,
    assets: [],
  };
}

async function deleteMetaUserData(providerUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM oauth_pending_connections
       WHERE provider = 'meta' AND provider_user_id = $1`,
      [providerUserId]
    );
    const connections = await client.query(
      `SELECT id FROM oauth_connections
       WHERE provider = 'meta' AND provider_user_id = $1
       FOR UPDATE`,
      [providerUserId]
    );
    const connectionIds = connections.rows.map(row => row.id);
    if (connectionIds.length) {
      await client.query(
        `DELETE FROM oauth_audit_events
         WHERE provider = 'meta' AND metadata->>'connection_id' = ANY($1::text[])`,
        [connectionIds]
      );
      await client.query(
        `DELETE FROM oauth_connections
         WHERE provider = 'meta' AND id = ANY($1::uuid[])`,
        [connectionIds]
      );
    }
    await client.query('COMMIT');
    return connectionIds.length;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function readMetaSignedRequest(req, config) {
  const signedRequest = req.body?.signed_request;
  return verifyMetaSignedRequest(signedRequest, config.appSecret);
}

// Meta calls these public endpoints server-to-server. Meta signs the payload;
// no user JWT or browser cookie is expected.
router.post('/meta/deauthorize', async (req, res) => {
  let config;
  try { config = getMetaConfig(); } catch { return res.status(503).json({ error: 'META_CALLBACK_NOT_CONFIGURED' }); }
  if (!config.enabled) return res.status(503).json({ error: 'META_CALLBACK_DISABLED' });
  let userId;
  try { ({ userId } = readMetaSignedRequest(req, config)); }
  catch { return res.status(400).json({ error: 'INVALID_META_SIGNED_REQUEST' }); }
  try {
    await deleteMetaUserData(userId);
    return res.status(200).json({ success: true });
  } catch {
    return res.status(500).json({ error: 'META_DEAUTHORIZATION_FAILED' });
  }
});

router.post('/meta/data-deletion', async (req, res) => {
  let config;
  try { config = getMetaConfig(); } catch { return res.status(503).json({ error: 'META_CALLBACK_NOT_CONFIGURED' }); }
  if (!config.enabled) return res.status(503).json({ error: 'META_CALLBACK_DISABLED' });
  let userId;
  try { ({ userId } = readMetaSignedRequest(req, config)); }
  catch { return res.status(400).json({ error: 'INVALID_META_SIGNED_REQUEST' }); }
  try {
    await deleteMetaUserData(userId);
    const confirmationCode = crypto.randomUUID();
    const statusUrl = new URL(config.frontendUrl);
    statusUrl.hash = '/privacy/data-deletion?code=' + encodeURIComponent(confirmationCode);
    return res.status(200).json({
      url: statusUrl.toString(),
      confirmation_code: confirmationCode,
    });
  } catch {
    return res.status(500).json({ error: 'META_DATA_DELETION_FAILED' });
  }
});

// OAuth callback is public, but the state is bound to the initiating tenant/user and a
// browser-held nonce. The connection is not persisted until the original browser proves possession.
router.get('/meta/callback', async (req, res) => {
  let config;
  try { config = getMetaConfig(); } catch { return res.status(503).send('Meta integration is not configured'); }
  if (!config.enabled) return res.status(503).send('Meta integration is disabled');

  const state = typeof req.query.state === 'string' ? req.query.state : '';
  if (!state) {
    console.warn('[meta-oauth] callback missing state parameter');
    return redirectFrontend(res, config, 'error', 'invalid_state');
  }

  // Agency states are consumed first and live in a separate table. If no
  // agency state matches, the existing customer OAuth callback continues below.
  let agencyState;
  try {
    const consumedAgency = await query(
      `UPDATE agency_meta_oauth_states SET consumed_at = NOW()
       WHERE state_hash = $1 AND consumed_at IS NULL AND expires_at > NOW()
       RETURNING agency_id, owner_brand_id, user_id, browser_nonce_hash`,
      [hashOAuthState(state)]
    );
    agencyState = consumedAgency.rows[0] || null;
  } catch (error) {
    if (error.code !== '42P01') {
      console.error('[agency-meta-oauth] state lookup failed', { code: error.code || null });
      return redirectFrontend(res, config, 'error', 'temporarily_unavailable');
    }
  }

  if (agencyState) {
    let stage = 'authorization_code_validation';
    try {
      if (req.query.error || typeof req.query.code !== 'string' || req.query.code.length > 2048 ||
          !/^[a-f0-9]{64}$/i.test(agencyState.browser_nonce_hash || '')) {
        await query(
          `INSERT INTO agency_meta_audit_events
           (agency_id, actor_user_id, event_type, outcome, metadata)
           VALUES ($1, $2, 'agency_meta_oauth_callback', 'failure', $3::jsonb)`,
          [agencyState.agency_id, agencyState.user_id, JSON.stringify({ reason: 'authorization_cancelled' })]
        ).catch(() => {});
        return redirectFrontend(res, config, 'error', 'authorization_cancelled');
      }

      stage = 'authorization_code_exchange';
      const codeToken = await exchangeAuthorizationCode(config, req.query.code);
      stage = 'token_inspection';
      const initialInfo = await inspectAccessToken(config, codeToken.access_token);
      const longToken = initialInfo.tokenType === 'SYSTEM_USER'
        ? codeToken
        : await exchangeLongLivedToken(config, codeToken.access_token);
      const tokenInfo = initialInfo.tokenType === 'SYSTEM_USER'
        ? initialInfo
        : await inspectAccessToken(config, longToken.access_token);

      stage = 'profile_verification';
      const profile = await getMetaProfile(config, longToken.access_token);
      if (profile.id !== tokenInfo.providerUserId) throw new Error('Meta identity verification failed');

      stage = 'agency_asset_discovery';
      const accounts = await getMetaAdAccounts(config, longToken.access_token);
      // Only accounts returned by the selected Business Portfolio's
      // owned_ad_accounts edge are eligible for agency inventory.
      const businessIds = [...new Set(accounts
        .map(account => account.business?.id)
        .filter(value => typeof value === 'string' && /^\\d+$/.test(value)))];
      const verifiedOwnedIds = new Set();
      for (const businessId of businessIds) {
        const ownedIds = await getBusinessOwnedAdAccounts(config, longToken.access_token, businessId);
        for (const accountId of ownedIds) verifiedOwnedIds.add(accountId);
      }
      const verifiedAccounts = accounts.map(account => ({
        ...account,
        __agencyOwnershipVerified: verifiedOwnedIds.has(account.id),
      }));
      let pageAssets = [];
      try { pageAssets = await getMetaPageAssets(config, longToken.access_token); }
      catch (error) {
        console.warn('[agency-meta-oauth] optional Page discovery failed', {
          status: error.status || null, meta_code: error.metaCode || null,
        });
      }

      stage = 'pending_token_encryption';
      const encrypted = encryptAccessToken(longToken.access_token, config.encryptionKey);
      const expiresAt = tokenInfo.expiresAt ||
        (Number(longToken.expires_in) > 0 ? new Date(Date.now() + Number(longToken.expires_in) * 1000) : null);
      const ticket = crypto.randomBytes(32).toString('base64url');
      const normalized = [
        ...verifiedAccounts.map(account => ({
          ...normalizeMetaAccount(account),
          metadata: {
            ...normalizeMetaAccount(account).metadata,
            agency_ownership_verified: account.__agencyOwnershipVerified,
          },
        })),
        ...pageAssets,
      ];

      stage = 'pending_connection_persistence';
      await query(
        `DELETE FROM agency_meta_oauth_pending
         WHERE agency_id = $1 AND (expires_at < NOW() OR consumed_at IS NOT NULL)`,
        [agencyState.agency_id]
      );
      await query(
        `INSERT INTO agency_meta_oauth_pending
         (ticket_hash, agency_id, owner_brand_id, user_id, browser_nonce_hash,
          provider_user_id, provider_user_name, access_token_ciphertext, access_token_iv,
          access_token_tag, token_expires_at, granted_scopes, assets, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb,
                 NOW() + INTERVAL '10 minutes')`,
        [
          hashOAuthState(ticket), agencyState.agency_id, agencyState.owner_brand_id,
          agencyState.user_id, agencyState.browser_nonce_hash, profile.id, profile.name,
          encrypted.ciphertext, encrypted.iv, encrypted.tag, expiresAt,
          tokenInfo.scopes, JSON.stringify(normalized),
        ]
      );
      await query(
        `INSERT INTO agency_meta_audit_events
         (agency_id, actor_user_id, event_type, outcome, metadata)
         VALUES ($1, $2, 'agency_meta_oauth_authorized_pending_confirmation', 'success', $3::jsonb)`,
        [agencyState.agency_id, agencyState.user_id, JSON.stringify({ asset_count: normalized.length })]
      );
      const completionUrl = new URL(config.frontendUrl);
      completionUrl.hash = '/connections?' + new URLSearchParams({
        meta: 'agency_complete', ticket,
      }).toString();
      return res.redirect(303, completionUrl.toString());
    } catch (error) {
      console.error('[agency-meta-oauth] callback failed', {
        stage, code: error.code || null, status: error.status || null,
        upstream_status: error.upstreamStatus || null, meta_code: error.metaCode || null,
        meta_subcode: error.metaSubcode || null, transport_code: error.transportCode || null,
      });
      await query(
        `INSERT INTO agency_meta_audit_events
         (agency_id, actor_user_id, event_type, outcome, metadata)
         VALUES ($1, $2, 'agency_meta_oauth_callback', 'failure', $3::jsonb)`,
        [agencyState.agency_id, agencyState.user_id,
          JSON.stringify({ stage, code: error.code || 'AGENCY_META_OAUTH_FAILED' })]
      ).catch(() => {});
      return redirectFrontend(res, config, 'error', 'connection_failed');
    }
  }

  // Do not require a browser cookie here. Meta Login for Business can return
  // through an external Facebook app/browser context that does not share the
  // API host's cookie jar. The 256-bit random state is stored only as a
  // SHA-256 digest, bound to brand/user, and atomically consumed exactly once
  // below; that database check is the CSRF/replay protection.
  let stateRecord;
  try {
    const consumed = await query(
      `UPDATE oauth_states SET consumed_at = NOW()
       WHERE state_hash = $1 AND provider = 'meta'
         AND consumed_at IS NULL AND expires_at > NOW()
       RETURNING brand_id, user_id, browser_nonce_hash`,
      [hashOAuthState(state)]
    );
    stateRecord = consumed.rows[0];
  } catch {
    return redirectFrontend(res, config, 'error', 'temporarily_unavailable');
  }

  if (!stateRecord || !/^[a-f0-9]{64}$/i.test(stateRecord.browser_nonce_hash || '')) {
    return redirectFrontend(res, config, 'error', 'expired_or_used_state');
  }

  let callbackStage = 'authorization_code_validation';
  try {
    if (req.query.error || typeof req.query.code !== 'string' || req.query.code.length > 2048) {
      await recordAudit(stateRecord.brand_id, stateRecord.user_id, 'oauth_callback', 'failure', { reason: 'user_denied_or_missing_code' });
      return redirectFrontend(res, config, 'error', 'authorization_cancelled');
    }

    callbackStage = 'authorization_code_exchange';
    const codeToken = await exchangeAuthorizationCode(config, req.query.code);
    callbackStage = 'token_inspection';
    const initialTokenInfo = await inspectAccessToken(config, codeToken.access_token);
    // Login for Business may be configured to return a system-user token. Such
    // tokens are already business-scoped and are not exchanged as user tokens.
    const longToken = initialTokenInfo.tokenType === 'SYSTEM_USER'
      ? codeToken
      : await exchangeLongLivedToken(config, codeToken.access_token);
    const tokenInfo = initialTokenInfo.tokenType === 'SYSTEM_USER'
      ? initialTokenInfo
      : await inspectAccessToken(config, longToken.access_token);
    callbackStage = 'profile_verification';
    const profile = await getMetaProfile(config, longToken.access_token);
    if (profile.id !== tokenInfo.providerUserId) throw new Error('Meta identity verification failed');

    callbackStage = 'ad_account_discovery';
    const accounts = await getMetaAdAccounts(config, longToken.access_token);
    // Page/Instagram discovery is supplemental. A Page-specific permission or
    // asset-access error must not prevent a valid ads connection from completing.
    let pageAssets = [];
    try {
      callbackStage = 'page_instagram_discovery';
      pageAssets = await getMetaPageAssets(config, longToken.access_token);
    } catch (pageError) {
      console.warn('[meta-oauth] optional Page/Instagram discovery failed', {
        status: pageError.status || null,
        meta_code: pageError.metaCode || null,
        meta_subcode: pageError.metaSubcode || null,
      });
    }
    callbackStage = 'token_encryption';
    const encrypted = encryptAccessToken(longToken.access_token, config.encryptionKey);
    const expiresAt = tokenInfo.expiresAt ||
      (Number(longToken.expires_in) > 0 ? new Date(Date.now() + Number(longToken.expires_in) * 1000) : null);

    callbackStage = 'pending_connection_persistence';
    const completionTicket = crypto.randomBytes(32).toString('base64url');
    const normalized = [...accounts.map(normalizeMetaAccount), ...pageAssets];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `DELETE FROM oauth_pending_connections WHERE expires_at < NOW() OR consumed_at IS NOT NULL`
      );
      await client.query(
        `INSERT INTO oauth_pending_connections
          (ticket_hash, brand_id, user_id, browser_nonce_hash, provider, provider_user_id,
           provider_user_name, access_token_ciphertext, access_token_iv, access_token_tag,
           token_expires_at, granted_scopes, assets, expires_at)
         VALUES ($1, $2, $3, $4, 'meta', $5, $6, $7, $8, $9, $10, $11, $12::jsonb,
                 NOW() + INTERVAL '10 minutes')`,
        [
          hashOAuthState(completionTicket), stateRecord.brand_id, stateRecord.user_id,
          stateRecord.browser_nonce_hash, profile.id, profile.name,
          encrypted.ciphertext, encrypted.iv, encrypted.tag, expiresAt,
          tokenInfo.scopes, JSON.stringify(normalized),
        ]
      );
      await client.query(
        `INSERT INTO oauth_audit_events (brand_id, user_id, provider, event_type, outcome, metadata)
         VALUES ($1, $2, 'meta', 'oauth_authorized_pending_browser_confirmation', 'success', $3::jsonb)`,
        [stateRecord.brand_id, stateRecord.user_id, JSON.stringify({ asset_count: normalized.length })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    callbackStage = 'frontend_completion_redirect';
    return res.redirect(303, buildFrontendCompletionUrl(config, completionTicket));
  } catch (error) {
    console.error('[meta-oauth] callback failed', {
      stage: callbackStage,
      code: error.code || null,
      status: error.status || null,
      upstream_status: error.upstreamStatus || error.response?.status || null,
      meta_code: error.metaCode || error.response?.data?.error?.code || null,
      meta_subcode: error.metaSubcode || error.response?.data?.error?.error_subcode || null,
      meta_type: error.metaType || error.response?.data?.error?.type || null,
      meta_message: error.metaMessage || null,
      fbtrace_id: error.fbtraceId || error.response?.data?.error?.fbtrace_id || null,
      transport_code: error.transportCode || null,
      graph_api_version: config.version,
      app_id_suffix: config.appId.slice(-6),
      redirect_uri_path: new URL(config.redirectUri).pathname,
    });
    await recordAudit(stateRecord.brand_id, stateRecord.user_id, 'oauth_callback', 'failure', {
      code: error.code || 'META_OAUTH_FAILED',
      meta_code: error.metaCode || null,
    }).catch(() => {});
    const reason = error.code === 'META_REQUIRED_PERMISSIONS_MISSING' ? 'permissions_missing' : 'connection_failed';
    return redirectFrontend(res, config, 'error', reason);
  }
});

router.use(authenticateJWT, requireBrandId, verifyBrandOwnership);

// Agency workspace is a distinct control-plane identity. It is owned by one
// platform brand; client brands are attached later only through explicit,
// audited ad-account assignments.
router.get('/meta/agency/workspace', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT agency_id, name, status, created_at, updated_at
       FROM agency_workspaces WHERE owner_brand_id = $1 LIMIT 1`,
      [req.brand_id]
    );
    return res.json({ success: true, workspace: result.rows[0] || null });
  } catch (error) {
    if (error.code === '42P01') {
      return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency workspace schema is not installed yet', 503));
    }
    return next(createError('AGENCY_WORKSPACE_LOAD_FAILED', 'Agency workspace could not be loaded', 500));
  }
});

router.post('/meta/agency/workspace', requireAdmin, async (req, res, next) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 120 || /[<>\u0000-\u001f]/.test(name)) {
    return next(createError('VALIDATION_ERROR', 'Agency name must be 1–120 safe characters', 400));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT agency_id, name, status, created_at, updated_at FROM agency_workspaces WHERE owner_brand_id = $1 FOR UPDATE',
      [req.brand_id]
    );
    if (existing.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(200).json({ success: true, workspace: existing.rows[0], created: false });
    }
    const created = await client.query(
      `INSERT INTO agency_workspaces (owner_brand_id, name, created_by_user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (owner_brand_id) DO NOTHING
       RETURNING agency_id, name, status, created_at, updated_at`,
      [req.brand_id, name, req.user.user_id]
    );
    const workspace = created.rows[0] || (await client.query(
      'SELECT agency_id, name, status, created_at, updated_at FROM agency_workspaces WHERE owner_brand_id = $1',
      [req.brand_id]
    )).rows[0];
    await client.query(
      `INSERT INTO agency_meta_audit_events (agency_id, actor_user_id, event_type, outcome, metadata)
       VALUES ($1, $2, 'agency_workspace_created', $3, $4::jsonb)`,
      [workspace.agency_id, req.user.user_id, created.rowCount ? 'success' : 'failure',
        JSON.stringify({ owner_brand_id: req.brand_id })]
    );
    await client.query('COMMIT');
    return res.status(created.rowCount ? 201 : 200).json({
      success: true, workspace, created: Boolean(created.rowCount),
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '42P01') {
      return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency workspace schema is not installed yet', 503));
    }
    return next(createError('AGENCY_WORKSPACE_CREATE_FAILED', 'Agency workspace could not be created', 500));
  } finally {
    client.release();
  }
});

router.get('/meta/agency/status', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT c.id, c.provider_user_id, c.provider_user_name, c.status,
              c.granted_scopes, c.connected_at, c.token_expires_at, c.last_verified_at,
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                  'id', a.id, 'provider_asset_id', a.provider_asset_id, 'business_id', a.business_id,
                  'name', a.name, 'currency', a.currency, 'timezone_name', a.timezone_name,
                  'provider_status', a.provider_status, 'ownership_verified', (a.ownership_verified_at IS NOT NULL)
                ) ORDER BY a.name)
                FROM agency_meta_ad_accounts a
                WHERE a.agency_id = c.agency_id AND a.connection_id = c.id
              ), '[]'::jsonb) AS ad_accounts,
              (SELECT COUNT(*)::int FROM agency_meta_ad_accounts a
               WHERE a.agency_id = c.agency_id AND a.connection_id = c.id
                 AND a.ownership_verified_at IS NOT NULL) AS verified_ad_accounts
       FROM agency_meta_connections c
       INNER JOIN agency_workspaces w ON w.agency_id = c.agency_id
       WHERE w.owner_brand_id = $1 AND c.status IN ('connected', 'reauthorization_required')
       ORDER BY c.connected_at DESC`,
      [req.brand_id]
    );
    return res.json({ success: true, connections: result.rows });
  } catch (error) {
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_META_STATUS_FAILED', 'Agency Meta status could not be loaded', 500));
  }
});

router.delete('/meta/agency/connections/:connectionId', requireAdmin, async (req, res, next) => {
  const connectionId = req.params.connectionId;
  if (typeof connectionId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(connectionId)) {
    return next(createError('VALIDATION_ERROR', 'A valid agency connection ID is required', 400));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const connection = await client.query(
      `SELECT c.id, c.agency_id FROM agency_meta_connections c
       INNER JOIN agency_workspaces w ON w.agency_id = c.agency_id
       WHERE c.id = $1 AND w.owner_brand_id = $2
       FOR UPDATE OF c`,
      [connectionId, req.brand_id]
    );
    if (!connection.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_META_CONNECTION_NOT_FOUND', 'Agency Meta connection was not found', 404));
    }
    const agencyId = connection.rows[0].agency_id;
    await client.query(
      `INSERT INTO agency_meta_audit_events
       (agency_id, actor_user_id, event_type, outcome, metadata)
       VALUES ($1, $2, 'agency_meta_connection_disconnected', 'revoked', $3::jsonb)`,
      [agencyId, req.user.user_id, JSON.stringify({
        connection_id: connectionId, local_credentials_deleted: true,
        note: 'Remove ECM-AI from Meta Business Integrations to revoke the provider grant.',
      })]
    );
    await client.query('DELETE FROM agency_meta_connections WHERE id = $1 AND agency_id = $2', [connectionId, agencyId]);
    await client.query('COMMIT');
    return res.json({ success: true, disconnected: true, local_credentials_deleted: true,
      provider_consent_revocation_required: true });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_META_DISCONNECT_FAILED', 'Agency Meta connection could not be disconnected', 500));
  } finally {
    client.release();
  }
});

router.post('/meta/agency/complete', requireAdmin, async (req, res, next) => {
  const { ticket, browser_nonce: browserNonce } = req.body || {};
  if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(ticket) ||
      typeof browserNonce !== 'string' || !/^[a-f0-9]{64}$/i.test(browserNonce)) {
    return next(createError('VALIDATION_ERROR', 'A valid one-time completion ticket and browser nonce are required', 400));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pendingResult = await client.query(
      `SELECT * FROM agency_meta_oauth_pending
       WHERE ticket_hash = $1 AND owner_brand_id = $2 AND user_id = $3
         AND browser_nonce_hash = $4 AND consumed_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [hashOAuthState(ticket), req.brand_id, req.user.user_id, hashOAuthState(browserNonce)]
    );
    const pending = pendingResult.rows[0];
    if (!pending) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_META_COMPLETION_NOT_FOUND',
        'Agency Meta authorization is expired, already used or belongs to another browser session', 404));
    }
    const workspace = await client.query(
      `SELECT agency_id FROM agency_workspaces
       WHERE agency_id = $1 AND owner_brand_id = $2 AND status = 'active' FOR UPDATE`,
      [pending.agency_id, req.brand_id]
    );
    if (!workspace.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_WORKSPACE_NOT_FOUND', 'Agency workspace is no longer active', 404));
    }
    const saved = await client.query(
      `INSERT INTO agency_meta_connections
       (agency_id, provider, provider_user_id, provider_user_name,
        access_token_ciphertext, access_token_iv, access_token_tag,
        token_expires_at, granted_scopes, status, connected_by_user_id, last_verified_at, revoked_at)
       VALUES ($1, 'meta', $2, $3, $4, $5, $6, $7, $8, 'connected', $9, NOW(), NULL)
       ON CONFLICT (agency_id, provider, provider_user_id)
       DO UPDATE SET provider_user_name = EXCLUDED.provider_user_name,
         access_token_ciphertext = EXCLUDED.access_token_ciphertext,
         access_token_iv = EXCLUDED.access_token_iv,
         access_token_tag = EXCLUDED.access_token_tag,
         token_expires_at = EXCLUDED.token_expires_at,
         granted_scopes = EXCLUDED.granted_scopes, status = 'connected',
         connected_by_user_id = EXCLUDED.connected_by_user_id,
         last_verified_at = NOW(), revoked_at = NULL, updated_at = NOW()
       RETURNING id, agency_id, provider_user_id, provider_user_name, status, connected_at`,
      [
        pending.agency_id, pending.provider_user_id, pending.provider_user_name,
        pending.access_token_ciphertext, pending.access_token_iv, pending.access_token_tag,
        pending.token_expires_at, pending.granted_scopes, pending.user_id,
      ]
    );
    await client.query(
      'UPDATE agency_meta_oauth_pending SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL',
      [pending.id]
    );
    const assets = Array.isArray(pending.assets) ? pending.assets : [];
    const verifiedAccounts = assets.filter(asset =>
      asset && asset.assetType === 'ad_account' &&
      asset.metadata?.agency_ownership_verified === true &&
      typeof asset.providerAssetId === 'string' && /^act_\\d+$/.test(asset.providerAssetId) &&
      typeof asset.metadata?.business_id === 'string' && /^\\d+$/.test(asset.metadata.business_id)
    );
    for (const asset of verifiedAccounts) {
      await client.query(
        `INSERT INTO agency_meta_ad_accounts
         (agency_id, connection_id, provider_asset_id, business_id, name, currency,
          timezone_name, provider_status, ownership_verified_at, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), $9::jsonb)
         ON CONFLICT (agency_id, provider_asset_id)
         DO UPDATE SET connection_id = EXCLUDED.connection_id,
           business_id = EXCLUDED.business_id, name = EXCLUDED.name,
           currency = EXCLUDED.currency, timezone_name = EXCLUDED.timezone_name,
           provider_status = EXCLUDED.provider_status,
           ownership_verified_at = NOW(), metadata = EXCLUDED.metadata,
           updated_at = NOW()`,
        [pending.agency_id, saved.rows[0].id, asset.providerAssetId,
          asset.metadata.business_id, asset.name, asset.currency || null,
          asset.timezoneName || null, asset.providerStatus || null,
          JSON.stringify(asset.metadata)]
      );
    }
    await client.query(
      `INSERT INTO agency_meta_audit_events
       (agency_id, actor_user_id, event_type, outcome, metadata)
       VALUES ($1, $2, 'agency_meta_connection_completed', 'success', $3::jsonb)`,
      [pending.agency_id, pending.user_id, JSON.stringify({
        connection_id: saved.rows[0].id, discovered_asset_count: assets.length,
        ad_account_count: assets.filter(asset => asset.assetType === 'ad_account').length,
        ownership_verified_ad_account_count: verifiedAccounts.length,
      })]
    );
    await client.query('COMMIT');
    return res.status(200).json({
      success: true, connected: true, connection: saved.rows[0],
      discovered_asset_count: assets.length,
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_META_COMPLETION_FAILED', 'Agency Meta connection could not be saved', 500));
  } finally {
    client.release();
  }
});

router.get('/meta/agency/clients', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT brand_id, COALESCE(NULLIF(business_name, ''), name) AS name
       FROM brands WHERE brand_id <> $1
       ORDER BY COALESCE(NULLIF(business_name, ''), name) ASC
       LIMIT 500`,
      [req.brand_id]
    );
    return res.json({ success: true, clients: result.rows });
  } catch (error) {
    return next(createError('AGENCY_CLIENTS_LOAD_FAILED', 'Client workspaces could not be loaded', 500));
  }
});

router.get('/meta/agency/assignments', requireAdmin, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT aa.id AS assignment_id, aa.client_brand_id, b.name AS client_name,
              aa.status, aa.verified_at, aa.revoked_at, aa.created_at,
              a.id AS ad_account_id, a.provider_asset_id, a.name AS ad_account_name,
              a.business_id, a.currency, a.timezone_name
       FROM agency_workspaces w
       JOIN agency_ad_account_assignments aa ON aa.agency_id = w.agency_id
       JOIN agency_meta_ad_accounts a
         ON a.id = aa.agency_ad_account_id AND a.agency_id = w.agency_id
       JOIN brands b ON b.brand_id = aa.client_brand_id
       WHERE w.owner_brand_id = $1
       ORDER BY aa.created_at DESC
       LIMIT 500`,
      [req.brand_id]
    );
    return res.json({ success: true, assignments: result.rows });
  } catch (error) {
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_ASSIGNMENTS_LOAD_FAILED', 'Agency assignments could not be loaded', 500));
  }
});

router.get('/meta/agency/client-assignments', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT aa.id AS assignment_id, aa.status, aa.created_at,
              a.provider_asset_id, a.name AS ad_account_name, a.currency,
              w.name AS agency_name, w.owner_brand_id AS agency_brand_id
       FROM agency_ad_account_assignments aa
       JOIN agency_meta_ad_accounts a
         ON a.id = aa.agency_ad_account_id AND a.agency_id = aa.agency_id
       JOIN agency_workspaces w ON w.agency_id = aa.agency_id
       WHERE aa.client_brand_id = $1 AND aa.status IN ('pending', 'active')
       ORDER BY aa.created_at DESC LIMIT 100`,
      [req.brand_id]
    );
    return res.json({ success: true, assignments: result.rows });
  } catch (error) {
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_CLIENT_ASSIGNMENTS_FAILED', 'Agency access requests could not be loaded', 500));
  }
});

router.post('/meta/agency/client-assignments/:assignmentId/accept', requireAdmin, async (req, res, next) => {
  const assignmentId = req.params.assignmentId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assignmentId)) {
    return next(createError('VALIDATION_ERROR', 'A valid assignment ID is required', 400));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const accepted = await client.query(
      `UPDATE agency_ad_account_assignments
       SET status = 'active', verified_at = NOW(), revoked_at = NULL, updated_at = NOW()
       WHERE id = $1 AND client_brand_id = $2 AND status = 'pending'
         AND EXISTS (
           SELECT 1 FROM agency_meta_ad_accounts a
           JOIN agency_meta_connections c
             ON c.id = a.connection_id AND c.agency_id = a.agency_id
           JOIN agency_workspaces w ON w.agency_id = a.agency_id
           WHERE a.id = agency_ad_account_assignments.agency_ad_account_id
             AND a.agency_id = agency_ad_account_assignments.agency_id
             AND a.ownership_verified_at IS NOT NULL
             AND c.status = 'connected' AND w.status = 'active'
         )
       RETURNING id, agency_id, agency_ad_account_id, client_brand_id`,
      [assignmentId, req.brand_id]
    );
    if (!accepted.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_ASSIGNMENT_NOT_PENDING', 'No pending agency access request was found for this client', 404));
    }
    const row = accepted.rows[0];
    await client.query(
      `INSERT INTO agency_meta_audit_events
       (agency_id, actor_user_id, event_type, outcome, client_brand_id, ad_account_id)
       VALUES ($1, $2, 'agency_ad_account_assignment_accepted', 'success', $3, $4)`,
      [row.agency_id, req.user.user_id, req.brand_id, row.agency_ad_account_id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, accepted: true, assignment_id: row.id });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return next(createError('AGENCY_AD_ACCOUNT_ALREADY_ASSIGNED', 'This agency account is assigned to another client', 409));
    return next(createError('AGENCY_ASSIGNMENT_ACCEPT_FAILED', 'Agency access request could not be accepted', 500));
  } finally {
    client.release();
  }
});

router.post('/meta/agency/assignments', requireAdmin, async (req, res, next) => {
  const { ad_account_id: adAccountId, client_brand_id: clientBrandId } = req.body || {};
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (typeof adAccountId !== 'string' || !uuid.test(adAccountId) ||
      typeof clientBrandId !== 'string' || !uuid.test(clientBrandId)) {
    return next(createError('VALIDATION_ERROR', 'Valid ad_account_id and client_brand_id are required', 400));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const workspace = await client.query(
      `SELECT agency_id FROM agency_workspaces
       WHERE owner_brand_id = $1 AND status = 'active' FOR UPDATE`,
      [req.brand_id]
    );
    if (!workspace.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_WORKSPACE_REQUIRED', 'An active agency workspace is required', 409));
    }
    const agencyId = workspace.rows[0].agency_id;
    const account = await client.query(
      `SELECT a.id, a.provider_asset_id, a.business_id
       FROM agency_meta_ad_accounts a
       JOIN agency_meta_connections c
         ON c.id = a.connection_id AND c.agency_id = a.agency_id
       WHERE a.id = $1 AND a.agency_id = $2 AND c.status = 'connected'
         AND a.ownership_verified_at IS NOT NULL
       FOR UPDATE OF a`,
      [adAccountId, agencyId]
    );
    if (!account.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_AD_ACCOUNT_NOT_VERIFIED', 'This ad account is not verified and connected to this agency', 404));
    }
    const clientBrand = await client.query(
      'SELECT brand_id FROM brands WHERE brand_id = $1 AND brand_id <> $2',
      [clientBrandId, req.brand_id]
    );
    if (!clientBrand.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_CLIENT_NOT_FOUND', 'A separate existing client workspace is required', 404));
    }
    const saved = await client.query(
      `INSERT INTO agency_ad_account_assignments
       (agency_id, agency_ad_account_id, client_brand_id, status, assigned_by_user_id, verified_at, revoked_at)
       VALUES ($1, $2, $3, 'pending', $4, NULL, NULL)
       ON CONFLICT (agency_ad_account_id, client_brand_id)
       DO UPDATE SET status = 'pending', assigned_by_user_id = EXCLUDED.assigned_by_user_id,
         verified_at = NULL, revoked_at = NULL, updated_at = NOW()
       RETURNING id, agency_id, agency_ad_account_id, client_brand_id, status, verified_at`,
      [agencyId, adAccountId, clientBrandId, req.user.user_id]
    );
    await client.query(
      `INSERT INTO agency_meta_audit_events
       (agency_id, actor_user_id, event_type, outcome, client_brand_id, ad_account_id, metadata)
       VALUES ($1, $2, 'agency_ad_account_assignment_requested', 'success', $3, $4, $5::jsonb)`,
      [agencyId, req.user.user_id, clientBrandId, adAccountId,
        JSON.stringify({ provider_asset_id: account.rows[0].provider_asset_id, business_id: account.rows[0].business_id })]
    );
    await client.query('COMMIT');
    return res.status(202).json({ success: true, assignment: saved.rows[0], awaiting_client_approval: true });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return next(createError('AGENCY_AD_ACCOUNT_ALREADY_ASSIGNED', 'This ad account is already actively assigned to another client', 409));
    }
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_ASSIGNMENT_FAILED', 'Agency ad account could not be assigned', 500));
  } finally {
    client.release();
  }
});

router.delete('/meta/agency/assignments/:assignmentId', requireAdmin, async (req, res, next) => {
  const assignmentId = req.params.assignmentId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assignmentId)) {
    return next(createError('VALIDATION_ERROR', 'A valid assignment ID is required', 400));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE agency_ad_account_assignments aa
       SET status = 'revoked', revoked_at = NOW(), updated_at = NOW()
       FROM agency_workspaces w
       WHERE aa.id = $1 AND aa.agency_id = w.agency_id
         AND w.owner_brand_id = $2 AND aa.status <> 'revoked'
       RETURNING aa.id, aa.agency_id, aa.client_brand_id, aa.agency_ad_account_id`,
      [assignmentId, req.brand_id]
    );
    if (!updated.rows[0]) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_ASSIGNMENT_NOT_FOUND', 'Active assignment was not found for this agency', 404));
    }
    const row = updated.rows[0];
    await client.query(
      `INSERT INTO agency_meta_audit_events
       (agency_id, actor_user_id, event_type, outcome, client_brand_id, ad_account_id)
       VALUES ($1, $2, 'agency_ad_account_assignment_revoked', 'revoked', $3, $4)`,
      [row.agency_id, req.user.user_id, row.client_brand_id, row.agency_ad_account_id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, revoked: true, assignment_id: row.id });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '42P01') return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency schema is not installed yet', 503));
    return next(createError('AGENCY_ASSIGNMENT_REVOKE_FAILED', 'Agency assignment could not be revoked', 500));
  } finally {
    client.release();
  }
});

router.post('/meta/agency/start', metaOAuthStartLimiter, requireAdmin, async (req, res, next) => {
  let config;
  try { config = getMetaConfig(); } catch {
    return next(createError('META_OAUTH_NOT_CONFIGURED', 'Meta OAuth is not configured yet', 503));
  }
  if (!config.enabled) return next(createError('META_OAUTH_DISABLED', 'Meta OAuth is currently disabled', 503));
  const browserNonce = req.body?.browser_nonce;
  if (typeof browserNonce !== 'string' || !/^[a-f0-9]{64}$/i.test(browserNonce)) {
    return next(createError('VALIDATION_ERROR', 'A valid browser-bound OAuth nonce is required', 400));
  }

  try {
    const workspace = await query(
      `SELECT agency_id FROM agency_workspaces
       WHERE owner_brand_id = $1 AND status = 'active' LIMIT 1`,
      [req.brand_id]
    );
    if (!workspace.rows[0]) {
      return next(createError('AGENCY_WORKSPACE_REQUIRED', 'Create an agency workspace before connecting its Meta account', 409));
    }
    const { state, stateHash } = createOAuthState();
    const browserNonceHash = hashOAuthState(browserNonce);
    await query(
      `DELETE FROM agency_meta_oauth_states
       WHERE owner_brand_id = $1 AND (expires_at < NOW() - INTERVAL '1 day' OR consumed_at IS NOT NULL)`,
      [req.brand_id]
    );
    await query(
      `INSERT INTO agency_meta_oauth_states
       (state_hash, agency_id, owner_brand_id, user_id, browser_nonce_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '10 minutes')`,
      [stateHash, workspace.rows[0].agency_id, req.brand_id, req.user.user_id, browserNonceHash]
    );
    await query(
      `INSERT INTO agency_meta_audit_events
       (agency_id, actor_user_id, event_type, outcome, metadata)
       VALUES ($1, $2, 'agency_meta_oauth_started', 'success', $3::jsonb)`,
      [workspace.rows[0].agency_id, req.user.user_id, JSON.stringify({ owner_brand_id: req.brand_id })]
    );
    return res.json({ success: true, authorization_url: buildMetaAuthorizationUrl(config, state) });
  } catch (error) {
    if (error.code === '42P01') {
      return next(createError('AGENCY_SCHEMA_NOT_READY', 'Agency OAuth schema is not installed yet', 503));
    }
    return next(createError('AGENCY_META_OAUTH_START_FAILED', 'Agency Meta authorization could not be started', 500));
  }
});

router.post('/meta/start', metaOAuthStartLimiter, requireAdmin, async (req, res, next) => {
  let config;
  try { config = getMetaConfig(); } catch {
    return next(createError('META_OAUTH_NOT_CONFIGURED', 'Meta OAuth is not configured yet', 503));
  }
  if (!config.enabled) return next(createError('META_OAUTH_DISABLED', 'Meta OAuth is currently disabled', 503));

  const browserNonce = req.body?.browser_nonce;
  if (typeof browserNonce !== 'string' || !/^[a-f0-9]{64}$/i.test(browserNonce)) {
    return next(createError('VALIDATION_ERROR', 'A valid browser-bound OAuth nonce is required', 400));
  }

  try {
    const { state, stateHash } = createOAuthState();
    const browserNonceHash = hashOAuthState(browserNonce);
    await query('DELETE FROM oauth_states WHERE provider = $1 AND expires_at < NOW() - INTERVAL ' + "'1 day'", ['meta']);
    await query('DELETE FROM oauth_pending_connections WHERE expires_at < NOW() OR consumed_at IS NOT NULL');
    await query(
      `INSERT INTO oauth_states (state_hash, brand_id, user_id, browser_nonce_hash, provider, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', NOW() + INTERVAL '10 minutes')`,
      [stateHash, req.brand_id, req.user.user_id, browserNonceHash]
    );
    return res.json({ success: true, authorization_url: buildMetaAuthorizationUrl(config, state) });
  } catch {
    return next(createError('META_OAUTH_START_FAILED', 'Meta authorization could not be started', 500));
  }
});

router.post('/meta/complete', requireAdmin, async (req, res, next) => {
  const { ticket, browser_nonce: browserNonce } = req.body || {};
  if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{40,128}$/.test(ticket) ||
      typeof browserNonce !== 'string' || !/^[a-f0-9]{64}$/i.test(browserNonce)) {
    return next(createError('VALIDATION_ERROR', 'A valid one-time completion ticket and browser nonce are required', 400));
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pendingResult = await client.query(
      `SELECT * FROM oauth_pending_connections
       WHERE ticket_hash = $1 AND brand_id = $2 AND user_id = $3
         AND browser_nonce_hash = $4 AND provider = 'meta'
         AND consumed_at IS NULL AND expires_at > NOW()
       FOR UPDATE`,
      [hashOAuthState(ticket), req.brand_id, req.user.user_id, hashOAuthState(browserNonce)]
    );
    const pending = pendingResult.rows[0];
    if (!pending) {
      await client.query('ROLLBACK');
      return next(createError('META_COMPLETION_NOT_FOUND',
        'This Meta authorization cannot be completed in this browser session. Start a fresh connection.', 404));
    }

    const assets = Array.isArray(pending.assets) ? pending.assets : [];
    if (assets.length > 600 || assets.some(asset =>
      !asset || typeof asset.providerAssetId !== 'string' ||
      !['ad_account', 'page', 'instagram_account'].includes(asset.assetType) ||
      typeof asset.name !== 'string'
    )) {
      await client.query('ROLLBACK');
      return next(createError('META_PENDING_ASSETS_INVALID', 'Meta returned an invalid asset list. Reconnect and try again.', 422));
    }

    await client.query(
      'UPDATE oauth_pending_connections SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL',
      [pending.id]
    );
    const saved = await client.query(
      `INSERT INTO oauth_connections
        (brand_id, provider, provider_user_id, provider_user_name,
         access_token_ciphertext, access_token_iv, access_token_tag,
         token_expires_at, granted_scopes, status, connected_by_user_id, last_verified_at, revoked_at)
       VALUES ($1, 'meta', $2, $3, $4, $5, $6, $7, $8, 'connected', $9, NOW(), NULL)
       ON CONFLICT (brand_id, provider, provider_user_id)
       DO UPDATE SET provider_user_name = EXCLUDED.provider_user_name,
         access_token_ciphertext = EXCLUDED.access_token_ciphertext,
         access_token_iv = EXCLUDED.access_token_iv,
         access_token_tag = EXCLUDED.access_token_tag,
         token_expires_at = EXCLUDED.token_expires_at,
         granted_scopes = EXCLUDED.granted_scopes,
         status = 'connected',
         connected_by_user_id = EXCLUDED.connected_by_user_id,
         last_verified_at = NOW(), revoked_at = NULL, updated_at = NOW()
       RETURNING id`,
      [
        pending.brand_id, pending.provider_user_id, pending.provider_user_name,
        pending.access_token_ciphertext, pending.access_token_iv, pending.access_token_tag,
        pending.token_expires_at, pending.granted_scopes, pending.user_id,
      ]
    );
    const connection = saved.rows[0];
    for (const asset of assets) {
      await client.query(
        `INSERT INTO oauth_assets
          (connection_id, brand_id, provider_asset_id, asset_type, name, currency,
           timezone_name, provider_status, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         ON CONFLICT (connection_id, provider_asset_id)
         DO UPDATE SET name = EXCLUDED.name, asset_type = EXCLUDED.asset_type,
           currency = EXCLUDED.currency, timezone_name = EXCLUDED.timezone_name,
           provider_status = EXCLUDED.provider_status, metadata = EXCLUDED.metadata,
           updated_at = NOW()`,
        [
          connection.id, pending.brand_id, asset.providerAssetId, asset.assetType,
          asset.name, asset.currency || null, asset.timezoneName || null,
          Number.isInteger(asset.providerStatus) ? asset.providerStatus : null,
          JSON.stringify(asset.metadata || {}),
        ]
      );
    }
    const assetIds = assets.map(asset => asset.providerAssetId);
    await client.query(
      `UPDATE oauth_assets SET selected = FALSE, updated_at = NOW()
       WHERE connection_id = $1 AND brand_id = $2 AND asset_type = 'ad_account'`,
      [connection.id, pending.brand_id]
    );
    await client.query(
      `INSERT INTO oauth_audit_events (brand_id, user_id, provider, event_type, outcome, metadata)
       VALUES ($1, $2, 'meta', 'oauth_connected', 'success', $3::jsonb)`,
      [pending.brand_id, pending.user_id, JSON.stringify({ connection_id: connection.id, asset_count: assets.length })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, connected: true, asset_count: assetIds.length });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    return next(createError('META_CONNECTION_FINALIZE_FAILED', 'Meta connection could not be finalized. Please reconnect.', 500));
  } finally {
    client.release();
  }
});

router.get('/meta/status', async (req, res, next) => {
  try {
    const connectionsResult = await query(
      `SELECT id, provider, provider_user_name,
              CASE WHEN status = 'connected' AND token_expires_at IS NOT NULL AND token_expires_at <= NOW()
                   THEN 'reauthorization_required' ELSE status END AS status,
              granted_scopes, connected_at, token_expires_at
       FROM oauth_connections
       WHERE brand_id = $1 AND provider = 'meta'
       ORDER BY connected_at DESC`,
      [req.brand_id]
    );
    const connections = connectionsResult.rows.map(publicConnection);
    let assetsRows = [];
    if (connections.length) {
      const assetsResult = await query(
        `SELECT a.id, a.connection_id, a.provider_asset_id, a.asset_type, a.name, a.currency,
                a.timezone_name, a.provider_status, a.selected
         FROM oauth_assets a
         WHERE a.brand_id = $1
         ORDER BY a.asset_type, a.name ASC`,
        [req.brand_id]
      );
      assetsRows = assetsResult.rows;
      // The preferences migration may not yet be present in older/staging
      // schemas. Asset discovery must remain readable with safe customer
      // defaults while that additive migration is pending.
      let preferencesByAsset = new Map();
      try {
        const preferencesResult = await query(
          `SELECT provider_asset_id, management_mode, billing_owner
           FROM oauth_ad_account_preferences
           WHERE brand_id = $1`,
          [req.brand_id]
        );
        preferencesByAsset = new Map(preferencesResult.rows.map(row => [row.provider_asset_id, row]));
      } catch (preferenceError) {
        if (preferenceError.code !== '42P01') throw preferenceError;
      }
      for (const asset of assetsRows) {
        const preference = preferencesByAsset.get(asset.provider_asset_id);
        asset.management_mode = preference?.management_mode || 'customer_managed';
        asset.billing_owner = preference?.billing_owner || 'customer';
      }
      const byId = new Map(connections.map(connection => [connection.id, connection]));
      for (const asset of assetsRows) {
        byId.get(asset.connection_id)?.assets.push({
          id: asset.id,
          provider_asset_id: asset.provider_asset_id,
          asset_type: asset.asset_type,
          name: asset.name,
          currency: asset.currency,
          timezone_name: asset.timezone_name,
          provider_status: asset.provider_status,
          selected: asset.selected,
          management_mode: asset.management_mode,
          billing_owner: asset.billing_owner,
        });
      }
    }
    const metaConfig = metaConfigOrNull();
    // Agency billing is intentionally unavailable until a separately
    // authenticated agency connection and client assignment workflow exists.
    // A client OAuth token seeing an agency-owned asset is not sufficient
    // proof of agency-level authorization or billing control.
    const agencyBillingAvailable = false;
    return res.json({
      success: true,
      enabled: Boolean(metaConfig),
      // A configured Business ID alone is not proof that the agency owns an
      // accessible ad account. Only expose agency billing when Meta asset
      // discovery returned at least one account owned by that Business.
      agency_billing_available: agencyBillingAvailable,
      agency_owned_account_count: 0,
      connections,
    });
  } catch (error) {
    console.error('[meta-oauth] status query failed', {
      code: error.code || null,
      constraint: error.constraint || null,
      table: error.table || null,
      column: error.column || null,
      message: error.message || 'unknown database error',
    });
    return next(createError('INTEGRATION_STATUS_FAILED', 'Integration status could not be loaded', 500));
  }
});

router.get('/meta/assets', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT id, connection_id, provider_asset_id, asset_type, name, currency,
              timezone_name, provider_status, selected
       FROM oauth_assets WHERE brand_id = $1 ORDER BY name ASC`,
      [req.brand_id]
    );
    return res.json({ success: true, assets: result.rows });
  } catch {
    return next(createError('META_ASSETS_FAILED', 'Meta assets could not be loaded', 500));
  }
});

router.put('/meta/assets', requireAdmin, async (req, res, next) => {
  const { connection_id, asset_ids, account_preferences = [] } = req.body || {};
  if (typeof connection_id !== 'string' ||
      !Array.isArray(asset_ids) || asset_ids.length > MAX_SELECTED_ASSETS ||
      asset_ids.some(id => typeof id !== 'string' || !/^act_\d+$/.test(id)) ||
      new Set(asset_ids).size !== asset_ids.length ||
      !Array.isArray(account_preferences) || account_preferences.length > MAX_SELECTED_ASSETS ||
      account_preferences.some(item =>
        !item || typeof item.provider_asset_id !== 'string' ||
        !/^act_\d+$/.test(item.provider_asset_id) ||
        !['customer_managed', 'agency_managed'].includes(item.management_mode) ||
        !['customer', 'agency'].includes(item.billing_owner) ||
        !asset_ids.includes(item.provider_asset_id)
      ) ||
      new Set(account_preferences.map(item => item.provider_asset_id)).size !== account_preferences.length) {
    return next(createError('VALIDATION_ERROR', 'A connection, selected ad accounts and valid account preferences are required', 400));
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const owned = await client.query(
      `SELECT id FROM oauth_assets
       WHERE brand_id = $1 AND connection_id = $2 AND asset_type = 'ad_account'`,
      [req.brand_id, connection_id]
    );
    if (!owned.rows.length) {
      await client.query('ROLLBACK');
      return next(createError('META_CONNECTION_NOT_FOUND', 'Meta connection was not found', 404));
    }
    const found = await client.query(
      `SELECT provider_asset_id, metadata FROM oauth_assets
       WHERE brand_id = $1 AND connection_id = $2
         AND asset_type = 'ad_account' AND provider_asset_id = ANY($3::text[])`,
      [req.brand_id, connection_id, asset_ids]
    );
    if (found.rows.length !== asset_ids.length) {
      await client.query('ROLLBACK');
      return next(createError('META_ASSET_NOT_OWNED', 'One or more ad accounts do not belong to this connection', 403));
    }

    // Assets saved through a customer's OAuth connection are customer-owned.
    // Agency-managed inventory must use the separate agency connection and
    // explicit client approval flow; never relabel a customer token as agency-owned.
    if (account_preferences.some(preference =>
      preference.management_mode !== 'customer_managed' || preference.billing_owner !== 'customer'
    )) {
      await client.query('ROLLBACK');
      return next(createError('AGENCY_ACCOUNT_REQUIRES_AGENCY_CONNECTION',
        'Agency-managed ad accounts must be connected in the agency workspace and approved by the client. Customer-connected accounts remain customer-managed and customer-billed.',
        403));
    }

    await client.query(
      `UPDATE oauth_assets SET selected = provider_asset_id = ANY($3::text[]), updated_at = NOW()
       WHERE brand_id = $1 AND connection_id = $2 AND asset_type = 'ad_account'`,
      [req.brand_id, connection_id, asset_ids]
    );
    await client.query(
      `DELETE FROM oauth_ad_account_preferences
       WHERE brand_id = $1 AND connection_id = $2
         AND NOT (provider_asset_id = ANY($3::text[]))`,
      [req.brand_id, connection_id, asset_ids]
    );
    for (const preference of account_preferences) {
      const agencyBusinessId = null;
      await client.query(
        `INSERT INTO oauth_ad_account_preferences
          (brand_id, connection_id, provider_asset_id, management_mode, billing_owner,
           agency_business_id, created_by_user_id, updated_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         ON CONFLICT (brand_id, connection_id, provider_asset_id)
         DO UPDATE SET management_mode = EXCLUDED.management_mode,
           billing_owner = EXCLUDED.billing_owner,
           agency_business_id = EXCLUDED.agency_business_id,
           updated_by_user_id = EXCLUDED.updated_by_user_id,
           updated_at = NOW()`,
        [req.brand_id, connection_id, preference.provider_asset_id,
          preference.management_mode, preference.billing_owner, agencyBusinessId, req.user.user_id]
      );
    }
    await client.query(
      `INSERT INTO oauth_audit_events
        (brand_id, user_id, provider, event_type, outcome, metadata)
       VALUES ($1, $2, 'meta', 'meta_ad_account_preferences_updated', 'success', $3::jsonb)`,
      [req.brand_id, req.user.user_id, JSON.stringify({
        connection_id,
        selected_account_count: asset_ids.length,
        preferences: account_preferences.map(preference => ({
          provider_asset_id: preference.provider_asset_id,
          management_mode: preference.management_mode,
          billing_owner: preference.billing_owner,
        })),
      })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, selected_count: asset_ids.length, preferences_saved: account_preferences.length });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return next(createError('META_ACCOUNT_ALREADY_ASSIGNED',
        'This ad account is already assigned to another customer workspace. Each customer must use a separate ad account.', 409));
    }
    return next(createError('META_ASSET_SELECTION_FAILED', 'Ad-account selection could not be saved', 500));
  } finally {
    client.release();
  }
});

router.get('/meta/campaigns', async (req, res, next) => {
  const accountId = typeof req.query.account_id === 'string' ? req.query.account_id : '';
  if (!/^act_\d+$/.test(accountId)) return next(createError('VALIDATION_ERROR', 'A valid selected account_id is required', 400));
  let connectionId;
  let agencyManaged = false;
  try {
    // Prefer a customer-owned connection. Fall back to an agency-managed
    // account only when an active, verified assignment exists for this client.
    const row = await getConnectionAndToken(req.brand_id, accountId)
      || await getAgencyConnectionForClient(req.brand_id, accountId);
    connectionId = row?.connection_id;
    agencyManaged = row?.agency_managed === true;
    if (!row) return next(createError('META_ACCOUNT_NOT_SELECTED', 'Select this ad account before reading campaigns', 404));
    if (row.connection_status !== 'connected' || (row.token_expires_at && new Date(row.token_expires_at).getTime() <= Date.now())) {
      return next(createError('META_REAUTH_REQUIRED', 'Reconnect Meta before reading campaigns', 401));
    }
    const config = getMetaConfig();
    const token = decryptAccessToken({
      ciphertext: row.access_token_ciphertext,
      iv: row.access_token_iv,
      tag: row.access_token_tag,
    }, config.encryptionKey);
    const client = createMetaClient(config, token);
    const data = await client.get('/' + accountId + '/campaigns', {
      fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,start_time,stop_time',
      limit: 100,
    });
    return res.json({ success: true, account_id: accountId, campaigns: Array.isArray(data.data) ? data.data : [] });
  } catch (error) {
    if (isMetaReauthorizationError(error)) {
      if (agencyManaged) await markAgencyConnectionReauthorizationRequired(connectionId).catch(() => {});
      else await markConnectionReauthorizationRequired(req.brand_id, connectionId).catch(() => {});
    }
    const status = error.metaCode === 190 ? 401 : (error.status || 502);
    return next(createError('META_CAMPAIGNS_FAILED', 'Meta campaigns could not be loaded; reconnect the account if authorization expired', status));
  }
});

router.get('/meta/insights', async (req, res, next) => {
  const accountId = typeof req.query.account_id === 'string' ? req.query.account_id : '';
  const datePreset = typeof req.query.date_preset === 'string' ? req.query.date_preset : 'last_7d';
  if (!/^act_\d+$/.test(accountId) || !META_ALLOWED_DATE_PRESETS.has(datePreset)) {
    return next(createError('VALIDATION_ERROR', 'A valid selected account_id and supported date_preset are required', 400));
  }
  let connectionId;
  let agencyManaged = false;
  try {
    // Prefer a customer-owned connection. Fall back to an agency-managed
    // account only when an active, verified assignment exists for this client.
    const row = await getConnectionAndToken(req.brand_id, accountId)
      || await getAgencyConnectionForClient(req.brand_id, accountId);
    connectionId = row?.connection_id;
    agencyManaged = row?.agency_managed === true;
    if (!row) return next(createError('META_ACCOUNT_NOT_SELECTED', 'Select this ad account before reading insights', 404));
    if (row.connection_status !== 'connected' || (row.token_expires_at && new Date(row.token_expires_at).getTime() <= Date.now())) {
      return next(createError('META_REAUTH_REQUIRED', 'Reconnect Meta before reading insights', 401));
    }
    const config = getMetaConfig();
    const token = decryptAccessToken({
      ciphertext: row.access_token_ciphertext,
      iv: row.access_token_iv,
      tag: row.access_token_tag,
    }, config.encryptionKey);
    const client = createMetaClient(config, token);
    const data = await client.get('/' + accountId + '/insights', {
      fields: 'campaign_id,campaign_name,impressions,reach,clicks,spend,cpc,cpm,ctr,actions,action_values,frequency,date_start,date_stop',
      date_preset: datePreset,
      level: 'campaign',
      limit: 100,
    });
    return res.json({ success: true, account_id: accountId, date_preset: datePreset, insights: Array.isArray(data.data) ? data.data : [] });
  } catch (error) {
    if (isMetaReauthorizationError(error)) {
      if (agencyManaged) await markAgencyConnectionReauthorizationRequired(connectionId).catch(() => {});
      else await markConnectionReauthorizationRequired(req.brand_id, connectionId).catch(() => {});
    }
    const status = error.metaCode === 190 ? 401 : (error.status || 502);
    return next(createError('META_INSIGHTS_FAILED', 'Meta insights could not be loaded; reconnect the account if authorization expired', status));
  }
});

// Disconnect removes the tenant's stored token and selected assets. The customer
// can separately remove ECM-AI from Meta Business Integrations to revoke consent.
router.delete('/meta/connections/:connectionId', requireAdmin, async (req, res, next) => {
  const connectionId = req.params.connectionId;
  if (typeof connectionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(connectionId)) {
    return next(createError('VALIDATION_ERROR', 'A valid connection ID is required', 400));
  }
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const deleted = await client.query(
        `DELETE FROM oauth_connections
         WHERE id = $1 AND brand_id = $2 AND provider = 'meta'
         RETURNING id`,
        [connectionId, req.brand_id]
      );
      if (!deleted.rows.length) {
        await client.query('ROLLBACK');
        return next(createError('META_CONNECTION_NOT_FOUND', 'Meta connection was not found', 404));
      }
      await client.query(
        `INSERT INTO oauth_audit_events (brand_id, user_id, provider, event_type, outcome, metadata)
         VALUES ($1, $2, 'meta', 'oauth_disconnected', 'revoked', $3::jsonb)`,
        [req.brand_id, req.user.user_id, JSON.stringify({ connection_id: connectionId, local_token_deleted: true })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    return res.json({ success: true, disconnected: true, revoke_in_meta_settings: true });
  } catch {
    return next(createError('META_DISCONNECT_FAILED', 'Meta connection could not be disconnected', 500));
  }
});

module.exports = router;
