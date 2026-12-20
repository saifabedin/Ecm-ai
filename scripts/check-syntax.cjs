#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const roots = ['src', 'backend', 'engines', 'tests', 'scripts'];
const extensions = new Set(['.js', '.cjs', '.mjs']);
const ignored = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);
const files = [];

function walk(target) {
  if (!fs.existsSync(target)) return;
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    if (ignored.has(path.basename(target))) return;
    for (const entry of fs.readdirSync(target)) walk(path.join(target, entry));
    return;
  }
  if (extensions.has(path.extname(target))) files.push(target);
}

for (const entry of roots) walk(path.join(root, entry));
walk(path.join(root, 'server.js'));
walk(path.join(root, 'ecosystem.config.js'));

let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed += 1;
    process.stderr.write(result.stderr || result.stdout || `Syntax check failed: ${file}\n`);
  }
}

const shellCheck = spawnSync('bash', ['-n', path.join(root, 'scripts/deploy.sh')], { encoding: 'utf8' });
if (shellCheck.status !== 0) {
  failed += 1;
  process.stderr.write(shellCheck.stderr || shellCheck.stdout || 'Shell syntax check failed.\\n');
}

if (failed > 0) {
  process.stderr.write(`\nSyntax check failed for ${failed} of ${files.length} files.\n`);
  process.exit(1);
}

process.stdout.write(`Syntax check passed for ${files.length} JavaScript files.\n`);
