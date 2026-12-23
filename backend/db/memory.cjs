const pool = require('./client.cjs');
const { uuidv4 } = require('../utils/uuid.cjs');
const { getEmbedding } = require('../ai/embeddings.cjs');
const fs = require('fs');
const path = require('path');

const VAULT_ROOT = path.resolve(__dirname, '../../vault/ECM-Knowledge-Brain');

function requireTenantId(tenantId) {
  if (tenantId === undefined || tenantId === null || tenantId === '' ||
      ['global', 'default'].includes(String(tenantId).toLowerCase())) {
    throw new Error('A verified tenant identifier is required for memory access');
  }
  const value = String(tenantId);
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid tenant identifier for memory access');
  return value;
}

function getVaultPath(brandId, type, id) {
  const safeBrandId = requireTenantId(brandId);
  const folderMap = {
    'research': '11-Research',
    'content': '11-Research',
    'image': '11-Research',
    'video': '11-Research',
    'publish': '11-Research',
    'ads': '11-Research',
    'tracking': '11-Research',
    'optimization': '11-Research',
    'delayed': '11-Research',
    'architecture': '04-Architecture',
    'deployment': '10-SOPs',
    'meeting': '09-Meetings',
    'agent': '03-Agents',
    'decision': '04-Architecture',
    'default': '12-Memory'
  };
  const folder = folderMap[type] || folderMap['default'];
  const safeType = String(type || 'default').replace(/[^A-Za-z0-9_-]/g, '_');
  const safeId = String(id || uuidv4()).replace(/[^A-Za-z0-9_-]/g, '_');
  const tenantRoot = path.resolve(VAULT_ROOT, 'tenants', safeBrandId);
  const targetPath = path.resolve(tenantRoot, folder, `${safeType}-${safeId}.md`);
  const relativePath = path.relative(tenantRoot, targetPath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error('Memory vault path escaped tenant directory');
  }
  return targetPath;
}

async function saveRun(_jobId, _input, _output) {
  // agent_runs has no trusted tenant ownership column in the production schema.
  // Do not persist cross-tenant job payloads in an unscoped global table.
  console.warn('[Memory] agent_runs persistence disabled until tenant ownership is modeled');
  return { skipped: true, reason: 'tenant ownership is not defined for agent_runs' };
}

async function getMemory(tenantId, type) {
  requireTenantId(tenantId);
  if (!pool) {
    console.log("⚠️ getMemory skipped (DB disabled)");
    return null;
  }
  try {
    const result = await pool.query(
      `SELECT data FROM memory WHERE tenant_id = $1 AND type = $2 ORDER BY created_at DESC LIMIT 1`,
      [tenantId, type]
    );
    return result.rows.length > 0 ? result.rows[0].data : null;
  } catch (err) {
    console.error("❌ getMemory Error:", err.message);
    return null;
  }
}

async function saveMemory(tenantId, type, data) {
  requireTenantId(tenantId);
  if (!pool) {
    console.log("⚠️ saveMemory skipped (DB disabled)");
    return;
  }
  try {
    await pool.query(
      `INSERT INTO memory (tenant_id, type, data, key) VALUES ($1, $2, $3, $4)`,
      [tenantId, type, JSON.stringify(data), uuidv4()]
    );
    await syncMemoryToVault(tenantId, type, data);
  } catch (err) {
    console.error("❌ saveMemory Error:", err.message);
  }
}

async function syncMemoryToVault(tenantId, type, data) {
  try {
    const id = uuidv4();
    const vaultPath = getVaultPath(tenantId, type, id);
    fs.mkdirSync(path.dirname(vaultPath), { recursive: true });
    const frontmatter = `---\ntitle: "${type} Memory"\ntype: memory\nstatus: stored\ntenant_id: ${tenantId}\ncreated: ${new Date().toISOString().split('T')[0]}\ntags: [memory, ${type}]\n---\n\n`;
    const body = JSON.stringify(data, null, 2);
    fs.writeFileSync(vaultPath, frontmatter + body, 'utf-8');
  } catch (err) {
    console.error("❌ syncMemoryToVault Error:", err.message);
  }
}

module.exports = {
  saveRun,
  getMemory,
  saveMemory,
  syncMemoryToVault,
  getVaultPath
};
