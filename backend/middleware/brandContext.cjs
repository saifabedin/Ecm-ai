'use strict';

const { requireTenantId } = require('../utils/tenantContext.cjs');

// Tenant context must come from the verified JWT, never caller-controlled headers.
function attachBrandContext(req, res, next) {
  try {
    req.brandId = requireTenantId(req.user?.tenant_id);
    next();
  } catch (_error) {
    return res.status(403).json({ success: false, error: 'Verified tenant context required' });
  }
}

module.exports = { attachBrandContext };
