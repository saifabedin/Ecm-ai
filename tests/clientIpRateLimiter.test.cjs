const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  getClientIp,
  getGlobalRateLimitKey,
  getEngineRateLimitKey
} = require('../src/middleware/rateLimiter');

describe('Client IP rate-limit keys behind Render', () => {
  it('uses a valid CF-Connecting-IP value instead of the shared proxy IP', () => {
    const req = {
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      ip: '10.0.0.8'
    };
    assert.equal(getClientIp(req), '203.0.113.10');
  });

  it('ignores an invalid forwarded IP and falls back to the socket IP', () => {
    const req = {
      headers: { 'cf-connecting-ip': 'not-an-ip' },
      ip: '10.0.0.8'
    };
    assert.equal(getClientIp(req), '10.0.0.8');
  });

  it('keeps brand-scoped global limits keyed by brand ID', () => {
    const req = {
      headers: { 'x-brand-id': 'brand-123', 'cf-connecting-ip': '203.0.113.10' },
      ip: '10.0.0.8'
    };
    assert.equal(getGlobalRateLimitKey(req), 'brand-123');
  });

  it('uses the real client IP for global requests without a brand ID', () => {
    const req = {
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      ip: '10.0.0.8'
    };
    assert.equal(getGlobalRateLimitKey(req), '203.0.113.10');
  });

  it('uses the real client IP for engine requests without a brand ID', () => {
    const req = {
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      ip: '10.0.0.8'
    };
    assert.equal(getEngineRateLimitKey(req), '203.0.113.10');
  });
});
