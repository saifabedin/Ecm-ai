const SESSION_AUTH_ERROR_CODES = new Set([
  'UNAUTHORIZED',
  'TOKEN_EXPIRED',
  'INVALID_TOKEN',
]);

export function isSessionAuthenticationFailure(errorCode) {
  return SESSION_AUTH_ERROR_CODES.has(errorCode);
}
