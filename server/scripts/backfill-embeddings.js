#!/usr/bin/env node
/**
 * Backfill embeddings for briefs that are missing them.
 * Usage: node scripts/backfill-embeddings.js
 */
require('dotenv').config();

const { query } = require('../src/db/postgres');
const { generateEmbedding } = require('../src/services/embeddings');

async function backfill() {
  const { rows } = await query(
    'SELECT id, markdown FROM briefs WHERE embedding IS NULL ORDER BY date ASC'
  );

  if (rows.length === 0) {
    console.log('All briefs already have embeddings.');
    process.exit(0);
  }

  console.log(`Found ${rows.length} briefs without embeddings. Backfilling...`);

  for (const brief of rows) {
    try {
      // Extract a summary for embedding (first 500 chars of markdown)
      const text = brief.markdown.slice(0, 500);
      const embedding = await generateEmbedding(text);

      await query(
        'UPDATE briefs SET embedding = $1 WHERE id = $2',
        [JSON.stringify(embedding), brief.id]
      );

      console.log(`  Embedded: ${brief.id}`);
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
