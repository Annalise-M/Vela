const Anthropic = require('@anthropic-ai/sdk');
const { buildDailyBriefPrompt } = require('../prompts/dailyBrief');
const { getShop, getActiveListings, getReceipts } = require('./etsyClient');
const { getValidToken, getUserShopId } = require('../routes/auth');
const { updateShopPulse, upsertListingPulse, achieveMilestone, getSettings, saveBrief, getBriefs, getBriefCount } = require('../db/database');
const { withRetry } = require('../utils/retry');
const { validateBrief } = require('./briefValidator');

const client = new Anthropic();

async function generateBrief({ userId, screenshotAnalysis }) {
  let shopData = null;
  let listings = null;
  let receipts = null;

  const shopId = await getUserShopId(userId);
  const hasToken = shopId && await getValidToken(userId);
  if (hasToken) {
    const results = await Promise.allSettled([
      getShop(userId, shopId),
      getActiveListings(userId, shopId),
      getReceipts(userId, shopId),
    ]);

    if (results[0].status === 'fulfilled') {
      const s = results[0].value;
      shopData = {
        name: s.shop_name,
        totalSales: s.transaction_sold_count,
        reviewCount: s.review_count,
        reviewAverage: s.review_average,
        numFavorers: s.num_favorers,
        activeListings: s.listing_active_count,
      };
    }

    if (results[1].status === 'fulfilled') {
      listings = (results[1].value.results || []).map(l => ({
        id: l.listing_id,
        title: l.title,
        price: l.price,
        numFavorers: l.num_favorers,
        quantity: l.quantity,
        tags: l.tags,
        views: l.views,
      }));
    }

    if (results[2].status === 'fulfilled') {
      receipts = (results[2].value.results || []).slice(0, 20).map(r => ({
        id: r.receipt_id,
        status: r.status,
        total: r.grandtotal,
        items: (r.transactions || []).map(t => t.title),
        created: r.create_timestamp,
        buyerMessage: r.message_from_buyer,
      }));
    }
  }

  const settings = await getSettings(userId);
  const recentBriefs = await getBriefs(userId, { limit: 3 });

  // Build memory context from previous brief insights
  let memoryContext = '';
  const existingBriefs = await getBriefs(userId, { limit: 1 });
  if (existingBriefs.length > 0 && existingBriefs[0].key_insights) {
    try {
      const { findSimilarBriefs } = require('./embeddings');
      const recentInsights = recentBriefs
        .filter(b => b.key_insights)
        .map(b => b.key_insights)
        .join(' ');
      if (recentInsights) {
        const similar = await findSimilarBriefs(userId, recentInsights, 3);
        if (similar.length > 0) {
          const memoryEntries = similar.map(b => {
            const dateStr = new Date(b.date).toLocaleDateString();
            return `[Session from ${dateStr}] ${b.key_insights}`;
          }).join('\n\n');
          memoryContext = `\n\n## MEMORY FROM PAST SESSIONS\nThese are relevant insights from your shop's history — use them to give context-aware, compounding advice:\n\n${memoryEntries}\n\nReference this history where relevant. Note patterns. Call out if something is improving or declining over time.`;
        }
      }
    } catch (err) {
      console.error('Memory retrieval error (non-fatal):', err.message);
    }
  }

  if (!memoryContext && existingBriefs.length === 0) {
    memoryContext = '\n\n## MEMORY\nThis is the first brief session. No historical context available yet. Establish baselines for future comparison.';
  }

  const prompt = buildDailyBriefPrompt({
    shopData,
    listings,
    receipts,
    screenshotAnalysis,
    previousBriefs: recentBriefs.map(b => ({
      date: b.date,
      headline: b.headline,
    })),
    settings,
    memoryContext,
  });

  const response = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  }));

  let markdown = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Validate and fix constraint violations via a second Claude pass
  try {
    console.log('[brief] Running validator...');
    markdown = await validateBrief(markdown);
    console.log('[brief] Validator complete');
  } catch (err) {
    console.error('[brief] Validation error (non-fatal):', err.message);
  }

  const headlineMatch = markdown.match(/#{1,3}\s*1\.\s*HEADLINE\s*\n+(.+)/i);
  const headline = headlineMatch
    ? headlineMatch[1].replace(/\*\*/g, '').replace(/^[#>\s]+/, '').trim()
    : 'Daily brief generated';

  const briefCount = await getBriefCount(userId);
  const brief = {
    id: `brief_${Date.now()}`,
    date: new Date().toISOString(),
    headline,
    markdown,
    dataSources: {
      etsyApi: !!hasToken,
      screenshot: !!screenshotAnalysis,
      previousBriefs: briefCount,
    },
  };

  await saveBrief(userId, brief);

  // Extract key insights and generate embedding (async, non-blocking)
  extractAndEmbedInsights(userId, brief).catch(err =>
    console.error('Embedding error (non-fatal):', err.message)
  );

  // Update tracking data after brief generation
  updateTrackingFromBrief({ userId, screenshotAnalysis, shopData, receipts, brief }).catch(err =>
    console.error('Tracking update error (non-fatal):', err.message)
  );

  return brief;
}

async function extractAndEmbedInsights(userId, brief) {
  const insightResponse = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 200,
    messages: [{
      role: 'user',
      content: `Extract 3-5 key insights from this Etsy shop brief as a single paragraph for semantic search. Focus on: metrics, actions taken, what worked, what didn't, shop stage. Be specific and include numbers.\n\nBrief:\n${brief.markdown}`,
    }],
  }));

  const keyInsights = insightResponse.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  const { generateEmbedding } = require('./embeddings');
  const embedding = await generateEmbedding(keyInsights);

  await saveBrief(userId, {
    ...brief,
    keyInsights,
    embedding: JSON.stringify(embedding),
  });
}

async function updateTrackingFromBrief({ userId, screenshotAnalysis, shopData, receipts, brief }) {
  const pulseUpdate = { last_brief_date: brief.date };

  if (screenshotAnalysis) {
    if (screenshotAnalysis.traffic?.totalVisits != null) {
      pulseUpdate.visits_30d = screenshotAnalysis.traffic.totalVisits;
    }
    if (screenshotAnalysis.traffic?.totalViews != null && !pulseUpdate.visits_30d) {
      pulseUpdate.visits_30d = screenshotAnalysis.traffic.totalViews;
    }
    if (screenshotAnalysis.adsPerformance) {
      const ads = screenshotAnalysis.adsPerformance;
      if (ads.impressions != null) pulseUpdate.ad_impressions = ads.impressions;
      if (ads.clicks != null) pulseUpdate.ad_clicks = ads.clicks;
      if (ads.impressions && ads.clicks) {
        pulseUpdate.blended_ctr = ((ads.clicks / ads.impressions) * 100).toFixed(1) + '%';
      }
    }
    if (screenshotAnalysis.revenue?.orders != null) {
      pulseUpdate.sales = screenshotAnalysis.revenue.orders;
    }
  }

  if (shopData) {
    if (shopData.numFavorers != null) pulseUpdate.warm_leads = shopData.numFavorers;
    if (shopData.totalSales != null) pulseUpdate.sales = shopData.totalSales;
  }

  await updateShopPulse(userId, pulseUpdate);

  const ctrPattern = /['"']?([^'"]+?)['"']?\s*[-—]\s*([\d.]+)%\s*CTR/gi;
  let match;
  while ((match = ctrPattern.exec(brief.markdown)) !== null) {
    const name = match[1].trim();
    const ctr = parseFloat(match[2]);
    if (!isNaN(ctr) && name.length > 3) {
      const signal = ctr >= 1.5 ? 'strong' : ctr >= 0.5 ? 'watch' : 'pause';
      await upsertListingPulse(userId, name, ctr, signal);
    }
  }

  const sales = pulseUpdate.sales || 0;
  if (sales >= 1) await achieveMilestone(userId, 'first_sale');
  if (sales >= 10) await achieveMilestone(userId, 'ten_sales');
  if (sales >= 50) await achieveMilestone(userId, 'fifty_sales');
  if (shopData?.reviewCount > 0) await achieveMilestone(userId, 'first_review');
}

async function getBriefHistory(userId) {
  const briefs = await getBriefs(userId);
  return briefs.map(b => ({
    ...b,
    dataSources: b.data_sources || {},
  }));
}

module.exports = { generateBrief, getBriefHistory };
