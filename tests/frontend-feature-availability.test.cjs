'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('only implemented workspace routes are enabled in the frontend registry', async () => {
  const { isFeatureAvailable, unavailableFeatures } = await import('../frontend/src/config/featureAvailability.js');
  const disabled = [
    '/content/discover', '/knowledge-graph', '/agent-memory', '/knowledge-galaxy',
    '/agent-collaboration', '/self-learning', '/executive-dashboard', '/system-health',
    '/content/create', '/content/ads', '/content/schedule', '/crm', '/research',
    '/documents', '/funnel', '/leads/outreach', '/leads/voice', '/chat', '/ai-team',
    '/proposals', '/leads/intel', '/meetings', '/clients', '/autopilot',
    '/studio/image', '/studio/video', '/billing', '/admin',
  ];
  for (const route of disabled) {
    assert.equal(isFeatureAvailable(route), false, route + ' must remain disabled');
    assert.ok(unavailableFeatures[route]?.reason, route + ' must explain why it is disabled');
  }
  for (const route of ['/', '/connections', '/settings', '/help']) {
    assert.equal(isFeatureAvailable(route), true, route + ' should remain available');
  }
});

test('every disabled route is guarded before its legacy component renders', async () => {
  const app = fs.readFileSync(path.join(root, 'frontend/src/App.jsx'), 'utf8');
  const { unavailableFeatures } = await import('../frontend/src/config/featureAvailability.js');
  for (const route of Object.keys(unavailableFeatures)) {
    assert.ok(app.includes('<Route path="' + route + '" element={<ProtectedRoute><Layout><FeatureGate path="' + route + '">') ||
      app.includes('<Route path="' + route + '" element={<ProtectedRoute adminOnly><Layout><FeatureGate path="' + route + '">'),
      route + ' must use FeatureGate');
  }
});

test('sidebar derives visible navigation from the same feature registry', () => {
  const sidebar = fs.readFileSync(path.join(root, 'frontend/src/components/Sidebar.jsx'), 'utf8');
  assert.match(sidebar, /import \{ isFeatureAvailable \} from '\.\.\/config\/featureAvailability\.js'/);
  assert.match(sidebar, /visibleMenuItems = menuItems/);
  assert.match(sidebar, /children\.filter\(child => isFeatureAvailable\(child\.path\)\)/);
});
