'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const { pool } = require('../src/config/db');
const integrations = require('../src/routes/integrations');

test('agency workspace and client assignment lifecycle is tenant-scoped and admin-controlled', async () => {
  const client = await pool.connect();
  const createdBrands = [];
  const createdUsers = [];
  let server;
  try {
    const makeBrand = async (label) => {
      const row = (await client.query(
        'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
        [label + '-' + crypto.randomUUID()]
      )).rows[0];
      createdBrands.push(row.brand_id);
      return row.brand_id;
    };
    const makeUser = async (brandId, role) => {
      const row = (await client.query(
        "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, 'test-only', $3) RETURNING user_id",
        [brandId, `agency-${role}-${crypto.randomUUID()}@example.test`, role]
      )).rows[0];
      createdUsers.push(row.user_id);
      return row.user_id;
    };

    const agencyBrand = await makeBrand('Agency Test');
    const clientBrand = await makeBrand('Client Test');
    const unrelatedBrand = await makeBrand('Unrelated Test');
    const agencyAdmin = await makeUser(agencyBrand, 'admin');
    const clientAdmin = await makeUser(clientBrand, 'admin');
    const clientMember = await makeUser(clientBrand, 'user');
    const unrelatedAdmin = await makeUser(unrelatedBrand, 'admin');

    const encrypted = { ciphertext: Buffer.from('test-ciphertext'), iv: Buffer.alloc(12, 3), tag: Buffer.alloc(16, 4) };
    const workspace = (await client.query(
      "INSERT INTO agency_workspaces (owner_brand_id, name, created_by_user_id) VALUES ($1, 'Test Agency Workspace', $2) RETURNING agency_id",
      [agencyBrand, agencyAdmin]
    )).rows[0].agency_id;
    const connection = (await client.query(
      `INSERT INTO agency_meta_connections
        (agency_id, provider, provider_user_id, provider_user_name,
         access_token_ciphertext, access_token_iv, access_token_tag, connected_by_user_id)
       VALUES ($1, 'meta', $2, 'Test Meta Admin', $3, $4, $5, $6) RETURNING id`,
      [workspace, 'meta-' + crypto.randomUUID(), encrypted.ciphertext, encrypted.iv, encrypted.tag, agencyAdmin]
    )).rows[0].id;
    const account = (await client.query(
      `INSERT INTO agency_meta_ad_accounts
        (agency_id, connection_id, provider_asset_id, business_id, name, ownership_verified_at)
       VALUES ($1, $2, $3, '99887766', 'Verified Test Account', NOW()) RETURNING id`,
      [workspace, connection, 'act_' + Date.now()]
    )).rows[0].id;

    const app = express();
    app.use(express.json());
    app.use('/api/integrations', integrations);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/integrations`;
    const headers = (userId, brandId, role) => ({
      authorization: `Bearer ${jwt.sign({ user_id: userId, brand_id: brandId, role }, process.env.JWT_SECRET)}`,
      'x-brand-id': brandId,
      'content-type': 'application/json',
    });

    const workspaceRead = await fetch(base + '/meta/agency/workspace', { headers: headers(agencyAdmin, agencyBrand, 'admin') });
    assert.equal(workspaceRead.status, 200);
    assert.equal((await workspaceRead.json()).workspace.agency_id, workspace);

    const duplicateWorkspace = await fetch(base + '/meta/agency/workspace', {
      method: 'POST', headers: headers(agencyAdmin, agencyBrand, 'admin'),
      body: JSON.stringify({ name: 'Duplicate Must Not Create' }),
    });
    assert.equal(duplicateWorkspace.status, 200);
    assert.equal((await duplicateWorkspace.json()).created, false);

    const memberCreate = await fetch(base + '/meta/agency/workspace', {
      method: 'POST', headers: headers(clientMember, clientBrand, 'user'),
      body: JSON.stringify({ name: 'Forbidden Workspace' }),
    });
    assert.equal(memberCreate.status, 403);

    const createAssignment = await fetch(base + '/meta/agency/assignments', {
      method: 'POST', headers: headers(agencyAdmin, agencyBrand, 'admin'),
      body: JSON.stringify({ ad_account_id: account, client_brand_id: clientBrand }),
    });
    assert.equal(createAssignment.status, 202);
    const assignment = (await createAssignment.json()).assignment;
    assert.equal(assignment.status, 'pending');

    const agencyAssignments = await fetch(base + '/meta/agency/assignments', { headers: headers(agencyAdmin, agencyBrand, 'admin') });
    assert.equal(agencyAssignments.status, 200);
    assert.equal((await agencyAssignments.json()).assignments.length, 1);

    const clientAssignments = await fetch(base + '/meta/agency/client-assignments', { headers: headers(clientAdmin, clientBrand, 'admin') });
    assert.equal(clientAssignments.status, 200);
    assert.equal((await clientAssignments.json()).assignments.length, 1);

    const unrelatedAssignments = await fetch(base + '/meta/agency/client-assignments', { headers: headers(unrelatedAdmin, unrelatedBrand, 'admin') });
    assert.equal(unrelatedAssignments.status, 200);
    assert.equal((await unrelatedAssignments.json()).assignments.length, 0);

    const memberAccept = await fetch(base + `/meta/agency/client-assignments/${assignment.id}/accept`, {
      method: 'POST', headers: headers(clientMember, clientBrand, 'user'), body: '{}',
    });
    assert.equal(memberAccept.status, 403);

    const unrelatedAccept = await fetch(base + `/meta/agency/client-assignments/${assignment.id}/accept`, {
      method: 'POST', headers: headers(unrelatedAdmin, unrelatedBrand, 'admin'), body: '{}',
    });
    assert.equal(unrelatedAccept.status, 404);

    const accept = await fetch(base + `/meta/agency/client-assignments/${assignment.id}/accept`, {
      method: 'POST', headers: headers(clientAdmin, clientBrand, 'admin'), body: '{}',
    });
    assert.equal(accept.status, 200);
    assert.equal((await accept.json()).accepted, true);

    const secondCreate = await fetch(base + '/meta/agency/assignments', {
      method: 'POST', headers: headers(agencyAdmin, agencyBrand, 'admin'),
      body: JSON.stringify({ ad_account_id: account, client_brand_id: unrelatedBrand }),
    });
    assert.equal(secondCreate.status, 202);
    const second = (await secondCreate.json()).assignment;
    const secondAccept = await fetch(base + `/meta/agency/client-assignments/${second.id}/accept`, {
      method: 'POST', headers: headers(unrelatedAdmin, unrelatedBrand, 'admin'), body: '{}',
    });
    assert.equal(secondAccept.status, 409);

    const revoke = await fetch(base + `/meta/agency/assignments/${assignment.id}`, {
      method: 'DELETE', headers: headers(agencyAdmin, agencyBrand, 'admin'),
    });
    assert.equal(revoke.status, 200);
    assert.equal((await revoke.json()).revoked, true);

    const audit = await client.query(
      `SELECT event_type FROM agency_meta_audit_events
       WHERE agency_id = $1 AND client_brand_id = $2`,
      [workspace, clientBrand]
    );
    assert.ok(audit.rows.some(row => row.event_type === 'agency_ad_account_assignment_requested'));
    assert.ok(audit.rows.some(row => row.event_type === 'agency_ad_account_assignment_accepted'));
    assert.ok(audit.rows.some(row => row.event_type === 'agency_ad_account_assignment_revoked'));
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    for (const brandId of createdBrands) {
      await client.query('DELETE FROM agency_workspaces WHERE owner_brand_id = $1', [brandId]).catch(() => {});
    }
    for (const userId of createdUsers) await client.query('DELETE FROM users WHERE user_id = $1', [userId]).catch(() => {});
    for (const brandId of createdBrands) await client.query('DELETE FROM brands WHERE brand_id = $1', [brandId]).catch(() => {});
    client.release();
  }
});
