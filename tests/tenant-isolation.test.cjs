'use strict';

const { test, after } = require('node:test');
const { closeTestResources } = require('./helpers/close-resources.cjs');

after(closeTestResources);
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'tenant-isolation-test-secret';
// The shared-memory module constructs its embedding client at import time; no
// network calls are made by these fail-closed tests.
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'ci-placeholder-not-used';
const { verifyToken } = require('../backend/middleware/auth.cjs');
const { checkUserPlan } = require('../backend/middleware/multiTenant.cjs');
const sharedMemory = require('../backend/db/shared-memory.cjs');
const { captureJobToVault } = require('../backend/scripts/capture-automations.cjs');
const { searchMemories } = require('../backend/db/semantic_search.cjs');
const legacyMemory = require('../backend/db/memory.cjs');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@127.0.0.1:5432/ecm_test';
const { assertCompatibleSchema } = require('../src/database/migrate.js');
const { requireTenantId } = require('../backend/utils/tenantContext.cjs');
const dbMigrationRouter = require('../src/routes/engines/db-migration');
const { attachBrandContext } = require('../backend/middleware/brandContext.cjs');
const { runOrchestrator } = require('../backend/controllers/orchestrator.cjs');
const draftsController = require('../backend/controllers/drafts.cjs');
const { PerformanceEngine } = require('../backend/analytics/performance-engine.cjs');
const { isJobOwnedByTenant } = require('../backend/queues/jobQueue.cjs');
const { getJobCapturePath, getRecentCapturedJobIds } = require('../backend/scripts/knowledge-brain-helper.cjs');

function runAuth(token) {
  const req = { headers: { authorization: `Bearer ${token}` }, path: '/test' };
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  verifyToken(req, res, () => { nextCalled = true; });
  return { req, res, nextCalled };
}

test('legacy middleware rejects UUID-brand JWTs without tenant_id', () => {
  const token = jwt.sign({ user_id: 'user-uuid', brand_id: 'brand-uuid', role: 'admin' }, process.env.JWT_SECRET);
  const result = runAuth(token);
  assert.equal(result.nextCalled, false);
  assert.equal(result.res.statusCode, 403);
  assert.match(result.res.body.error, /tenant-scoped/i);
});

test('legacy middleware attaches only verified tenant identity', () => {
  const token = jwt.sign({ user_id: 'legacy-user', tenant_id: 42, role: 'user' }, process.env.JWT_SECRET);
  const result = runAuth(token);
  assert.equal(result.nextCalled, true);
  assert.equal(result.req.user.tenant_id, 42);
});

test('shared-memory reads fail closed without an explicit tenant', async () => {
  await assert.rejects(sharedMemory.readMemory('memory-id'), /tenant context/i);
  await assert.rejects(sharedMemory.listMemory({}), /tenant context/i);
  await assert.rejects(sharedMemory.searchMemory('secret query'), /tenant context/i);
  await assert.rejects(sharedMemory.citeMemory('memory-id'), /tenant context/i);
  await assert.rejects(sharedMemory.getReferences('memory-id'), /tenant context/i);
  await assert.rejects(sharedMemory.getStats(), /tenant context/i);
  await assert.rejects(sharedMemory.listConflicts({}), /tenant context/i);
  await assert.rejects(sharedMemory.scoreRelevance('memory-id', 'query'), /tenant context/i);
  await assert.rejects(sharedMemory.resolveConflict('conflict-id', 'resolution', 'user'), /tenant context/i);
});

test('shared-memory vault sync validates tenant scope before filesystem writes', async () => {
  await assert.rejects(sharedMemory.syncToVault({
    id: 'memory-1',
    agentId: 'agent-1',
    agentName: 'Agent',
    memoryType: 'research',
    title: 'Test',
    content: {},
    confidence: 0.8,
    relatedGraphNodes: [],
    tags: [],
    tenantId: '../outside',
  }), /Invalid tenant identifier/i);
  await assert.rejects(sharedMemory.syncToVault({
    id: 'memory-1',
    agentId: 'agent-1',
    agentName: 'Agent',
    memoryType: 'research',
    title: 'Test',
    content: {},
    confidence: 0.8,
    relatedGraphNodes: [],
    tags: [],
    tenantId: 'global',
  }), /tenant context/i);
});

test('shared-memory never treats the global sentinel as a tenant', async () => {
  await assert.rejects(sharedMemory.listMemory({ tenantId: 'global' }), /tenant context/i);
  await assert.rejects(sharedMemory.searchMemory('secret query', { tenantId: 'global' }), /tenant context/i);
  await assert.rejects(sharedMemory.getStats('global'), /tenant context/i);
  await assert.rejects(sharedMemory.getStats('default'), /tenant context/i);
  await assert.rejects(sharedMemory.getStats(' GLOBAL '), /tenant context/i);
  await assert.rejects(sharedMemory.getStats(' Default '), /tenant context/i);
});

test('legacy galaxy router loads with its fail-closed auth guard', () => {
  const galaxyRouter = require('../backend/routes/galaxy.cjs');
  assert.equal(typeof galaxyRouter, 'function');
  assert.ok(Array.isArray(galaxyRouter.stack));
  assert.ok(galaxyRouter.stack.length > 0);
});

test('worker knowledge capture rejects missing and sentinel tenant IDs', async () => {
  const sample = { success: true, data: { safe: true } };
  await assert.rejects(captureJobToVault('job-1', 'research', sample), /tenant identifier/i);
  await assert.rejects(captureJobToVault('job-2', 'research', sample, 'global'), /tenant identifier/i);
  await assert.rejects(captureJobToVault('job-3', 'research', sample, 'default'), /tenant identifier/i);
});

test('legacy semantic memory search rejects missing and sentinel tenant IDs', async () => {
  await assert.rejects(searchMemories('private query'), /tenant identifier/i);
  await assert.rejects(searchMemories('private query', { tenantId: 'global' }), /tenant identifier/i);
  await assert.rejects(searchMemories('private query', { tenantId: 'default' }), /tenant identifier/i);
});

test('legacy memory helpers reject missing and sentinel tenant identifiers', async () => {
  await assert.rejects(legacyMemory.getMemory(undefined, 'strategy'), /tenant identifier/i);
  await assert.rejects(legacyMemory.getMemory('global', 'strategy'), /tenant identifier/i);
  await assert.rejects(legacyMemory.saveMemory(undefined, 'strategy', {}), /tenant identifier/i);
  await assert.rejects(legacyMemory.saveMemory('default', 'strategy', {}), /tenant identifier/i);
});

test('unowned agent_runs persistence is disabled', async () => {
  const result = await legacyMemory.saveRun('job-1', { private: true }, { private: true });
  assert.deepEqual(result, {
    skipped: true,
    reason: 'tenant ownership is not defined for agent_runs',
  });
});

test('active UUID migration preflight rejects the production integer-tenant schema', async () => {
  const client = {
    async query() {
      return { rows: [
        { table_name: 'users', column_name: 'id', data_type: 'integer' },
        { table_name: 'users', column_name: 'tenant_id', data_type: 'integer' },
        { table_name: 'brands', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid' },
      ] };
    },
  };
  await assert.rejects(assertCompatibleSchema(client), /Blocked active UUID-brand migration/i);
});

test('active UUID migration preflight accepts a fresh schema and compatible UUID schema', async () => {
  await assert.doesNotReject(assertCompatibleSchema({ async query() { return { rows: [] }; } }));
  const client = {
    async query() {
      return { rows: [
        { table_name: 'brands', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid' },
        { table_name: 'users', column_name: 'user_id', data_type: 'uuid', udt_name: 'uuid' },
        { table_name: 'users', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid' },
      ] };
    },
  };
  await assert.doesNotReject(assertCompatibleSchema(client));
});

test('queue tenant context rejects missing and sentinel identifiers', () => {
  assert.throws(() => requireTenantId(undefined), /tenant identifier/i);
  assert.throws(() => requireTenantId('global'), /tenant identifier/i);
  assert.throws(() => requireTenantId('default'), /tenant identifier/i);
  assert.equal(requireTenantId(42), '42');
  assert.equal(requireTenantId('brand_abc-123'), 'brand_abc-123');
});

test('authenticated tenant users cannot trigger database migrations through the API', async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/engines/db-migration', dbMigrationRouter);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const brandId = '123e4567-e89b-42d3-a456-426614174000';
    const token = jwt.sign({ user_id: 'test-user', brand_id: brandId, role: 'admin' }, process.env.JWT_SECRET);
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/engines/db-migration/run`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'x-brand-id': brandId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ input: { run: true } }),
    });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.match(body.error, /disabled/i);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('brand context ignores caller-supplied tenant headers', () => {
  const req = { headers: { 'x-brand-id': 'attacker-tenant' }, user: undefined };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextCalled = false;
  attachBrandContext(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(req.brandId, undefined);
});

test('brand context accepts only tenant identity from verified JWT claims', () => {
  const req = { headers: { 'x-brand-id': 'attacker-tenant' }, user: { tenant_id: 'verified-tenant' } };
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextCalled = false;
  attachBrandContext(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(req.brandId, 'verified-tenant');
});

test('orchestrator refuses missing tenant JWT even if x-tenant-id is supplied', async () => {
  const req = { headers: { 'x-tenant-id': 'attacker-tenant' }, body: {} };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await runOrchestrator(req, res);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /verified tenant/i);
});

test('draft persistence rejects header-only tenant and user identities', async () => {
  const req = {
    headers: { 'x-tenant-id': 'attacker-tenant', 'x-user-id': 'attacker-user' },
    body: { draft: { id: 'draft-1' } },
  };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await draftsController.saveDraft(req, res);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /verified tenant/i);
});

test('analytics engine database access remains disabled until tenant-safe schema exists', async () => {
  const engine = new PerformanceEngine({ dbPool: { query: async () => { throw new Error('must not be called'); } } });
  assert.equal(engine.db, null);
  const result = await engine.trackVideoPerformance('video-1', { tenantId: 'tenant-1', views: 1 });
  assert.equal(result.success, false);
  assert.equal(result.error, 'No database');
});

test('queue job status is visible only to its verified owning tenant', () => {
  const job = { data: { tenant_id: 'tenant-a', private: 'payload' } };
  assert.equal(isJobOwnedByTenant(job, 'tenant-a'), true);
  assert.equal(isJobOwnedByTenant(job, 'tenant-b'), false);
  assert.equal(isJobOwnedByTenant(job, undefined), false);
  assert.equal(isJobOwnedByTenant(job, 'global'), false);
  assert.equal(isJobOwnedByTenant({ data: {} }, 'tenant-a'), false);
});


test('knowledge capture state requires verified tenant and safe job identifiers', async () => {
  assert.throws(() => getJobCapturePath('job-1'), /tenant identifier/i);
  assert.throws(() => getJobCapturePath('job-1', 'global'), /tenant identifier/i);
  assert.throws(() => getJobCapturePath('../outside', 'tenant-a'), /invalid job identifier/i);
  assert.throws(() => getJobCapturePath('job/../../outside', 'tenant-a'), /invalid job identifier/i);
  assert.match(getJobCapturePath('job_123-abc', 'tenant-a'), /tenant-a/);
  assert.deepEqual(await getRecentCapturedJobIds(), []);
  assert.deepEqual(await getRecentCapturedJobIds('global'), []);
});

test('legacy auth rejects global and default tenant JWT claims', () => {
  for (const tenantId of ['global', 'GLOBAL', 'default', ' Default ', '']) {
    const token = jwt.sign({ user_id: 'legacy-user', tenant_id: tenantId, role: 'user' }, process.env.JWT_SECRET);
    const result = runAuth(token);
    assert.equal(result.nextCalled, false, String(tenantId));
    assert.equal(result.res.statusCode, 403, String(tenantId));
  }
});

test('plan middleware rejects caller-supplied x-user-id without verified user context', async () => {
  const req = { headers: { 'x-user-id': 'attacker-user' } };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  let nextCalled = false;
  await checkUserPlan(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.error, /User ID required/);
});

test('active UUID migration preflight rejects UUID-looking types with non-UUID PostgreSQL UDTs', async () => {
  const client = {
    async query() {
      return { rows: [
        { table_name: 'brands', column_name: 'brand_id', data_type: 'uuid', udt_name: 'text' },
        { table_name: 'users', column_name: 'user_id', data_type: 'uuid', udt_name: 'uuid' },
        { table_name: 'users', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid' },
      ] };
    },
  };
  await assert.rejects(assertCompatibleSchema(client), /Blocked active UUID-brand migration/i);
});

test('active UUID migration preflight rejects mixed legacy identity columns', async () => {
  const client = {
    async query() {
      return { rows: [
        { table_name: 'brands', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid' },
        { table_name: 'users', column_name: 'user_id', data_type: 'uuid', udt_name: 'uuid' },
        { table_name: 'users', column_name: 'brand_id', data_type: 'uuid', udt_name: 'uuid' },
        { table_name: 'users', column_name: 'tenant_id', data_type: 'integer', udt_name: 'int4' },
      ] };
    },
  };
  await assert.rejects(assertCompatibleSchema(client), /Blocked active UUID-brand migration/i);
});
