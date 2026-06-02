const Anthropic = require('@anthropic-ai/sdk');
const { getShopMemory, saveShopMemory, getBriefs, getExperiments, getBriefCount, saveTokenUsage } = require('../db/database');
const { findSimilarBriefs } = require('./embeddings');
const { withRetry } = require('../utils/retry');

const client = new Anthropic();

const MEMORY_WORD_LIMIT = 800;
const MEMORY_COMPRESS_THRESHOLD = 900;
const PROTECTED_HEADER = '## PROTECTED FACTS';

// Extract the PROTECTED FACTS section from memory text (returns { protectedBlock, rest })
function splitProtectedFacts(text) {
  if (!text) return { protectedBlock: '', rest: '' };
  const idx = text.indexOf(PROTECTED_HEADER);
  if (idx === -1) return { protectedBlock: '', rest: text };

  // Find the next ## header after PROTECTED FACTS to know where it ends
  const afterHeader = text.indexOf('\n', idx);
  if (afterHeader === -1) return { protectedBlock: text.slice(idx), rest: text.slice(0, idx).trimEnd() };

  const nextSection = text.indexOf('\n## ', afterHeader + 1);
  const protectedBlock = nextSection === -1
    ? text.slice(idx).trimEnd()
    : text.slice(idx, nextSection).trimEnd();
  const rest = (text.slice(0, idx) + (nextSection === -1 ? '' : text.slice(nextSection))).trim();
  return { protectedBlock, rest };
}

// Rebuild memory with protected facts at the top
function reinsertProtectedFacts(protectedBlock, body) {
  if (!protectedBlock) return body;
  return protectedBlock + '\n\n' + body;
}

function wordCount(text) {
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

// Build memory context for brief generation — deduped against shop_memory
async function buildMemoryContext(userId, { excludeShopMemory = false } = {}) {
  const [memory, recentBriefs, experiments, briefCount] = await Promise.all([
    getShopMemory(userId),
    getBriefs(userId, { limit: 3 }),
    getExperiments(userId),
    getBriefCount(userId),
  ]);

  const sections = [];
  const memoryText = memory?.content || '';

  // 1. Shop memory — only if not excluded (brief prompt injects it separately in Tier 2)
  if (!excludeShopMemory) {
    if (memoryText) {
      sections.push(`## SHOP MEMORY\n${memoryText}`);
    } else if (briefCount === 0) {
      sections.push('## SHOP MEMORY\nNo memory yet — this is the first brief. Establish baselines for future comparison.');
    }
  }

  // 2. Active experiments — what's running and pending
  const activeExperiments = experiments.filter(e => !e.confirmed);
  if (activeExperiments.length > 0) {
    const expLines = activeExperiments.slice(0, 10).map(e => {
      const date = e.date ? new Date(e.date).toLocaleDateString() : 'unknown date';
      const result = e.result ? ` — ${e.result}` : ' — pending';
      return `- ${e.type}: ${e.listing || 'shop-wide'} (${date})${result}`;
    });
    sections.push(`## ACTIVE EXPERIMENTS\n${expLines.join('\n')}`);
  }

  // 3. Semantic search — relevant historical briefs (beyond the recent 3)
  //    Only include if they add info not already in shop_memory
  if (briefCount > 3) {
    try {
      const recentIds = new Set(recentBriefs.map(b => b.id));
      const queryText = recentBriefs
        .filter(b => b.key_insights)
        .map(b => b.key_insights)
        .join(' ');

      if (queryText) {
        const similar = await findSimilarBriefs(userId, queryText, 3);
        const historical = similar.filter(b => {
          if (recentIds.has(b.id)) return false;
          // Skip if key_insights content is already in shop_memory
          if (memoryText && b.key_insights) {
            const keywords = b.key_insights.split(/\s+/).slice(0, 8).join(' ').toLowerCase();
            if (memoryText.toLowerCase().includes(keywords.slice(0, 40))) return false;
          }
          return true;
        });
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
    return excludeShopMemory ? '' : '\n\n## MEMORY\nNo historical context available yet. Establish baselines for future comparison.';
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
  const { protectedBlock, rest: narrativeMemory } = splitProtectedFacts(existingMemory);

  const experimentSummary = experiments.slice(0, 15).map(e => {
    const status = e.confirmed ? 'confirmed' : 'pending';
    const result = e.result || 'no result yet';
    return `- ${e.type}: ${e.listing || 'shop-wide'} (${e.date}) [${status}] ${result}`;
  }).join('\n');

  const prompt = `You maintain a rolling memory document for an Etsy shop intelligence agent called Vela. This memory is the agent's cumulative understanding of the shop — it compounds with every brief.

${narrativeMemory ? `CURRENT MEMORY:\n${narrativeMemory}` : 'No existing memory — this is the first brief. Build the initial memory from scratch.'}
${protectedBlock ? `\nNOTE: A PROTECTED FACTS section exists but is managed separately. Do NOT include or rewrite it — it will be reattached automatically.` : ''}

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
- Keep the document under ${MEMORY_WORD_LIMIT} words — be dense and specific, not verbose
- Start with the shop name, "Last updated: [today's date] (Brief #${briefCount})"
- Every claim must come from actual brief data or existing memory — never fabricate
- A header with no content below it is worse than no entry at all. Either include the full section or omit it entirely. Never output skeleton placeholders.

Output ONLY the updated memory document. No commentary, no markdown fences.`;

  const response = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    messages: [{ role: 'user', content: prompt }],
  }));

  const rawMemory = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Reattach protected facts — they were excluded from the rewrite prompt
  const updatedMemory = reinsertProtectedFacts(protectedBlock, rawMemory);

  await saveShopMemory(userId, updatedMemory, briefCount);
  trackMemoryUsage(userId, 'memory_update', 'claude-sonnet-4-6', response);

  const words = wordCount(updatedMemory);
  console.log(`[memory] Shop memory updated for user ${userId} (Brief #${briefCount}, ${words} words)`);

  // Check if compression is needed after the full rewrite
  if (words > MEMORY_COMPRESS_THRESHOLD) {
    await compressShopMemory(userId);
  }
}

// Check for skeleton headers (header with no content below it)
function hasSkeletonHeaders(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,4}\s+/.test(lines[i].trim())) {
      const nextContentLine = lines.slice(i + 1).find(l => l.trim().length > 0);
      if (!nextContentLine || /^#{1,4}\s+/.test(nextContentLine.trim())) {
        return true;
      }
    }
  }
  return false;
}

const COMPRESS_SYSTEM = `Compress this shop memory to under ${MEMORY_WORD_LIMIT} words. Preserve:
- All confirmed facts (swap dates, CTR readings, ad status decisions, hero image assessments)
- All pattern observations with dates
- All listing-specific framing assessments
- All standing suppression instructions ("do not resurface", "suppress until")
- The shop stage and milestone context

Remove:
- Redundant restatements of the same fact
- Superseded assessments (if a newer CTR read exists, drop the older one)
- Generic advice that isn't listing-specific

CRITICAL: NEVER compress, rewrite, or remove content under the "## PROTECTED FACTS" section. Copy it verbatim into the output. If the full document exceeds the word limit, compress narrative sections only — protected facts do not count toward the limit.

HARD RULE: A header with no content below it is worse than no entry at all. Either preserve the full section with its content, or delete the section entirely. Never output skeleton placeholders like "## SECTION NAME" with nothing underneath.

Return compressed memory only. No preamble.`;

// Compress shop memory when it exceeds the threshold
async function compressShopMemory(userId) {
  const memory = await getShopMemory(userId);
  if (!memory?.content) return;

  // Strip protected facts before word count check and compression — they're exempt
  const { protectedBlock, rest: narrativeContent } = splitProtectedFacts(memory.content);
  const beforeWords = wordCount(narrativeContent);
  if (beforeWords <= MEMORY_COMPRESS_THRESHOLD) return;

  console.log(`[memory] Compressing: ${beforeWords} narrative words exceeds ${MEMORY_COMPRESS_THRESHOLD} threshold${protectedBlock ? ' (protected facts excluded from count)' : ''}`);

  for (let attempt = 0; attempt < 2; attempt++) {
    const systemPrompt = attempt === 0
      ? COMPRESS_SYSTEM
      : COMPRESS_SYSTEM + '\n\nCRITICAL: The previous compression attempt produced empty section headers. Every section header MUST have at least one line of content below it. If you cannot fill a section, omit it entirely.';

    // Only send narrative content to compression — protected facts are reattached after
    const response = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 2048,
      system: systemPrompt,
      messages: [{ role: 'user', content: narrativeContent }],
    });

    console.log('[HAIKU TOKEN USAGE]', {
      call_type: attempt === 0 ? 'memory_compression' : 'memory_compression_retry',
      input_tokens: response.usage?.input_tokens,
      output_tokens: response.usage?.output_tokens,
    });
    trackMemoryUsage(userId, 'memory_compression', 'claude-haiku-4-5-20251001', response);

    const compressed = response.content[0]?.text?.trim();
    if (!compressed) break;

    if (hasSkeletonHeaders(compressed)) {
      console.warn(`[memory] Compression attempt ${attempt + 1} produced skeleton headers — ${attempt === 0 ? 'retrying' : 'stripping them'}`);
      if (attempt === 1) {
        // Last resort: strip skeleton headers
        const cleaned = compressed.split('\n').filter((line, i, arr) => {
          if (!/^#{1,4}\s+/.test(line.trim())) return true;
          const next = arr.slice(i + 1).find(l => l.trim().length > 0);
          return next && !/^#{1,4}\s+/.test(next.trim());
        }).join('\n');
        const afterWords = wordCount(cleaned);
        await saveShopMemory(userId, reinsertProtectedFacts(protectedBlock, cleaned), memory.brief_count || 0);
        console.log(`[MEMORY COMPRESSION] ${beforeWords} words -> ${afterWords} words (cleaned)`);
        return;
      }
      continue;
    }

    const afterWords = wordCount(compressed);
    await saveShopMemory(userId, reinsertProtectedFacts(protectedBlock, compressed), memory.brief_count || 0);
    console.log(`[MEMORY COMPRESSION] ${beforeWords} words -> ${afterWords} words`);
    return;
  }
}

function trackMemoryUsage(userId, callType, model, response) {
  const usage = response?.usage;
  if (!usage) return;
  const cost = (usage.input_tokens / 1000000) * 3 + (usage.output_tokens / 1000000) * 15;
  saveTokenUsage(userId, { callType, model, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, estimatedCost: cost }).catch(() => {});
}

module.exports = { buildMemoryContext, updateShopMemory, compressShopMemory, wordCount, PROTECTED_HEADER, splitProtectedFacts, reinsertProtectedFacts };
