'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ci.yml'), 'utf8');
const smoke = fs.readFileSync(path.join(__dirname, '../scripts/staging-smoke.sh'), 'utf8');

test('staging smoke is not triggered twice by feature push and pull request events', () => {
  assert.match(workflow, /pull_request:\n\s+branches: \[main\]/);
  assert.doesNotMatch(workflow, /push:\n\s+branches: \[main, feature\/\*, repair\/\*\]/);
  assert.match(workflow, /if: github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.ref == 'feature\/tenant-scoped-oauth-integrations'/);
});

test('staging smoke waits for cold-start readiness with a bounded deadline', () => {
  assert.match(workflow, /timeout-minutes: 10/);
  assert.match(smoke, /HEALTH_DEADLINE_SECONDS:-360/);
  assert.match(smoke, /--dump-header/);
  assert.match(smoke, /Last response headers and body/);
  assert.match(smoke, /while \(\( SECONDS < deadline \)\)/);
  assert.match(smoke, /"502" && "\$status" != "503" && "\$status" != "504"/);
  assert.match(smoke, /body\.status!=="ok"/);
});

test('staging smoke retains auth and credentialed CORS boundary checks', () => {
  assert.match(smoke, /expect_status "\/api\/integrations\/meta\/status" "401"/);
  assert.match(smoke, /expect_status "\/api\/engines\/jobs" "401"/);
  assert.match(smoke, /expect_status "\/api\/content\/drafts" "401"/);
  assert.match(smoke, /allow_credentials.*access-control-allow-credentials:/);\n  assert.match(smoke, /\$\{allow_credentials,,\}.*true/);
});
