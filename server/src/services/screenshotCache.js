const crypto = require('crypto');
const { query } = require('../db/postgres');

function hashFile(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function getCached(fileHash) {
  try {
    const { rows } = await query(
      'SELECT extracted FROM screenshot_cache WHERE file_hash = $1',
      [fileHash]
    );
    return rows[0]?.extracted || null;
  } catch {
    return null;
  }
}

async function setCached(fileHash, label, extracted) {
  try {
    await query(
      `INSERT INTO screenshot_cache (id, file_hash, label, extracted)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (file_hash) DO UPDATE SET extracted = $4`,
      [crypto.randomUUID(), fileHash, label, JSON.stringify(extracted)]
    );
  } catch (err) {
    console.error('Cache write failed:', err.message);
  }
}

module.exports = { hashFile, getCached, setCached };
