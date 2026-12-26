'use strict';

const { timingSafeEqual } = require('node:crypto');
const { join } = require('node:path');
require('dotenv').config({ path: join(__dirname, '../../.env') });

const express = require('express');
const logger = require('../utils/logger.cjs');

function secureTokenEquals(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const providedBuffer = Buffer.from(provided, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

function authenticateWithApiKey(apiKey) {
  return function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing API key' });
    }

    const token = authHeader.slice(7);
    if (!secureTokenEquals(token, apiKey)) {
      return res.status(403).json({ error: 'Invalid API key' });
    }

    return next();
  };
}

function createMcpApp({ apiKey } = {}) {
  if (typeof apiKey !== 'string' || apiKey.trim().length < 16) {
    throw new Error('MCP_API_KEY must contain at least 16 non-whitespace characters');
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb', strict: true }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'mcp', timestamp: new Date().toISOString() });
  });

  const authenticate = authenticateWithApiKey(apiKey);

  // No tools are advertised until real, tenant-aware implementations exist.
  app.get('/v1/tools', authenticate, (_req, res) => {
    res.json({ tools: [] });
  });

  app.post('/v1/tools/call', authenticate, (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'A JSON object is required' });
    }

    const { tool, arguments: args } = body;
    if (typeof tool !== 'string' || !tool.trim() || tool.length > 100) {
      return res.status(400).json({ error: 'A valid tool name is required' });
    }
    if (args !== undefined && (!args || typeof args !== 'object' || Array.isArray(args))) {
      return res.status(400).json({ error: 'Tool arguments must be a JSON object' });
    }

    // Fail closed: the previous placeholder echoed arbitrary tool arguments and
    // claimed receipt as if an implementation had run. Never imply execution.
    return res.status(501).json({
      error: 'TOOL_NOT_IMPLEMENTED',
      message: 'No MCP tools are registered yet. This endpoint does not execute tools.'
    });
  });

  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body too large' });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }
    logger.error('[MCP] Request failed', { error: err?.message || 'Unknown error' });
    return res.status(500).json({ error: 'Internal server error' });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}

function startMcpServer({ apiKey = process.env.MCP_API_KEY, port = process.env.MCP_PORT || 3000 } = {}) {
  const parsedPort = Number(port);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error('MCP_PORT must be an integer between 1 and 65535');
  }

  const app = createMcpApp({ apiKey });
  const server = app.listen(parsedPort, () => {
    logger.info(`MCP server listening on port ${parsedPort}`);
  });
  return server;
}

if (require.main === module) {
  try {
    startMcpServer();
  } catch (error) {
    logger.error('[MCP] FATAL: refusing to start', { error: error.message });
    process.exitCode = 1;
  }
}

module.exports = { createMcpApp, startMcpServer, secureTokenEquals };
