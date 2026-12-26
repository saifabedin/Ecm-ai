'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pingEngine, pingAllEngines, resolveWebhookUrl, ALL_ENGINE_SLUGS } = require('../src/utils/n8n');

function withEnv(values, handler) {
  const previous = {};
  for (const key of Object.keys(values)) {
    previous[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try {
    return handler();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('engine health check never POSTs to an execution webhook', async () => {
  const result = await withEnv({
    N8N_BASE_URL: 'https://n8n.example.test',
    N8N_WEBHOOK_BASE_URL: undefined,
  }, () => pingEngine('brand-knowledge'));

  assert.equal(result.slug, 'brand-knowledge');
  assert.equal(result.status, 'unverified');
  assert.match(result.error, /webhook was not invoked/);
  assert.equal(Object.hasOwn(result, 'webhook_url'), false);
});

test('engine health check reports unconfigured when no n8n base URL exists', async () => {
  const result = await withEnv({
    N8N_BASE_URL: undefined,
    N8N_WEBHOOK_BASE_URL: undefined,
  }, () => pingEngine('brand-knowledge'));

  assert.equal(result.status, 'unconfigured');
  assert.match(result.error, /N8N_BASE_URL is not configured/);
});

test('engine health check rejects unknown slugs without network activity', async () => {
  const result = await withEnv({
    N8N_BASE_URL: 'https://n8n.example.test',
  }, () => pingEngine('unknown-engine'));

  assert.equal(result.status, 'error');
  assert.match(result.error, /Unknown engine slug/);
});

test('all-engine health summary reports unverified instead of false success', async () => {
  const result = await withEnv({
    N8N_BASE_URL: 'https://n8n.example.test',
    N8N_WEBHOOK_BASE_URL: undefined,
  }, () => pingAllEngines());

  assert.equal(result.summary.total, ALL_ENGINE_SLUGS.length);
  assert.equal(result.summary.ok, 0);
  assert.equal(result.summary.error, 0);
  assert.equal(result.summary.unverified, ALL_ENGINE_SLUGS.length);
  assert.equal(result.summary.unconfigured, 0);
  assert.ok(result.engines.every(engine => engine.status === 'unverified'));
});


test('n8n webhook URL resolution avoids duplicate webhook path segments', () => {
  const fromWebhookBase = withEnv({
    N8N_BASE_URL: undefined,
    N8N_WEBHOOK_BASE_URL: 'https://n8n.example.test/webhook/',
  }, () => resolveWebhookUrl('brand-knowledge'));
  assert.equal(fromWebhookBase, 'https://n8n.example.test/webhook/engine-1');

  const fromRootBase = withEnv({
    N8N_BASE_URL: 'https://n8n.example.test/',
    N8N_WEBHOOK_BASE_URL: undefined,
  }, () => resolveWebhookUrl('brand-knowledge'));
  assert.equal(fromRootBase, 'https://n8n.example.test/webhook/engine-1');
});

test('n8n webhook URL resolution rejects invalid protocols and unknown engines', () => {
  assert.throws(() => withEnv({
    N8N_BASE_URL: 'javascript:alert(1)',
    N8N_WEBHOOK_BASE_URL: undefined,
  }, () => resolveWebhookUrl('brand-knowledge')), /HTTP\(S\) URL/);

  assert.throws(() => withEnv({
    N8N_BASE_URL: 'https://n8n.example.test',
  }, () => resolveWebhookUrl('not-an-engine')), /Unknown engine slug/);
});
