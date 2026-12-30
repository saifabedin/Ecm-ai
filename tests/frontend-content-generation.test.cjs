'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const componentPath = path.join(__dirname, '..', 'frontend/src/components/create/CreateContent.jsx');

test('content generation and regeneration use the shared authenticated engine job lifecycle', () => {
  const source = fs.readFileSync(componentPath, 'utf8');

  assert.match(source, /import \{ startEngineJob, waitForEngineJob \} from '\.\.\/\.\.\/utils\/engineJobs\.js'/);
  assert.equal((source.match(/startEngineJob\('content-generation', payload\)/g) || []).length, 2);
  assert.equal((source.match(/waitForEngineJob\('content-generation', queued\.job_id\)/g) || []).length, 2);
  assert.doesNotMatch(source, /pollJobStatus/);
  assert.doesNotMatch(source, /apiFetch\('\/api\/engines\/content-generation\/run'/);
});

test('content generation rejects completed jobs with missing or malformed result payloads', () => {
  const source = fs.readFileSync(componentPath, 'utf8');

  assert.equal(
    (source.match(/The content engine completed without returning generated content\./g) || []).length,
    2
  );
  assert.match(source, /Array\.isArray\(content\.hookVariations\) \? content\.hookVariations : \[\]/);
});
