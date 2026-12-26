const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { shouldSkipGlobalRateLimit } = require('../src/middleware/rateLimiter');

describe('Global rate-limit exclusions', () => {
  it('does not rate-limit platform health checks', () => {
    assert.equal(shouldSkipGlobalRateLimit({ path: '/health' }), true);
  });

  it('keeps authenticated internal engine callbacks excluded', () => {
    assert.equal(shouldSkipGlobalRateLimit({ path: '/api/internal/engine-callback' }), true);
  });

  it('continues rate-limiting ordinary API routes', () => {
    assert.equal(shouldSkipGlobalRateLimit({ path: '/api/auth/login' }), false);
  });
});
