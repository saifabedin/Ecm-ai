'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('local seed loads the repository-root .env file', () => {
  const seedPath = path.resolve(__dirname, '../src/database/seed.js');
  const source = fs.readFileSync(seedPath, 'utf8');
  const expectedEnvPath = path.resolve(__dirname, '../.env');

  assert.match(source, /path\.resolve\(__dirname, ['"]\.\.\/\.\.\/\.env['"]\)/);
  assert.equal(path.resolve(path.dirname(seedPath), '../../.env'), expectedEnvPath);
});
