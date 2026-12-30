'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createEngineJobDispatcher } = require('../src/services/engineJobs');

const BRAND_ID = '11111111-1111-4111-8111-111111111111';
const JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const previousEnv = {};

before(() => {
  for (const key of ['ENGINE_WEBHOOKS_JSON', 'ENGINE_WEBHOOK_SECRET', 'ENGINE_CALLBACK_SECRET']) {
    previousEnv[key] = process.env[key];
  }
  process.env.ENGINE_WEBHOOKS_JSON = JSON.stringify({
    'brand-knowledge': 'https://flows.example.test/hooks/brand-knowledge'
  });
  process.env.ENGINE_WEBHOOK_SECRET = 'engine-webhook-test-secret-at-least-32-characters';
  process.env.ENGINE_CALLBACK_SECRET = 'engine-callback-test-secret-at-least-32-characters';
});

after(() => {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('engine job is persisted before provider webhook receives the same job ID', async () => {
  const calls = [];
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    queryFn: async (sql, params) => {
      calls.push({ kind: 'db', sql, params });
      return { rows: [] };
    },
    triggerFn: async (...args) => {
      calls.push({ kind: 'trigger', args });
      return { accepted: true };
    },
  });

  const result = await dispatch({
    slug: 'brand-knowledge',
    brand_id: BRAND_ID,
    payload: { input: { prompt: 'hello' } },
    initiated_by: 'user-123',
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].kind, 'db');
  assert.match(calls[0].sql, /INSERT INTO engine_jobs/);
  assert.equal(calls[0].params[0], JOB_ID);
  assert.equal(calls[0].params[1], BRAND_ID);
  assert.equal(calls[1].kind, 'trigger');
  assert.deepEqual(calls[1].args[3], { job_id: JOB_ID });
  assert.equal(result.job_id, JOB_ID);
  assert.equal(result.status, 'queued');
});

test('invalid brand, engine, payload, or generated job ID fail before database access', async () => {
  let dbCalls = 0;
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    queryFn: async () => { dbCalls += 1; },
    triggerFn: async () => { throw new Error('must not trigger'); },
  });

  await assert.rejects(dispatch({ slug: 'brand-knowledge', brand_id: 'not-a-uuid' }), /valid UUID v4 brand_id/);
  await assert.rejects(dispatch({ slug: 'not-an-engine', brand_id: BRAND_ID }), /registered engine slug/);
  await assert.rejects(dispatch({ slug: 'brand-knowledge', brand_id: BRAND_ID, payload: [] }), /payload must be a JSON object/);
  assert.equal(dbCalls, 0);

  const badId = createEngineJobDispatcher({
    createJobId: () => 'not-a-uuid',
    queryFn: async () => { dbCalls += 1; },
    triggerFn: async () => { throw new Error('must not trigger'); },
  });
  await assert.rejects(badId({ slug: 'brand-knowledge', brand_id: BRAND_ID }), /Job ID generator must return a UUID v4/);
  assert.equal(dbCalls, 0);
});

test('Meta campaign write engines are blocked before persistence unless explicitly enabled', async () => {
  let dbCalls = 0;
  let triggerCalls = 0;
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    isCampaignWritesEnabled: () => false,
    queryFn: async () => { dbCalls += 1; },
    triggerFn: async () => { triggerCalls += 1; },
  });

  for (const slug of ['ads-management', 'campaign-creator', 'campaign-activate', 'optimization-spider']) {
    await assert.rejects(
      dispatch({ slug, brand_id: BRAND_ID }),
      error => error.status === 403 && error.error_code === 'CAMPAIGN_WRITES_DISABLED',
    );
  }
  assert.equal(dbCalls, 0);
  assert.equal(triggerCalls, 0);
});

test('enabled campaign write engines still require a workspace administrator', async () => {
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    isCampaignWritesEnabled: () => true,
    queryFn: async () => { throw new Error('database must not be called'); },
    triggerFn: async () => { throw new Error('webhook must not be called'); },
  });

  await assert.rejects(
    dispatch({ slug: 'campaign-activate', brand_id: BRAND_ID, actorRole: 'user' }),
    error => error.status === 403 && error.error_code === 'CAMPAIGN_WRITES_ADMIN_REQUIRED',
  );
});

test('Meta campaign write engines can only be enabled by an explicit platform flag', async () => {
  const calls = [];
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    isCampaignWritesEnabled: () => true,
    resolveWebhookUrlFn: () => 'https://engine.example.test/webhook',
    queryFn: async (sql, params) => { calls.push({ kind: 'db', sql, params }); },
    triggerFn: async (...args) => { calls.push({ kind: 'trigger', args }); },
  });

  const result = await dispatch({ slug: 'campaign-activate', brand_id: BRAND_ID, actorRole: 'admin' });
  assert.equal(result.status, 'queued');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].kind, 'db');
  assert.equal(calls[1].kind, 'trigger');
});

test('database insert failure prevents external workflow execution', async () => {
  let triggerCalls = 0;
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    queryFn: async () => { throw new Error('database unavailable'); },
    triggerFn: async () => { triggerCalls += 1; },
  });

  await assert.rejects(dispatch({ slug: 'brand-knowledge', brand_id: BRAND_ID }), /database unavailable/);
  assert.equal(triggerCalls, 0);
});

test('workflow dispatch failure marks the pre-created job failed', async () => {
  const calls = [];
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    queryFn: async (sql, params) => {
      calls.push({ sql, params });
      return { rows: [] };
    },
    triggerFn: async () => { throw new Error('provider unavailable'); },
  });

  await assert.rejects(dispatch({ slug: 'brand-knowledge', brand_id: BRAND_ID }), /provider unavailable/);
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /INSERT INTO engine_jobs/);
  assert.match(calls[1].sql, /UPDATE engine_jobs SET status = 'failed'/);
  assert.deepEqual(calls[1].params, [JOB_ID, BRAND_ID, 'provider unavailable']);
});

test('failure to mark a job failed is logged without hiding the original dispatch error', async () => {
  const logged = [];
  let dbCalls = 0;
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    queryFn: async () => {
      dbCalls += 1;
      if (dbCalls === 2) throw new Error('database write failed');
      return { rows: [] };
    },
    triggerFn: async () => { throw new Error('provider timeout'); },
    loggerInstance: { error: (...args) => logged.push(args) },
  });

  await assert.rejects(dispatch({ slug: 'brand-knowledge', brand_id: BRAND_ID }), /provider timeout/);
  assert.equal(logged.length, 1);
  assert.match(logged[0][0], /Failed to mark/);
});

test('missing callback secret prevents job creation and webhook dispatch', async () => {
  let dbCalls = 0;
  let triggerCalls = 0;
  const dispatch = createEngineJobDispatcher({
    createJobId: () => JOB_ID,
    getCallbackSecret: () => '',
    queryFn: async () => { dbCalls += 1; },
    triggerFn: async () => { triggerCalls += 1; },
  });

  await assert.rejects(dispatch({ slug: 'brand-knowledge', brand_id: BRAND_ID }), /ENGINE_CALLBACK_SECRET/);
  assert.equal(dbCalls, 0);
  assert.equal(triggerCalls, 0);
});
