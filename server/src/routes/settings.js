const express = require('express');
const { getSettings, saveSetting, getTokenByUserId } = require('../db/database');
const router = express.Router();

const keyMap = {
  shop_name: 'shopName',
  launch_date: 'launchDate',
  niche: 'niche',
  stage: 'stage',
  seo_update_date: 'seoUpdateDate',
  brief_tone: 'briefTone',
  priority_focus: 'priorityFocus',
  notes: 'notes',
  sales_goal: 'salesGoal',
  goal_date: 'goalDate',
  visits_goal: 'visitsGoal',
  active_listing_count: 'activeListingCount',
};

const reverseKeyMap = Object.fromEntries(
  Object.entries(keyMap).map(([k, v]) => [v, k])
);

router.get('/', async (req, res) => {
  try {
    const userId = req.session.userId;
    const raw = await getSettings(userId);
    const result = {};
    for (const [dbKey, apiKey] of Object.entries(keyMap)) {
      result[apiKey] = raw[dbKey] ?? '';
    }

    const token = await getTokenByUserId(userId);
    result.etsyConnected = !!token;
    result.anthropicConnected = !!process.env.ANTHROPIC_API_KEY;

    res.json(result);
  } catch (err) {
    console.error('Settings read error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/save', async (req, res) => {
  try {
    const userId = req.session.userId;
    for (const [apiKey, value] of Object.entries(req.body)) {
      const dbKey = reverseKeyMap[apiKey];
      if (dbKey) {
        await saveSetting(userId, dbKey, value);
      }
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Settings save error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
