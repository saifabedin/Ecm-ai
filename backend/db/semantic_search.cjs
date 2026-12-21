require('../initEnv.cjs');
const pool = require('./client.cjs');
const { getEmbedding } = require('../ai/embeddings.cjs');

function requireTenantId(tenantId) {
  if (tenantId === undefined || tenantId === null || tenantId === '' ||
      ['global', 'default'].includes(String(tenantId).toLowerCase())) {
    throw new Error('A verified tenant identifier is required for semantic search');
  }
  const value = String(tenantId);
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid tenant identifier for semantic search');
  return value;
}

async function searchMemories(query, { tenantId, limit = 5 } = {}) {
  const scopedTenantId = requireTenantId(tenantId);
  if (!pool) throw new Error('Database disabled');
  if (typeof query !== 'string' || !query.trim()) throw new Error('A non-empty search query is required');
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 5, 1), 50);
  const embedding = await getEmbedding(query);
  const res = await pool.query(
    `SELECT id, brand_id, type, data
     FROM memory
     WHERE tenant_id = $2 AND embedding IS NOT NULL
     ORDER BY embedding <=> $1
     LIMIT $3`,
    [embedding, scopedTenantId, safeLimit]
  );
  return res.rows;
}

module.exports = { searchMemories };
