'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMcpApp, secureTokenEquals } = require('../backend/mcp/server.cjs');

const API_KEY = 'mcp-test-key-that-is-long-enough';

async function withServer(handler) {
  const server = createMcpApp({ apiKey: API_KEY }).listen(0);
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    await handler(baseUrl);
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

test('MCP app requires a sufficiently long API key', () => {
  assert.throws(() => createMcpApp(), /MCP_API_KEY must contain at least 16/);
  assert.throws(() => createMcpApp({ apiKey: 'short' }), /MCP_API_KEY must contain at least 16/);
});

test('API key comparison rejects mismatched values and accepts an exact match', () => {
  assert.equal(secureTokenEquals(API_KEY, API_KEY), true);
  assert.equal(secureTokenEquals('wrong-key', API_KEY), false);
  assert.equal(secureTokenEquals(undefined, API_KEY), false);
});

test('MCP health endpoint is available without exposing tool execution', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'mcp');
  });
});

test('MCP tool inventory requires authentication and advertises no placeholder tools', async () => {
  await withServer(async baseUrl => {
    const denied = await fetch(`${baseUrl}/v1/tools`);
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${baseUrl}/v1/tools`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), { tools: [] });
  });
});

test('MCP tool calls require authentication and never claim unimplemented execution', async () => {
  await withServer(async baseUrl => {
    const denied = await fetch(`${baseUrl}/v1/tools/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool: 'search', arguments: { query: 'private data' } }),
    });
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${baseUrl}/v1/tools/call`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ tool: 'search', arguments: { query: 'private data' } }),
    });
    assert.equal(allowed.status, 501);
    const body = await allowed.json();
    assert.equal(body.error, 'TOOL_NOT_IMPLEMENTED');
    assert.equal(Object.hasOwn(body, 'result'), false);
    assert.equal(JSON.stringify(body).includes('private data'), false);
  });
});

test('MCP tool calls reject malformed names and non-object arguments', async () => {
  await withServer(async baseUrl => {
    const headers = {
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    };

    const missingName = await fetch(`${baseUrl}/v1/tools/call`, {
      method: 'POST', headers, body: JSON.stringify({ tool: ' ' }),
    });
    assert.equal(missingName.status, 400);

    const invalidArgs = await fetch(`${baseUrl}/v1/tools/call`, {
      method: 'POST', headers, body: JSON.stringify({ tool: 'search', arguments: ['not', 'an', 'object'] }),
    });
    assert.equal(invalidArgs.status, 400);
  });
});
