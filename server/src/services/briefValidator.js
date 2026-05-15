const Anthropic = require('@anthropic-ai/sdk');
const { shopContext } = require('../prompts/dailyBrief');
const { withRetry } = require('../utils/retry');

const client = new Anthropic();

async function validateBrief(markdown) {
  console.log('[validator] Starting brief validation...');

  // Compute recent swaps (< 14 days)
  const recentSwaps = [...new Set(
    shopContext.heroSwapHistory
      .filter(h => (Date.now() - new Date(h.date).getTime()) / 86400000 < 14)
      .map(h => h.listing)
  )];

  // Low impression listings that should not be paused
  const noPause = shopContext.listingImpressions
    .filter(l => !l.canPause)
    .map(l => l.name);

  const prompt = `You are a strict copy editor. Fix specific violations in this Etsy shop brief.

VIOLATION RULES:
1. BUDGET LANGUAGE: Etsy sellers CANNOT allocate budget to specific listings. Any sentence containing "reallocate," "allocate budget/spend to [listing]," "increase bid on," or "move budget to" is WRONG.
   FIX: Replace the violating sentence with: "With fewer listings competing for your daily budget, impressions will naturally shift to your remaining performers."

2. PAUSE ON LOW-IMPRESSION LISTINGS: These listings have < 150 impressions and MUST NOT be recommended for pausing:
   ${noPause.join(', ')}
   FIX: If the brief says to pause any of these, change it to ONLY recommend pausing Workout Tracker (which has 150+ impressions). For the others, add: "Monitor [listing] — only ${noPause.map(n => n.split(' (')[0]).join(' and ')} don't have enough impressions yet to make a call."

3. HERO SWAP ON RECENT LISTINGS: Do not recommend hero swaps on:
   ${recentSwaps.join(', ')}
   FIX: Remove or redirect to an untested listing from: ${shopContext.unswappedListings.slice(0, 3).join(', ')}.

OUTPUT: Return ONLY the corrected markdown. No commentary, no labels, no "Here's the fixed version." Just the markdown.

BRIEF TO FIX:
${markdown}`;

  const response = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  }));

  const result = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Check if fixes were applied
  const hadReallocate = /reallocat/i.test(markdown);
  const hasReallocate = /reallocat/i.test(result);

  if (hadReallocate && !hasReallocate) {
    console.log('[validator] Fixed "reallocate" violation');
  } else if (hadReallocate && hasReallocate) {
    console.log('[validator] WARNING: "reallocate" violation persists after validation');
  }

  const hadPauseViolation = noPause.some(name => {
    const shortName = name.toLowerCase();
    return new RegExp(`(pause|toggle off|turn off).{0,80}${shortName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(markdown);
  });
  const hasPauseViolation = noPause.some(name => {
    const shortName = name.toLowerCase();
    return new RegExp(`(pause|toggle off|turn off).{0,80}${shortName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(result);
  });

  if (hadPauseViolation && !hasPauseViolation) {
    console.log('[validator] Fixed pause-on-low-impressions violation');
  } else if (hadPauseViolation && hasPauseViolation) {
    console.log('[validator] WARNING: pause violation persists after validation');
  }

  if (!hadReallocate && !hadPauseViolation) {
    console.log('[validator] No violations detected — brief passed clean');
  }

  return result;
}

module.exports = { validateBrief };
