export const unavailableFeatures = {
  '/content/discover': {
    name: 'Content Discovery',
    reason: 'This screen currently contains sample content only. Live trend and competitor research APIs are not connected.',
  },
  '/knowledge-graph': {
    name: 'Knowledge Graph',
    reason: 'The graph UI calls an API that is not mounted in the active backend.',
  },
  '/agent-memory': {
    name: 'Agent Memory',
    reason: 'Shared-memory read, search and write APIs are not mounted in the active backend.',
  },
  '/knowledge-galaxy': {
    name: 'Knowledge Galaxy',
    reason: 'Galaxy stats, node, search and path APIs are not mounted in the active backend.',
  },
  '/agent-collaboration': {
    name: 'Agent Collaboration',
    reason: 'Collaboration chain and agent activity APIs are not mounted in the active backend.',
  },
  '/self-learning': {
    name: 'Self Learning',
    reason: 'Lesson detection, recommendation and learning APIs are not mounted in the active backend.',
  },
  '/executive-dashboard': {
    name: 'Executive Dashboard',
    reason: 'The executive overview API is not mounted in the active backend.',
  },
  '/system-health': {
    name: 'System Health',
    reason: 'The screen currently depends on the unavailable executive overview API.',
  },
  '/content/create': {
    name: 'Content Creation',
    reason: 'The UI calls legacy orchestrator, job polling and draft APIs. The active backend exposes engine run/status APIs instead; a supported workflow is not wired yet.',
  },
  '/content/ads': {
    name: 'Manage Ads',
    reason: 'The campaign CRUD API used by this screen is not mounted. Meta integration currently exposes read-only ad-account assets, campaigns and insights.',
  },
  '/content/schedule': {
    name: 'Content Calendar',
    reason: 'Draft and scheduled-post APIs are not mounted in the active backend.',
  },
  '/crm': {
    name: 'CRM',
    reason: 'Lead management APIs used by this screen are not mounted.',
  },
  '/research': {
    name: 'Research',
    reason: 'The screen calls legacy lead-intelligence and SDR APIs that are not mounted.',
  },
  '/documents': {
    name: 'Documents',
    reason: 'The screen calls legacy proposal APIs that are not mounted.',
  },
  '/funnel': {
    name: 'Funnel',
    reason: 'The screen depends on the unavailable lead-intelligence API.',
  },
  '/leads/outreach': {
    name: 'Outreach',
    reason: 'SDR enrollment and lead-booking APIs are not mounted.',
  },
  '/leads/voice': {
    name: 'Voice Calls',
    reason: 'Voice meeting and outbound-call APIs are not mounted.',
  },
  '/chat': {
    name: 'AI Chat',
    reason: 'The screen calls legacy orchestrator and job APIs that are not mounted.',
  },
  '/ai-team': {
    name: 'AI Team',
    reason: 'Team dashboard, agent activity and feed APIs are not mounted.',
  },
  '/proposals': {
    name: 'Proposals',
    reason: 'Proposal generation, sending and PDF APIs are not mounted.',
  },
  '/leads/intel': {
    name: 'Lead Intelligence',
    reason: 'Lead source, enrichment, scoring and run APIs are not mounted.',
  },
  '/meetings': {
    name: 'Meetings',
    reason: 'Voice meeting and booking APIs are not mounted.',
  },
  '/clients': {
    name: 'Client Success',
    reason: 'Client onboarding and upsell APIs are not mounted.',
  },
  '/autopilot': {
    name: 'Autopilot',
    reason: 'The UI calls legacy orchestrator and job polling APIs that are not mounted.',
  },
  '/studio/image': {
    name: 'Image Studio',
    reason: 'Image generation UI is wired to legacy orchestrator and job APIs.',
  },
  '/studio/video': {
    name: 'Video Studio',
    reason: 'Video generation UI is wired to legacy orchestrator and job APIs.',
  },
  '/billing': {
    name: 'Billing',
    reason: 'Plan, subscription and billing APIs are not mounted. No billing action is available yet.',
  },
  '/admin': {
    name: 'Admin Panel',
    reason: 'Admin statistics and user-management APIs are not mounted in the active backend.',
  },
};

export function isFeatureAvailable(path) {
  return !Object.prototype.hasOwnProperty.call(unavailableFeatures, path);
}
