'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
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
    assert.equal(JSON.stringify(bodyA).includes('ciphertext-test-only'), false);
    assert.equal(JSON.stringify(bodyA).includes('access_token'), false);

    const assetsA = await fetch(base + '/meta/assets', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandA },
    });
    const assetsBodyA = await assetsA.json();
    assert.deepEqual(assetsBodyA.assets.map(asset => asset.provider_asset_id), ['act_10001']);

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
          management_mode: 'agency_managed',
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
      management_mode: 'agency_managed',
      billing_owner: 'customer',
    });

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
          management_mode: 'agency_managed',
          billing_owner: 'customer',
        }],
      }),
    });
    assert.equal(sharedAdAccountRejected.status, 409);

    const mismatch = await fetch(base + '/meta/status', {
      headers: { authorization: `Bearer ${tokenA}`, 'x-brand-id': brandB },
    });
    assert.equal(mismatch.status, 403);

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
    const tenantBStillExists = await client.query(
      'SELECT id FROM oauth_connections WHERE id = $1 AND brand_id = $2',
      [connectionB, brandB]
    );
    assert.equal(tenantBStillExists.rowCount, 1);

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
