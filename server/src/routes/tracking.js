const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const {
  getShopPulse, getListingPulse, getExperiments, getMilestones,
  addExperiment, updateExperiment, deleteExperiment, getSettings,
  getBriefs, getBriefCount, getListingPulseHistory, getListingExperiments,
} = require('../db/database');
const router = express.Router();

const ai = new Anthropic();

router.get('/overview', async (req, res) => {
  try {
    const userId = req.session.userId;
    const [pulse, listings, experiments, milestones, settings, listingHistory] = await Promise.all([
      getShopPulse(userId),
      getListingPulse(userId),
      getExperiments(userId),
      getMilestones(userId),
      getSettings(userId),
      getListingPulseHistory(userId),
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
    const userId = req.session.userId;
    const name = decodeURIComponent(req.params.name);
    const [history, experiments] = await Promise.all([
      getListingPulseHistory(userId),
      getListingExperiments(userId, name),
    ]);
    const listingHistory = history
      .filter(h => h.listing_name === name)
      .map(h => ({ ctr: parseFloat(h.ctr) || 0, date: h.recorded_at }));

    // Find mentions in briefs
    const briefs = await getBriefs(userId);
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
    const experiment = await addExperiment(req.session.userId, { type, listing, description, date });
    res.status(201).json(experiment);
  } catch (err) {
    console.error('Add experiment error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.patch('/experiment/:id', async (req, res) => {
  try {
    const { result, confirmed, ctrBefore, ctrAfter } = req.body;
    const experiment = await updateExperiment(req.session.userId, req.params.id, { result, confirmed, ctrBefore, ctrAfter });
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
    const experiment = await deleteExperiment(req.session.userId, req.params.id);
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
    const briefs = await getBriefs(req.session.userId);
    const points = briefs
      .map(b => {
        const nums = parseKeyNumbers(b.markdown || '');
        if (!nums) return null;
        // Normalize to date-only string for grouping
        const dateKey = new Date(b.date).toISOString().split('T')[0];
        return { date: dateKey, ...nums };
      })
      .filter(Boolean);

    // Deduplicate: keep the last (most recent) brief per day
    const byDay = new Map();
    for (const p of points) {
      byDay.set(p.date, p);
    }

    const series = Array.from(byDay.values())
      .sort((a, b) => a.date.localeCompare(b.date)); // oldest first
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
    if (label.includes('visit') && !label.includes('days')) result.visits = isNaN(num) ? 0 : num;
    else if (label.includes('favorite') || label.includes('warm lead')) result.favorites = isNaN(num) ? 0 : num;
    else if ((label.includes('sale') || label.includes('order')) && !label.includes('days')) result.sales = isNaN(num) ? 0 : num;
    else if (label.includes('revenue')) result.revenue = isNaN(num) ? 0 : num;
  }
  return Object.keys(result).length > 0 ? result : null;
}

router.get('/memory', async (req, res) => {
  try {
    const userId = req.session.userId;
    const [briefs, total] = await Promise.all([
      getBriefs(userId, { limit: 5 }),
      getBriefCount(userId),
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

router.post('/seo-suggest', express.json(), async (req, res) => {
  try {
    const userId = req.session.userId;
    const { listingName } = req.body;
    if (!listingName) return res.status(400).json({ error: 'listingName is required' });

    const settings = await getSettings(userId);
    const niche = settings.niche || 'general';
    const experiments = await getListingExperiments(userId, listingName);

    const experimentContext = experiments.length > 0
      ? `\nPast experiments on this listing:\n${experiments.map(e => `- ${e.type}: ${e.description}${e.result ? ' → ' + e.result : ''}`).join('\n')}`
      : '';

    const response = await ai.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: `You are Vela, an AI SEO assistant for Etsy sellers in the ${niche} niche. Provide specific, actionable SEO suggestions. Be concise.`,
      messages: [{
        role: 'user',
        content: `Analyze this Etsy listing and suggest SEO improvements:

Listing: "${listingName}"
Niche: ${niche}
${experimentContext}

Provide:
1. **Title suggestions** (2-3 optimized title variations, max 140 chars each)
2. **Tag suggestions** (13 tags, mix of long-tail and broad)
3. **Description tips** (3 specific improvements)
4. **Quick wins** (2-3 things they can do right now)

Format each section clearly with headers.`,
      }],
    });

    res.json({ suggestions: response.content[0]?.text || 'No suggestions generated.' });
  } catch (err) {
    console.error('SEO suggest error:', err);
    res.status(500).json({ error: 'Failed to generate SEO suggestions' });
  }
});

router.post('/competitor-analyze', express.json(), async (req, res) => {
  try {
    const userId = req.session.userId;
    const { competitorUrl, myListings } = req.body;
    if (!competitorUrl) return res.status(400).json({ error: 'competitorUrl is required' });

    const settings = await getSettings(userId);
    const niche = settings.niche || 'general';

    const listingContext = myListings && myListings.length > 0
      ? `\nMy current listings:\n${myListings.map(l => `- ${l.name} (CTR: ${l.ctr}%, Signal: ${l.signal})`).join('\n')}`
      : '';

    const response = await ai.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: `You are Vela, an AI competitive analysis agent for Etsy sellers in the ${niche} niche. The user is sharing a competitor listing URL. Since you cannot browse the URL, analyze based on what the URL structure reveals and provide general competitive intelligence. Be concise and actionable.`,
      messages: [{
        role: 'user',
        content: `Analyze this competitor listing and help me compete:

Competitor URL: ${competitorUrl}
My niche: ${niche}
${listingContext}

Provide:
1. **What to learn** from this competitor (based on URL/shop patterns)
2. **Differentiation ideas** (how to stand out)
3. **SEO opportunities** (gaps I might exploit)
4. **Action items** (3 specific next steps)

Format with clear headers.`,
      }],
    });

    res.json({ analysis: response.content[0]?.text || 'No analysis generated.' });
  } catch (err) {
    console.error('Competitor analyze error:', err);
    res.status(500).json({ error: 'Failed to analyze competitor' });
  }
});

module.exports = router;
