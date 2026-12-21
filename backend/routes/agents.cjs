const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth.cjs');
const sm = require('../db/shared-memory.cjs');

const agentInfo = {
  'agent-research': { id: 'agent-research', name: 'Research Agent', icon: '🔬', color: 'blue', capabilities: ['Market research', 'Strategy analysis', 'Trend detection'] },
  'agent-developer': { id: 'agent-developer', name: 'Developer Agent', icon: '💻', color: 'green', capabilities: ['Implementation', 'Deployment', 'Architecture decisions'] },
  'agent-sales': { id: 'agent-sales', name: 'Sales Agent', icon: '💼', color: 'purple', capabilities: ['Customer context', 'Business impact', 'Revenue analysis'] },
  'agent-automation': { id: 'agent-automation', name: 'Automation Agent', icon: '⚡', color: 'yellow', capabilities: ['Workflow automation', 'Efficiency optimization', 'Process improvement'] },
  'agent-architecture': { id: 'agent-architecture', name: 'Architecture Agent', icon: '🏗️', color: 'red', capabilities: ['System design', 'Architecture decisions', 'Technical strategy'] },
};

function getAgentInfo(id) { return agentInfo[id] || { id, name: id, icon: '🤖', color: 'gray', capabilities: [] }; }

// ─── AGENT CONTEXT ───────────────────────────────────────────
router.get('/agents/context/:agentId', verifyToken, async (req, res) => {
  try {
    const { agentId } = req.params;
    const info = getAgentInfo(agentId);

    // Memories
    const memRes = await sm.listMemory({ agentId, tenantId: req.user.tenant_id, limit: 20 });
    // References
    const references = [];
    for (const m of memRes.memories) {
      const refs = await sm.getReferences(m.id, req.user.tenant_id);
      if (refs.outgoing.length > 0 || refs.incoming.length > 0) references.push({ memory: m, refs });
    }

    res.json({ success: true, agent: info, memories: memRes.memories, references, totalMemories: memRes.total });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// ─── AGENT ACTIONS ───────────────────────────────────────────
router.post('/agents/action', verifyToken, async (req, res) => {
  try {
    const { agentId, action, content, memoryType, context } = req.body;
    if (!agentId || !action) return res.status(400).json({ success: false, error: 'agentId and action required' });

    const info = getAgentInfo(agentId);
    let result;

    switch (action) {
      case 'write':
        result = await sm.writeMemory({
          agentId, agentName: info.name,
          memoryType: memoryType || 'research',
          title: content.title || 'Agent write',
          content: content.data || {},
          confidence: content.confidence || 0.85,
          relatedGraphNodes: context?.graphNodes || [],
          tags: content.tags || [],
          tenantId: req.user.tenant_id,
        });
        break;
      case 'search':
        result = await sm.searchMemory(content.query, { agentId, tenantId: req.user.tenant_id, limit: 10 });
        break;
      case 'collaborate':
        return res.status(503).json({
          success: false,
          error: 'Collaboration is temporarily unavailable until its database records are tenant-scoped',
        });
      case 'cite':
        result = await sm.citeMemory(content.memoryId, req.user.tenant_id);
        break;
      default:
        return res.status(400).json({ success: false, error: 'Unknown action' });
    }

    res.json({ success: true, result });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

// ─── AGENT ACTIVITY FEED ─────────────────────────────────────
router.get('/agents/activity', verifyToken, async (req, res) => {
  try {
    const { limit } = req.query;
    const memories = await sm.listMemory({ tenantId: req.user.tenant_id, limit: parseInt(limit) || 20 });
    // Collaboration and lessons are deliberately excluded until their tables
    // gain tenant ownership and tenant-scoped query paths.
    const activities = memories.memories.map(m => ({
      type: 'memory',
      agent: m.agent_name,
      title: m.title,
      timestamp: m.created_at,
      info: m,
    })).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 30);

    res.json({ success: true, activities });
  } catch (e) { res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
