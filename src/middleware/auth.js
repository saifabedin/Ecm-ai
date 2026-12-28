'use strict';

const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { createError } = require('../utils/response');
const logger = require('../utils/logger');

async function authenticateJWT(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(createError('UNAUTHORIZED', 'Missing or invalid Authorization header', 401));
  }

  try {
    if (!process.env.JWT_SECRET) {
      return next(createError('AUTH_CONFIG_ERROR', 'Authentication service is not configured', 500));
    }
    if (!pool) {
      return next(createError('AUTH_UNAVAILABLE', 'Authentication database is unavailable', 503));
    }

    const payload = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(payload.user_id || '') || !uuidPattern.test(payload.brand_id || '')) {
      return next(createError('INVALID_TOKEN', 'Access token is invalid', 401));
    }

    // JWT proves possession of a signed session, but mutable authorization
    // attributes must come from the database so role changes take effect now.
    const result = await pool.query(
      `SELECT u.user_id, u.brand_id, u.email, u.role,
              b.name AS brand_name, b.business_name, b.onboarding_complete
       FROM users u
       INNER JOIN brands b ON b.brand_id = u.brand_id
       WHERE u.user_id = $1 AND u.brand_id = $2 AND b.is_active = TRUE`,
      [payload.user_id, payload.brand_id]
    );

    if (!result.rows.length) {
      return next(createError('SESSION_REVOKED', 'This account or workspace is no longer active', 401));
    }

    req.user = { ...payload, ...result.rows[0] };
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(createError('TOKEN_EXPIRED', 'Access token has expired', 401));
    }
    if (err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
      return next(createError('INVALID_TOKEN', 'Access token is invalid', 401));
    }
    logger.error('JWT identity verification failed', { error: err.message });
    return next(createError('AUTH_UNAVAILABLE', 'Unable to verify the current session', 503));
  }
}

function requireAdmin(req, _res, next) {
  if (!req.user || !['admin', 'super_admin'].includes(req.user.role)) {
    return next(createError('FORBIDDEN', 'Admin role required', 403));
  }
  next();
}

module.exports = { authenticateJWT, requireAdmin };
