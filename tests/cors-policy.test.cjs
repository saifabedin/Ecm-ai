'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCorsOptions, normalizeOrigin } = require('../src/middleware/corsPolicy');

function checkOrigin(options, origin) {
  return new Promise((resolve, reject) => {
    options.origin(origin, (error, allowed) => {
      if (error) reject(error);
      else resolve(allowed);
    });
  });
}

test('production CORS allows only configured frontend and allowlist origins', async () => {
  const options = createCorsOptions({
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://app.example.test',
    ALLOWED_ORIGINS: 'https://admin.example.test, https://ops.example.test',
  });

  assert.equal(await checkOrigin(options, 'https://app.example.test'), true);
  assert.equal(await checkOrigin(options, 'https://admin.example.test'), true);
  assert.equal(await checkOrigin(options, 'https://ops.example.test'), true);
  assert.equal(await checkOrigin(options, 'https://attacker.example'), false);
});

test('production CORS includes the canonical OAuth frontend origin', async () => {
  const options = createCorsOptions({
    NODE_ENV: 'production',
    OAUTH_FRONTEND_URL: 'https://staging.example.test',
  });
  assert.equal(await checkOrigin(options, 'https://staging.example.test'), true);
});

test('production CORS denies browser origins when no allowlist is configured', async () => {
  const options = createCorsOptions({ NODE_ENV: 'production' });
  assert.equal(await checkOrigin(options, 'https://attacker.example'), false);
});

test('development CORS remains usable without explicit origins', async () => {
  const options = createCorsOptions({ NODE_ENV: 'development' });
  assert.equal(await checkOrigin(options, 'http://localhost:5173'), true);
  assert.equal(await checkOrigin(options, 'https://preview.example.test'), true);
});

test('requests without an Origin header remain usable for non-browser clients', async () => {
  const options = createCorsOptions({ NODE_ENV: 'production' });
  assert.equal(await checkOrigin(options, undefined), true);
});

test('origin normalization rejects invalid and non-http protocols', () => {
  assert.equal(normalizeOrigin('https://app.example.test/path'), 'https://app.example.test');
  assert.equal(normalizeOrigin('javascript:alert(1)'), null);
  assert.equal(normalizeOrigin('not a url'), null);
  assert.equal(normalizeOrigin(' '), null);
});


test('unspecified NODE_ENV fails closed for browser origins', async () => {
  const options = createCorsOptions({});
  assert.equal(await checkOrigin(options, 'https://attacker.example'), false);
});
