const express = require('express');
const {
  getShopPulse, getListingPulse, getExperiments, getMilestones,
  addExperiment, updateExperiment, deleteExperiment, getSettings,
  getBriefs, getBriefCount, getListingPulseHistory, getListingExperiments,
} = require('../db/database');
const router = express.Router();

router.get('/overview', async (req, res) => {
  try {
    const [pulse, listings, experiments, milestones, settings, listingHistory] = await Promise.all([
      getShopPulse(),
      getListingPulse(),
      getExperiments(),
      getMilestones(),
      getSettings(),
      getListingPulseHistory(),
    ]);

    // Group history by listing name for sparklines
    const historyByListing = {};
    for (const row of listingHistory) {
      if (!historyByListing[row.listing_name]) historyByListing[row.listing_name] = [];
      historyByListing[row.listing_name].push({ ctr: parseFloat(row.ctr) || 0, date: row.recorded_at });
    }

    const launchDate = new Date(settings.launch_date || '2026-04-11');
    const daysSinceLaunch = Math.floor((Date.now() - launchDate.getTime()) / 86400000);
    const stage = settings.stage || 'pre-first-sale';

    const currentIdx = milestones.findIndex(m => !m.achieved);

    res.json({
      shopPulse: {
        visits30d: pulse?.visits_30d || 0,
        adImpressions30d: pulse?.ad_impressions || 0,
        adClicks30d: pulse?.ad_clicks || 0,
        blendedCTR: pulse?.blended_ctr || '0%',
        warmLeads: pulse?.warm_leads || 0,
        sales: pulse?.sales || 0,
        daysSinceLaunch,
        stage,
        lastBriefDate: pulse?.last_brief_date,
      },
      listingPulse: listings.map(l => ({
        name: l.name,
        ctr: parseFloat(l.ctr) || 0,
        signal: l.signal,
        trend: l.trend,
        history: historyByListing[l.name] || [],
      })),
      experiments: experiments.map(e => ({
        id: e.id,
        date: e.date,
        type: e.type,
        listing: e.listing,
        description: e.description,
        result: e.result,
        confirmed: !!e.confirmed,
        ctrBefore: e.ctr_before ? parseFloat(e.ctr_before) : null,
        ctrAfter: e.ctr_after ? parseFloat(e.ctr_after) : null,
      })),
      milestones: milestones.map((m, i) => ({
        id: m.id,
        label: m.label,
        achieved: !!m.achieved,
        achievedAt: m.achieved_at,
        current: i === currentIdx,
      })),
      goals: {
        salesGoal: settings.sales_goal ? parseInt(settings.sales_goal) : null,
        goalDate: settings.goal_date || null,
        visitsGoal: settings.visits_goal ? parseInt(settings.visits_goal) : null,
        currentSales: pulse?.sales || 0,
        currentVisits: pulse?.visits_30d || 0,
      },
    });
  } catch (err) {
    console.error('Tracking overview error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/listing/:name', async (req, res) => {
  try {
    const name = decodeURIComponent(req.params.name);
    const [history, experiments] = await Promise.all([
      getListingPulseHistory(),
      getListingExperiments(name),
    ]);
    const listingHistory = history
      .filter(h => h.listing_name === name)
      .map(h => ({ ctr: parseFloat(h.ctr) || 0, date: h.recorded_at }));

    // Find mentions in briefs
    const briefs = await getBriefs();
    const mentions = briefs
      .filter(b => b.markdown && b.markdown.toLowerCase().includes(name.toLowerCase()))
      .slice(0, 10)
      .map(b => ({ id: b.id, date: b.date, headline: b.headline }));

    res.json({
      name,
      history: listingHistory,
      experiments: experiments.map(e => ({
        id: e.id, date: e.date, type: e.type, listing: e.listing,
        description: e.description, result: e.result, confirmed: !!e.confirmed,
        ctrBefore: e.ctr_before ? parseFloat(e.ctr_before) : null,
        ctrAfter: e.ctr_after ? parseFloat(e.ctr_after) : null,
      })),
      mentions,
    });
  } catch (err) {
    console.error('Listing detail error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/experiment', async (req, res) => {
  try {
    const { type, listing, description, date } = req.body;
    if (!type || !listing || !description) {
      return res.status(400).json({ error: 'type, listing, and description are required' });
    }
    const experiment = await addExperiment({ type, listing, description, date });
    res.status(201).json(experiment);
  } catch (err) {
    console.error('Add experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.patch('/experiment/:id', async (req, res) => {
  try {
    const { result, confirmed, ctrBefore, ctrAfter } = req.body;
    const experiment = await updateExperiment(req.params.id, { result, confirmed, ctrBefore, ctrAfter });
    if (!experiment) {
      return res.status(404).json({ error: 'Experiment not found' });
    }
    res.json(experiment);
  } catch (err) {
    console.error('Update experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/experiment/:id', async (req, res) => {
  try {
    const experiment = await deleteExperiment(req.params.id);
    if (!experiment) {
      return res.status(404).json({ error: 'Experiment not found' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Delete experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/history', async (req, res) => {
  try {
    const briefs = await getBriefs();
    const series = briefs
      .map(b => {
        const nums = parseKeyNumbers(b.markdown || '');
        if (!nums) return null;
        return { date: b.date, ...nums };
      })
      .filter(Boolean)
      .reverse(); // oldest first for charts
    res.json(series);
  } catch (err) {
    console.error('Tracking history error:', err);
    res.status(500).json({ error: err.message });
  }
});

function parseKeyNumbers(markdown) {
  const section = markdown.split(/###\s*2\.\s*KEY NUMBERS/i)[1];
  if (!section) return null;
  const block = section.split(/###/)[0];
  const result = {};
  const lines = block.split('\n').filter(l => l.trim().startsWith('-'));
  for (const line of lines) {
    const match = line.match(/\*\*(.+?)\*\*[:\s]*(.+)/);
    if (!match) continue;
    const label = match[1].trim().toLowerCase();
    const rawVal = match[2].trim();
    const num = parseFloat(rawVal.replace(/[,%]/g, ''));
    if (label.includes('visit')) result.visits = isNaN(num) ? 0 : num;
    else if (label.includes('favorite')) result.favorites = isNaN(num) ? 0 : num;
    else if (label.includes('sale') || label.includes('order')) result.sales = isNaN(num) ? 0 : num;
    else if (label.includes('revenue')) result.revenue = isNaN(num) ? 0 : num;
  }
  return Object.keys(result).length > 0 ? result : null;
}

router.get('/memory', async (req, res) => {
  try {
    const [briefs, total] = await Promise.all([
      getBriefs({ limit: 5 }),
      getBriefCount(),
    ]);
    res.json({
      totalBriefs: total,
      insights: briefs
        .filter(b => b.key_insights)
        .map(b => ({
          id: b.id,
          date: b.date,
          keyInsights: b.key_insights,
        })),
    });
  } catch (err) {
    console.error('Memory endpoint error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
