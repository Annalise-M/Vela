const Anthropic = require('@anthropic-ai/sdk');
const { getShopMemory, saveShopMemory, getBriefs, getExperiments, getBriefCount } = require('../db/database');
const { findSimilarBriefs } = require('./embeddings');
const { withRetry } = require('../utils/retry');

const client = new Anthropic();

async function buildMemoryContext(userId) {
  const [memory, recentBriefs, experiments, briefCount] = await Promise.all([
    getShopMemory(userId),
    getBriefs(userId, { limit: 3 }),
    getExperiments(userId),
    getBriefCount(userId),
  ]);

  const sections = [];

  // 1. Shop memory — the cumulative understanding
  if (memory?.content) {
    sections.push(`## SHOP MEMORY\n${memory.content}`);
  } else if (briefCount === 0) {
    sections.push('## SHOP MEMORY\nNo memory yet — this is the first brief. Establish baselines for future comparison.');
  }

  // 2. Recent briefs — what happened in the last few sessions
  if (recentBriefs.length > 0) {
    const recentLines = recentBriefs.map(b => {
      const dateStr = new Date(b.date).toLocaleDateString();
      const insights = b.key_insights || b.headline || 'No insights extracted';
      return `[${dateStr}] ${insights}`;
    });
    sections.push(`## RECENT BRIEFS\n${recentLines.join('\n\n')}`);
  }

  // 3. Active experiments — what's running and pending
  const activeExperiments = experiments.filter(e => !e.confirmed);
  if (activeExperiments.length > 0) {
    const expLines = activeExperiments.slice(0, 10).map(e => {
      const date = e.date ? new Date(e.date).toLocaleDateString() : 'unknown date';
      const result = e.result ? ` — ${e.result}` : ' — pending';
      return `- ${e.type}: ${e.listing || 'shop-wide'} (${date})${result}`;
    });
    sections.push(`## ACTIVE EXPERIMENTS\n${expLines.join('\n')}`);
  }

  // 4. Semantic search — relevant historical briefs (beyond the recent 3)
  if (briefCount > 3) {
    try {
      const recentIds = new Set(recentBriefs.map(b => b.id));
      const queryText = recentBriefs
        .filter(b => b.key_insights)
        .map(b => b.key_insights)
        .join(' ');

      if (queryText) {
        const similar = await findSimilarBriefs(userId, queryText, 3);
        const historical = similar.filter(b => !recentIds.has(b.id));
        if (historical.length > 0) {
          const histLines = historical.map(b => {
            const dateStr = new Date(b.date).toLocaleDateString();
            return `[${dateStr}] ${b.key_insights}`;
          });
          sections.push(`## RELEVANT HISTORY\n${histLines.join('\n\n')}`);
        }
      }
    } catch (err) {
      console.error('Semantic search error (non-fatal):', err.message);
    }
  }

  if (sections.length === 0) {
    return '\n\n## MEMORY\nNo historical context available yet. Establish baselines for future comparison.';
  }

  return '\n\n' + sections.join('\n\n') + '\n\nReference this history where relevant. Note patterns. Call out improving or declining trends.';
}

async function updateShopMemory(userId, brief) {
  const [currentMemory, briefCount, experiments] = await Promise.all([
    getShopMemory(userId),
    getBriefCount(userId),
    getExperiments(userId),
  ]);

  const existingMemory = currentMemory?.content || '';

  const experimentSummary = experiments.slice(0, 15).map(e => {
    const status = e.confirmed ? 'confirmed' : 'pending';
    const result = e.result || 'no result yet';
    return `- ${e.type}: ${e.listing || 'shop-wide'} (${e.date}) [${status}] ${result}`;
  }).join('\n');

  const prompt = `You maintain a rolling memory document for an Etsy shop intelligence agent called Vela. This memory is the agent's cumulative understanding of the shop — it compounds with every brief.

${existingMemory ? `CURRENT MEMORY:\n${existingMemory}` : 'No existing memory — this is the first brief. Build the initial memory from scratch.'}

NEW BRIEF JUST GENERATED (Brief #${briefCount}):
${brief.markdown}

EXPERIMENTS FROM DATABASE:
${experimentSummary || 'None logged yet.'}

UPDATE THE MEMORY DOCUMENT. Rules:
- Use this structure: SHOP IDENTITY, PROVEN LEVERS, LISTING ROSTER, PERFORMANCE TIERS, ETSY ADS MECHANICS, TRAFFIC PICTURE, SEO STATUS, WARM LEADS, EXPERIMENTS LOG, TIMING PATTERNS OBSERVED, SHOP STAGE
- Update metrics with latest values from the new brief
- Preserve important historical context (proven levers, past experiment results, timing patterns)
- Add new experiments and update existing ones with results
- Track patterns and observations that compound over time
- Note what's changed since the last update
- Keep the document under 1000 words — be dense and specific, not verbose
- Start with the shop name, "Last updated: [today's date] (Brief #${briefCount})"
- Every claim must come from actual brief data or existing memory — never fabricate

Output ONLY the updated memory document. No commentary, no markdown fences.`;

  const response = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    messages: [{ role: 'user', content: prompt }],
  }));

  const updatedMemory = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  await saveShopMemory(userId, updatedMemory, briefCount);
  console.log(`[memory] Shop memory updated for user ${userId} (Brief #${briefCount})`);
}

module.exports = { buildMemoryContext, updateShopMemory };
