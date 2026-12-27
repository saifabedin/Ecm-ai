'use strict';

function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function createCorsOptions(env = process.env) {
  const configuredOrigins = new Set(
    [
      normalizeOrigin(env.FRONTEND_URL),
      normalizeOrigin(env.OAUTH_FRONTEND_URL),
      ...(typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS.split(',').map(normalizeOrigin) : []),
    ].filter(Boolean)
  );
  const allowAnyOriginInDevelopment = env.NODE_ENV === 'development' && configuredOrigins.size === 0;

  return {
    origin(origin, callback) {
      // Non-browser clients do not send Origin and are not governed by CORS.
      if (!origin) return callback(null, true);
      if (configuredOrigins.has(origin) || allowAnyOriginInDevelopment) {
        return callback(null, true);
      }
      // Deny CORS access without turning a normal request into an application error.
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'x-brand-id'],
  };
}

module.exports = { createCorsOptions, normalizeOrigin };
