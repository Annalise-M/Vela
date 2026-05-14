const crypto = require('crypto');
const { query } = require('./postgres');

// --- Query helpers ---
async function getShopPulse() {
  const { rows } = await query('SELECT * FROM shop_pulse WHERE id = 1');
  return rows[0];
}

async function updateShopPulse(data) {
  await query(`UPDATE shop_pulse SET
    visits_30d = COALESCE($1, visits_30d),
    ad_impressions = COALESCE($2, ad_impressions),
    ad_clicks = COALESCE($3, ad_clicks),
    blended_ctr = COALESCE($4, blended_ctr),
    warm_leads = COALESCE($5, warm_leads),
    sales = COALESCE($6, sales),
    last_brief_date = COALESCE($7, last_brief_date),
    updated_at = NOW()
    WHERE id = 1`,
    [data.visits_30d ?? null, data.ad_impressions ?? null, data.ad_clicks ?? null,
     data.blended_ctr ?? null, data.warm_leads ?? null, data.sales ?? null,
     data.last_brief_date ?? null]
  );
}

async function getListingPulse() {
  const { rows } = await query('SELECT * FROM listing_pulse ORDER BY ctr DESC');
  return rows;
}

async function upsertListingPulse(name, ctr, signal) {
  await query(`INSERT INTO listing_pulse (name, ctr, signal, trend) VALUES ($1, $2, $3, 'stable')
    ON CONFLICT(name) DO UPDATE SET
      trend = CASE
        WHEN listing_pulse.ctr < EXCLUDED.ctr THEN 'up'
        WHEN listing_pulse.ctr > EXCLUDED.ctr THEN 'down'
        ELSE 'stable'
      END,
      ctr = EXCLUDED.ctr,
      signal = EXCLUDED.signal`,
    [name, ctr, signal]
  );
  await query(
    'INSERT INTO listing_pulse_history (listing_name, ctr) VALUES ($1, $2)',
    [name, ctr]
  );
}

async function getExperiments() {
  const { rows } = await query('SELECT * FROM experiments ORDER BY date DESC');
  return rows;
}

async function addExperiment({ type, listing, description, date }) {
  const id = `exp_${crypto.randomBytes(6).toString('hex')}`;
  await query(
    'INSERT INTO experiments (id, date, type, listing, description, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
    [id, date || new Date().toISOString().split('T')[0], type, listing, description]
  );
  const { rows } = await query('SELECT * FROM experiments WHERE id = $1', [id]);
  return rows[0];
}

async function updateExperiment(id, { result, confirmed, ctrBefore, ctrAfter }) {
  await query(
    'UPDATE experiments SET result = $1, confirmed = $2, ctr_before = $3, ctr_after = $4 WHERE id = $5',
    [result, !!confirmed, ctrBefore ?? null, ctrAfter ?? null, id]
  );
  const { rows } = await query('SELECT * FROM experiments WHERE id = $1', [id]);
  return rows[0] || null;
}

async function deleteExperiment(id) {
  const { rows } = await query('SELECT * FROM experiments WHERE id = $1', [id]);
  if (!rows[0]) return null;
  await query('DELETE FROM experiments WHERE id = $1', [id]);
  return rows[0];
}

async function getMilestones() {
  const { rows } = await query('SELECT * FROM milestones ORDER BY sort_order ASC');
  return rows;
}

async function achieveMilestone(id) {
  await query(
    'UPDATE milestones SET achieved = TRUE, achieved_at = NOW() WHERE id = $1 AND achieved = FALSE',
    [id]
  );
}

// --- Token helpers ---
async function getToken(shopId) {
  const { rows } = await query('SELECT * FROM tokens WHERE shop_id = $1', [shopId]);
  return rows[0] || null;
}

async function saveToken(shopId, { accessToken, refreshToken, expiresAt }) {
  await query(`INSERT INTO tokens (shop_id, access_token, refresh_token, expires_at, updated_at)
    VALUES ($1, $2, $3, $4, NOW())
    ON CONFLICT(shop_id) DO UPDATE SET
      access_token = EXCLUDED.access_token,
      refresh_token = EXCLUDED.refresh_token,
      expires_at = EXCLUDED.expires_at,
      updated_at = NOW()`,
    [shopId, accessToken, refreshToken, expiresAt]
  );
}

// --- Settings helpers ---
async function getSettings() {
  const { rows } = await query('SELECT key, value FROM settings');
  const obj = {};
  for (const row of rows) obj[row.key] = row.value;
  return obj;
}

async function saveSetting(key, value) {
  await query(`INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
    ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value]
  );
}

// --- Brief helpers ---
async function saveBrief({ id, date, headline, markdown, dataSources, keyInsights, embedding }) {
  await query(`INSERT INTO briefs (id, date, headline, markdown, data_sources, key_insights, embedding, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
    ON CONFLICT(id) DO UPDATE SET
      key_insights = EXCLUDED.key_insights,
      embedding = EXCLUDED.embedding`,
    [id, date, headline, markdown, JSON.stringify(dataSources || {}), keyInsights || null, embedding ? JSON.stringify(JSON.parse(embedding)) : null]
  );
}

async function getBriefs({ limit, excludeToday } = {}) {
  let sql = 'SELECT * FROM briefs';
  const params = [];
  let paramIdx = 1;
  if (excludeToday) {
    sql += ` WHERE date < $${paramIdx++}`;
    params.push(new Date().toISOString().split('T')[0] + 'T00:00:00.000Z');
  }
  sql += ' ORDER BY date DESC';
  if (limit) {
    sql += ` LIMIT $${paramIdx++}`;
    params.push(limit);
  }
  const { rows } = await query(sql, params);
  return rows;
}

async function getAllBriefEmbeddings() {
  const { rows } = await query('SELECT id, date, key_insights, embedding FROM briefs WHERE embedding IS NOT NULL ORDER BY date DESC');
  return rows;
}

async function getBriefCount() {
  const { rows } = await query('SELECT COUNT(*) AS count FROM briefs');
  return parseInt(rows[0].count);
}

// --- OAuth state helpers ---
async function saveOAuthState(state, verifier, expiresAt) {
  await query('DELETE FROM oauth_state WHERE expires_at < NOW()');
  await query(
    'INSERT INTO oauth_state (state, verifier, expires_at) VALUES ($1, $2, $3)',
    [state, verifier, expiresAt]
  );
}

async function getOAuthState(state) {
  await query('DELETE FROM oauth_state WHERE expires_at < NOW()');
  const { rows } = await query('SELECT * FROM oauth_state WHERE state = $1', [state]);
  return rows[0] || null;
}

async function getListingPulseHistory() {
  const { rows } = await query(
    `SELECT listing_name, ctr, recorded_at
     FROM listing_pulse_history
     ORDER BY recorded_at ASC`
  );
  return rows;
}

async function getListingExperiments(listingName) {
  const { rows } = await query(
    `SELECT * FROM experiments
     WHERE listing ILIKE $1
     ORDER BY date DESC`,
    [`%${listingName}%`]
  );
  return rows;
}

async function deleteOAuthState(state) {
  await query('DELETE FROM oauth_state WHERE state = $1', [state]);
}

module.exports = {
  getShopPulse, updateShopPulse, getListingPulse, upsertListingPulse,
  getListingPulseHistory, getListingExperiments,
  getExperiments, addExperiment, updateExperiment, deleteExperiment, getMilestones, achieveMilestone,
  getToken, saveToken, getSettings, saveSetting,
  saveBrief, getBriefs, getAllBriefEmbeddings, getBriefCount,
  saveOAuthState, getOAuthState, deleteOAuthState,
};
