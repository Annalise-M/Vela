#!/usr/bin/env node
/**
 * Backfill key_insights and embeddings for briefs that are missing them.
 * Extracts insights via Claude, then embeds them with MiniLM-L6-v2.
 * Usage: node scripts/backfill-embeddings.js
 */
require('dotenv').config();

const Anthropic = require('@anthropic-ai/sdk');
const { query } = require('../src/db/postgres');
const { generateEmbedding } = require('../src/services/embeddings');

const client = new Anthropic();

async function extractInsights(markdown) {
  const response = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 200,
    messages: [{
      role: 'user',
      content: `Extract 3-5 key insights from this Etsy shop brief as a single paragraph for semantic search. Focus on: metrics, actions taken, what worked, what didn't, shop stage. Be specific and include numbers.\n\nBrief:\n${markdown}`,
    }],
  });
  return response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');
}

async function backfill() {
  // Find briefs missing either key_insights or embedding
  const { rows } = await query(
    'SELECT id, markdown, key_insights FROM briefs WHERE embedding IS NULL OR key_insights IS NULL ORDER BY date ASC'
  );

  if (rows.length === 0) {
    console.log('All briefs already have insights and embeddings.');
    process.exit(0);
  }

  console.log(`Found ${rows.length} briefs to backfill.`);

  for (const brief of rows) {
    try {
      let keyInsights = brief.key_insights;

      // Extract insights if missing
      if (!keyInsights) {
        console.log(`  Extracting insights: ${brief.id}...`);
        keyInsights = await extractInsights(brief.markdown);
        // Brief pause between API calls
        await new Promise(r => setTimeout(r, 500));
      }

      // Generate embedding from insights
      const embedding = await generateEmbedding(keyInsights);

      await query(
        'UPDATE briefs SET key_insights = $1, embedding = $2 WHERE id = $3',
        [keyInsights, JSON.stringify(embedding), brief.id]
      );

      console.log(`  Done: ${brief.id}`);
    } catch (err) {
      console.error(`  Failed: ${brief.id} — ${err.message}`);
    }
  }

  console.log('Backfill complete.');
  process.exit(0);
}

backfill().catch(err => {
  console.error('Backfill error:', err);
  process.exit(1);
});
