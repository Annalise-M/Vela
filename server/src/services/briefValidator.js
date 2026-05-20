const Anthropic = require('@anthropic-ai/sdk');
const { withRetry } = require('../utils/retry');

const client = new Anthropic();

async function validateBrief(markdown, { recentSwaps = [] } = {}) {
  console.log('[validator] Starting brief validation...');

  const swapList = recentSwaps.length > 0 ? recentSwaps.join(', ') : 'none currently';

  const prompt = `You are a strict copy editor. Fix specific violations in this Etsy shop brief.

VIOLATION RULES:
1. BUDGET LANGUAGE: Etsy sellers CANNOT allocate budget to specific listings. Any sentence containing "reallocate," "allocate budget/spend to [listing]," "increase bid on," or "move budget to" is WRONG.
   FIX: Replace the violating sentence with: "With fewer listings competing for your daily budget, impressions will naturally shift to your remaining performers."

2. PAUSE ON LOW-IMPRESSION LISTINGS: Do not recommend pausing any listing with fewer than 150 ad impressions. There isn't enough data to make a call.
   FIX: Change to "Monitor [listing] — insufficient impression data to make a call yet."

3. HERO SWAP ON RECENT LISTINGS: Do not recommend hero swaps on listings swapped within the last 14 days: ${swapList}
   FIX: Remove or redirect to a listing that hasn't been swapped recently.

If there are NO violations, return the brief unchanged.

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

  // Log whether fixes were applied
  const hadReallocate = /reallocat/i.test(markdown);
  const hasReallocate = /reallocat/i.test(result);

  if (hadReallocate && !hasReallocate) {
    console.log('[validator] Fixed "reallocate" violation');
  } else if (hadReallocate && hasReallocate) {
    console.log('[validator] WARNING: "reallocate" violation persists after validation');
  }

  if (!hadReallocate) {
    console.log('[validator] No violations detected — brief passed clean');
  }

  return result;
}

module.exports = { validateBrief };
