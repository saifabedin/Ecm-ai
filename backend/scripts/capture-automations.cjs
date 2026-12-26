const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { requireTenantId } = require('../utils/tenantContext.cjs');

const VAULT_ROOT = path.resolve(__dirname, '../../vault/ECM-Knowledge-Brain');

const FOLDER_MAP = {
  research: '11-Research',
  content: '11-Research',
  image: '11-Research',
  video: '11-Research',
  publish: '11-Research',
  ads: '11-Research',
  tracking: '11-Research',
  optimization: '11-Research',
  delayed: '11-Research',
  architecture: '04-Architecture',
  deployment: '10-SOPs',
  meeting: '09-Meetings',
  agent: '03-Agents',
  decision: '04-Architecture',
  error: '04-Architecture',
  automation: '05-Automations',
  default: '12-Memory',
};


function getVaultPath(tenantId, type, subfolder, recordId) {
  const safeTenantId = requireTenantId(tenantId);
  const folder = FOLDER_MAP[type] || FOLDER_MAP['default'];
  // type is also embedded in the filename; sanitize every path segment.
  const safeType = String(type || 'default').replace(/[^A-Za-z0-9_-]/g, '-');
  const safeSubfolder = String(subfolder || 'record').replace(/[^A-Za-z0-9_-]/g, '-');
  const safeRecordId = String(recordId || 'record').replace(/[^A-Za-z0-9_-]/g, '-');
  const tenantRoot = path.resolve(VAULT_ROOT, 'tenants', safeTenantId);
  const target = path.resolve(tenantRoot, folder, `${safeType}_${safeSubfolder}_${safeRecordId}.md`);
  if (target !== tenantRoot && !target.startsWith(tenantRoot + path.sep)) {
    throw new Error('Vault path must remain inside the authenticated tenant directory');
  }
  return target;
}

function ensureVaultDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function writeVaultNote(filePath, frontmatterObj, body) {
  try {
    ensureVaultDir(filePath);
    const now = new Date().toISOString();
    const fmLines = Object.entries(frontmatterObj)
      .map(([k, v]) => typeof v === 'string' ? `${k}: ${v}` : `${k}: ${JSON.stringify(v)}`)
      .join('\n');
    const content = `---\n${fmLines}\n---\n\n${body}\n`;
    fs.writeFileSync(filePath, content, 'utf-8');
    return filePath;
  } catch (err) {
    console.error('[Capture] write error:', err.message);
    return null;
  }
}

async function captureJobToVault(jobId, jobType, result, tenantId) {
  const filePath = getVaultPath(tenantId, 'job', jobType, jobId);
  const status = result.success ? 'completed' : 'failed';
  const body = [
    `# Job ${jobId} — ${jobType}`,
    ``,
    `- **Job ID:** ${jobId}`,
    `- **Type:** ${jobType}`,
    `- **Status:** ${status}`,
    `- **Tenant:** ${tenantId}`,
    `- **Captured:** ${new Date().toISOString()}`,
    ``,
    result.success ? '✅ Completed successfully.' : `❌ Error: ${result.error || 'Unknown'}`,
    ``,
    `**Output:**`,
    '```json',
    JSON.stringify(result, null, 2).slice(0, 2000),
    '```',
    ``,
    `## Related`,
    `- [[../../05-Automations/Automation Registry]]`,
  ].join('\n');
  return writeVaultNote(filePath, {
    title: `Job ${jobId}`,
    type: 'job-log',
    job_id: jobId,
    job_type: jobType,
    status,
    tenant_id: tenantId,
    created: new Date().toISOString().split('T')[0],
    tags: ['automated', 'capture', jobType],
  }, body);
}

async function captureAgentToVault(engineId, jobId, result, tenantId) {
  const filePath = getVaultPath(tenantId, 'agent', engineId, jobId);
  const status = result.success ? 'completed' : 'failed';
  const body = [
    `# ${engineId} — ${status}`,
    ``,
    `- **Engine:** ${engineId}`,
    `- **Job ID:** ${jobId}`,
    `- **Status:** ${status}`,
    `- **Tenant:** ${tenantId}`,
    `- **Captured:** ${new Date().toISOString()}`,
    ``,
    result.success ? '✅ Completed successfully.' : `❌ Error: ${result.error || 'Unknown'}`,
    ``,
    `**Result:**`,
    '```json',
    JSON.stringify(result).slice(0, 1500),
    '```',
    ``,
    `## Related`,
    `- [[../../03-Agents/Agent Registry]]`,
  ].join('\n');
  return writeVaultNote(filePath, {
    title: `${engineId} run ${jobId}`,
    type: 'agent-log',
    job_id: jobId,
    engine: engineId,
    status,
    tenant_id: tenantId,
    created: new Date().toISOString().split('T')[0],
    tags: ['automated', 'agent', engineId],
  }, body);
}

async function captureErrorToVault(jobId, error, jobType, tenantId) {
  const safeName = error.name || 'Error';
  const filePath = getVaultPath(tenantId, 'error', safeName.replace(/\s+/g, '-'), jobId);
  const body = [
    `# Error: ${safeName}`,
    ``,
    `- **Job ID:** ${jobId}`,
    `- **Type:** ${jobType || 'unknown'}`,
    `- **Tenant:** ${tenantId}`,
    `- **Captured:** ${new Date().toISOString()}`,
    ``,
    `**Error Message:**`,
    '```',
    (error.message || String(error)).slice(0, 1000),
    '```',
    ``,
    error.stack ? `**Stack Trace:**\n\`\`\`\n${error.stack.slice(0, 2000)}\n\`\`\`` : '',
    ``,
    `## Resolution Notes`,
    '',
    '',
    `## Related`,
    `- [[../../04-Architecture/System Architecture]]`,
  ].join('\n');
  return writeVaultNote(filePath, {
    title: `Error ${safeName}`,
    type: 'error-log',
    job_id: jobId,
    job_type: jobType,
    error_name: safeName,
    tenant_id: tenantId,
    created: new Date().toISOString().split('T')[0],
    tags: ['automated', 'error'],
  }, body);
}

async function captureDecisionToVault(title, description, impact, tenantId) {
  const safeTenantId = requireTenantId(tenantId);
  const date = new Date().toISOString().split('T')[0];
  const filePath = getVaultPath(safeTenantId, 'decision', 'decisions', `${date}_${title}`);
  const body = [
    `# ${date}: ${title}`,
    ``,
    `**Impact:** ${impact || 'unknown'}`,
    `**Status:** Accepted`,
    ``,
    `## Description`,
    description || '(no description)',
    ``,
    `## Related`,
    `- [[../../04-Architecture/System Architecture]]`,
  ].join('\n');
  return writeVaultNote(filePath, {
    title,
    type: 'decision-log',
    status: 'accepted',
    impact,
    tenant_id: safeTenantId,
    created: date,
    tags: ['automated', 'decision'],
  }, body);
}

async function captureAutomationToVault(name, description, trigger, tenantId) {
  const safeTenantId = requireTenantId(tenantId);
  const safeName = name.replace(/[^A-Za-z0-9_-]+/g, '-');
  const filePath = getVaultPath(safeTenantId, 'automation', 'registry', safeName);
  const body = [
    `# ${name}`,
    ``,
    `- **Trigger:** ${trigger || 'unknown'}`,
    `- **Description:** ${description || ''}`,
    `- **Captured:** ${new Date().toISOString()}`,
    ``,
    `## Related`,
    `- [[../../05-Automations/Automation Registry]]`,
  ].join('\n');
  return writeVaultNote(filePath, {
    title: name,
    type: 'automation-registry',
    trigger,
    status: 'active',
    tenant_id: safeTenantId,
    created: new Date().toISOString().split('T')[0],
    tags: ['automated', 'automation'],
  }, body);
}

module.exports = {
  captureJobToVault,
  captureAgentToVault,
  captureErrorToVault,
  captureDecisionToVault,
  captureAutomationToVault,
  getVaultPath,
};
