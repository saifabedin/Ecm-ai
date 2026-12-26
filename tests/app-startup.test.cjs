const { describe, it, after } = require('node:test');
const { closeTestResources } = require('./helpers/close-resources.cjs');

after(closeTestResources);
const assert = require('node:assert/strict');
const app = require('../src/app');

describe('API startup smoke test', () => {
  it('serves the unauthenticated health endpoint', async () => {
    const server = app.listen(0);
    try {
      await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });

      const address = server.address();
      const response = await fetch(`http://127.0.0.1:${address.port}/health`);
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.status, 'ok');
      assert.equal(body.service, 'ecm-api');
    } finally {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });
});
