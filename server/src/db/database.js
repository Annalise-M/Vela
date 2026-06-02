const crypto = require('crypto');
const { query } = require('./postgres');

// --- Shop Pulse ---
async function getShopPulse(userId) {
  const { rows } = await query('SELECT * FROM shop_pulse WHERE user_id = $1', [userId]);
  return rows[0] || null;
}

async function updateShopPulse(userId, data) {
  // Upsert: create if missing, update if exists
  await query(`INSERT INTO shop_pulse (user_id, visits_30d, ad_impressions, ad_clicks, blended_ctr, warm_leads, sales, last_brief_date, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      visits_30d = COALESCE($2, shop_pulse.visits_30d),
      ad_impressions = COALESCE($3, shop_pulse.ad_impressions),
      ad_clicks = COALESCE($4, shop_pulse.ad_clicks),
      blended_ctr = COALESCE($5, shop_pulse.blended_ctr),
      warm_leads = COALESCE($6, shop_pulse.warm_leads),
      sales = COALESCE($7, shop_pulse.sales),
      last_brief_date = COALESCE($8, shop_pulse.last_brief_date),
      updated_at = NOW()`,
    [userId,
     data.visits_30d ?? null, data.ad_impressions ?? null, data.ad_clicks ?? null,
     data.blended_ctr ?? null, data.warm_leads ?? null, data.sales ?? null,
     data.last_brief_date ?? null]
  );
}

// --- Listing Pulse ---
async function getListingPulse(userId) {
  const { rows } = await query('SELECT * FROM listing_pulse WHERE user_id = $1 ORDER BY ctr DESC', [userId]);
  return rows;
}

async function upsertListingPulse(userId, name, ctr, signal) {
  await query(`INSERT INTO listing_pulse (name, ctr, signal, trend, user_id) VALUES ($1, $2, $3, 'stable', $4)
    ON CONFLICT(name, user_id) DO UPDATE SET
      trend = CASE
        WHEN listing_pulse.ctr < EXCLUDED.ctr THEN 'up'
        WHEN listing_pulse.ctr > EXCLUDED.ctr THEN 'down'
        ELSE 'stable'
      END,
      ctr = EXCLUDED.ctr,
      signal = EXCLUDED.signal`,
    [name, ctr, signal, userId]
  );
  await query(
    'INSERT INTO listing_pulse_history (listing_name, ctr, user_id) VALUES ($1, $2, $3)',
    [name, ctr, userId]
  );
}

// --- Experiments ---
async function getExperiments(userId) {
  const { rows } = await query('SELECT * FROM experiments WHERE user_id = $1 ORDER BY date DESC', [userId]);
  return rows;
}

async function addExperiment(userId, { type, listing, description, date }) {
  const id = `exp_${crypto.randomBytes(6).toString('hex')}`;
  await query(
    'INSERT INTO experiments (id, date, type, listing, description, user_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, NOW())',
    [id, date || new Date().toISOString().split('T')[0], type, listing, description, userId]
  );
  const { rows } = await query('SELECT * FROM experiments WHERE id = $1', [id]);
  return rows[0];
}

async function updateExperiment(userId, id, { result, confirmed, ctrBefore, ctrAfter }) {
  await query(
    'UPDATE experiments SET result = $1, confirmed = $2, ctr_before = $3, ctr_after = $4 WHERE id = $5 AND user_id = $6',
    [result, !!confirmed, ctrBefore ?? null, ctrAfter ?? null, id, userId]
  );
  const { rows } = await query('SELECT * FROM experiments WHERE id = $1 AND user_id = $2', [id, userId]);
  return rows[0] || null;
}

async function deleteExperiment(userId, id) {
  const { rows } = await query('SELECT * FROM experiments WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!rows[0]) return null;
  await query('DELETE FROM experiments WHERE id = $1 AND user_id = $2', [id, userId]);
  return rows[0];
}

// --- Milestones ---
async function getMilestones(userId) {
  const { rows } = await query('SELECT * FROM milestones WHERE user_id = $1 ORDER BY sort_order ASC', [userId]);
  return rows;
}

async function achieveMilestone(userId, id) {
  await query(
    'UPDATE milestones SET achieved = TRUE, achieved_at = NOW() WHERE id = $1 AND user_id = $2 AND achieved = FALSE',
    [id, userId]
  );
}

// --- Tokens ---
async function getToken(userId, shopId) {
  const { rows } = await query('SELECT * FROM tokens WHERE user_id = $1 AND shop_id = $2', [userId, shopId]);
  return rows[0] || null;
}

async function getTokenByUserId(userId) {
  const { rows } = await query('SELECT * FROM tokens WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1', [userId]);
  return rows[0] || null;
}

async function saveToken(userId, shopId, { accessToken, refreshToken, expiresAt }) {
  await query(`INSERT INTO tokens (shop_id, user_id, access_token, refresh_token, expires_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, NOW())
    ON CONFLICT(shop_id, user_id) DO UPDATE SET
      access_token = EXCLUDED.access_token,
      refresh_token = EXCLUDED.refresh_token,
      expires_at = EXCLUDED.expires_at,
      updated_at = NOW()`,
    [shopId, userId, accessToken, refreshToken, expiresAt]
  );
}

// --- Settings ---
async function getSettings(userId) {
  const { rows } = await query('SELECT key, value FROM settings WHERE user_id = $1', [userId]);
  const obj = {};
  for (const row of rows) obj[row.key] = row.value;
  return obj;
}

async function saveSetting(userId, key, value) {
  await query(`INSERT INTO settings (key, value, user_id, updated_at) VALUES ($1, $2, $3, NOW())
    ON CONFLICT(key, user_id) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value, userId]
  );
}

// --- Briefs ---
async function saveBrief(userId, { id, date, headline, markdown, dataSources, keyInsights, embedding, rawExtracted }) {
  await query(`INSERT INTO briefs (id, date, headline, markdown, data_sources, key_insights, embedding, raw_extracted, user_id, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
    ON CONFLICT(id) DO UPDATE SET
      key_insights = COALESCE(EXCLUDED.key_insights, briefs.key_insights),
      embedding = COALESCE(EXCLUDED.embedding, briefs.embedding),
      raw_extracted = COALESCE(EXCLUDED.raw_extracted, briefs.raw_extracted)`,
    [id, date, headline, markdown, JSON.stringify(dataSources || {}), keyInsights || null,
     embedding ? JSON.stringify(JSON.parse(embedding)) : null,
     rawExtracted ? JSON.stringify(rawExtracted) : null, userId]
  );
}

async function getLastBriefExtracted(userId) {
  const { rows } = await query(
    'SELECT raw_extracted FROM briefs WHERE user_id = $1 AND raw_extracted IS NOT NULL ORDER BY date DESC LIMIT 1',
    [userId]
  );
  return rows[0]?.raw_extracted || null;
}

async function getBriefs(userId, { limit, excludeToday, includeDismissed } = {}) {
  let sql = 'SELECT * FROM briefs WHERE user_id = $1';
  const params = [userId];
  let paramIdx = 2;
  if (!includeDismissed) {
    sql += ' AND (dismissed IS NULL OR dismissed = FALSE)';
  }
  if (excludeToday) {
    sql += ` AND date < $${paramIdx++}`;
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

async function dismissBrief(userId, briefId) {
  await query(
    'UPDATE briefs SET dismissed = TRUE WHERE id = $1 AND user_id = $2',
    [briefId, userId]
  );
}

async function saveBriefSummary(briefId, summary) {
  await query('UPDATE briefs SET brief_summary = $1 WHERE id = $2', [summary, briefId]);
}

async function getAllBriefEmbeddings(userId) {
  const { rows } = await query(
    'SELECT id, date, key_insights, embedding FROM briefs WHERE user_id = $1 AND embedding IS NOT NULL ORDER BY date DESC',
    [userId]
  );
  return rows;
}

async function getBriefCount(userId) {
  const { rows } = await query('SELECT COUNT(*) AS count FROM briefs WHERE user_id = $1', [userId]);
  return parseInt(rows[0].count);
}

// --- Shop Memory ---
async function getShopMemory(userId) {
  const { rows } = await query('SELECT * FROM shop_memory WHERE user_id = $1', [userId]);
  return rows[0] || null;
}

async function saveShopMemory(userId, content, briefCount) {
  await query(`INSERT INTO shop_memory (user_id, content, brief_count, updated_at)
    VALUES ($1, $2, $3, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      content = EXCLUDED.content,
      brief_count = EXCLUDED.brief_count,
      updated_at = NOW()`,
    [userId, content, briefCount]
  );
}

const PROTECTED_HEADER = '## PROTECTED FACTS';

async function appendShopMemory(userId, line, opts = {}) {
  const existing = await getShopMemory(userId);
  const content = existing?.content || '';

  // Protected facts go into the dedicated section
  if (opts.protected) {
    const idx = content.indexOf(PROTECTED_HEADER);
    let updated;
    if (idx === -1) {
      // Create the section at the top of the document
      updated = PROTECTED_HEADER + '\n' + line + '\n\n' + content.trimEnd();
    } else {
      // Append inside the existing protected section (after the header line)
      const headerEnd = content.indexOf('\n', idx);
      const nextSection = content.indexOf('\n## ', headerEnd + 1);
      const insertAt = nextSection === -1 ? content.length : nextSection;
      updated = content.slice(0, insertAt).trimEnd() + '\n' + line + '\n' + (nextSection === -1 ? '' : content.slice(nextSection));
    }
    await query(`INSERT INTO shop_memory (user_id, content, brief_count, updated_at)
      VALUES ($1, $2, 0, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        content = EXCLUDED.content,
        updated_at = NOW()`,
      [userId, updated.trim()]
    );
    return;
  }

  const lines = content.trimEnd().split('\n');

  // Deduplicate: if the last line was written in the same minute and covers
  // the same topic (same date prefix + similar keywords), replace it instead
  // of appending. This consolidates rapid-fire messages about the same topic.
  const datePrefix = line.match(/^\[([^\]]+)\]/)?.[1];
  if (datePrefix && lines.length > 0) {
    const lastLine = lines[lines.length - 1];
    const lastPrefix = lastLine.match(/^\[([^\]]+)\]/)?.[1];
    if (lastPrefix === datePrefix) {
      // Same date prefix — check for topic overlap (shared listing name or keyword)
      const lineWords = new Set(line.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 4));
      const lastWords = new Set(lastLine.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 4));
      const overlap = [...lineWords].filter(w => lastWords.has(w)).length;
      if (overlap >= 3) {
        // Replace last line with the newer, likely more complete one
        // Keep whichever is longer (more detailed)
        if (line.length >= lastLine.length) {
          lines[lines.length - 1] = line;
        }
        const updated = lines.join('\n');
        await query(`INSERT INTO shop_memory (user_id, content, brief_count, updated_at)
          VALUES ($1, $2, 0, NOW())
          ON CONFLICT (user_id) DO UPDATE SET
            content = EXCLUDED.content,
            updated_at = NOW()`,
          [userId, updated]
        );
        return;
      }
    }
  }

  const updated = content.trimEnd() + '\n' + line;
  await query(`INSERT INTO shop_memory (user_id, content, brief_count, updated_at)
    VALUES ($1, $2, 0, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      content = EXCLUDED.content,
      updated_at = NOW()`,
    [userId, updated]
  );
}

// --- Action state (completed actions per brief) ---
async function getActionState(userId, briefId) {
  // Get actions for this brief
  const { rows } = await query(
    'SELECT action_key, action_text, status, confirmed_at FROM action_state WHERE user_id = $1 AND brief_id = $2',
    [userId, briefId]
  );
  // Also check for any action_keys completed across ANY brief (sticky completion)
  const { rows: completedRows } = await query(
    `SELECT DISTINCT action_key FROM action_state WHERE user_id = $1 AND status = 'complete'`,
    [userId]
  );
  const completedKeys = new Set(completedRows.map(r => r.action_key));
  // Mark any matching action as complete even if this brief's row doesn't exist yet
  return rows.map(r => completedKeys.has(r.action_key) ? { ...r, status: 'complete' } : r);
}

async function saveActionComplete(userId, briefId, actionKey, actionText) {
  // Check if already completed (in any brief) — don't downgrade
  const { rows } = await query(
    `SELECT 1 FROM action_state WHERE user_id = $1 AND action_key = $2 AND status = 'complete' LIMIT 1`,
    [userId, actionKey]
  );
  if (rows.length > 0) return; // Already completed — sticky

  await query(`INSERT INTO action_state (user_id, brief_id, action_key, action_text, status, confirmed_at)
    VALUES ($1, $2, $3, $4, 'complete', NOW())
    ON CONFLICT (user_id, brief_id, action_key) DO UPDATE SET
      status = 'complete',
      confirmed_at = NOW()`,
    [userId, briefId, actionKey, actionText || null]
  );
}

async function deleteActionComplete(userId, briefId, key) {
  // Only delete the row for this specific brief — if completed in another brief, that stays
  await query(
    'DELETE FROM action_state WHERE user_id = $1 AND brief_id = $2 AND action_key = $3',
    [userId, briefId, key]
  );
}

// --- Token usage tracking ---
async function saveTokenUsage(userId, { callType, model, inputTokens, outputTokens, estimatedCost }) {
  await query(`INSERT INTO token_usage (user_id, call_type, model, input_tokens, output_tokens, estimated_cost)
    VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, callType, model, inputTokens || 0, outputTokens || 0, estimatedCost || 0]
  );
}

async function getTokenUsageSummary(userId, days = 30) {
  const { rows } = await query(`
    SELECT call_type, COUNT(*) AS calls,
      SUM(input_tokens) AS total_input, SUM(output_tokens) AS total_output,
      SUM(estimated_cost) AS total_cost
    FROM token_usage WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '1 day' * $2
    GROUP BY call_type ORDER BY total_cost DESC`,
    [userId, days]
  );
  return rows;
}

// --- OAuth state ---
async function saveOAuthState(state, verifier, expiresAt, userId) {
  await query('DELETE FROM oauth_state WHERE expires_at < NOW()');
  await query(
    'INSERT INTO oauth_state (state, verifier, expires_at, user_id) VALUES ($1, $2, $3, $4)',
    [state, verifier, expiresAt, userId]
  );
}

async function getOAuthState(state) {
  await query('DELETE FROM oauth_state WHERE expires_at < NOW()');
  const { rows } = await query('SELECT * FROM oauth_state WHERE state = $1', [state]);
  return rows[0] || null;
}

async function deleteOAuthState(state) {
  await query('DELETE FROM oauth_state WHERE state = $1', [state]);
}

// --- Listing history & experiments ---
async function getListingPulseHistory(userId) {
  const { rows } = await query(
    'SELECT listing_name, ctr, recorded_at FROM listing_pulse_history WHERE user_id = $1 ORDER BY recorded_at ASC',
    [userId]
  );
  return rows;
}

async function getListingExperiments(userId, listingName) {
  const { rows } = await query(
    'SELECT * FROM experiments WHERE user_id = $1 AND listing ILIKE $2 ORDER BY date DESC',
    [userId, `%${listingName}%`]
  );
  return rows;
}

module.exports = {
  getShopPulse, updateShopPulse, getListingPulse, upsertListingPulse,
  getListingPulseHistory, getListingExperiments,
  getExperiments, addExperiment, updateExperiment, deleteExperiment, getMilestones, achieveMilestone,
  getToken, getTokenByUserId, saveToken, getSettings, saveSetting,
  saveBrief, getBriefs, dismissBrief, saveBriefSummary, getAllBriefEmbeddings, getBriefCount, getLastBriefExtracted,
  getShopMemory, saveShopMemory, appendShopMemory,
  getActionState, saveActionComplete, deleteActionComplete,
  saveOAuthState, getOAuthState, deleteOAuthState,
  saveTokenUsage, getTokenUsageSummary,
};
