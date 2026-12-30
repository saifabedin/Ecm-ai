'use strict';

const { Router } = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { promisify } = require('util');
const { pool } = require('../config/db');
const logger = require('../utils/logger');
const { success, createError } = require('../utils/response');
const { authenticateJWT } = require('../middleware/auth');
const { authRateLimiter } = require('../middleware/rateLimiter');

const router = Router();
const scryptAsync = promisify(crypto.scrypt);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const BCRYPT_SHA256_PREFIX = 'bcrypt-sha256:';

function validatePassword(password) {
  return typeof password === 'string' &&
    password.length >= MIN_PASSWORD_LENGTH &&
    password.length <= MAX_PASSWORD_LENGTH;
}

function createAccessToken(user) {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  return jwt.sign(
    { user_id: user.user_id, brand_id: user.brand_id, role: user.role },
    process.env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: process.env.JWT_EXPIRY || process.env.JWT_EXPIRES_IN || '24h'
    }
  );
}

async function hashPassword(password) {
  // bcrypt truncates inputs after 72 bytes. Hash to a fixed-length SHA-256
  // digest first so the full validated password contributes to the bcrypt hash.
  const digest = crypto.createHash('sha256').update(password, 'utf8').digest('hex');
  return BCRYPT_SHA256_PREFIX + await bcrypt.hash(digest, 12);
}

async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  if (storedHash.startsWith(BCRYPT_SHA256_PREFIX)) {
    const digest = crypto.createHash('sha256').update(password, 'utf8').digest('hex');
    return bcrypt.compare(digest, storedHash.slice(BCRYPT_SHA256_PREFIX.length));
  }
  // Legacy raw bcrypt cannot distinguish passwords sharing the first 72 bytes.
  // Reject oversized inputs rather than silently authenticating a truncated value.
  if (/^\$2[aby]\$/.test(storedHash)) {
    if (Buffer.byteLength(password, 'utf8') > 72) return false;
    return bcrypt.compare(password, storedHash);
  }

  // Legacy local seed format: scrypt:<salt>:<hex digest>.
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  if (!/^[a-f0-9]+$/i.test(hashHex) || hashHex.length % 2 !== 0) return false;

  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(password, salt, expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function publicUser(row) {
  return {
    id: row.user_id,
    user_id: row.user_id,
    name: row.business_name || row.brand_name || row.name || '',
    email: row.email,
    role: row.role,
    brand_id: row.brand_id,
    onboarding_complete: Boolean(row.onboarding_complete)
  };
}

router.post('/register', authRateLimiter, async (req, res, next) => {
  const body = req.body || {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const suppliedName = body.brand_name || body.name;
  const brandName = typeof suppliedName === 'string' ? suppliedName.trim() : '';
  const password = body.password;

  if (!email || !EMAIL_RE.test(email) || email.length > 254) {
    return next(createError('VALIDATION_ERROR', 'A valid email address is required', 400));
  }
  if (!brandName || brandName.length > 255) {
    return next(createError('VALIDATION_ERROR', 'Business name is required and must be under 256 characters', 400));
  }
  if (!validatePassword(password)) {
    return next(createError('VALIDATION_ERROR', 'Password must be between 8 and 128 characters', 400));
  }
  if (!pool) return next(createError('AUTH_UNAVAILABLE', 'Authentication database is unavailable', 503));
  if (!process.env.JWT_SECRET) return next(createError('AUTH_CONFIG_ERROR', 'Authentication service is not configured', 500));

  let client;
  let transactionOpen = false;
  try {
    const passwordHash = await hashPassword(password);
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;

    const brandResult = await client.query(
      'INSERT INTO brands (name, business_name) VALUES ($1, $1) RETURNING brand_id, name, onboarding_complete',
      [brandName]
    );
    const brand = brandResult.rows[0];
    const userResult = await client.query(
      "INSERT INTO users (brand_id, email, password_hash, role) VALUES ($1, $2, $3, 'admin') RETURNING user_id, email, brand_id, role",
      [brand.brand_id, email, passwordHash]
    );
    const user = {
      ...userResult.rows[0],
      brand_name: brand.name,
      business_name: brandName,
      onboarding_complete: brand.onboarding_complete
    };

    await client.query('COMMIT');
    transactionOpen = false;
    return success(res, {
      brand_id: user.brand_id,
      engine_id: null,
      token: createAccessToken(user),
      user: publicUser(user)
    }, 201);
  } catch (error) {
    if (transactionOpen && client) await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') {
      return next(createError('EMAIL_ALREADY_REGISTERED', 'An account with this email already exists', 409));
    }
    logger.error('Registration failed', { error: error.message });
    return next(createError('REGISTER_FAILED', 'Registration could not be completed', 500));
  } finally {
    if (client) client.release();
  }
});

router.post('/login', authRateLimiter, async (req, res, next) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = req.body.password;

  if (!email || typeof password !== 'string' || !password) return next(createError('VALIDATION_ERROR', 'email and password are required', 400));
  if (!pool) return next(createError('AUTH_UNAVAILABLE', 'Authentication database is unavailable', 503));
  if (!process.env.JWT_SECRET) return next(createError('AUTH_CONFIG_ERROR', 'Authentication service is not configured', 500));

  try {
    const result = await pool.query(
      `SELECT u.user_id, u.email, u.brand_id, u.role, u.password_hash,
              b.name AS brand_name, b.business_name, b.onboarding_complete
       FROM users u
       INNER JOIN brands b ON b.brand_id = u.brand_id
       WHERE u.email = $1 AND b.is_active = TRUE`,
      [email]
    );

    if (!result.rows.length) return next(createError('INVALID_CREDENTIALS', 'Invalid email or password', 401));

    const user = result.rows[0];
    if (!(await verifyPassword(password, user.password_hash))) {
      return next(createError('INVALID_CREDENTIALS', 'Invalid email or password', 401));
    }

    // Upgrade legacy scrypt and raw bcrypt hashes after a successful login.
    if (user.password_hash.startsWith('scrypt:') || /^\$2[aby]\$/.test(user.password_hash)) {
      const upgradedHash = await hashPassword(password);
      await pool.query(
        'UPDATE users SET password_hash = $1 WHERE user_id = $2 AND password_hash = $3',
        [upgradedHash, user.user_id, user.password_hash]
      );
    }

    return success(res, {
      brand_id: user.brand_id,
      engine_id: null,
      token: createAccessToken(user),
      user: publicUser(user)
    });
  } catch (error) {
    logger.error('Login failed', { error: error.message });
    return next(createError('AUTH_FAILED', 'Unable to sign in right now', 500));
  }
});

router.get('/me', authenticateJWT, (req, res) => {
  return success(res, { user: publicUser(req.user) });
});

router.post('/change-password', authenticateJWT, async (req, res, next) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || !currentPassword || !validatePassword(newPassword)) {
    return next(createError('VALIDATION_ERROR', 'Current password and a new password of 8–128 characters are required', 400));
  }
  if (!pool) return next(createError('AUTH_UNAVAILABLE', 'Authentication database is unavailable', 503));

  try {
    const result = await pool.query(
      'SELECT user_id, password_hash FROM users WHERE user_id = $1 AND brand_id = $2',
      [req.user.user_id, req.user.brand_id]
    );
    if (!result.rows.length) return next(createError('USER_NOT_FOUND', 'User account was not found', 404));

    const user = result.rows[0];
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
      return next(createError('INVALID_CREDENTIALS', 'Current password is incorrect', 401));
    }

    const passwordHash = await hashPassword(newPassword);
    await pool.query(
      'UPDATE users SET password_hash = $1 WHERE user_id = $2 AND brand_id = $3',
      [passwordHash, req.user.user_id, req.user.brand_id]
    );
    return success(res, { message: 'Password changed successfully' });
  } catch (error) {
    logger.error('Password change failed', { error: error.message });
    return next(createError('PASSWORD_CHANGE_FAILED', 'Password could not be changed', 500));
  }
});

module.exports = router;
module.exports.hashPassword = hashPassword;
module.exports.verifyPassword = verifyPassword;
