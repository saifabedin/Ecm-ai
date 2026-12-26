'use strict';

const { requireTenantId } = require('../utils/tenantContext.cjs');

/**
 * Build the only tenant context the worker is allowed to pass downstream.
 * Validate before logging, database writes, agent execution, or vault capture.
 */
function createWorkerJobContext(job) {
  if (!job || !job.data || typeof job.data !== 'object' || Array.isArray(job.data)) {
    throw new Error('A verified tenant identifier is required');
  }

  const { tenant_id, ...dataWithoutTenant } = job.data;
  const tenantId = requireTenantId(tenant_id);
  const jobId = job.id;
  if (jobId === undefined || jobId === null || String(jobId).trim() === '') {
    throw new Error('A valid queue job identifier is required');
  }

  const jobType = job.name;
  if (typeof jobType !== 'string' || !jobType.trim()) {
    throw new Error('A valid queue job type is required');
  }

  const correlationId = dataWithoutTenant.correlationId || `corr_${jobId}`;
  return {
    tenantId,
    jobId: String(jobId),
    jobType,
    correlationId,
    data: { ...dataWithoutTenant, tenant_id: tenantId, correlationId },
  };
}

function createWorkerFailureLog(context, error) {
  if (!context || !context.tenantId) {
    throw new Error('A verified tenant context is required for failure logging');
  }
  return {
    job_id: context.jobId,
    job_type: context.jobType,
    tenant_id: context.tenantId,
    status: 'failed',
    input: context.data,
    error: error instanceof Error ? error.message : String(error),
  };
}

function createTenantScopedProcessor(handler) {
  if (typeof handler !== 'function') {
    throw new TypeError('A worker job handler is required');
  }
  return async function processTenantScopedJob(job) {
    const context = createWorkerJobContext(job);
    return handler(job, context);
  };
}

module.exports = {
  createWorkerJobContext,
  createWorkerFailureLog,
  createTenantScopedProcessor,
};
