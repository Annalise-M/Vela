const express = require('express');
const { shopContext } = require('../prompts/dailyBrief');
const {
  getShopPulse, getListingPulse, getExperiments, getMilestones,
  addExperiment, updateExperiment, deleteExperiment,
} = require('../db/database');
const router = express.Router();

router.get('/overview', (req, res) => {
  try {
    const pulse = getShopPulse();
    const listings = getListingPulse();
    const experiments = getExperiments();
    const milestones = getMilestones();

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
        daysSinceLaunch: shopContext.daysSinceLaunch,
        stage: shopContext.stage,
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

module.exports = router;
