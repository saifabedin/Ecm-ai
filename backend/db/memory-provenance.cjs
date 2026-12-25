'use strict';

const SENTINEL_TENANT_IDS = new Set(['', 'global', 'default']);

function normalizeTenantId(value) {
  if (value === null || value === undefined) throw new Error('A verified tenant identifier is required');
  const normalized = String(value).trim();
  if (SENTINEL_TENANT_IDS.has(normalized.toLowerCase())) {
    throw new Error('Global/default memory is quarantined and cannot be used as tenant context');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(normalized)) throw new Error('Invalid tenant identifier');
  return normalized;
}

// A tenant_id match alone is not provenance. Visibility is allowed only when
// both the request and stored row have concrete, identical tenant identifiers.
function isTenantScopedMemoryVisible(record, requestedTenantId) {
  if (!record || typeof record !== 'object') return false;
  let requested;
  let stored;
  try {
    requested = normalizeTenantId(requestedTenantId);
    stored = normalizeTenantId(record.tenant_id ?? record.tenantId);
  } catch {
    return false;
  }
  return stored === requested;
}

function hasTrustedTenantOwnershipEvidence(evidence, tenantId) {
  if (!evidence || typeof evidence !== 'object') return false;
  let expected;
  try { expected = normalizeTenantId(tenantId); } catch { return false; }
  return evidence.tenantId === expected &&
    typeof evidence.sourceRef === 'string' && evidence.sourceRef.trim().length > 0 &&
    typeof evidence.verifiedBy === 'string' && evidence.verifiedBy.trim().length > 0 &&
    typeof evidence.verifiedAt === 'string' && !Number.isNaN(Date.parse(evidence.verifiedAt));
}

function hasApprovedPlatformGlobalProvenance(evidence) {
  if (!evidence || typeof evidence !== 'object') return false;
  const sourceRef = typeof evidence.sourceRef === 'string' && evidence.sourceRef.trim().length > 0;
  const reviewer = typeof evidence.verifiedBy === 'string' && evidence.verifiedBy.trim().length > 0;
  const approver = typeof evidence.approvedBy === 'string' && evidence.approvedBy.trim().length > 0;
  const timestamp = typeof evidence.verifiedAt === 'string' && !Number.isNaN(Date.parse(evidence.verifiedAt));
  return evidence.classification === 'non_customer_platform_knowledge' &&
    evidence.customerDataExcluded === true && sourceRef && reviewer && approver &&
    evidence.verifiedBy !== evidence.approvedBy && timestamp;
}

function classifyMemoryProvenance({ tenantId, evidence } = {}) {
  if (tenantId === undefined || tenantId === null || String(tenantId).trim() === '') {
    return { status: 'quarantined', reason: 'missing_or_global_tenant' };
  }
  if (SENTINEL_TENANT_IDS.has(String(tenantId).trim().toLowerCase())) {
    if (String(tenantId).trim().toLowerCase() === 'global' && hasApprovedPlatformGlobalProvenance(evidence)) {
      return { status: 'approved_platform_global' };
    }
    return { status: 'quarantined', reason: 'missing_or_global_tenant' };
  }
  if (hasTrustedTenantOwnershipEvidence(evidence, tenantId)) {
    return { status: 'tenant_owned', tenantId: normalizeTenantId(tenantId) };
  }
  return { status: 'quarantined', reason: 'trusted_provenance_missing' };
}

module.exports = {
  normalizeTenantId,
  isTenantScopedMemoryVisible,
  hasTrustedTenantOwnershipEvidence,
  hasApprovedPlatformGlobalProvenance,
  classifyMemoryProvenance,
};
