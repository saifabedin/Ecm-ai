const SESSION_AUTH_ERROR_CODES = new Set([
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
  'INVALID_TOKEN',
  'SESSION_REVOKED',
]);

export function isSessionAuthenticationFailure(errorCode) {
  return SESSION_AUTH_ERROR_CODES.has(errorCode);
}
