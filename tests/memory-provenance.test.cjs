'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTenantId,
  isTenantScopedMemoryVisible,
  hasTrustedTenantOwnershipEvidence,
  hasApprovedPlatformGlobalProvenance,
  classifyMemoryProvenance,
} = require('../backend/db/memory-provenance.cjs');

test('memory provenance rejects null, blank, global and default tenant context', () => {
  for (const value of [null, undefined, '', '   ', 'global', ' GLOBAL ', 'default', ' Default ']) {
    assert.throws(() => normalizeTenantId(value));
  }
});

test('tenant memory visibility requires exact concrete tenant match', () => {
  assert.equal(isTenantScopedMemoryVisible({ tenant_id: 'tenant-a' }, 'tenant-a'), true);
  assert.equal(isTenantScopedMemoryVisible({ tenant_id: 'tenant-b' }, 'tenant-a'), false);
  assert.equal(isTenantScopedMemoryVisible({ tenant_id: 'global' }, 'tenant-a'), false);
  assert.equal(isTenantScopedMemoryVisible({ tenant_id: ' default ' }, 'tenant-a'), false);
  assert.equal(isTenantScopedMemoryVisible({ tenant_id: null }, 'tenant-a'), false);
});

test('tenant ownership needs trusted source, verifier and timestamp evidence', () => {
  const evidence = {
    tenantId: 'tenant-a',
    sourceRef: 'audit://signed-owner-ticket/123',
    verifiedBy: 'security-reviewer',
    verifiedAt: '2026-12-25T00:00:00Z',
  };
  assert.equal(hasTrustedTenantOwnershipEvidence(evidence, 'tenant-a'), true);
  assert.equal(hasTrustedTenantOwnershipEvidence(evidence, 'tenant-b'), false);
  assert.equal(hasTrustedTenantOwnershipEvidence({ ...evidence, sourceRef: '' }, 'tenant-a'), false);
  assert.equal(hasTrustedTenantOwnershipEvidence({ ...evidence, verifiedBy: '' }, 'tenant-a'), false);
});

test('platform-global provenance requires non-customer classification and two-person approval', () => {
  const evidence = {
    classification: 'non_customer_platform_knowledge',
    customerDataExcluded: true,
    sourceRef: 'docs://public-platform-spec/123',
    verifiedBy: 'reviewer-a',
    approvedBy: 'approver-b',
    verifiedAt: '2026-12-25T00:00:00Z',
  };
  assert.equal(hasApprovedPlatformGlobalProvenance(evidence), true);
  assert.equal(hasApprovedPlatformGlobalProvenance({ ...evidence, customerDataExcluded: false }), false);
  assert.equal(hasApprovedPlatformGlobalProvenance({ ...evidence, approvedBy: 'reviewer-a' }), false);
  assert.equal(hasApprovedPlatformGlobalProvenance({ ...evidence, classification: 'customer_context' }), false);
  assert.equal(classifyMemoryProvenance({ tenantId: 'global', evidence }).status, 'approved_platform_global');
  assert.equal(classifyMemoryProvenance({ tenantId: 'global', evidence: { ...evidence, approvedBy: 'reviewer-a' } }).status, 'quarantined');
});

test('unverified legacy and global records remain quarantined', () => {
  assert.deepEqual(classifyMemoryProvenance({ tenantId: 'global' }), {
    status: 'quarantined', reason: 'missing_or_global_tenant'
  });
  assert.deepEqual(classifyMemoryProvenance({ tenantId: 'brandX' }), {
    status: 'quarantined', reason: 'trusted_provenance_missing'
  });
  assert.equal(classifyMemoryProvenance({
    tenantId: 'tenant-a',
    evidence: {
      tenantId: 'tenant-a', sourceRef: 'ticket://123',
      verifiedBy: 'reviewer-a', verifiedAt: '2026-12-25T00:00:00Z'
    }
  }).status, 'tenant_owned');
  assert.equal(classifyMemoryProvenance({
    evidence: {
      classification: 'non_customer_platform_knowledge', customerDataExcluded: true,
      sourceRef: 'docs://123', verifiedBy: 'reviewer-a', approvedBy: 'approver-b',
      verifiedAt: '2026-12-25T00:00:00Z'
    }
  }).status, 'quarantined');
});
