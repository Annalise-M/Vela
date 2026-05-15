const { query } = require('./postgres');

async function migrate() {
  await query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS briefs (
      id TEXT PRIMARY KEY,
      date TIMESTAMPTZ NOT NULL,
      headline TEXT,
      markdown TEXT NOT NULL,
      data_sources JSONB,
      key_insights TEXT,
      embedding JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY,
      date DATE,
      type TEXT,
      listing TEXT,
      description TEXT,
      result TEXT,
      confirmed BOOLEAN DEFAULT FALSE,
      ctr_before NUMERIC,
      ctr_after NUMERIC,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS milestones (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      achieved BOOLEAN DEFAULT FALSE,
      achieved_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS listing_pulse (
      name TEXT PRIMARY KEY,
      ctr NUMERIC DEFAULT 0,
      signal TEXT DEFAULT 'watch',
      trend TEXT DEFAULT 'stable'
    );

    CREATE TABLE IF NOT EXISTS listing_pulse_history (
      id SERIAL PRIMARY KEY,
      listing_name TEXT NOT NULL,
      ctr NUMERIC DEFAULT 0,
      recorded_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS shop_pulse (
      id INTEGER PRIMARY KEY DEFAULT 1,
      visits_30d INTEGER DEFAULT 0,
      ad_impressions INTEGER DEFAULT 0,
      ad_clicks INTEGER DEFAULT 0,
      blended_ctr TEXT DEFAULT '0%',
      warm_leads INTEGER DEFAULT 0,
      sales INTEGER DEFAULT 0,
      last_brief_date TIMESTAMPTZ,
      updated_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS tokens (
      shop_id TEXT PRIMARY KEY,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS oauth_state (
      state TEXT PRIMARY KEY,
      verifier TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS screenshot_cache (
      id TEXT PRIMARY KEY,
      file_hash TEXT UNIQUE NOT NULL,
      label TEXT,
      extracted JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Seed milestones if empty
  const { rows: milestones } = await query('SELECT COUNT(*) AS c FROM milestones');
  if (parseInt(milestones[0].c) === 0) {
    const now = new Date().toISOString();
    const seeds = [
      ['shop_launched', 'Shop launched', 1, true, now],
      ['first_impression', 'First ad impression', 2, true, now],
      ['first_favorite', 'First favorite', 3, true, now],
      ['first_sale', 'First sale', 4, false, null],
      ['first_review', 'First review', 5, false, null],
      ['ten_sales', '10 sales', 6, false, null],
      ['first_repeat', 'First repeat buyer', 7, false, null],
      ['fifty_sales', '50 sales', 8, false, null],
      ['first_niche', 'Expanded to new niche', 9, false, null],
    ];
    for (const [id, label, sort_order, achieved, achieved_at] of seeds) {
      await query(
        'INSERT INTO milestones (id, label, sort_order, achieved, achieved_at) VALUES ($1, $2, $3, $4, $5)',
        [id, label, sort_order, achieved, achieved_at]
      );
    }
  }

  // Seed shop_pulse if empty
  const { rows: pulse } = await query('SELECT COUNT(*) AS c FROM shop_pulse');
  if (parseInt(pulse[0].c) === 0) {
    await query(
      `INSERT INTO shop_pulse (id, visits_30d, ad_impressions, ad_clicks, blended_ctr, warm_leads, sales, updated_at)
       VALUES (1, 0, 5590, 56, '1.0%', 4, 0, NOW())`
    );
  }

  // Seed experiments if empty
  const { rows: exps } = await query('SELECT COUNT(*) AS c FROM experiments');
  if (parseInt(exps[0].c) === 0) {
    await query(
      `INSERT INTO experiments (id, date, type, listing, description, result, confirmed, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      ['exp_seed_1', '2026-04-28', 'hero_swap', 'Ultimate PCOS Wellness Bundle',
       'Swapped hero image to emotional framing — From Guessing to Knowing',
       'CTR improved 0.8% → 1.5% in 72hrs', true]
    );
  }

  // Seed listing_pulse if empty
  const { rows: lp } = await query('SELECT COUNT(*) AS c FROM listing_pulse');
  if (parseInt(lp[0].c) === 0) {
    const listings = [
      ['Wellness Foundations Bundle', 2.2, 'strong', 'stable'],
      ['Ultimate Wellness Bundle', 1.5, 'strong', 'up'],
      ['TTC Journey Bundle', 1.4, 'watch', 'stable'],
      ['Workout Tracker', 0, 'pause', 'stable'],
      ['Cycle Tracker', 0, 'pause', 'stable'],
      ['Fertility Tracker standalone', 0, 'pause', 'stable'],
    ];
    for (const [name, ctr, signal, trend] of listings) {
      await query(
        'INSERT INTO listing_pulse (name, ctr, signal, trend) VALUES ($1, $2, $3, $4)',
        [name, ctr, signal, trend]
      );
    }
  }

  // Seed settings if empty
  const { rows: settings } = await query('SELECT COUNT(*) AS c FROM settings');
  if (parseInt(settings[0].c) === 0) {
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
    for (const [key, value] of defaults) {
      await query(
        'INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())',
        [key, value]
      );
    }
  }

  console.log('Database ready');
}

module.exports = { migrate };
