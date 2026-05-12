const Anthropic = require('@anthropic-ai/sdk');
const { buildDailyBriefPrompt } = require('../prompts/dailyBrief');
const { getShop, getActiveListings, getReceipts } = require('./etsyClient');
const { getValidToken } = require('../routes/auth');
const { updateShopPulse, upsertListingPulse, achieveMilestone, getSettings } = require('../db/database');

const client = new Anthropic();

// In-memory brief history (swap for DB later)
const briefHistory = [];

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
  const prompt = buildDailyBriefPrompt({
    shopData,
    listings,
    receipts,
    screenshotAnalysis,
    previousBriefs: briefHistory.slice(-3).map(b => ({
      date: b.date,
      headline: b.headline,
    })),
    settings,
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

  const brief = {
    id: `brief_${Date.now()}`,
    date: new Date().toISOString(),
    headline,
    markdown,
    dataSources: {
      etsyApi: !!hasToken,
      screenshot: !!screenshotAnalysis,
      previousBriefs: briefHistory.length,
    },
  };

  briefHistory.push(brief);

  // --- Update tracking data after brief generation ---
  updateTrackingFromBrief({ screenshotAnalysis, shopData, receipts, brief });

  return brief;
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
  return briefHistory.slice().reverse();
}

module.exports = { generateBrief, getBriefHistory };
