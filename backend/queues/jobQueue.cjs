const { Queue } = require('bullmq');
const { createRedisConnection } = require('../config/redis.cjs');
const { getJobTimeout, TIMEOUTS } = require('../config/timeouts.cjs');
const logger = require('../utils/logger.cjs');
const { requireTenantId } = require('../utils/tenantContext.cjs');

let aiJobsQueueInstance = null;

function getQueue() {
  if (!aiJobsQueueInstance) {
    aiJobsQueueInstance = new Queue('ai-jobs', {
      connection: createRedisConnection(),
      defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: 'exponential',
      delay: 3000,
    },
    timeout: TIMEOUTS.DEFAULT_JOB,
    removeOnComplete: {
      count: 1000,
      age: 24 * 3600,
    },
    removeOnFail: {
      count: 5000,
    },
      },
    });
  }
  return aiJobsQueueInstance;
}

async function addJob(jobType, data) {
  const jobId = data?.jobId || `job_${Date.now()}`;

  logger.info(`[JobQueue] ENTER addJob jobType=${jobType}`, {
    jobId,
    metadata: { function: 'addJob', type: 'enter', jobType },
  });

  try {
    // Every producer must attach an explicit tenant before enqueueing. This
    // central guard protects callers beyond the HTTP orchestrator as well.
    const tenantId = requireTenantId(data?.tenant_id);
    const tenantScopedData = { ...data, tenant_id: tenantId };
    const jobTimeout = getJobTimeout(jobType);

    const job = await getQueue().add(jobType, tenantScopedData, {
      jobId: data.jobId || `job_${Date.now()}`,
      timeout: jobTimeout,
    });

    logger.info(`[JobQueue] Job added: ${job.id} (${jobType}, timeout: ${jobTimeout / 1000}s)`, {
      jobId: job.id,
      metadata: { function: 'addJob', type: 'success', jobType, timeout: jobTimeout },
    });

    return {
      success: true,
      jobId: job.id,
      jobType,
    };
  } catch (error) {
    logger.error(`[JobQueue] Error adding job: ${error.message}`, {
      jobId,
      stack: error.stack,
      metadata: { function: 'addJob', type: 'error', jobType },
    });
    return {
      success: false,
      error: error.message,
    };
  }
}

function isJobOwnedByTenant(job, tenantId) {
  let verifiedTenantId;
  try {
    verifiedTenantId = requireTenantId(tenantId);
  } catch (_error) {
    return false;
  }
  if (!job || !job.data) return false;
  try {
    return requireTenantId(job.data.tenant_id) === verifiedTenantId;
  } catch (_error) {
    return false;
  }
}

async function getJobStatus(jobId, tenantId) {
  try {
    tenantId = requireTenantId(tenantId);
  } catch (_error) {
    return { success: false, error: 'Job not found' };
  }
  if (typeof jobId !== 'string' || jobId.length === 0 || jobId.length > 200) {
    return { success: false, error: 'Job not found' };
  }
  logger.info(`[JobQueue] ENTER getJobStatus jobId=${jobId}`, {
    jobId,
    metadata: { function: 'getJobStatus', type: 'enter' },
  });

  try {
    const job = await getQueue().getJob(jobId);

    // Treat another tenant's job as not found; never disclose its payload or result.
    if (!isJobOwnedByTenant(job, tenantId)) {
      logger.warn(`[JobQueue] Job not found: ${jobId}`, {
        jobId,
        metadata: { function: 'getJobStatus', type: 'not_found' },
      });
      return {
        success: false,
        error: 'Job not found',
      };
    }

    const state = await job.getState();

    logger.info(`[JobQueue] Job status retrieved: ${jobId}`, {
      jobId,
      state,
      metadata: { function: 'getJobStatus', type: 'success' },
    });

    return {
      success: true,
      jobId,
      state,
      data: job.data,
      result: job.returnvalue,
      failedReason: job.failedReason,
      progress: job.progress,
    };
  } catch (error) {
    logger.error(`[JobQueue] Error getting job status: ${error.message}`, {
      jobId,
      stack: error.stack,
      metadata: { function: 'getJobStatus', type: 'error' },
    });
    return {
      success: false,
      error: error.message,
    };
  }
}

module.exports = {
  get aiJobsQueue() { return aiJobsQueueInstance; },
  addJob,
  getJobStatus,
  isJobOwnedByTenant,
};