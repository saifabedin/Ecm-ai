'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  pingEngine,
  pingAllEngines,
  resolveWebhookUrl,
  ALL_ENGINE_SLUGS
} = require('../src/utils/engineWebhook');

const SECRET = 'engine-webhook-test-secret-at-least-32-characters';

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

const configured = JSON.stringify({
  'brand-knowledge': 'https://flows.example.test/hooks/brand-knowledge'
});

test('health check never invokes an execution webhook', async () => {
  const result = await withEnv({
    ENGINE_WEBHOOKS_JSON: configured,
    ENGINE_WEBHOOK_SECRET: SECRET
  }, () => pingEngine('brand-knowledge'));

  assert.equal(result.slug, 'brand-knowledge');
  assert.equal(result.status, 'unverified');
  assert.match(result.error, /execution URL was not invoked/);
});

test('health check reports unconfigured when the webhook map is missing', async () => {
  const result = await withEnv({
    ENGINE_WEBHOOKS_JSON: undefined,
    ENGINE_WEBHOOK_SECRET: SECRET
  }, () => pingEngine('brand-knowledge'));

  assert.equal(result.status, 'unconfigured');
  assert.match(result.error, /ENGINE_WEBHOOKS_JSON is not configured/);
});

test('health check reports unconfigured when a slug has no configured URL', async () => {
  const result = await withEnv({
    ENGINE_WEBHOOKS_JSON: JSON.stringify({}),
    ENGINE_WEBHOOK_SECRET: SECRET
  }, () => pingEngine('brand-knowledge'));

  assert.equal(result.status, 'unconfigured');
  assert.match(result.error, /No webhook URL is configured/);
});

test('health check rejects unknown slugs without network activity', async () => {
  const result = await withEnv({
    ENGINE_WEBHOOKS_JSON: configured,
    ENGINE_WEBHOOK_SECRET: SECRET
  }, () => pingEngine('unknown-engine'));

  assert.equal(result.status, 'error');
  assert.match(result.error, /Unknown engine slug/);
});

test('all-engine health summary reports unverified instead of false success', async () => {
  const result = await withEnv({
    ENGINE_WEBHOOKS_JSON: configured,
    ENGINE_WEBHOOK_SECRET: SECRET
  }, () => pingAllEngines());

  assert.equal(result.summary.total, ALL_ENGINE_SLUGS.length);
  assert.equal(result.summary.ok, 0);
  assert.equal(result.summary.error, 0);
  assert.equal(result.summary.unverified, 1);
  assert.equal(result.summary.unconfigured, ALL_ENGINE_SLUGS.length - 1);
  assert.ok(result.engines.every(engine => ['unverified', 'unconfigured'].includes(engine.status)));
});

test('webhook URL resolution uses the exact per-engine configured URL', () => {
  const url = withEnv({
    ENGINE_WEBHOOKS_JSON: configured,
    NODE_ENV: 'test'
  }, () => resolveWebhookUrl('brand-knowledge'));
  assert.equal(url, 'https://flows.example.test/hooks/brand-knowledge');
});

test('webhook URL resolution rejects invalid protocols and unknown engines', () => {
  assert.throws(() => withEnv({
    ENGINE_WEBHOOKS_JSON: JSON.stringify({ 'brand-knowledge': 'javascript:alert(1)' })
  }, () => resolveWebhookUrl('brand-knowledge')), /HTTP\(S\)/);

  assert.throws(() => withEnv({
    ENGINE_WEBHOOKS_JSON: configured
  }, () => resolveWebhookUrl('not-an-engine')), /Unknown engine slug/);
});

test('webhook map rejects malformed JSON and unknown engine keys', () => {
  assert.throws(() => withEnv({
    ENGINE_WEBHOOKS_JSON: '{bad-json'
  }, () => resolveWebhookUrl('brand-knowledge')), /valid JSON/);

  assert.throws(() => withEnv({
    ENGINE_WEBHOOKS_JSON: JSON.stringify({ 'unknown-engine': 'https://flows.example.test/hook' })
  }, () => resolveWebhookUrl('brand-knowledge')), /unknown engine slug/);
});

test('health check requires a webhook secret without invoking the workflow', async () => {
  const result = await withEnv({
    ENGINE_WEBHOOKS_JSON: configured,
    ENGINE_WEBHOOK_SECRET: undefined
  }, () => pingEngine('brand-knowledge'));

  assert.equal(result.status, 'unconfigured');
  assert.match(result.error, /ENGINE_WEBHOOK_SECRET/);
});
