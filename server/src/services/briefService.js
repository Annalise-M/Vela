const Anthropic = require('@anthropic-ai/sdk');
const { buildDailyBriefPrompt } = require('../prompts/dailyBrief');
const { getShop, getActiveListings, getReceipts } = require('./etsyClient');
const { store } = require('../routes/auth');

const client = new Anthropic();

// In-memory brief history (swap for DB later)
const briefHistory = [];

async function generateBrief({ screenshotAnalysis }) {
  let shopData = null;
  let listings = null;
  let receipts = null;

  // Fetch API data if connected
  if (store.accessToken && process.env.ETSY_SHOP_ID) {
    const shopId = process.env.ETSY_SHOP_ID;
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

  const prompt = buildDailyBriefPrompt({
    shopData,
    listings,
    receipts,
    screenshotAnalysis,
    previousBriefs: briefHistory.slice(-3).map(b => ({
      date: b.date,
      headline: b.headline,
    })),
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
      etsyApi: !!store.accessToken,
      screenshot: !!screenshotAnalysis,
      previousBriefs: briefHistory.length,
    },
  };

  briefHistory.push(brief);

  return brief;
}

function getBriefHistory() {
  return briefHistory.slice().reverse();
}

module.exports = { generateBrief, getBriefHistory };
