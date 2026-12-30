const { createEngineRouter } = require('../../utils/engineHandler');

const router = createEngineRouter({
  slug: 'campaign-activate',
  name: 'EC Engine 8c: Ads Campaign Activate',
  description: 'Activate, pause, or adjust campaign budgets',
  adminOnly: true
});

module.exports = router;
