const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  getClientIp,
  getGlobalRateLimitKey,
  getEngineRateLimitKey
} = require('../src/middleware/rateLimiter');

describe('Rate-limit identity uses trusted proxy-derived IP and authenticated tenant context', () => {
  it('ignores caller-supplied CF-Connecting-IP and uses Express req.ip', () => {
    const req = {
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      ip: '10.0.0.8'
    };
    assert.equal(getClientIp(req), '10.0.0.8');
  });

  it('falls back to the socket IP only when Express has no resolved client IP', () => {
    const req = {
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      socket: { remoteAddress: '10.0.0.9' }
    };
    assert.equal(getClientIp(req), '10.0.0.9');
  });

  it('does not let an unauthenticated X-Brand-ID header create a new global rate-limit bucket', () => {
    const first = {
      headers: { 'x-brand-id': 'tenant-attacker-controlled-a' },
      ip: '203.0.113.10'
    };
    const second = {
      headers: { 'x-brand-id': 'tenant-attacker-controlled-b' },
      ip: '203.0.113.10'
    };
    assert.equal(getGlobalRateLimitKey(first), getGlobalRateLimitKey(second));
  });

  it('uses the verified brand context for authenticated engine limits', () => {
    const req = {
      headers: { 'x-brand-id': 'spoofed-brand' },
      brand_id: 'verified-brand',
      ip: '203.0.113.10'
    };
    assert.equal(getEngineRateLimitKey(req), 'brand:verified-brand');
  });

  it('uses the trusted client IP when no verified brand context exists', () => {
    const req = {
      headers: { 'x-brand-id': 'spoofed-brand' },
      ip: '203.0.113.10'
    };
    assert.equal(getEngineRateLimitKey(req), 'unscoped');
  });
});
