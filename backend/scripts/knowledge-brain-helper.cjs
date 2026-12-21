const fs = require('fs');
const path = require('path');

const CAPTURE_STATE_DIR = '/tmp/ecm-knowledge-brain';

function ensureStateDir() {
  if (!fs.existsSync(CAPTURE_STATE_DIR)) {
    fs.mkdirSync(CAPTURE_STATE_DIR, { recursive: true });
  }
}

function getJobCapturePath(jobId, tenantId) {
  if (!tenantId || ['global', 'default'].includes(String(tenantId).toLowerCase())) {
    throw new Error('Verified tenant context required for capture state');
  }
  const tenantDir = path.join(CAPTURE_STATE_DIR, encodeURIComponent(String(tenantId)));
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

async function getRecentCapturedJobIds(maxAgeMs = 86400000) {
  try {
    ensureStateDir();
    const now = Date.now();
    const files = fs.readdirSync(CAPTURE_STATE_DIR, { withFileTypes: true });
    const recent = [];
    for (const tenantDir of files) {
      if (!tenantDir.isDirectory()) continue;
      const tenantPath = path.join(CAPTURE_STATE_DIR, tenantDir.name);
      for (const file of fs.readdirSync(tenantPath)) {
      if (!file.startsWith('captured-')) continue;
      const fp = path.join(tenantPath, file);
      const stat = fs.statSync(fp);
      if (now - stat.mtimeMs < maxAgeMs) {
        recent.push(`${tenantDir.name}:${file.replace('captured-', '')}`);
      }
      }
    }
    return recent;
  } catch {
    return [];
  }
}

module.exports = {
  isJobCaptured,
  markJobCaptured,
  getRecentCapturedJobIds,
  CAPTURE_STATE_DIR,
};
