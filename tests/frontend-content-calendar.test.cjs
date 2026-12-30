'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const componentPath = path.join(__dirname, '..', 'frontend/src/components/calendar/ContentCalendar.jsx');

test('content calendar does not present mock scheduled-post frequency metrics as real activity', () => {
  const source = fs.readFileSync(componentPath, 'utf8');

  assert.doesNotMatch(source, /All drafts scheduled!/);
  assert.doesNotMatch(source, /Best days:/);
  assert.doesNotMatch(source, /Posting Frequency/);
  assert.doesNotMatch(source, /totalPostsThisMonth|targetPosts|isBelowTarget/);
});

test('content calendar clearly communicates that scheduling is unavailable', () => {
  const source = fs.readFileSync(componentPath, 'utf8');

  assert.match(source, /Scheduling and publishing are not enabled yet/);
  assert.match(source, /Scheduling is not enabled yet\. Drafts remain saved in your workspace\./);
  assert.match(source, /No saved drafts yet/);
  assert.doesNotMatch(source, /draggable/);
});
