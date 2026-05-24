const Anthropic = require('@anthropic-ai/sdk');
const { buildStaticInstructions, buildDynamicContext } = require('../prompts/dailyBrief');
const { getShop, getActiveListings, getReceipts } = require('./etsyClient');
const { getValidToken, getUserShopId } = require('../routes/auth');
const { updateShopPulse, upsertListingPulse, achieveMilestone, getSettings, saveBrief, saveBriefSummary, getBriefs, getBriefCount, getExperiments, getListingPulse, getActionState, getShopMemory, saveTokenUsage } = require('../db/database');
const { withRetry } = require('../utils/retry');
const { validateBrief } = require('./briefValidator');
const { buildMemoryContext, updateShopMemory } = require('./memoryService');
const { query } = require('../db/postgres');

const client = new Anthropic();

function logTokenUsage(label, response, extra = {}) {
  const usage = response.usage;
  if (!usage) return;
  const cost = (usage.input_tokens / 1000000) * 3 + (usage.output_tokens / 1000000) * 15;
  const cacheStats = {};
  if (usage.cache_creation_input_tokens) cacheStats.cache_creation = usage.cache_creation_input_tokens;
  if (usage.cache_read_input_tokens) cacheStats.cache_read = usage.cache_read_input_tokens;
  console.log(`[${label} TOKEN USAGE]`, {
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    total_tokens: usage.input_tokens + usage.output_tokens,
    estimated_cost: cost.toFixed(4) + ' USD',
    ...cacheStats,
    ...extra,
  });
  if (cacheStats.cache_creation || cacheStats.cache_read) {
    console.log(`[CACHE STATS]`, {
      cache_creation_input_tokens: usage.cache_creation_input_tokens || 0,
      cache_read_input_tokens: usage.cache_read_input_tokens || 0,
      input_tokens: usage.input_tokens,
      cache_hit: (usage.cache_read_input_tokens || 0) > 0,
    });
  }
  return { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cost };
}

async function trackTokenUsage(userId, callType, model, response) {
  const usage = response.usage;
  if (!usage) return;
  const cost = (usage.input_tokens / 1000000) * 3 + (usage.output_tokens / 1000000) * 15;
  try {
    await saveTokenUsage(userId, {
      callType, model,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      estimatedCost: cost,
    });
  } catch (err) {
    console.error('[token tracking] Save error (non-fatal):', err.message);
  }
}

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

  const [settings, recentBriefs, memoryContext, experiments, listingPulse, shopMemoryRow] = await Promise.all([
    getSettings(userId),
    getBriefs(userId, { limit: 3 }),
    // Exclude shop memory from memoryContext — it's injected separately in Tier 2
    buildMemoryContext(userId, { excludeShopMemory: true }),
    getExperiments(userId),
    getListingPulse(userId),
    getShopMemory(userId),
  ]);

  // Fetch completed actions from last 14 days (older ones are in shop_memory)
  let completedActions = [];
  try {
    const { rows } = await query(
      `SELECT action_key, action_text FROM action_state
       WHERE user_id = $1 AND status = 'complete'
       AND confirmed_at >= NOW() - INTERVAL '14 days'`,
      [userId]
    );
    completedActions = rows.filter(r => r.action_text).map(r => ({
      key: r.action_key,
      text: r.action_text,
    }));
    console.log('[TIER 1 COMPLETED ACTIONS]', completedActions.map(a => a.key));
  } catch (err) {
    console.error('[brief] Completed actions query error (non-fatal):', err.message);
  }

  // Extract standing suppression instructions from shop memory
  let suppressions = [];
  const memContent = shopMemoryRow?.content || '';
  const suppressionPatterns = /^.*(?:do not resurface|do not re-surface|do not re-recommend|suppress until|stop suggesting|stop recommending).*$/gim;
  let suppMatch;
  while ((suppMatch = suppressionPatterns.exec(memContent)) !== null) {
    suppressions.push(suppMatch[0].trim());
  }
  if (suppressions.length > 0) {
    console.log('[TIER 1 SUPPRESSIONS]', suppressions);
  }

  // Compute swap status server-side (authoritative — not LLM-calculated)
  const today = new Date();
  const todayStr = today.toISOString().split('T')[0];
  console.log('[BRIEF DATE]', todayStr);

  // Gather swaps from experiments table + shop memory text
  const swapStatus = [];
  const swapsByListing = new Map();

  // From experiments table
  for (const exp of experiments) {
    if (exp.type === 'hero_swap' && exp.listing && exp.date) {
      const name = exp.listing;
      const swapDate = new Date(exp.date);
      if (!swapsByListing.has(name) || swapDate > swapsByListing.get(name).swapDate) {
        swapsByListing.set(name, { listing: name, swapDate });
      }
    }
  }

  // Also parse swap dates from shop memory (e.g. "Hero swap live May 23")
  const swapMemoryPattern = /([A-Z][a-zA-Z\s&]+?)(?::\s*|—\s*|\s+)(?:Hero swap|hero swap|swap)\s+(?:live|initiated|confirmed)\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}(?:,?\s*\d{4})?)/gi;
  let swapMemMatch;
  while ((swapMemMatch = swapMemoryPattern.exec(memContent)) !== null) {
    const name = swapMemMatch[1].trim().replace(/^-\s*/, '');
    let dateStr = swapMemMatch[2].trim();
    // Add current year if missing
    if (!/\d{4}/.test(dateStr)) dateStr += `, ${today.getFullYear()}`;
    const swapDate = new Date(dateStr);
    if (!isNaN(swapDate.getTime())) {
      if (!swapsByListing.has(name) || swapDate > swapsByListing.get(name).swapDate) {
        swapsByListing.set(name, { listing: name, swapDate });
      }
    }
  }

  // Check for read confirmations in action_state and shop memory
  const readConfirmedKeys = new Set(
    completedActions
      .filter(a => a.key?.startsWith('swap_read_'))
      .map(a => a.key)
  );
  const readConfirmedInMemory = new Set();
  const readMemPattern = /([A-Za-z\s&]+?)\s+swap read complete/gi;
  let readMemMatch;
  while ((readMemMatch = readMemPattern.exec(memContent)) !== null) {
    readConfirmedInMemory.add(readMemMatch[1].trim().toLowerCase());
  }

  for (const [name, swap] of swapsByListing) {
    const daysElapsed = Math.floor((today - swap.swapDate) / 86400000);
    if (daysElapsed > 30) continue; // Old swaps, skip

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const readKey = `swap_read_${slug}`;
    const readConfirmed = readConfirmedKeys.has(readKey) || readConfirmedInMemory.has(name.toLowerCase());

    const monitoringUntil = new Date(swap.swapDate);
    monitoringUntil.setDate(monitoringUntil.getDate() + 3);

    swapStatus.push({
      listing: name,
      swapDate: swap.swapDate.toISOString().split('T')[0],
      daysElapsed,
      monitoringUntil: monitoringUntil.toISOString().split('T')[0],
      readConfirmed,
      status: readConfirmed ? 'COMPLETE' : daysElapsed < 3 ? 'MONITORING' : daysElapsed < 5 ? 'READ_NOW' : 'OVERDUE',
    });
  }

  if (swapStatus.length > 0) {
    console.log('[SWAP STATUS]', swapStatus.map(s => `${s.listing}: ${s.status} (${s.daysElapsed}d)`));
  }

  // Tier listings by activity level for token efficiency
  let tieredListings = null;
  if (listings) {
    const pulseByName = {};
    for (const lp of listingPulse) {
      pulseByName[lp.name.toLowerCase()] = lp;
    }
    const recentExpListings = new Set(
      experiments
        .filter(e => e.date && (Date.now() - new Date(e.date).getTime()) / 86400000 < 30)
        .map(e => e.listing?.toLowerCase())
        .filter(Boolean)
    );

    const active = [];
    const stable = [];
    for (const l of listings) {
      const titleLower = l.title.toLowerCase();
      const pulse = pulseByName[titleLower] || pulseByName[l.title];
      const hasExperiment = recentExpListings.has(titleLower);
      const hasPulse = pulse?.signal === 'strong' || pulse?.signal === 'pause';
      const hasTrend = pulse?.trend === 'up' || pulse?.trend === 'down';
      const isActive = hasPulse || hasTrend || hasExperiment || l.numFavorers > 5;

      if (isActive) {
        active.push(l);
      } else {
        stable.push({ title: l.title, price: l.price, numFavorers: l.numFavorers });
      }
    }
    tieredListings = { active, stable };
  }

  // Listing count mismatch check
  const confirmedCount = parseInt(settings?.active_listing_count) || shopData?.activeListings || listings?.length || null;
  if (confirmedCount && screenshotAnalysis) {
    const extractedNames = new Set();
    for (const l of (screenshotAnalysis.listingPerformance || [])) {
      extractedNames.add((l.title || l.name || '').toLowerCase().trim());
    }
    for (const l of (screenshotAnalysis.adsPerformance?.listings || [])) {
      extractedNames.add((l.title || l.name || '').toLowerCase().trim());
    }
    extractedNames.delete('');
    if (extractedNames.size > confirmedCount) {
      console.warn('[LISTING COUNT MISMATCH]', { extracted: extractedNames.size, confirmed: confirmedCount });
      screenshotAnalysis._listingCountMismatch =
        `Screenshot shows ${extractedNames.size} listings but shop has ${confirmedCount} confirmed active listings. ` +
        'Treating confirmed count as authoritative. Extra rows may be drafts or inactive.';
    }
  }

  // Build dynamic constraints from DB for hard rules + validation
  const recentSwaps = experiments
    .filter(e => e.type === 'hero_swap' && e.date && (Date.now() - new Date(e.date).getTime()) / 86400000 < 14)
    .map(e => e.listing)
    .filter(Boolean);
  const uniqueRecentSwaps = [...new Set(recentSwaps)];

  const staticInstructions = buildStaticInstructions();
  const dynamicContext = buildDynamicContext({
    shopData,
    listings: tieredListings || listings,
    receipts,
    screenshotAnalysis,
    previousBriefs: recentBriefs.map(b => ({
      date: b.date,
      headline: b.headline,
    })),
    settings,
    memoryContext,
    recentSwaps: uniqueRecentSwaps,
    listingPulse,
    completedActions,
    suppressions,
    swapStatus,
    shopMemory: shopMemoryRow?.content || null,
  });

  const response = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    system: [
      {
        type: 'text',
        text: staticInstructions,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [{ role: 'user', content: dynamicContext }],
  }));

  logTokenUsage('BRIEF', response);
  trackTokenUsage(userId, 'brief', 'claude-sonnet-4-6', response);

  let markdown = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Validate and fix constraint violations via a second Claude pass
  try {
    console.log('[brief] Running validator...');
    markdown = await validateBrief(markdown, { recentSwaps: uniqueRecentSwaps });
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
    rawExtracted: screenshotAnalysis || null,
  };

  await saveBrief(userId, brief);

  // Generate brief summary via Haiku (async, non-blocking)
  generateBriefSummary(brief.id, markdown).catch(err =>
    console.error('Summary generation error (non-fatal):', err.message)
  );

  // Async post-processing: insights, memory, tracking, cleanup
  extractAndEmbedInsights(userId, brief).catch(err =>
    console.error('Embedding error (non-fatal):', err.message)
  );

  updateShopMemory(userId, brief).catch(err =>
    console.error('Memory update error (non-fatal):', err.message)
  );

  updateTrackingFromBrief({ userId, screenshotAnalysis, shopData, receipts, brief }).catch(err =>
    console.error('Tracking update error (non-fatal):', err.message)
  );

  // Prune old completed actions (>30 days — already absorbed into shop_memory)
  pruneOldActions(userId).catch(err =>
    console.error('Action pruning error (non-fatal):', err.message)
  );

  return brief;
}

async function generateBriefSummary(briefId, markdown) {
  const summaryResponse = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 300,
    messages: [{
      role: 'user',
      content: `Summarize this brief in under 150 words. Include: headline, top 3 key numbers, HIGH priority actions only. Plain text, no markdown headers, no bold.\n\nBrief:\n${markdown}`,
    }],
  });
  const summary = summaryResponse.content[0]?.text?.trim();
  if (summary) {
    await saveBriefSummary(briefId, summary);
    console.log(`[brief] Summary saved (${summary.length} chars)`);
  }
}

async function pruneOldActions(userId) {
  const { rowCount } = await query(
    `DELETE FROM action_state
     WHERE user_id = $1 AND status = 'complete'
     AND confirmed_at < NOW() - INTERVAL '30 days'`,
    [userId]
  );
  if (rowCount > 0) {
    console.log(`[actions] Pruned ${rowCount} old completed action(s)`);
  }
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

  trackTokenUsage(userId, 'insight_extraction', 'claude-sonnet-4-6', insightResponse);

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

  // Only match quoted listing names: "Listing Name" — X% CTR
  const ctrPattern = /[""\u201c\u201d]([^""\u201c\u201d]{4,60})[""\u201c\u201d]\s*[-\u2014]\s*([\d.]+)%\s*CTR/gi;
  let match;
  while ((match = ctrPattern.exec(brief.markdown)) !== null) {
    const name = match[1].trim();
    const ctr = parseFloat(match[2]);
    if (!isNaN(ctr) && !name.includes('\n')) {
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

async function getBriefHistory(userId, { includeDismissed } = {}) {
  const briefs = await getBriefs(userId, { includeDismissed });
  return briefs.map(b => ({
    ...b,
    dataSources: b.data_sources || {},
  }));
}

module.exports = { generateBrief, getBriefHistory };
