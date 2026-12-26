'use strict';

const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { pool } = require('../src/config/db');
const { validateJob } = require('../src/agents/tester');
const { closeTestResources } = require('./helpers/close-resources.cjs');

after(async () => {
  await closeTestResources();
});

test('tester job validation does not disclose another brand job existence', async () => {
  const brandAResult = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Tester Tenant A']
  );
  const brandBResult = await pool.query(
    'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id',
    ['Tester Tenant B']
  );
  const brandA = brandAResult.rows[0].brand_id;
  const brandB = brandBResult.rows[0].brand_id;
  const jobId = crypto.randomUUID();

  await pool.query(
    "INSERT INTO engine_jobs (job_id, brand_id, engine_slug, status) VALUES ($1, $2, 'brand-knowledge', 'queued')",
    [jobId, brandA]
  );

  const ownerResult = await validateJob(jobId, brandA);
  assert.equal(ownerResult.passed, true);
  assert.equal(ownerResult.brand_id, brandA);

  const otherTenantResult = await validateJob(jobId, brandB);
  assert.equal(otherTenantResult.passed, false);
  assert.equal(otherTenantResult.failure, 'Job not found in database');
  assert.equal(Object.hasOwn(otherTenantResult, 'brand_id'), false);
});
