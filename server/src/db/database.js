const Database = require('better-sqlite3');
const path = require('path');
const crypto = require('crypto');

const db = new Database(path.join(__dirname, '..', '..', 'vela.db'));
db.pragma('journal_mode = WAL');

// --- Schema ---
db.exec(`
  CREATE TABLE IF NOT EXISTS experiments (
    id          TEXT PRIMARY KEY,
    date        TEXT NOT NULL,
    type        TEXT NOT NULL,
    listing     TEXT NOT NULL,
    description TEXT NOT NULL,
    result      TEXT,
    confirmed   INTEGER DEFAULT 0,
    ctr_before  REAL,
    ctr_after   REAL,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS milestones (
    id          TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    sort_order  INTEGER NOT NULL,
    achieved    INTEGER DEFAULT 0,
    achieved_at TEXT
  );

  CREATE TABLE IF NOT EXISTS shop_pulse (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    visits_30d      INTEGER DEFAULT 0,
    ad_impressions   INTEGER DEFAULT 0,
    ad_clicks        INTEGER DEFAULT 0,
    blended_ctr     TEXT DEFAULT '0%',
    warm_leads      INTEGER DEFAULT 0,
    sales           INTEGER DEFAULT 0,
    last_brief_date TEXT,
    updated_at      TEXT
  );

  CREATE TABLE IF NOT EXISTS listing_pulse (
    name    TEXT PRIMARY KEY,
    ctr     REAL DEFAULT 0,
    signal  TEXT DEFAULT 'watch',
    trend   TEXT DEFAULT 'stable'
  );

  CREATE TABLE IF NOT EXISTS tokens (
    shop_id       TEXT PRIMARY KEY,
    access_token  TEXT NOT NULL,
    refresh_token TEXT,
    expires_at    TEXT,
    created_at    TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at    TEXT
  );

  CREATE TABLE IF NOT EXISTS settings (
    key         TEXT PRIMARY KEY,
    value       TEXT,
    updated_at  TEXT
  );

  CREATE TABLE IF NOT EXISTS briefs (
    id            TEXT PRIMARY KEY,
    date          TEXT NOT NULL,
    headline      TEXT,
    markdown      TEXT NOT NULL,
    data_sources  TEXT,
    key_insights  TEXT,
    embedding     TEXT,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS oauth_state (
    state       TEXT PRIMARY KEY,
    verifier    TEXT NOT NULL,
    expires_at  TEXT NOT NULL
  );
`);

// --- Migrations ---
// Add ctr_before/ctr_after columns if missing (added in bundle 3)
const expCols = db.prepare("PRAGMA table_info(experiments)").all().map(c => c.name);
if (!expCols.includes('ctr_before')) {
  db.exec('ALTER TABLE experiments ADD COLUMN ctr_before REAL');
  db.exec('ALTER TABLE experiments ADD COLUMN ctr_after REAL');
}

// Add embedding/key_insights columns to briefs if missing
const briefCols = db.prepare("PRAGMA table_info(briefs)").all().map(c => c.name);
if (briefCols.length > 0 && !briefCols.includes('embedding')) {
  db.exec('ALTER TABLE briefs ADD COLUMN embedding TEXT');
  db.exec('ALTER TABLE briefs ADD COLUMN key_insights TEXT');
}

// --- Seed milestones if empty ---
const milestoneCount = db.prepare('SELECT COUNT(*) as c FROM milestones').get().c;
if (milestoneCount === 0) {
  const insert = db.prepare('INSERT INTO milestones (id, label, sort_order, achieved, achieved_at) VALUES (?, ?, ?, ?, ?)');
  const now = new Date().toISOString();
  const seeds = [
    ['shop_launched',    'Shop launched',        1, 1, now],
    ['first_impression', 'First ad impression',  2, 1, now],
    ['first_favorite',   'First favorite',       3, 1, now],
    ['first_sale',       'First sale',           4, 0, null],
    ['first_review',     'First review',         5, 0, null],
    ['ten_sales',        '10 sales',             6, 0, null],
    ['first_repeat',     'First repeat buyer',   7, 0, null],
    ['fifty_sales',      '50 sales',             8, 0, null],
    ['first_niche',      'Expanded to new niche', 9, 0, null],
  ];
  const tx = db.transaction(() => { for (const s of seeds) insert.run(...s); });
  tx();
}

// --- Seed shop_pulse if empty ---
const pulseExists = db.prepare('SELECT COUNT(*) as c FROM shop_pulse').get().c;
if (pulseExists === 0) {
  db.prepare(`INSERT INTO shop_pulse (id, visits_30d, ad_impressions, ad_clicks, blended_ctr, warm_leads, sales, updated_at)
    VALUES (1, 0, 5590, 56, '1.0%', 4, 0, ?)`).run(new Date().toISOString());
}

// --- Seed experiments if empty ---
const expCount = db.prepare('SELECT COUNT(*) as c FROM experiments').get().c;
if (expCount === 0) {
  db.prepare(`INSERT INTO experiments (id, date, type, listing, description, result, confirmed, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    'exp_seed_1', '2026-04-28', 'hero_swap', 'Ultimate PCOS Wellness Bundle',
    'Swapped hero image to emotional framing — From Guessing to Knowing',
    'CTR improved 0.8% → 1.5% in 72hrs', 1, new Date().toISOString()
  );
}

// --- Seed listing_pulse if empty ---
const lpCount = db.prepare('SELECT COUNT(*) as c FROM listing_pulse').get().c;
if (lpCount === 0) {
  const insertLP = db.prepare('INSERT INTO listing_pulse (name, ctr, signal, trend) VALUES (?, ?, ?, ?)');
  const tx = db.transaction(() => {
    insertLP.run('Wellness Foundations Bundle', 2.2, 'strong', 'stable');
    insertLP.run('Ultimate Wellness Bundle', 1.5, 'strong', 'up');
    insertLP.run('TTC Journey Bundle', 1.4, 'watch', 'stable');
    insertLP.run('Workout Tracker', 0, 'pause', 'stable');
    insertLP.run('Cycle Tracker', 0, 'pause', 'stable');
    insertLP.run('Fertility Tracker standalone', 0, 'pause', 'stable');
  });
  tx();
}

// --- Seed settings if empty ---
const settingsCount = db.prepare('SELECT COUNT(*) as c FROM settings').get().c;
if (settingsCount === 0) {
  const insertSetting = db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)');
  const now = new Date().toISOString();
  const defaults = [
    ['shop_name', ''],
    ['launch_date', '2026-04-11'],
    ['niche', 'PCOS'],
    ['stage', 'pre-first-sale'],
    ['seo_update_date', '2026-04-18'],
    ['brief_tone', 'balanced'],
    ['priority_focus', 'all'],
    ['notes', ''],
  ];
  const tx = db.transaction(() => { for (const [k, v] of defaults) insertSetting.run(k, v, now); });
  tx();
}

// --- Query helpers ---
function getShopPulse() {
  return db.prepare('SELECT * FROM shop_pulse WHERE id = 1').get();
}

function updateShopPulse(data) {
  db.prepare(`UPDATE shop_pulse SET
    visits_30d = COALESCE(?, visits_30d),
    ad_impressions = COALESCE(?, ad_impressions),
    ad_clicks = COALESCE(?, ad_clicks),
    blended_ctr = COALESCE(?, blended_ctr),
    warm_leads = COALESCE(?, warm_leads),
    sales = COALESCE(?, sales),
    last_brief_date = COALESCE(?, last_brief_date),
    updated_at = ?
    WHERE id = 1`).run(
    data.visits_30d ?? null, data.ad_impressions ?? null, data.ad_clicks ?? null,
    data.blended_ctr ?? null, data.warm_leads ?? null, data.sales ?? null,
    data.last_brief_date ?? null, new Date().toISOString()
  );
}

function getListingPulse() {
  return db.prepare('SELECT * FROM listing_pulse ORDER BY ctr DESC').all();
}

function upsertListingPulse(name, ctr, signal) {
  db.prepare(`INSERT INTO listing_pulse (name, ctr, signal, trend) VALUES (?, ?, ?, 'stable')
    ON CONFLICT(name) DO UPDATE SET
      trend = CASE
        WHEN ctr < excluded.ctr THEN 'up'
        WHEN ctr > excluded.ctr THEN 'down'
        ELSE 'stable'
      END,
      ctr = excluded.ctr,
      signal = excluded.signal`).run(name, ctr, signal);
}

function getExperiments() {
  return db.prepare('SELECT * FROM experiments ORDER BY date DESC').all();
}

function addExperiment({ type, listing, description, date }) {
  const id = `exp_${crypto.randomBytes(6).toString('hex')}`;
  const created_at = new Date().toISOString();
  db.prepare('INSERT INTO experiments (id, date, type, listing, description, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, date || new Date().toISOString().split('T')[0], type, listing, description, created_at);
  return db.prepare('SELECT * FROM experiments WHERE id = ?').get(id);
}

function updateExperiment(id, { result, confirmed, ctrBefore, ctrAfter }) {
  db.prepare('UPDATE experiments SET result = ?, confirmed = ?, ctr_before = ?, ctr_after = ? WHERE id = ?')
    .run(result, confirmed ? 1 : 0, ctrBefore ?? null, ctrAfter ?? null, id);
  return db.prepare('SELECT * FROM experiments WHERE id = ?').get(id);
}

function deleteExperiment(id) {
  const exp = db.prepare('SELECT * FROM experiments WHERE id = ?').get(id);
  if (!exp) return null;
  db.prepare('DELETE FROM experiments WHERE id = ?').run(id);
  return exp;
}

function getMilestones() {
  return db.prepare('SELECT * FROM milestones ORDER BY sort_order ASC').all();
}

function achieveMilestone(id) {
  db.prepare('UPDATE milestones SET achieved = 1, achieved_at = ? WHERE id = ? AND achieved = 0')
    .run(new Date().toISOString(), id);
}

// --- Token helpers ---
function getToken(shopId) {
  return db.prepare('SELECT * FROM tokens WHERE shop_id = ?').get(shopId);
}

function saveToken(shopId, { accessToken, refreshToken, expiresAt }) {
  db.prepare(`INSERT INTO tokens (shop_id, access_token, refresh_token, expires_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(shop_id) DO UPDATE SET
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at`)
    .run(shopId, accessToken, refreshToken, expiresAt, new Date().toISOString());
}

// --- Settings helpers ---
function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const row of rows) obj[row.key] = row.value;
  return obj;
}

function saveSetting(key, value) {
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(key, value, new Date().toISOString());
}

// --- Brief helpers ---
function saveBrief({ id, date, headline, markdown, dataSources, keyInsights, embedding }) {
  db.prepare(`INSERT INTO briefs (id, date, headline, markdown, data_sources, key_insights, embedding, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      key_insights = excluded.key_insights,
      embedding = excluded.embedding`)
    .run(id, date, headline, markdown, JSON.stringify(dataSources), keyInsights || null, embedding || null, new Date().toISOString());
}

function getBriefs({ limit, excludeToday } = {}) {
  let query = 'SELECT * FROM briefs';
  const params = [];
  if (excludeToday) {
    query += ' WHERE date < ?';
    params.push(new Date().toISOString().split('T')[0] + 'T00:00:00.000Z');
  }
  query += ' ORDER BY date DESC';
  if (limit) {
    query += ' LIMIT ?';
    params.push(limit);
  }
  return db.prepare(query).all(...params);
}

function getAllBriefEmbeddings() {
  return db.prepare('SELECT id, date, key_insights, embedding FROM briefs WHERE embedding IS NOT NULL ORDER BY date DESC').all();
}

function getBriefCount() {
  return db.prepare('SELECT COUNT(*) as count FROM briefs').get().count;
}

// --- OAuth state helpers ---
function saveOAuthState(state, verifier, expiresAt) {
  // Clean up expired states
  db.prepare('DELETE FROM oauth_state WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare('INSERT INTO oauth_state (state, verifier, expires_at) VALUES (?, ?, ?)')
    .run(state, verifier, expiresAt);
}

function getOAuthState(state) {
  db.prepare('DELETE FROM oauth_state WHERE expires_at < ?').run(new Date().toISOString());
  return db.prepare('SELECT * FROM oauth_state WHERE state = ?').get(state);
}

function deleteOAuthState(state) {
  db.prepare('DELETE FROM oauth_state WHERE state = ?').run(state);
}

module.exports = {
  db, getShopPulse, updateShopPulse, getListingPulse, upsertListingPulse,
  getExperiments, addExperiment, updateExperiment, deleteExperiment, getMilestones, achieveMilestone,
  getToken, saveToken, getSettings, saveSetting,
  saveBrief, getBriefs, getAllBriefEmbeddings, getBriefCount,
  saveOAuthState, getOAuthState, deleteOAuthState,
};
