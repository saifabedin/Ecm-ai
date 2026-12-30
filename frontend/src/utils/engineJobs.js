import { apiFetch } from './api.js'

const ENGINE_SLUGS = new Set([
  'brand-knowledge',
  'market-intelligence',
  'strategy-planning',
  'content-generation',
  'image-generation',
  'video-generation',
  'publishing-spider',
  'ads-management',
  'campaign-creator',
  'daily-performance',
  'campaign-activate',
  'perf-tracking',
  'optimization-spider',
  'orchestrator-brain',
])

function assertEngineSlug(slug) {
  if (!ENGINE_SLUGS.has(slug)) throw new Error('Unsupported engine.')
}

export async function startEngineJob(slug, input = {}, options = {}) {
  assertEngineSlug(slug)
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Engine input must be a JSON object.')
  }
  const result = await apiFetch('/api/engines/' + slug + '/run', {
    method: 'POST',
    body: JSON.stringify({ input, options }),
  })
  if (!result.job_id) throw new Error('The engine did not return a job ID.')
  return result
}

export async function getEngineJob(slug, jobId) {
  assertEngineSlug(slug)
  if (typeof jobId !== 'string' || !jobId) throw new Error('A job ID is required.')
  return apiFetch('/api/engines/' + slug + '/status/' + encodeURIComponent(jobId))
}

export async function waitForEngineJob(slug, jobId, {
  maxAttempts = 60,
  intervalMs = 3000,
  onProgress,
} = {}) {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 600) {
    throw new Error('Invalid job polling limit.')
  }
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 250 || intervalMs > 30000) {
    throw new Error('Invalid job polling interval.')
  }

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const job = await getEngineJob(slug, jobId)
    if (typeof onProgress === 'function') onProgress(job, attempt + 1)
    if (job.status === 'done') return job
    if (job.status === 'failed') {
      throw new Error(job.error || 'The engine job failed.')
    }
    if (!['queued', 'running'].includes(job.status)) {
      throw new Error('The engine returned an unknown job status.')
    }
    if (attempt < maxAttempts - 1) {
      await new Promise(resolve => setTimeout(resolve, intervalMs))
    }
  }
  throw new Error('The job is taking longer than expected. Check engine activity before retrying.')
}
