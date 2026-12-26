const { Router } = require('express');
const { authenticateJWT } = require('../../middleware/auth');
const { requireBrandId, verifyBrandOwnership } = require('../../middleware/brandId');

const router = Router();

// Database migrations are an operational change, not a tenant API action.
// Keep this endpoint fail-closed until a separately approved migration workflow
// with explicit operator authorization and recovery controls exists.
router.use(
  authenticateJWT,
  requireBrandId,
  verifyBrandOwnership,
  (_req, res) => res.status(503).json({
    success: false,
    error: 'Database migration endpoint is disabled pending reviewed operator-only migration controls',
  })
);

module.exports = router;
