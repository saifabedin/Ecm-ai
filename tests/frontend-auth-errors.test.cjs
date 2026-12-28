const test = require('node:test');
const assert = require('node:assert/strict');

test('only application JWT errors invalidate the FixMyLeads session', async () => {
  const { isSessionAuthenticationFailure } = await import('../frontend/src/utils/authErrors.js');

  assert.equal(isSessionAuthenticationFailure('UNAUTHORIZED'), true);
  assert.equal(isSessionAuthenticationFailure('TOKEN_EXPIRED'), true);
  assert.equal(isSessionAuthenticationFailure('INVALID_TOKEN'), true);\n  assert.equal(isSessionAuthenticationFailure('SESSION_REVOKED'), true);

  assert.equal(isSessionAuthenticationFailure('META_REAUTH_REQUIRED'), false);
  assert.equal(isSessionAuthenticationFailure('META_CAMPAIGNS_FAILED'), false);
  assert.equal(isSessionAuthenticationFailure('INVALID_CREDENTIALS'), false);
  assert.equal(isSessionAuthenticationFailure(undefined), false);
});
