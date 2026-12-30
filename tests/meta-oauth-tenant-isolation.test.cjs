'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { pool } = require('../src/config/db');
const integrations = require('../src/routes/integrations');

test('Meta connection status, assets and disconnect are isolated by verified brand JWT', async () => {
  const client = await pool.connect();
  const brands = [];
  let server;
  try {
    const brandA = (await client.query(
      "INSERT INTO brands (name, business_name) VALUES ('OAuth Tenant A', 'OAuth Tenant A') RETURNING brand_id"
    )).rows[0].brand_id;
    brands.push(brandA);
    const brandB = (await client.query(
      "INSERT INTO brands (name, business_name) VALUES ('OAuth Tenant B', 'OAuth Tenant B') RETURNING brand_id"
    )).rows[0].brand_id;
    brands.push(brandB);

    const userA = (await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', 'admin') RETURNING user_id",
      [brandA, `oauth-a-${brandA}@example.test`]
    )).rows[0].user_id;
    const userB = (await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', 'admin') RETURNING user_id",
      [brandB, `oauth-b-${brandB}@example.test`]
    )).rows[0].user_id;

    const userMember = (await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', 'user') RETURNING user_id",
      [brandA, `oauth-member-${brandA}@example.test`]
    )).rows[0].user_id;

    const tokenA = jwt.sign({ user_id: userA, brand_id: brandA, role: 'admin' }, process.env.JWT_SECRET);
    const tokenB = jwt.sign({ user_id: userB, brand_id: brandB, role: 'admin' }, process.env.JWT_SECRET);
    const memberToken = jwt.sign({ user_id: userMember, brand_id: brandA, role: 'user' }, process.env.JWT_SECRET);
    const encrypted = {
      ciphertext: Buffer.from('ciphertext-test-only'),
      iv: Buffer.alloc(12, 1),
      tag: Buffer.alloc(16, 2),
    };
    const connectionA = (await client.query(
      `INSERT INTO oauth_connections
        (brand_id, provider, provider_user_id, provider_user_name,
         access_token_ciphertext, access_token_iv, access_token_tag, granted_scopes, connected_by_user_id)
       VALUES ($1, 'meta', 'meta-user-a', 'Tenant A Meta',
         $2, $3, $4, ARRAY['ads_read','business_management'], $5)
       RETURNING id`,
      [brandA, encrypted.ciphertext, encrypted.iv, encrypted.tag, userA]
    )).rows[0].id;
    const connectionB = (await client.query(
      `INSERT INTO oauth_connections
        (brand_id, provider, provider_user_id, provider_user_name,
         access_token_ciphertext, access_token_iv, access_token_tag, granted_scopes, connected_by_user_id)
       VALUES ($1, 'meta', 'meta-user-b', 'Tenant B Meta',
         $2, $3, $4, ARRAY['ads_read','business_management'], $5)
       RETURNING id`,
      [brandB, encrypted.ciphertext, encrypted.iv, encrypted.tag, userB]
    )).rows[0].id;
    await client.query(
      `INSERT INTO oauth_assets (connection_id, brand_id, provider_asset_id, asset_type, name, selected)
       VALUES ($1, $2, 'act_10001', 'ad_account', 'Tenant A Ads', TRUE),
              ($3, $4, 'act_20002', 'ad_account', 'Tenant B Ads', TRUE),
              ($3, $4, 'act_10001', 'ad_account', 'Tenant A Ads shared by mistake', FALSE)`,
      [connectionA, brandA, connectionB, brandB]
    );

    const app = express();
    app.use(express.json());
    app.use('/api/integrations', integrations);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/integrations`;

    const responseA = await fetch(base + '/meta/status', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    assert.equal(responseA.status, 200);
    const bodyA = await responseA.json();
    assert.equal(bodyA.connections.length, 1);
    assert.equal(bodyA.connections[0].provider_user_name, 'Tenant A Meta');
    assert.equal(bodyA.connections[0].assets.length, 1);
    assert.equal(bodyA.connections[0].assets[0].provider_asset_id, 'act_10001');
    assert.equal(bodyA.agency_billing_available, false);
    assert.equal(bodyA.agency_owned_account_count, 0);
    assert.equal(JSON.stringify(bodyA).includes('ciphertext-test-only'), false);
    assert.equal(JSON.stringify(bodyA).includes('access_token'), false);

    const assetsA = await fetch(base + '/meta/assets', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    const assetsBodyA = await assetsA.json();
    assert.deepEqual(assetsBodyA.assets.map(asset => asset.provider_asset_id), ['act_10001']);

    const mixedOwnershipPreference = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'x-brand-id': brandA,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        connection_id: connectionA,
        asset_ids: ['act_10001'],
        account_preferences: [{
          provider_asset_id: 'act_10001',
          management_mode: 'agency_managed',
          billing_owner: 'customer',
        }],
      }),
    });
    assert.equal(mixedOwnershipPreference.status, 403);
    // Route rejection is asserted by HTTP status; this isolated router harness
    // intentionally does not mount the application's global JSON error handler.

    const preferenceSave = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'x-brand-id': brandA,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        connection_id: connectionA,
        asset_ids: ['act_10001'],
        account_preferences: [{
          provider_asset_id: 'act_10001',
          management_mode: 'customer_managed',
          billing_owner: 'customer',
        }],
      }),
    });
    assert.equal(preferenceSave.status, 200);
    assert.equal((await preferenceSave.json()).preferences_saved, 1);
    const preferenceRow = await client.query(
      'SELECT management_mode, billing_owner FROM oauth_ad_account_preferences WHERE brand_id = $1 AND provider_asset_id = $2',
      [brandA, 'act_10001']
    );
    assert.deepEqual(preferenceRow.rows[0], {
      management_mode: 'customer_managed',
      billing_owner: 'customer',
    });
    const preferenceAudit = await client.query(
      `SELECT event_type, outcome, metadata FROM oauth_audit_events
       WHERE brand_id = $1 AND event_type = 'meta_ad_account_preferences_updated'
       ORDER BY created_at DESC LIMIT 1`,
      [brandA]
    );
    assert.equal(preferenceAudit.rowCount, 1);
    assert.equal(preferenceAudit.rows[0].outcome, 'success');
    assert.equal(preferenceAudit.rows[0].metadata.connection_id, connectionA);
    assert.deepEqual(preferenceAudit.rows[0].metadata.preferences, [{
      provider_asset_id: 'act_10001', management_mode: 'customer_managed', billing_owner: 'customer',
    }]);

    const unverifiedAgencyBilling = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'x-brand-id': brandA,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        connection_id: connectionA,
        asset_ids: ['act_10001'],
        account_preferences: [{
          provider_asset_id: 'act_10001',
          management_mode: 'agency_managed',
          billing_owner: 'agency',
        }],
      }),
    });
    assert.equal(unverifiedAgencyBilling.status, 403);

    const sharedAdAccountRejected = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenB}`,
        'x-brand-id': brandB,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        connection_id: connectionB,
        asset_ids: ['act_10001'],
        account_preferences: [{
          provider_asset_id: 'act_10001',
          management_mode: 'customer_managed',
          billing_owner: 'customer',
        }],
      }),
    });
    assert.equal(sharedAdAccountRejected.status, 409);

    const releaseTenantAAccount = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'x-brand-id': brandA,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ connection_id: connectionA, asset_ids: [], account_preferences: [] }),
    });
    assert.equal(releaseTenantAAccount.status, 200);

    const assignReleasedAccountToTenantB = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenB}`,
        'x-brand-id': brandB,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        connection_id: connectionB,
        asset_ids: ['act_10001'],
        account_preferences: [{
          provider_asset_id: 'act_10001',
          management_mode: 'customer_managed',
          billing_owner: 'customer',
        }],
      }),
    });
    assert.equal(assignReleasedAccountToTenantB.status, 200);

    const mismatch = await fetch(base + '/meta/status', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandB },
    });
    assert.equal(mismatch.status, 403);

    // Campaign/insights reads must not cross tenant boundaries and must fail
    // closed for locally expired tokens before attempting a Meta API request.
    const crossTenantCampaigns = await fetch(base + '/meta/campaigns?account_id=act_20002', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    assert.equal(crossTenantCampaigns.status, 404);

    const expiredConnection = (await client.query(
      `INSERT INTO oauth_connections
        (brand_id, provider, provider_user_id, provider_user_name,
         access_token_ciphertext, access_token_iv, access_token_tag,
         granted_scopes, connected_by_user_id, status, token_expires_at)
       VALUES ($1, 'meta', 'expired-meta-user', 'Expired Meta User',
         $2, $3, $4, ARRAY['ads_read','business_management'], $5, 'connected',
         NOW() - INTERVAL '1 minute') RETURNING id`,
      [brandA, encrypted.ciphertext, encrypted.iv, encrypted.tag, userA]
    )).rows[0].id;
    await client.query(
      `INSERT INTO oauth_assets
        (connection_id, brand_id, provider_asset_id, asset_type, name, selected)
       VALUES ($1, $2, 'act_30003', 'ad_account', 'Expired Token Account', TRUE)`,
      [expiredConnection, brandA]
    );

    const expiredCampaigns = await fetch(base + '/meta/campaigns?account_id=act_30003', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    assert.equal(expiredCampaigns.status, 401);

    const expiredInsights = await fetch(base + '/meta/insights?account_id=act_30003&date_preset=last_7d', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    assert.equal(expiredInsights.status, 401);

    const crossTenantSelection = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokenA}`,
        'x-brand-id': brandA,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ connection_id: connectionB, asset_ids: ['act_20002'] }),
    });
    assert.equal(crossTenantSelection.status, 404);

    const memberSelection = await fetch(base + '/meta/assets', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${memberToken}`,
        'x-brand-id': brandA,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ connection_id: connectionA, asset_ids: [] }),
    });
    assert.equal(memberSelection.status, 403);

    const memberDisconnect = await fetch(base + `/meta/connections/${connectionA}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${memberToken}`, 'x-brand-id': brandA },
    });
    assert.equal(memberDisconnect.status, 403);

    const crossTenantDelete = await fetch(base + `/meta/connections/${connectionB}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    assert.equal(crossTenantDelete.status, 404);

    // Owner disconnect must remove only this tenant's local credentials/assets.
    const ownerDisconnect = await fetch(base + `/meta/connections/${connectionA}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    assert.equal(ownerDisconnect.status, 200);
    const ownerDisconnectBody = await ownerDisconnect.json();
    assert.equal(ownerDisconnectBody.disconnected, true);
    assert.equal(ownerDisconnectBody.revoke_in_meta_settings, true);
    const removedLocalConnection = await client.query(
      'SELECT count(*)::int AS count FROM oauth_connections WHERE id = $1 AND brand_id = $2',
      [connectionA, brandA]
    );
    assert.equal(removedLocalConnection.rows[0].count, 0);
    const otherTenantConnection = await client.query(
      'SELECT count(*)::int AS count FROM oauth_connections WHERE id = $1 AND brand_id = $2',
      [connectionB, brandB]
    );
    assert.equal(otherTenantConnection.rows[0].count, 1);

    const browserNonce = crypto.randomBytes(32).toString('hex');
    const completionTicket = crypto.randomBytes(32).toString('base64url');
    const ticketHash = crypto.createHash('sha256').update(completionTicket).digest('hex');
    const browserNonceHash = crypto.createHash('sha256').update(browserNonce).digest('hex');
    await client.query(
      `INSERT INTO oauth_pending_connections
        (ticket_hash, brand_id, user_id, browser_nonce_hash, provider, provider_user_id,
         provider_user_name, access_token_ciphertext, access_token_iv, access_token_tag,
         granted_scopes, assets, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', 'meta-pending-user', 'Pending Meta User',
         $5, $6, $7, ARRAY['ads_read','business_management'],
         $8::jsonb, NOW() + INTERVAL '10 minutes')`,
      [ticketHash, brandA, userA, browserNonceHash, encrypted.ciphertext, encrypted.iv,
        encrypted.tag, JSON.stringify([{
          providerAssetId: 'act_30003', assetType: 'ad_account', name: 'Pending Customer Ads',
          currency: 'INR', timezoneName: 'Asia/Kolkata', providerStatus: 1, metadata: { business_id: 'biz_300' },
        }])]
    );

    const wrongTenantCompletion = await fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: completionTicket, browser_nonce: browserNonce }),
    });
    assert.equal(wrongTenantCompletion.status, 404);

    const wrongBrowserCompletion = await fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: completionTicket, browser_nonce: crypto.randomBytes(32).toString('hex') }),
    });
    assert.equal(wrongBrowserCompletion.status, 404);

    const finalized = await fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: completionTicket, browser_nonce: browserNonce }),
    });
    assert.equal(finalized.status, 200);
    assert.equal((await finalized.json()).connected, true);

    const replayedCompletion = await fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: completionTicket, browser_nonce: browserNonce }),
    });
    assert.equal(replayedCompletion.status, 404);

    // Expired completion tickets must fail closed and never persist a connection.
    const expiredTicket = crypto.randomBytes(32).toString('base64url');
    const expiredNonce = crypto.randomBytes(32).toString('hex');
    await client.query(
      `INSERT INTO oauth_pending_connections
        (ticket_hash, brand_id, user_id, browser_nonce_hash, provider, provider_user_id,
         provider_user_name, access_token_ciphertext, access_token_iv, access_token_tag,
         granted_scopes, assets, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', 'meta-expired-user', 'Expired Meta User',
         $5, $6, $7, ARRAY['ads_read','business_management'], '[]'::jsonb,
         NOW() - INTERVAL '1 minute')`,
      [
        crypto.createHash('sha256').update(expiredTicket).digest('hex'),
        brandA,
        userA,
        crypto.createHash('sha256').update(expiredNonce).digest('hex'),
        encrypted.ciphertext,
        encrypted.iv,
        encrypted.tag,
      ]
    );
    const expiredCompletion = await fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: expiredTicket, browser_nonce: expiredNonce }),
    });
    assert.equal(expiredCompletion.status, 404);
    const expiredConnectionCheck = await client.query(
      'SELECT id FROM oauth_connections WHERE brand_id = $1 AND provider_user_id = $2',
      [brandA, 'meta-expired-user']
    );
    assert.equal(expiredConnectionCheck.rowCount, 0);

    const pendingConnection = await client.query(
      'SELECT id FROM oauth_connections WHERE brand_id = $1 AND provider_user_id = $2',
      [brandA, 'meta-pending-user']
    );
    assert.equal(pendingConnection.rowCount, 1);
    const tenantBStillExists = await client.query(
      'SELECT id FROM oauth_connections WHERE id = $1 AND brand_id = $2',
      [connectionB, brandB]
    );
    assert.equal(tenantBStillExists.rowCount, 1);


    // Concurrent completion requests for one ticket must serialize at the row
    // lock: exactly one request may consume the ticket and persist a connection.
    const raceTicket = crypto.randomBytes(32).toString('base64url');
    const raceNonce = crypto.randomBytes(32).toString('hex');
    await client.query(
      `INSERT INTO oauth_pending_connections
        (ticket_hash, brand_id, user_id, browser_nonce_hash, provider, provider_user_id,
         provider_user_name, access_token_ciphertext, access_token_iv, access_token_tag,
         granted_scopes, assets, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', 'meta-race-user', 'Race Meta User',
         $5, $6, $7, ARRAY['ads_read'], '[]'::jsonb, NOW() + INTERVAL '10 minutes')`,
      [
        crypto.createHash('sha256').update(raceTicket).digest('hex'), brandA, userA,
        crypto.createHash('sha256').update(raceNonce).digest('hex'),
        encrypted.ciphertext, encrypted.iv, encrypted.tag,
      ]
    );
    const completeRace = () => fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: raceTicket, browser_nonce: raceNonce }),
    });
    const raceResults = await Promise.all([completeRace(), completeRace()]);
    assert.deepEqual(raceResults.map(result => result.status).sort(), [200, 404]);
    const raceConnection = await client.query(
      'SELECT count(*)::int AS count FROM oauth_connections WHERE brand_id = $1 AND provider_user_id = $2',
      [brandA, 'meta-race-user']
    );
    assert.equal(raceConnection.rows[0].count, 1);

    // The public callback intentionally refuses to run when Meta OAuth is
    // disabled. Provide isolated test-only configuration for these callback
    // state tests, then restore the process environment before leaving.
    const oauthEnvKeys = [
      'META_OAUTH_ENABLED', 'META_APP_ID', 'META_APP_SECRET',
      'META_LOGIN_CONFIG_ID', 'META_OAUTH_REDIRECT_URI',
      'OAUTH_FRONTEND_URL', 'FRONTEND_URL',
      'OAUTH_TOKEN_ENCRYPTION_KEY',
    ];
    const previousOAuthEnv = Object.fromEntries(oauthEnvKeys.map(key => [key, process.env[key]]));
    Object.assign(process.env, {
      META_OAUTH_ENABLED: 'true',
      META_APP_ID: '123456789',
      META_APP_SECRET: 'test-meta-secret',
      META_LOGIN_CONFIG_ID: 'test-login-config',
      META_OAUTH_REDIRECT_URI: 'https://api.example.test/api/integrations/meta/callback',
      OAUTH_FRONTEND_URL: 'https://frontend.example.test',
      FRONTEND_URL: 'https://frontend.example.test',
      OAUTH_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('hex'),
    });
    // OAuth callback state is one-time and expires even when Meta returns an
    // authorization error (no external Graph request is made in this test).
    const callbackState = crypto.randomBytes(32).toString('base64url');
    const callbackNonce = crypto.randomBytes(32).toString('hex');
    const callbackStateHash = crypto.createHash('sha256').update(callbackState).digest('hex');
    await client.query(
      `INSERT INTO oauth_states
        (state_hash, brand_id, user_id, browser_nonce_hash, provider, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', NOW() + INTERVAL '10 minutes')`,
      [callbackStateHash, brandA, userA,
        crypto.createHash('sha256').update(callbackNonce).digest('hex')]
    );
    const callbackUrl = base + '/meta/callback?state=' + encodeURIComponent(callbackState) + '&error=access_denied';
    const callbackFirst = await fetch(callbackUrl, { redirect: 'manual' });
    assert.equal(callbackFirst.status, 303);
    assert.match(callbackFirst.headers.get('location'), /meta=error/);
    const callbackReplay = await fetch(callbackUrl, { redirect: 'manual' });
    assert.equal(callbackReplay.status, 303);
    assert.match(callbackReplay.headers.get('location'), /expired_or_used_state/);
    const consumedState = await client.query(
      'SELECT consumed_at FROM oauth_states WHERE state_hash = $1',
      [callbackStateHash]
    );
    assert.ok(consumedState.rows[0].consumed_at);

    const expiredCallbackState = crypto.randomBytes(32).toString('base64url');
    const expiredCallbackHash = crypto.createHash('sha256').update(expiredCallbackState).digest('hex');
    await client.query(
      `INSERT INTO oauth_states
        (state_hash, brand_id, user_id, browser_nonce_hash, provider, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', NOW() - INTERVAL '1 minute')`,
      [expiredCallbackHash, brandA, userA,
        crypto.createHash('sha256').update(crypto.randomBytes(32).toString('hex')).digest('hex')]
    );
    const expiredCallback = await fetch(
      base + '/meta/callback?state=' + encodeURIComponent(expiredCallbackState) + '&error=access_denied',
      { redirect: 'manual' }
    );
    assert.equal(expiredCallback.status, 303);
    assert.match(expiredCallback.headers.get('location'), /expired_or_used_state/);
    for (const key of oauthEnvKeys) {
      if (previousOAuthEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousOAuthEnv[key];
    }

    // A role revoked after OAuth start cannot finalize a pending connection.
    const revokedTicket = crypto.randomBytes(32).toString('base64url');
    const revokedNonce = crypto.randomBytes(32).toString('hex');
    await client.query(
      `INSERT INTO oauth_pending_connections
        (ticket_hash, brand_id, user_id, browser_nonce_hash, provider, provider_user_id,
         provider_user_name, access_token_ciphertext, access_token_iv, access_token_tag,
         granted_scopes, assets, expires_at)
       VALUES ($1, $2, $3, $4, 'meta', 'meta-revoked-role-user', 'Revoked Role User',
         $5, $6, $7, ARRAY['ads_read'], '[]'::jsonb, NOW() + INTERVAL '10 minutes')`,
      [
        crypto.createHash('sha256').update(revokedTicket).digest('hex'), brandA, userA,
        crypto.createHash('sha256').update(revokedNonce).digest('hex'),
        encrypted.ciphertext, encrypted.iv, encrypted.tag,
      ]
    );
    await client.query("UPDATE users SET role = 'user' WHERE user_id = $1", [userA]);
    const revokedRoleCompletion = await fetch(base + '/meta/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket: revokedTicket, browser_nonce: revokedNonce }),
    });
    assert.equal(revokedRoleCompletion.status, 403);
    const revokedRoleConnection = await client.query(
      'SELECT count(*)::int AS count FROM oauth_connections WHERE brand_id = $1 AND provider_user_id = $2',
      [brandA, 'meta-revoked-role-user']
    );
    assert.equal(revokedRoleConnection.rows[0].count, 0);

    const responseB = await fetch(base + '/meta/status', {
      headers: { authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB },
    });
    assert.equal(responseB.status, 200);
    const bodyB = await responseB.json();
    assert.equal(bodyB.connections.length, 1);
    assert.equal(bodyB.connections[0].provider_user_name, 'Tenant B Meta');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (brands.length) {
      await client.query('DELETE FROM brands WHERE brand_id = ANY($1::uuid[])', [brands]);
    }
    client.release();
  }
});

test('agency workspace provisioning is admin-only, tenant-scoped and idempotent', async () => {
  const client = await pool.connect();
  const brands = [];
  let server;
  try {
    const brandA = (await client.query(
      "INSERT INTO brands (name) VALUES ('Agency Workspace A') RETURNING brand_id"
    )).rows[0].brand_id;
    const brandB = (await client.query(
      "INSERT INTO brands (name) VALUES ('Agency Workspace B') RETURNING brand_id"
    )).rows[0].brand_id;
    brands.push(brandA, brandB);
    const userA = (await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', 'admin') RETURNING user_id",
      [brandA, `agency-admin-${brandA}@example.test`]
    )).rows[0].user_id;
    const userB = (await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', 'admin') RETURNING user_id",
      [brandB, `agency-admin-${brandB}@example.test`]
    )).rows[0].user_id;
    const member = (await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', 'user') RETURNING user_id",
      [brandA, `agency-member-${brandA}@example.test`]
    )).rows[0].user_id;
    const tokenA = jwt.sign({ user_id: userA, brand_id: brandA, role: 'admin' }, process.env.JWT_SECRET);
    const tokenB = jwt.sign({ user_id: userB, brand_id: brandB, role: 'admin' }, process.env.JWT_SECRET);
    const memberToken = jwt.sign({ user_id: member, brand_id: brandA, role: 'user' }, process.env.JWT_SECRET);

    const app = express();
    app.use(express.json());
    app.use('/api/integrations', integrations);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/integrations/meta/agency/workspace`;
    const headersA = { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA, 'content-type': 'application/json' };

    const invalid = await fetch(base, { method: 'POST', headers: headersA, body: JSON.stringify({ name: 'bad\nname' }) });
    assert.equal(invalid.status, 400);
    const memberCreate = await fetch(base, {
      method: 'POST',
      headers: { ...headersA, authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ name: 'Not an agency' }),
    });
    assert.equal(memberCreate.status, 403);

    const created = await fetch(base, { method: 'POST', headers: headersA, body: JSON.stringify({ name: 'FixMyLeads Agency' }) });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.created, true);
    assert.equal(createdBody.workspace.name, 'FixMyLeads Agency');

    const repeated = await fetch(base, { method: 'POST', headers: headersA, body: JSON.stringify({ name: 'Ignored duplicate' }) });
    assert.equal(repeated.status, 200);
    assert.equal((await repeated.json()).workspace.agency_id, createdBody.workspace.agency_id);

    const isolated = await fetch(base, {
      headers: { authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB },
    });
    assert.equal(isolated.status, 200);
    assert.equal((await isolated.json()).workspace, null);

    const audit = await client.query(
      "SELECT count(*)::int AS count FROM agency_meta_audit_events WHERE agency_id = $1 AND event_type = 'agency_workspace_created'",
      [createdBody.workspace.agency_id]
    );
    assert.equal(audit.rows[0].count, 1);

    const workspaceId = createdBody.workspace.agency_id;
    const ticket = crypto.randomBytes(32).toString('base64url');
    const nonce = crypto.randomBytes(32).toString('hex');
    const ticketHash = crypto.createHash('sha256').update(ticket).digest('hex');
    const nonceHash = crypto.createHash('sha256').update(nonce).digest('hex');
    await client.query(
      `INSERT INTO agency_meta_oauth_pending
       (ticket_hash, agency_id, owner_brand_id, user_id, browser_nonce_hash,
        provider_user_id, provider_user_name, access_token_ciphertext, access_token_iv,
        access_token_tag, granted_scopes, assets, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'agency-meta-user', 'Agency Meta User',
         $6, $7, $8, ARRAY['ads_read','business_management'], $9::jsonb,
         NOW() + INTERVAL '10 minutes')`,
      [ticketHash, workspaceId, brandA, userA, nonceHash,
        Buffer.from('encrypted-token'), crypto.randomBytes(12), crypto.randomBytes(16),
        JSON.stringify([
          { assetType: 'ad_account', providerAssetId: 'act_123456789', name: 'Verified Agency Account', metadata: { business_id: '123456789', agency_ownership_verified: true } },
          { assetType: 'ad_account', providerAssetId: 'act_987654321', name: 'Unverified Client Account', metadata: { business_id: '987654321', agency_ownership_verified: false } },
        ])]
    );

    const wrongBrowser = await fetch(base.replace('/workspace', '/complete'), {
      method: 'POST', headers: headersA,
      body: JSON.stringify({ ticket, browser_nonce: crypto.randomBytes(32).toString('hex') }),
    });
    assert.equal(wrongBrowser.status, 404);

    const completed = await fetch(base.replace('/workspace', '/complete'), {
      method: 'POST', headers: headersA,
      body: JSON.stringify({ ticket, browser_nonce: nonce }),
    });
    assert.equal(completed.status, 200);
    const completedBody = await completed.json();
    assert.equal(completedBody.connected, true);
    assert.equal(completedBody.connection.provider_user_id, 'agency-meta-user');

    const replay = await fetch(base.replace('/workspace', '/complete'), {
      method: 'POST', headers: headersA,
      body: JSON.stringify({ ticket, browser_nonce: nonce }),
    });
    assert.equal(replay.status, 404);


    const expiredAgencyTicket = crypto.randomBytes(32).toString('base64url');
    const expiredAgencyNonce = crypto.randomBytes(32).toString('hex');
    await client.query(
      `INSERT INTO agency_meta_oauth_pending
       (ticket_hash, agency_id, owner_brand_id, user_id, browser_nonce_hash,
        provider_user_id, provider_user_name, access_token_ciphertext, access_token_iv,
        access_token_tag, granted_scopes, assets, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'expired-agency-user', 'Expired Agency User',
         $6, $7, $8, ARRAY['ads_read'], '[]'::jsonb, NOW() - INTERVAL '1 minute')`,
      [
        crypto.createHash('sha256').update(expiredAgencyTicket).digest('hex'),
        workspaceId, brandA, userA,
        crypto.createHash('sha256').update(expiredAgencyNonce).digest('hex'),
        Buffer.from('encrypted-expired-token'), crypto.randomBytes(12), crypto.randomBytes(16),
      ]
    );
    const expiredAgencyCompletion = await fetch(base.replace('/workspace', '/complete'), {
      method: 'POST', headers: headersA,
      body: JSON.stringify({ ticket: expiredAgencyTicket, browser_nonce: expiredAgencyNonce }),
    });
    assert.equal(expiredAgencyCompletion.status, 404);
    const expiredAgencyConnection = await client.query(
      'SELECT count(*)::int AS count FROM agency_meta_connections WHERE agency_id = $1 AND provider_user_id = $2',
      [workspaceId, 'expired-agency-user']
    );
    assert.equal(expiredAgencyConnection.rows[0].count, 0);

    const agencyStatus = await fetch(base.replace('/workspace', '/status'), { headers: headersA });
    assert.equal(agencyStatus.status, 200);
    const statusBody = await agencyStatus.json();
    assert.equal(statusBody.connections.length, 1);
    assert.equal(statusBody.connections[0].provider_user_id, 'agency-meta-user');

    const agencyConnection = await client.query(
      'SELECT id FROM agency_meta_connections WHERE agency_id = $1 AND provider_user_id = $2',
      [workspaceId, 'agency-meta-user']
    );
    const discoveredAccounts = await client.query(
      `SELECT provider_asset_id, ownership_verified_at
       FROM agency_meta_ad_accounts WHERE agency_id = $1 ORDER BY provider_asset_id`,
      [workspaceId]
    );
    assert.deepEqual(discoveredAccounts.rows.map(row => row.provider_asset_id), ['act_123456789']);
    assert.ok(discoveredAccounts.rows[0].ownership_verified_at);
    const adAccount = (await client.query(
      'SELECT id FROM agency_meta_ad_accounts WHERE agency_id = $1 AND provider_asset_id = $2',
      [workspaceId, 'act_123456789']
    )).rows[0];
    const assignmentUrl = base.replace('/workspace', '/assignments');
    const assigned = await fetch(assignmentUrl, {
      method: 'POST', headers: headersA,
      body: JSON.stringify({ ad_account_id: adAccount.id, client_brand_id: brandB }),
    });
    assert.equal(assigned.status, 202);
    const assignmentBody = await assigned.json();
    assert.equal(assignmentBody.assignment.status, 'pending');
    assert.equal(assignmentBody.awaiting_client_approval, true);
    assert.equal(assignmentBody.assignment.client_brand_id, brandB);

    const clientPending = await fetch(base.replace('/workspace', '/client-assignments'), {
      headers: { authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB },
    });
    assert.equal(clientPending.status, 200);
    assert.equal((await clientPending.json()).assignments.length, 1);

    const accepted = await fetch(
      `${base.replace('/workspace', '/client-assignments')}/${assignmentBody.assignment.id}/accept`,
      { method: 'POST', headers: { authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB } }
    );
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).accepted, true);

    const brandC = (await client.query(
      "INSERT INTO brands (name, business_name) VALUES ('OAuth Tenant C', 'OAuth Tenant C') RETURNING brand_id"
    )).rows[0].brand_id;
    brands.push(brandC);
    const duplicateAssignment = await fetch(assignmentUrl, {
      method: 'POST', headers: headersA,
      body: JSON.stringify({ ad_account_id: adAccount.id, client_brand_id: brandC }),
    });
    assert.equal(duplicateAssignment.status, 409);

    const listed = await fetch(assignmentUrl, { headers: headersA });
    assert.equal(listed.status, 200);
    assert.equal((await listed.json()).assignments.length, 1);

    const revoked = await fetch(`${assignmentUrl}/${assignmentBody.assignment.id}`, {
      method: 'DELETE', headers: headersA,
    });
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json()).revoked, true);

    const afterRevoke = await fetch(assignmentUrl, { headers: headersA });
    assert.equal((await afterRevoke.json()).assignments[0].status, 'revoked');

    // Revoked agency access must disappear from the client's actionable queue.
    const clientAfterRevoke = await fetch(base.replace('/workspace', '/client-assignments'), {
      headers: { authorization: `Bearer ${tokenB}`, 'x-brand-id': brandB },
    });
    assert.equal(clientAfterRevoke.status, 200);
    assert.equal((await clientAfterRevoke.json()).assignments.length, 0);

    const disconnected = await fetch(
      `${base.replace('/workspace', '/connections')}/${agencyConnection.rows[0].id}`,
      { method: 'DELETE', headers: headersA }
    );
    assert.equal(disconnected.status, 200);
    const disconnectedBody = await disconnected.json();
    assert.equal(disconnectedBody.disconnected, true);
    assert.equal(disconnectedBody.local_credentials_deleted, true);
    assert.equal(disconnectedBody.provider_consent_revocation_required, true);
    const connectionAfterDisconnect = await client.query(
      'SELECT count(*)::int AS count FROM agency_meta_connections WHERE id = $1',
      [agencyConnection.rows[0].id]
    );
    assert.equal(connectionAfterDisconnect.rows[0].count, 0);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (brands.length) {
      await client.query('DELETE FROM agency_workspaces WHERE owner_brand_id = ANY($1::uuid[])', [brands]);
      await client.query('DELETE FROM brands WHERE brand_id = ANY($1::uuid[])', [brands]);
    }
    client.release();
  }
});
