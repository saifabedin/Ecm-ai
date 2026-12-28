'use strict';

const { test, after } = require('node:test');
const { closeTestResources } = require('./helpers/close-resources.cjs');

after(closeTestResources);
const assert = require('node:assert/strict');
const path = require('node:path');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'tenant-isolation-test-secret';
// The shared-memory module constructs its embedding client at import time; no
// network calls are made by these fail-closed tests.
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'ci-placeholder-not-used';
const { verifyToken } = require('../backend/middleware/auth.cjs');
const aiTeamProxyRouter = require('../backend/routes/ai-team-proxy.cjs');
const { checkUserPlan } = require('../backend/middleware/multiTenant.cjs');
// Force semantic embedding to fail deterministically so the real PostgreSQL
// keyword-search fallback is exercised without external API/network access.
const embeddingsPath = require.resolve('../backend/ai/embeddings.cjs');
require.cache[embeddingsPath] = {
  id: embeddingsPath,
  filename: embeddingsPath,
  loaded: true,
  exports: { getEmbedding: async () => { throw new Error('integration test: use keyword fallback'); } },
};
const sharedMemory = require('../backend/db/shared-memory.cjs');
const dbPool = require('../backend/db/client.cjs');
const { captureJobToVault } = require('../backend/scripts/capture-automations.cjs');
const { searchMemories } = require('../backend/db/semantic_search.cjs');
const legacyMemory = require('../backend/db/memory.cjs');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@127.0.0.1:5432/ecm_test';
const { assertCompatibleSchema } = require('../src/database/migrate.js');
const { requireTenantId } = require('../backend/utils/tenantContext.cjs');
const { createWorkerJobContext, createWorkerFailureLog, createTenantScopedProcessor } = require('../backend/queues/worker-job-context.cjs');
const { Queue, Worker, QueueEvents } = require('bullmq');
const { createRedisConnection } = require('../backend/config/redis.cjs');
const { getVaultPath } = require('../backend/scripts/capture-automations.cjs');
const { verifyBrandOwnership } = require('../src/middleware/brandId.js');
const { createEngineRouter } = require('../src/utils/engineHandler.js');
const { authenticateJWT } = require('../src/middleware/auth.js');
const { requireBrandId } = require('../src/middleware/brandId.js');
const { engineRateLimiter } = require('../src/middleware/rateLimiter.js');
const { requireBrandId: requireLegacyBrandId } = require('../backend/middleware/requireBrandId.cjs');
const dbMigrationRouter = require('../src/routes/engines/db-migration');
const { attachBrandContext } = require('../backend/middleware/brandContext.cjs');
const { runOrchestrator } = require('../backend/controllers/orchestrator.cjs');
const draftsController = require('../backend/controllers/drafts.cjs');
const campaignsController = require('../backend/controllers/campaigns.cjs');
const agentMemoryRouter = require('../backend/routes/agent-memory.cjs');
const agentsRouter = require('../backend/routes/agents.cjs');
const authRouter = require('../backend/routes/auth.cjs');
const adminRouter = require('../backend/routes/admin.cjs');
const billingRouter = require('../backend/routes/billing.cjs');
const galaxyRouter = require('../backend/routes/galaxy.cjs');
const knowledgeGraphRouter = require('../backend/routes/knowledge-graph.cjs');
const onboardingRouter = require('../backend/routes/onboarding.cjs');
const orchestratorRouter = require('../backend/routes/orchestrator.cjs');
const { verifyToken: legacyVerifyToken } = require('../backend/middleware/auth.cjs');
const requireSuperAdmin = require('../backend/middleware/requireSuperAdmin.cjs');
const { PerformanceEngine } = require('../backend/analytics/performance-engine.cjs');
const { isJobOwnedByTenant, addJob } = require('../backend/queues/jobQueue.cjs');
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



test('AI team proxy requires verified tenant authentication before forwarding', () => {
  const proxyRoute = aiTeamProxyRouter.stack.find(layer => layer.route && layer.route.path === '/*');
  assert.ok(proxyRoute, 'proxy route must be registered');
  assert.equal(proxyRoute.route.stack[0].handle, verifyToken);
});

test('campaign and draft controllers reject blank, global, and default tenant context before DB access', async () => {
  const controllers = [
    campaignsController.saveCampaign,
    campaignsController.getCampaigns,
    campaignsController.updateCampaignStatus,
    draftsController.saveDraft,
    draftsController.getDrafts,
    draftsController.saveScheduledPost,
    draftsController.getScheduledPosts,
    draftsController.deleteScheduledPost,
  ];
  for (const tenant_id of [undefined, '', ' global ', 'DEFAULT']) {
    for (const handler of controllers) {
      const res = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
      };
      await handler({ user: { id: 'test-user', tenant_id }, body: {}, params: {} }, res);
      assert.equal(res.statusCode, 403, handler.name + ':' + String(tenant_id));
      assert.match(res.body.error, /tenant context/i);
    }
  }
});

test('legacy route inventory: every tenant-data route is authenticated and admin routes are super-admin only', () => {
  const hasGlobalMiddleware = (router, middleware) =>
    router.stack.some(layer => layer.handle === middleware);
  const allRoutesUse = (router, middleware) => {
    const routes = router.stack.filter(layer => layer.route);
    assert.ok(routes.length > 0, 'expected route definitions');
    for (const layer of routes) {
      assert.ok(layer.route.stack.some(item => item.handle === middleware),
        'missing required middleware on ' + layer.route.path);
    }
  };

  allRoutesUse(agentMemoryRouter, legacyVerifyToken);
  allRoutesUse(agentsRouter, legacyVerifyToken);
  allRoutesUse(orchestratorRouter, legacyVerifyToken);
  allRoutesUse(knowledgeGraphRouter, legacyVerifyToken);
  assert.ok(hasGlobalMiddleware(onboardingRouter, legacyVerifyToken));
  assert.ok(hasGlobalMiddleware(billingRouter, legacyVerifyToken));
  assert.ok(hasGlobalMiddleware(adminRouter, legacyVerifyToken));
  assert.ok(hasGlobalMiddleware(adminRouter, requireSuperAdmin));
  assert.ok(hasGlobalMiddleware(galaxyRouter, legacyVerifyToken));

  const passwordRoute = authRouter.stack.find(layer => layer.route?.path === '/change-password');
  assert.ok(passwordRoute);
  assert.equal(passwordRoute.route.stack[0].handle, legacyVerifyToken);

  const billingAuthIndex = billingRouter.stack.findIndex(layer =>
    !layer.route && layer.handle === legacyVerifyToken);
  assert.ok(billingAuthIndex >= 0, 'billing router must register verified auth middleware');
  for (const routePath of ['/subscribe', '/status']) {
    const routeIndex = billingRouter.stack.findIndex(layer => layer.route?.path === routePath);
    assert.ok(routeIndex > billingAuthIndex,
      routePath + ' must be registered after verified auth middleware');
  }
  // Public billing plans and signature-verified payment webhooks are intentional.
  assert.ok(billingRouter.stack.some(layer => layer.route?.path === '/plans'));
  assert.ok(billingRouter.stack.some(layer => layer.route?.path === '/webhook'));
});

test('all active UUID engine routes enforce JWT, requested brand ownership, and rate limiting before handlers', () => {
  const slugs = [
    'brand-knowledge', 'market-intelligence', 'strategy-planning',
    'content-generation', 'image-generation', 'video-generation',
    'publishing-spider', 'ads-management', 'campaign-creator',
    'daily-performance', 'campaign-activate', 'perf-tracking',
    'optimization-spider', 'orchestrator-brain',
  ];
  const expected = [authenticateJWT, requireBrandId, verifyBrandOwnership, engineRateLimiter];
  for (const slug of slugs) {
    const router = createEngineRouter({ slug, name: slug, description: slug });
    for (const routePath of ['/run', '/status/:job_id']) {
      const layer = router.stack.find(item => item.route?.path === routePath);
      assert.ok(layer, slug + ' missing ' + routePath);
      assert.equal(layer.route.stack.length, expected.length + 1);
      expected.forEach((middleware, index) => {
        assert.equal(layer.route.stack[index].handle, middleware,
          slug + ' ' + routePath + ' middleware order at index ' + index);
      });
    }
  }
});

test('legacy API brand middleware requires matching signed JWT brand ownership', () => {
  const brandA = '11111111-1111-4111-8111-111111111111';
  const brandB = '22222222-2222-4222-8222-222222222222';
  const invoke = (user, requestedBrand) => {
    const req = { body: { brand_id: requestedBrand }, query: {}, params: {}, user };
    const res = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    let nextCalled = false;
    requireLegacyBrandId(req, res, () => { nextCalled = true; });
    return { req, res, nextCalled };
  };
  assert.equal(invoke({ user_id: 'user-a', brand_id: brandA }, brandA).nextCalled, true);
  const crossBrand = invoke({ user_id: 'user-a', brand_id: brandA }, brandB);
  assert.equal(crossBrand.nextCalled, false);
  assert.equal(crossBrand.res.statusCode, 403);
  const missingClaim = invoke({ user_id: 'legacy-user' }, brandB);
  assert.equal(missingClaim.nextCalled, false);
  assert.equal(missingClaim.res.statusCode, 403);
  assert.equal(invoke({ user_id: 'admin', role: 'super_admin' }, brandB).nextCalled, true);
});

test('brand ownership middleware blocks cross-brand command access', () => {
  const invoke = (user, brandId) => {
    const req = { user, brand_id: brandId };
    let nextError;
    verifyBrandOwnership(req, {}, (error) => { nextError = error; });
    return nextError;
  };
  assert.equal(invoke({ user_id: 'user-a', brand_id: 'brand-a' }, 'brand-a'), undefined);
  assert.equal(invoke({ user_id: 'user-a', brand_id: 'brand-a' }, 'brand-b').status, 403);
  assert.equal(invoke({ user_id: 'admin', role: 'super_admin' }, 'brand-b'), undefined);
  assert.equal(invoke(undefined, 'brand-a').status, 401);
});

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

test('PostgreSQL integration: tenant A cannot read, search, reference, cite, conflict-read, resolve, or count tenant B data', {
  skip: !dbPool || process.env.NODE_ENV !== 'test' || !/127\.0\.0\.1|localhost/.test(process.env.DATABASE_URL || ''),
}, async () => {
  // This suite is restricted to the disposable loopback CI test database.
  const ids = {
    a1: 'a1000000-0000-4000-8000-000000000001',
    a2: 'a2000000-0000-4000-8000-000000000002',
    b1: 'b1000000-0000-4000-8000-000000000003',
    global: '91000000-0000-4000-8000-000000000008',
    ownConflict: 'c1000000-0000-4000-8000-000000000004',
    crossConflict: 'c2000000-0000-4000-8000-000000000005',
  };
  try {
    await dbPool.query('DROP TABLE IF EXISTS memory_references, memory_conflicts, shared_memory CASCADE');
    await dbPool.query(`
      CREATE TABLE shared_memory (
        id UUID PRIMARY KEY, agent_id TEXT NOT NULL, agent_name TEXT NOT NULL,
        memory_type TEXT NOT NULL, title TEXT NOT NULL, content JSONB NOT NULL,
        confidence NUMERIC NOT NULL DEFAULT 0.8, related_graph_nodes TEXT[] DEFAULT '{}',
        tags TEXT[] DEFAULT '{}', parent_id UUID, embedding TEXT, tenant_id TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await dbPool.query(`
      CREATE TABLE memory_references (
        id UUID PRIMARY KEY, source_memory_id UUID NOT NULL, referenced_memory_id UUID NOT NULL,
        reference_type TEXT NOT NULL, context TEXT, created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(source_memory_id, referenced_memory_id, reference_type)
      )
    `);
    await dbPool.query(`
      CREATE TABLE memory_conflicts (
        id UUID PRIMARY KEY, memory_a_id UUID NOT NULL, memory_b_id UUID NOT NULL,
        conflict_type TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'low',
        resolution TEXT, resolved_by TEXT, resolved_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await dbPool.query(`
      INSERT INTO shared_memory (id, agent_id, agent_name, memory_type, title, content, tenant_id)
      VALUES
        ($1, 'agent-a', 'Agent A', 'research', 'Alpha private note', '{"body":"alpha-only"}', 'tenant-a'),
        ($2, 'agent-a', 'Agent A', 'research', 'Alpha related note', '{"body":"alpha-related"}', 'tenant-a'),
        ($3, 'agent-b', 'Agent B', 'research', 'Beta confidential note', '{"body":"beta-secret-marker"}', 'tenant-b'),
        ($4, 'agent-global', 'Global Agent', 'research', 'Global knowledge must stay quarantined', '{"body":"global-only-marker"}', 'global')
    `, [ids.a1, ids.a2, ids.b1, ids.global]);
    await dbPool.query(`
      INSERT INTO memory_conflicts (id, memory_a_id, memory_b_id, conflict_type, severity)
      VALUES ($1, $2, $3, 'contradiction', 'high'), ($4, $2, $5, 'contradiction', 'critical')
    `, [ids.ownConflict, ids.a1, ids.a2, ids.crossConflict, ids.b1]);
    await dbPool.query(`
      INSERT INTO memory_references (id, source_memory_id, referenced_memory_id, reference_type)
      VALUES ('d1000000-0000-4000-8000-000000000006', $1, $2, 'supports'),
             ('d2000000-0000-4000-8000-000000000007', $1, $3, 'cites')
    `, [ids.a1, ids.a2, ids.b1]);

    assert.equal((await sharedMemory.readMemory(ids.b1, 'tenant-a')), null);
    assert.equal((await sharedMemory.readMemory(ids.global, 'tenant-a')), null);
    assert.equal((await sharedMemory.readMemory(ids.b1, 'tenant-b')).tenant_id, 'tenant-b');

    const listed = await sharedMemory.listMemory({ tenantId: 'tenant-a' });
    assert.equal(listed.total, 2);
    assert.ok(!listed.memories.some(row => row.id === ids.global));
    assert.ok(listed.memories.every(row => row.tenant_id === 'tenant-a'));

    const searched = await sharedMemory.searchMemory('confidential', { tenantId: 'tenant-a' });
    assert.equal(searched.length, 0);
    const globalSearch = await sharedMemory.searchMemory('global-only-marker', { tenantId: 'tenant-a' });
    assert.equal(globalSearch.length, 0);
    const ownSearch = await sharedMemory.searchMemory('Alpha', { tenantId: 'tenant-a' });
    assert.equal(ownSearch.length, 2);
    assert.ok(ownSearch.every(row => row.tenant_id === 'tenant-a'));

    assert.equal(await sharedMemory.citeMemory(ids.b1, 'tenant-a'), null);

    // A tenant-A write cannot attach a tenant-B parent, even when the caller
    // knows the other tenant's UUID.
    await assert.rejects(sharedMemory.writeMemory({
      agentId: 'agent-a',
      agentName: 'Agent A',
      memoryType: 'research',
      title: 'Must not inherit tenant B parent',
      content: { body: 'cross-tenant parent attempt' },
      parentId: ids.b1,
      tenantId: 'tenant-a',
    }), /Parent memory does not belong to the authenticated tenant/);
    const rejectedParentWrite = await dbPool.query(
      'SELECT COUNT(*)::int AS count FROM shared_memory WHERE title = $1',
      ['Must not inherit tenant B parent']
    );
    assert.equal(rejectedParentWrite.rows[0].count, 0);

    const referenceAttempt = await sharedMemory.referenceMemory(ids.a1, ids.b1, 'cites', null, 'tenant-a');
    assert.equal(referenceAttempt, null);
    const reverseReferenceAttempt = await sharedMemory.referenceMemory(ids.b1, ids.a1, 'cites', null, 'tenant-a');
    assert.equal(reverseReferenceAttempt, null);
    const crossReferenceCount = await dbPool.query(
      'SELECT COUNT(*)::int AS count FROM memory_references WHERE (source_memory_id = $1 AND referenced_memory_id = $2) OR (source_memory_id = $2 AND referenced_memory_id = $1)',
      [ids.a1, ids.b1]
    );
    // The fixture deliberately contains one pre-existing cross-tenant edge;
    // neither direction may be added by the tenant-A API call.
    assert.equal(crossReferenceCount.rows[0].count, 1);
    assert.equal(await sharedMemory.scoreRelevance(ids.b1, 'private query', 'tenant-a'), 0);
    const refs = await sharedMemory.getReferences(ids.a1, 'tenant-a');
    assert.ok(refs.outgoing.every(row => row.ref_title !== 'Beta confidential note'));
    assert.ok(refs.incoming.every(row => row.ref_title !== 'Beta confidential note'));

    const conflicts = await sharedMemory.listConflicts({ tenantId: 'tenant-a' });
    assert.deepEqual(conflicts.map(row => row.id), [ids.ownConflict]);
    await sharedMemory.resolveConflict(ids.crossConflict, 'should-not-update', 'tenant-a-user', 'tenant-a');
    const crossAfter = await dbPool.query('SELECT resolved_at, resolution FROM memory_conflicts WHERE id = $1', [ids.crossConflict]);
    assert.equal(crossAfter.rows[0].resolved_at, null);
    assert.equal(crossAfter.rows[0].resolution, null);

    const stats = await sharedMemory.getStats('tenant-a');
    assert.equal(stats.totalMemories, 2);
    assert.equal(stats.totalMemories, (await sharedMemory.listMemory({ tenantId: 'tenant-a' })).memories.length);
    assert.equal(stats.unresolvedConflicts, 1);
    assert.equal(stats.recentReferences, 1);
  } finally {
    await dbPool.query('DROP TABLE IF EXISTS memory_references, memory_conflicts, shared_memory CASCADE');
  }
});


test('Redis queue integration: tenant B cannot inspect tenant A job status or payload', {
  skip: !process.env.REDIS_HOST && process.env.NODE_ENV !== 'test',
}, async () => {
  const jobId = `tenant-isolation-${process.pid}-${Date.now()}`;
  const queued = await addJob('tenant-isolation-fixture', {
    jobId,
    tenant_id: 'tenant-a',
    secret_marker: 'tenant-a-private-payload',
  });
  assert.equal(queued.success, true);
  try {
    const hidden = await require('../backend/queues/jobQueue.cjs').getJobStatus(jobId, 'tenant-b');
    assert.deepEqual(hidden, { success: false, error: 'Job not found' });
    const visible = await require('../backend/queues/jobQueue.cjs').getJobStatus(jobId, 'tenant-a');
    assert.equal(visible.success, true);
    assert.equal(visible.data.tenant_id, 'tenant-a');
    assert.equal(visible.data.secret_marker, 'tenant-a-private-payload');
  } finally {
    const queue = require('../backend/queues/jobQueue.cjs').aiJobsQueue;
    const job = await queue?.getJob(jobId);
    if (job) await job.remove();
  }
});

test('Redis worker integration: tenant context is validated before processing and survives real failures', {
  skip: process.env.NODE_ENV !== 'test',
}, async () => {
  const queueName = `tenant-worker-it-${process.pid}-${Date.now()}`;
  const queueConnection = createRedisConnection();
  const eventsConnection = createRedisConnection();
  const workerConnection = createRedisConnection();
  const queue = new Queue(queueName, { connection: queueConnection });
  const queueEvents = new QueueEvents(queueName, { connection: eventsConnection });
  const handlerCalls = [];
  let failureLog;
  const processor = createTenantScopedProcessor(async (job, context) => {
    handlerCalls.push({ jobId: context.jobId, tenantId: context.tenantId });
    if (job.data.shouldFail) {
      const originalError = new Error('simulated agent processing failure');
      failureLog = createWorkerFailureLog(context, originalError);
      throw originalError;
    }
    return { tenantId: context.tenantId, processed: true };
  });
  const worker = new Worker(queueName, processor, { connection: workerConnection, concurrency: 1 });

  try {
    await Promise.all([queue.waitUntilReady(), queueEvents.waitUntilReady(), worker.waitUntilReady()]);
    const successJob = await queue.add('success', { tenant_id: ' tenant-a ' }, { attempts: 1 });
    const failureJob = await queue.add('failure', { tenant_id: 'tenant-b', shouldFail: true }, { attempts: 1 });
    const unownedJob = await queue.add('unowned', { prompt: 'must never reach handler' }, { attempts: 1 });

    const success = await successJob.waitUntilFinished(queueEvents, 15000);
    assert.deepEqual(success, { tenantId: 'tenant-a', processed: true });
    await assert.rejects(failureJob.waitUntilFinished(queueEvents, 15000), /simulated agent processing failure/);
    await assert.rejects(unownedJob.waitUntilFinished(queueEvents, 15000), /tenant identifier/i);

    assert.deepEqual(handlerCalls, [
      { jobId: successJob.id, tenantId: 'tenant-a' },
      { jobId: failureJob.id, tenantId: 'tenant-b' },
    ]);
    assert.equal(failureLog.tenant_id, 'tenant-b');
    assert.equal(failureLog.job_id, failureJob.id);
    assert.equal(failureLog.status, 'failed');
    assert.equal(failureLog.error, 'simulated agent processing failure');
  } finally {
    await worker.close();
    await queueEvents.close();
    await queue.obliterate({ force: true });
    await queue.close();
    await Promise.all([queueConnection.quit(), eventsConnection.quit(), workerConnection.quit()]);
  }
});

test('queue producer rejects missing, sentinel, and malformed tenants before enqueue', async () => {
  for (const tenantId of [undefined, null, '', 'global', 'DEFAULT', '../tenant-b']) {
    const result = await addJob('tenant-isolation-test', { tenant_id: tenantId });
    assert.equal(result.success, false);
    assert.match(result.error, /tenant/i);
  }
});

test('legacy memory vault paths cannot escape their tenant directory', () => {
  const tenantRoot = path.resolve(__dirname, '../vault/ECM-Knowledge-Brain/tenants/tenant-a');
  const target = legacyMemory.getVaultPath('tenant-a', '../../outside', '../../escape');
  const relative = path.relative(tenantRoot, target);
  assert.ok(!relative.startsWith('..'));
  assert.ok(!path.isAbsolute(relative));
  const filename = path.basename(target);
  assert.ok(filename.endsWith('.md'));
  assert.ok(!filename.includes('/') && !filename.includes('\\'));
  assert.ok(filename.includes('outside') && filename.includes('escape'));
});

test('automation vault paths sanitize every filename segment and stay inside tenant directory', () => {
  const { getVaultPath: getAutomationVaultPath } = require('../backend/scripts/capture-automations.cjs');
  const tenantRoot = path.resolve(__dirname, '../vault/ECM-Knowledge-Brain/tenants/tenant-a');
  const target = getAutomationVaultPath('tenant-a', '../../outside', '../../folder', '../../escape');
  const relative = path.relative(tenantRoot, target);
  assert.ok(!relative.startsWith('..'));
  assert.ok(!path.isAbsolute(relative));
  assert.ok(path.basename(target).endsWith('.md'));
  assert.ok(!path.basename(target).includes('/') && !path.basename(target).includes('\\\\'));
  assert.ok(path.basename(target).endsWith('.md'));
  assert.doesNotMatch(path.basename(target), /[/\\\\]/);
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


test('queue ownership checks use canonical tenant validation', () => {
  const job = { data: { tenant_id: 'tenant-a' } };
  assert.equal(isJobOwnedByTenant(job, 'tenant-a'), true);
  assert.equal(isJobOwnedByTenant(job, ' tenant-a '), true);
  assert.equal(isJobOwnedByTenant({ data: { tenant_id: ' global ' } }, 'global'), false);
  assert.equal(isJobOwnedByTenant(job, ' default '), false);
  assert.equal(isJobOwnedByTenant(job, undefined), false);
});

test('knowledge vault path helper rejects sentinel tenant IDs after normalization', () => {
  for (const tenantId of [' global ', ' GLOBAL ', ' default ', '\tdefault\n']) {
    assert.throws(() => getVaultPath(tenantId, 'job', 'test', 'job-1'), /verified tenant/i);
  }
  assert.match(getVaultPath(' tenant-a ', 'job', 'test', 'job-1'), /tenants[\\/]tenant-a[\\/]/);
});

test('legacy unscoped data modules reject direct calls until tenant ownership is proven', async () => {
  const modules = [
    ['../backend/db/collaboration.cjs', ['createChain', 'getChain', 'listChains', 'updateChainStatus', 'logStep', 'completeStep', 'getChainSteps', 'executeChain', 'getCollaborationStats']],
    ['../backend/db/galaxy.cjs', ['createNode', 'getNode', 'findNode', 'listNodes', 'searchNodes', 'updateNodeActivity', 'createEdge', 'getEdges', 'tracePath', 'buildGalaxyFromVault', 'getGalaxyStats']],
    ['../backend/db/lessons.cjs', ['extractLesson', 'storeLesson', 'linkLessonToGraph', 'scoreLesson', 'detectPatterns', 'generateRecommendations', 'listLessons', 'runLessonAgent', 'getLessonsStats']],
    ['../backend/db/system-health.cjs', ['calculateSystemHealth', 'getLatestHealth', 'getHealthHistory']],
  ];
  for (const [modulePath, exports] of modules) {
    const api = require(modulePath);
    for (const name of exports) {
      assert.equal(typeof api[name], 'function', modulePath + ':' + name);
      await assert.rejects(api[name](), /Tenant isolation pending/i, modulePath + ':' + name);
    }
  }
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

test('worker rejects missing, malformed, and sentinel tenants before creating downstream context', () => {
  for (const tenant_id of [undefined, null, '', ' global ', 'DEFAULT', '../tenant-b']) {
    assert.throws(
      () => createWorkerJobContext({ id: 'job-1', name: 'research', data: { tenant_id } }),
      /tenant identifier/i,
      String(tenant_id)
    );
  }
  assert.throws(() => createWorkerJobContext({ id: 'job-1', name: 'research', data: null }), /tenant identifier/i);
});

test('worker preserves the verified tenant across normalized processing context', () => {
  const context = createWorkerJobContext({
    id: 'job-tenant-a',
    name: 'research',
    data: { tenant_id: ' tenant-a ', prompt: 'safe input', correlationId: 'corr-test' },
  });
  assert.equal(context.tenantId, 'tenant-a');
  assert.equal(context.jobId, 'job-tenant-a');
  assert.equal(context.jobType, 'research');
  assert.equal(context.correlationId, 'corr-test');
  assert.deepEqual(context.data, {
    prompt: 'safe input',
    correlationId: 'corr-test',
    tenant_id: 'tenant-a',
  });
});

test('worker failure logs retain the verified tenant and original processing error', () => {
  const context = createWorkerJobContext({
    id: 'job-failure-a',
    name: 'research',
    data: { tenant_id: 'tenant-a', prompt: 'private input' },
  });
  const failure = createWorkerFailureLog(context, new Error('agent processing failed'));
  assert.equal(failure.job_id, 'job-failure-a');
  assert.equal(failure.job_type, 'research');
  assert.equal(failure.tenant_id, 'tenant-a');
  assert.equal(failure.status, 'failed');
  assert.equal(failure.input.tenant_id, 'tenant-a');
  assert.equal(failure.error, 'agent processing failed');
  assert.throws(() => createWorkerFailureLog(null, new Error('bad context')), /verified tenant context/i);
});

test('worker derives a correlation ID and rejects malformed queue envelopes', () => {
  const context = createWorkerJobContext({
    id: 42,
    name: 'automation',
    data: { tenant_id: 42, payload: { safe: true } },
  });
  assert.equal(context.correlationId, 'corr_42');
  assert.equal(context.data.tenant_id, '42');
  assert.throws(() => createWorkerJobContext({ id: '', name: 'research', data: { tenant_id: 'tenant-a' } }), /job identifier/i);
  assert.throws(() => createWorkerJobContext({ id: 'job-1', name: '', data: { tenant_id: 'tenant-a' } }), /job type/i);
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
  const { errorHandler } = require('../src/middleware/errorHandler');
  app.use('/api/engines/db-migration', dbMigrationRouter);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const brandId = '123e4567-e89b-42d3-a456-426614174000';
    const token = jwt.sign({ user_id: '123e4567-e89b-42d3-a456-426614174001', brand_id: brandId, role: 'admin' }, process.env.JWT_SECRET);
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/engines/db-migration/run`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'x-brand-id': brandId,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ input: { run: true } }),
    });
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error_code, 'SESSION_REVOKED');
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


test('legacy memory vault rejects whitespace-padded global/default tenant IDs', () => {
  const { getVaultPath } = require('../backend/db/memory.cjs');
  for (const tenantId of [' global ', ' DEFAULT ', '   ']) {
    assert.throws(() => getVaultPath(tenantId, 'research', 'memory-1'), /verified tenant identifier/i);
  }
  assert.match(getVaultPath('tenant-a', 'research', 'memory-1'), /tenants[\\/]tenant-a[\\/]/);
});

test('admin authorization middleware rejects non-admin roles and allows current admin roles', () => {
  const { requireAdmin } = require('../src/middleware/auth');
  const invoke = (role) => {
    const req = { user: role ? { role } : null };
    let error;
    requireAdmin(req, {}, (nextError) => { error = nextError; });
    return error;
  };
  assert.equal(invoke('user')?.status, 403);
  assert.equal(invoke('manager')?.status, 403);
  assert.equal(invoke(undefined)?.status, 403);
  assert.equal(invoke('admin'), undefined);
  assert.equal(invoke('super_admin'), undefined);
});
