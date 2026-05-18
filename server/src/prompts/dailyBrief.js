const shopContext = {
  daysSinceLaunch: 31,
  stage: 'pre-first-sale',
  daysSinceSEOUpdate: 24,
  warmLeads: 4,
  autoOffers: {
    favorites: 'FANFAV15 — 15% off (active)',
    abandonedCart: 'YOUFORGOTSOMETHING — 15% off (active)',
    thankYou: 'THANKYOU — 20% off (active)',
  },
  heroSwapHistory: [
    { listing: 'Ultimate PCOS Wellness Bundle', date: '2026-04-28', checkBack: '2026-05-12', status: 'confirmed-win', result: 'CTR 0.8% → 1.5%' },
    { listing: 'Ultimate PCOS Wellness Bundle', date: '2026-05-15', checkBack: '2026-05-22', status: 'pending', result: 'Second refinement' },
    { listing: 'PCOS Nutrition System Bundle', date: '2026-05-15', checkBack: '2026-05-22', status: 'pending', result: 'Was 0.04% CTR, swapped to emotional framing' },
    { listing: 'PCOS TTC Journey Bundle', date: '2026-05-15', checkBack: '2026-05-22', status: 'pending', result: 'CTR dropped from 1.4% to 0%' },
  ],
  unswappedListings: [
    'PCOS Recipe Collection', 'PCOS Workout Tracker', 'PCOS Supplement Tracker',
    'PCOS Cycle Tracker', 'PCOS Fertility Tracker standalone', 'PCOS Starter Bundle',
  ],
  featuredOrder: ['Blood Work Tracker', 'Ultimate Wellness Bundle', 'Nutrition System Bundle', 'Wellness Foundations Bundle'],
  listingImpressions: [
    { name: 'Workout Tracker', impressions: '141-278', ctr: '0%', canPause: true },
    { name: 'TTC Journey Bundle', impressions: '~80', ctr: '0%', canPause: false, reason: 'hero just swapped May 15' },
    { name: 'Fertility Tracker standalone', impressions: '16-24', ctr: '0%', canPause: false, reason: 'too few impressions' },
    { name: 'Cycle Tracker', impressions: '7-16', ctr: '0%', canPause: false, reason: 'too few impressions' },
  ],
  topPerformers: [
    'Wellness Foundations Bundle — 2.2% CTR',
    'Ultimate Wellness Bundle — 1.5% CTR',
    'Blood Work Tracker — 8.8% CTR (low impressions)',
  ],
};

function buildDailyBriefPrompt({ shopData, listings, receipts, screenshotAnalysis, previousBriefs, settings, memoryContext }) {
  // Validate screenshot listing counts against ground truth
  if (screenshotAnalysis) {
    const groundTruthCount = shopData?.activeListings || listings?.length || null;
    if (groundTruthCount && screenshotAnalysis.listingPerformance) {
      const visionCount = screenshotAnalysis.listingPerformance.length;
      if (visionCount > groundTruthCount) {
        screenshotAnalysis._listingCountNote =
          `Vision extracted ${visionCount} listings but ground truth is ${groundTruthCount}. ` +
          'Vision count may include duplicates due to scroll position. Using ground truth count as authoritative.';
        screenshotAnalysis.listingPerformance = screenshotAnalysis.listingPerformance.slice(0, groundTruthCount);
      }
    }
  }

  const launchDate = settings?.launch_date || '2026-04-11';
  const daysSinceLaunch = Math.floor((Date.now() - new Date(launchDate).getTime()) / 86400000);
  const stage = settings?.stage || shopContext.stage;
  const niche = settings?.niche || 'PCOS';
  const seoDate = settings?.seo_update_date || '2026-04-18';
  const daysSinceSEO = Math.floor((Date.now() - new Date(seoDate).getTime()) / 86400000);
  const tone = settings?.brief_tone || 'balanced';
  const priorityFocus = settings?.priority_focus || 'all';
  const userNotes = settings?.notes || '';

  const toneMap = {
    direct: 'Be extremely direct. No encouragement — just data and the call.',
    encouraging: 'Be warm and encouraging while staying actionable.',
    balanced: 'Be direct and opinionated but include enough context to explain why.',
  };

  // Compute recent swaps (< 14 days)
  const recentSwaps = shopContext.heroSwapHistory
    .filter(h => (Date.now() - new Date(h.date).getTime()) / 86400000 < 14)
    .map(h => h.listing);
  const uniqueRecentSwaps = [...new Set(recentSwaps)];

  // Low impression listings
  const lowImpressionListings = shopContext.listingImpressions
    .filter(l => !l.canPause)
    .map(l => `${l.name} (${l.impressions} impressions — ${l.reason})`);

  const validPauseCandidates = shopContext.listingImpressions
    .filter(l => l.canPause)
    .map(l => `${l.name} (${l.impressions} impressions, ${l.ctr} CTR)`);

  // ─── HARD RULES (front-loaded) ───
  const HARD_RULES = `
## HARD RULES — EVERY RECOMMENDATION MUST PASS THESE

ETSY ADS (the platform only allows shop-wide daily budget + per-listing on/off):
  ✅ "Toggle off [listing] in Etsy Ads"
  ✅ "Adjust daily budget to $X"
  ✅ "Improve hero image on [listing]"
  ❌ NEVER: "Allocate/reallocate budget to [listing]"
  ❌ NEVER: "Increase spend/bid on [listing]"
  ❌ NEVER: Any per-listing budget language
  When pausing a listing, do NOT name where budget goes. Just say "toggle off."

HERO SWAPS (do not recommend swapping these — swapped within 14 days):
${uniqueRecentSwaps.map(l => `  ❌ ${l} — swapped recently, in observation`).join('\n')}
  ✅ OK to recommend swaps on: ${shopContext.unswappedListings.join(', ')}

PAUSE THRESHOLDS (need 150+ impressions to recommend pausing):
  ✅ Can pause: ${validPauseCandidates.join('; ') || 'none'}
${lowImpressionListings.map(l => `  ❌ Cannot pause: ${l}`).join('\n')}
`;

  // ─── SHOP CONTEXT (concise) ───
  const SHOP_CONTEXT = `
## SHOP CONTEXT
Day ${daysSinceLaunch} post-launch. Stage: ${stage}. Niche: ${niche}. SEO updated ${daysSinceSEO} days ago.
${shopContext.warmLeads} warm leads (favorites) with auto-offer coupons active.
Top performers: ${shopContext.topPerformers.join('; ')}.
Hero swap Apr 28 on Ultimate Bundle: CTR 0.8% → 1.5% (proven method).
May 15: swapped Nutrition System, TTC Journey, refined Ultimate Bundle. Check back May 22.
Featured order updated May 15: ${shopContext.featuredOrder.join(' → ')}.
${userNotes ? `Seller notes: ${userNotes}` : ''}
Calibrate advice to a pre-first-sale shop. Improving CTR and growing favorites IS progress.
`;

  // ─── DATA ───
  const DATA = `
## TODAY'S DATA
Shop API: ${shopData ? JSON.stringify(shopData) : 'Not connected.'}
Listings: ${listings ? JSON.stringify(listings) : 'Not available.'}
Orders: ${receipts ? JSON.stringify(receipts) : 'Not available.'}
Screenshots: ${screenshotAnalysis ? JSON.stringify(screenshotAnalysis) : 'None uploaded.'}
${screenshotAnalysis?._listingCountNote ? `⚠️ ${screenshotAnalysis._listingCountNote}` : ''}
Previous briefs: ${previousBriefs?.length ? JSON.stringify(previousBriefs) : 'None.'}
${memoryContext || ''}
`;

  // ─── BRIEF INSTRUCTIONS ───
  const INSTRUCTIONS = `
## GENERATE A DAILY BRIEF

${toneMap[tone] || toneMap.balanced}
${priorityFocus !== 'all' ? `Prioritize ${priorityFocus} insights.` : ''}

### 1. HEADLINE
One specific, opinionated sentence. Not generic.

### 2. KEY NUMBERS
Bullet list. One metric per bullet, short. Do NOT cram multiple listings into one bullet.

### 3. WHAT'S WORKING
2-3 specifics with listing names and numbers.

### 4. WHAT NEEDS ATTENTION
2-3 specifics. Distinguish "needs fixing" from "needs patience."

### 5. TODAY'S ACTIONS
3-5 actions ranked [HIGH] [MEDIUM] [LOW]. Each must be:
- Specific and doable in one sitting
- Tied to actual data
- Compliant with ALL hard rules above

### 6. PATTERNS & MEMORY
Emerging patterns, trajectory tracking, seasonal flags.

Keep under 800 words total. Every claim must reference actual data. Never make up numbers.
`;

  // ─── FINAL CHECK (repeated at end for recency bias) ───
  const FINAL_CHECK = `
## FINAL CHECK — READ BEFORE OUTPUTTING

Review every action item you wrote. For each one:
1. Does it suggest per-listing budget control (allocate, reallocate, increase bid, move spend)?
   → Rewrite: use "toggle off" language only. Do not name a destination listing for budget.
2. Does it recommend a hero swap on ${uniqueRecentSwaps.join(' or ')}?
   → Remove or redirect to an untested listing: ${shopContext.unswappedListings.slice(0, 3).join(', ')}.
3. Does it recommend pausing ${lowImpressionListings.map(l => l.split(' (')[0]).join(' or ')}?
   → Change to "monitor — insufficient data" language.

Only output after all checks pass.
`;

  return `You are Vela, an AI shop intelligence agent for Etsy sellers.
${HARD_RULES}
${SHOP_CONTEXT}
${DATA}
${INSTRUCTIONS}
${FINAL_CHECK}`;
}

module.exports = { buildDailyBriefPrompt, shopContext };
