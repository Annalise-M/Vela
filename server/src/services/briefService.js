const Anthropic = require('@anthropic-ai/sdk');
const { buildDailyBriefPrompt } = require('../prompts/dailyBrief');
const { getShop, getActiveListings, getReceipts } = require('./etsyClient');
const { getValidToken } = require('../routes/auth');
const { updateShopPulse, upsertListingPulse, achieveMilestone, getSettings, saveBrief, getBriefs } = require('../db/database');

const client = new Anthropic();

// Brief history is now persisted to SQLite via saveBrief/getBriefs

async function generateBrief({ screenshotAnalysis }) {
  let shopData = null;
  let listings = null;
  let receipts = null;

  // Fetch API data if connected
  const shopId = process.env.ETSY_SHOP_ID;
  const hasToken = shopId && await getValidToken(shopId);
  if (hasToken) {
    const results = await Promise.allSettled([
      getShop(shopId),
      getActiveListings(shopId),
      getReceipts(shopId),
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

  // Fetch user settings and inject into prompt context
  const settings = getSettings();
  const recentBriefs = getBriefs({ limit: 3 });

  // Build memory context from previous brief insights (if any exist with embeddings)
  let memoryContext = '';
  const existingBriefs = getBriefs({ limit: 1 });
  if (existingBriefs.length > 0 && existingBriefs[0].key_insights) {
    try {
      const { findSimilarBriefs } = require('./embeddings');
      // Use most recent brief's insights as query to find relevant past context
      const recentInsights = recentBriefs
        .filter(b => b.key_insights)
        .map(b => b.key_insights)
        .join(' ');
      if (recentInsights) {
        const similar = await findSimilarBriefs(recentInsights, 3);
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

  const response = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  });

  const markdown = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Extract headline (first line after "### 1. HEADLINE")
  const headlineMatch = markdown.match(/###\s*1\.\s*HEADLINE\s*\n+(.+)/i);
  const headline = headlineMatch ? headlineMatch[1].trim() : 'Daily brief generated';

  const briefCount = getBriefs().length;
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

  // Persist to SQLite
  saveBrief(brief);

  // --- Extract key insights and generate embedding (async, non-blocking) ---
  extractAndEmbedInsights(brief).catch(err =>
    console.error('Embedding error (non-fatal):', err.message)
  );

  // --- Update tracking data after brief generation ---
  updateTrackingFromBrief({ screenshotAnalysis, shopData, receipts, brief });

  return brief;
}

async function extractAndEmbedInsights(brief) {
  // Step 1: Extract key insights via a small Claude call
  const insightResponse = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 200,
    messages: [{
      role: 'user',
      content: `Extract 3-5 key insights from this Etsy shop brief as a single paragraph for semantic search. Focus on: metrics, actions taken, what worked, what didn't, shop stage. Be specific and include numbers.\n\nBrief:\n${brief.markdown}`,
    }],
  });

  const keyInsights = insightResponse.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Step 2: Generate embedding
  const { generateEmbedding } = require('./embeddings');
  const embedding = await generateEmbedding(keyInsights);

  // Step 3: Update the brief row with insights and embedding
  saveBrief({
    ...brief,
    keyInsights,
    embedding: JSON.stringify(embedding),
  });
}

function updateTrackingFromBrief({ screenshotAnalysis, shopData, receipts, brief }) {
  try {
    const pulseUpdate = { last_brief_date: brief.date };

    // Update shop pulse from screenshot data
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

    // Update from API data
    if (shopData) {
      if (shopData.numFavorers != null) pulseUpdate.warm_leads = shopData.numFavorers;
      if (shopData.totalSales != null) pulseUpdate.sales = shopData.totalSales;
    }

    updateShopPulse(pulseUpdate);

    // Update listing pulse from brief markdown (parse CTR mentions)
    const ctrPattern = /['"]?([^'"]+?)['"]?\s*[-—]\s*([\d.]+)%\s*CTR/gi;
    let match;
    while ((match = ctrPattern.exec(brief.markdown)) !== null) {
      const name = match[1].trim();
      const ctr = parseFloat(match[2]);
      if (!isNaN(ctr) && name.length > 3) {
        const signal = ctr >= 1.5 ? 'strong' : ctr >= 0.5 ? 'watch' : 'pause';
        upsertListingPulse(name, ctr, signal);
      }
    }

    // Check milestones
    const sales = pulseUpdate.sales || 0;
    if (sales >= 1) achieveMilestone('first_sale');
    if (sales >= 10) achieveMilestone('ten_sales');
    if (sales >= 50) achieveMilestone('fifty_sales');

    if (shopData?.reviewCount > 0) achieveMilestone('first_review');
  } catch (err) {
    console.error('Tracking update error (non-fatal):', err.message);
  }
}

function getBriefHistory() {
  const briefs = getBriefs();
  return briefs.map(b => ({
    ...b,
    dataSources: b.data_sources ? JSON.parse(b.data_sources) : {},
  }));
}

module.exports = { generateBrief, getBriefHistory };
