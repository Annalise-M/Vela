const { getAllBriefEmbeddings } = require('../db/database');

let pipeline = null;
let extractor = null;

async function getExtractor() {
  if (extractor) return extractor;
  if (!pipeline) {
    const { pipeline: loadPipeline } = await import('@xenova/transformers');
    pipeline = loadPipeline;
  }
  extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
  console.log('Embedding model loaded');
  return extractor;
}

async function generateEmbedding(text) {
  const ext = await getExtractor();
  const output = await ext(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

function cosineSimilarity(vecA, vecB) {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function findSimilarBriefs(userId, queryText, limit = 3) {
  const queryEmbedding = await generateEmbedding(queryText);
  const allBriefs = await getAllBriefEmbeddings(userId);

  const today = new Date().toISOString().split('T')[0];

  const scored = allBriefs
    .filter(b => !new Date(b.date).toISOString().startsWith(today))
    .map(b => {
      const embedding = typeof b.embedding === 'string' ? JSON.parse(b.embedding) : b.embedding;
      const similarity = cosineSimilarity(queryEmbedding, embedding);
      return { ...b, similarity };
    })
    .filter(b => b.similarity > 0.7)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);

  return scored;
}

module.exports = { generateEmbedding, cosineSimilarity, findSimilarBriefs };
