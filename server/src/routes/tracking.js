const express = require('express');
const {
  getShopPulse, getListingPulse, getExperiments, getMilestones,
  addExperiment, updateExperiment, deleteExperiment, getSettings,
  getBriefs, getBriefCount,
} = require('../db/database');
const router = express.Router();

router.get('/overview', (req, res) => {
  try {
    const pulse = getShopPulse();
    const listings = getListingPulse();
    const experiments = getExperiments();
    const milestones = getMilestones();
    const settings = getSettings();

    const launchDate = new Date(settings.launch_date || '2026-04-11');
    const daysSinceLaunch = Math.floor((Date.now() - launchDate.getTime()) / 86400000);
    const stage = settings.stage || 'pre-first-sale';

    // Find the current milestone (first unachieved)
    const currentIdx = milestones.findIndex(m => !m.achieved);

    res.json({
      shopPulse: {
        visits30d: pulse.visits_30d,
        adImpressions30d: pulse.ad_impressions,
        adClicks30d: pulse.ad_clicks,
        blendedCTR: pulse.blended_ctr,
        warmLeads: pulse.warm_leads,
        sales: pulse.sales,
        daysSinceLaunch,
        stage,
        lastBriefDate: pulse.last_brief_date,
      },
      listingPulse: listings.map(l => ({
        name: l.name,
        ctr: l.ctr,
        signal: l.signal,
        trend: l.trend,
      })),
      experiments: experiments.map(e => ({
        id: e.id,
        date: e.date,
        type: e.type,
        listing: e.listing,
        description: e.description,
        result: e.result,
        confirmed: !!e.confirmed,
        ctrBefore: e.ctr_before,
        ctrAfter: e.ctr_after,
      })),
      milestones: milestones.map((m, i) => ({
        id: m.id,
        label: m.label,
        achieved: !!m.achieved,
        achievedAt: m.achieved_at,
        current: i === currentIdx,
      })),
    });
  } catch (err) {
    console.error('Tracking overview error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/experiment', (req, res) => {
  try {
    const { type, listing, description, date } = req.body;
    if (!type || !listing || !description) {
      return res.status(400).json({ error: 'type, listing, and description are required' });
    }
    const experiment = addExperiment({ type, listing, description, date });
    res.status(201).json(experiment);
  } catch (err) {
    console.error('Add experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.patch('/experiment/:id', (req, res) => {
  try {
    const { result, confirmed, ctrBefore, ctrAfter } = req.body;
    const experiment = updateExperiment(req.params.id, { result, confirmed, ctrBefore, ctrAfter });
    if (!experiment) {
      return res.status(404).json({ error: 'Experiment not found' });
    }
    res.json(experiment);
  } catch (err) {
    console.error('Update experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/experiment/:id', (req, res) => {
  try {
    const experiment = deleteExperiment(req.params.id);
    if (!experiment) {
      return res.status(404).json({ error: 'Experiment not found' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Delete experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/memory', (req, res) => {
  try {
    const briefs = getBriefs({ limit: 5 });
    const total = getBriefCount();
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
