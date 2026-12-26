const fs = require('fs');
const path = require('path');
const { requireTenantId } = require('../utils/tenantContext.cjs');

const CAPTURE_STATE_DIR = '/tmp/ecm-knowledge-brain';

function ensureStateDir() {
  if (!fs.existsSync(CAPTURE_STATE_DIR)) {
    fs.mkdirSync(CAPTURE_STATE_DIR, { recursive: true });
  }
}

function getJobCapturePath(jobId, tenantId) {
  const verifiedTenantId = requireTenantId(tenantId);
  if (typeof jobId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(jobId)) {
    throw new Error('Invalid job identifier for capture state');
  }
  const tenantDir = path.join(CAPTURE_STATE_DIR, encodeURIComponent(verifiedTenantId));
  return path.join(tenantDir, `captured-${jobId}`);
}

async function isJobCaptured(jobId, tenantId) {
  try {
    ensureStateDir();
    return fs.existsSync(getJobCapturePath(jobId, tenantId));
  } catch {
    return false;
  }
}

async function markJobCaptured(jobId, tenantId) {
  try {
    ensureStateDir();
    const capturePath = getJobCapturePath(jobId, tenantId);
    fs.mkdirSync(path.dirname(capturePath), { recursive: true });
    fs.writeFileSync(capturePath, new Date().toISOString(), 'utf-8');
  } catch (err) {
    console.error('[KnowledgeBrain] markJobCaptured error:', err.message);
  }
}

async function getRecentCapturedJobIds(tenantId, maxAgeMs = 86400000) {
  try {
    const verifiedTenantId = requireTenantId(tenantId);
    ensureStateDir();
    const tenantPath = path.join(CAPTURE_STATE_DIR, encodeURIComponent(verifiedTenantId));
    if (!fs.existsSync(tenantPath)) return [];
    const now = Date.now();
    return fs.readdirSync(tenantPath)
      .filter(file => file.startsWith('captured-'))
      .filter(file => now - fs.statSync(path.join(tenantPath, file)).mtimeMs < maxAgeMs)
      .map(file => file.slice('captured-'.length));
  } catch {
    return [];
  }
}

module.exports = {
  isJobCaptured,
  markJobCaptured,
  getRecentCapturedJobIds,
  CAPTURE_STATE_DIR,
  getJobCapturePath,
};
