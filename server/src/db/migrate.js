const { query } = require('./postgres');

async function migrate() {
  // --- Users table ---
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // --- Session store ---
  await query(`
    CREATE TABLE IF NOT EXISTS "session" (
      "sid" VARCHAR NOT NULL COLLATE "default",
      "sess" JSON NOT NULL,
      "expire" TIMESTAMP(6) NOT NULL,
      CONSTRAINT "session_pkey" PRIMARY KEY ("sid")
    );
  `);
  await safeQuery('CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire")');

  // --- OAuth state ---
  await query(`
    CREATE TABLE IF NOT EXISTS oauth_state (
      state TEXT PRIMARY KEY,
      verifier TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id),
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);

  // --- Screenshot cache (shared, not per-user) ---
  await query(`
    CREATE TABLE IF NOT EXISTS screenshot_cache (
      id TEXT PRIMARY KEY,
      file_hash TEXT UNIQUE NOT NULL,
      label TEXT,
      extracted JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // --- Tables that need user_id scoping ---
  // For existing databases, we add user_id columns and unique constraints.
  // For fresh databases, CREATE TABLE IF NOT EXISTS creates them with the right schema.

  // Settings (composite PK: key + user_id)
  await query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT NOT NULL,
      value TEXT,
      user_id INTEGER REFERENCES users(id),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await safeQuery('ALTER TABLE settings ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey');
  await safeQuery('CREATE UNIQUE INDEX IF NOT EXISTS settings_key_user ON settings(key, user_id)');

  // Briefs
  await query(`
    CREATE TABLE IF NOT EXISTS briefs (
      id TEXT PRIMARY KEY,
      date TIMESTAMPTZ NOT NULL,
      headline TEXT,
      markdown TEXT NOT NULL,
      data_sources JSONB,
      key_insights TEXT,
      embedding JSONB,
      user_id INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await safeQuery('ALTER TABLE briefs ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('ALTER TABLE briefs ADD COLUMN IF NOT EXISTS raw_extracted JSONB');
  await safeQuery('ALTER TABLE briefs ADD COLUMN IF NOT EXISTS dismissed BOOLEAN DEFAULT FALSE');
  await safeQuery('ALTER TABLE briefs ADD COLUMN IF NOT EXISTS brief_summary TEXT');
  await safeQuery('CREATE INDEX IF NOT EXISTS idx_briefs_user ON briefs(user_id)');

  // Experiments
  await query(`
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
      user_id INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await safeQuery('ALTER TABLE experiments ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('CREATE INDEX IF NOT EXISTS idx_experiments_user ON experiments(user_id)');

  // Milestones (composite unique: id + user_id)
  await query(`
    CREATE TABLE IF NOT EXISTS milestones (
      id TEXT NOT NULL,
      label TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      achieved BOOLEAN DEFAULT FALSE,
      achieved_at TIMESTAMPTZ,
      user_id INTEGER REFERENCES users(id)
    );
  `);
  await safeQuery('ALTER TABLE milestones ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('ALTER TABLE milestones DROP CONSTRAINT IF EXISTS milestones_pkey');
  await safeQuery('CREATE UNIQUE INDEX IF NOT EXISTS milestones_id_user ON milestones(id, user_id)');

  // Listing pulse (composite unique: name + user_id)
  await query(`
    CREATE TABLE IF NOT EXISTS listing_pulse (
      name TEXT NOT NULL,
      ctr NUMERIC DEFAULT 0,
      signal TEXT DEFAULT 'watch',
      trend TEXT DEFAULT 'stable',
      user_id INTEGER REFERENCES users(id)
    );
  `);
  await safeQuery('ALTER TABLE listing_pulse ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('ALTER TABLE listing_pulse DROP CONSTRAINT IF EXISTS listing_pulse_pkey');
  await safeQuery('CREATE UNIQUE INDEX IF NOT EXISTS listing_pulse_name_user ON listing_pulse(name, user_id)');

  // Listing pulse history
  await query(`
    CREATE TABLE IF NOT EXISTS listing_pulse_history (
      id SERIAL PRIMARY KEY,
      listing_name TEXT NOT NULL,
      ctr NUMERIC DEFAULT 0,
      user_id INTEGER REFERENCES users(id),
      recorded_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await safeQuery('ALTER TABLE listing_pulse_history ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('CREATE INDEX IF NOT EXISTS idx_listing_pulse_history_user ON listing_pulse_history(user_id)');

  // Shop pulse (one row per user)
  await query(`
    CREATE TABLE IF NOT EXISTS shop_pulse (
      id SERIAL PRIMARY KEY,
      visits_30d INTEGER DEFAULT 0,
      ad_impressions INTEGER DEFAULT 0,
      ad_clicks INTEGER DEFAULT 0,
      blended_ctr TEXT DEFAULT '0%',
      warm_leads INTEGER DEFAULT 0,
      sales INTEGER DEFAULT 0,
      last_brief_date TIMESTAMPTZ,
      user_id INTEGER REFERENCES users(id),
      updated_at TIMESTAMPTZ
    );
  `);
  await safeQuery('ALTER TABLE shop_pulse ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  // Add UNIQUE constraint on user_id for ON CONFLICT support (idempotent)
  await safeQuery(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shop_pulse_user_unique') THEN
      ALTER TABLE shop_pulse ADD CONSTRAINT shop_pulse_user_unique UNIQUE (user_id);
    END IF;
  END $$`);

  // Tokens (composite unique: shop_id + user_id)
  await query(`
    CREATE TABLE IF NOT EXISTS tokens (
      shop_id TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TIMESTAMPTZ,
      user_id INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ
    );
  `);
  await safeQuery('ALTER TABLE tokens ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');
  await safeQuery('ALTER TABLE tokens DROP CONSTRAINT IF EXISTS tokens_pkey');
  await safeQuery('CREATE UNIQUE INDEX IF NOT EXISTS tokens_shop_user ON tokens(shop_id, user_id)');

  // Add oauth_state user_id
  await safeQuery('ALTER TABLE oauth_state ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id)');

  // --- Shop memory (rolling cumulative memory per user) ---
  await query(`
    CREATE TABLE IF NOT EXISTS shop_memory (
      user_id INTEGER REFERENCES users(id) UNIQUE,
      content TEXT NOT NULL DEFAULT '',
      brief_count INTEGER DEFAULT 0,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // --- Action state (completed actions per brief, authoritative source) ---
  await query(`
    CREATE TABLE IF NOT EXISTS action_state (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id),
      brief_id TEXT NOT NULL,
      action_key TEXT NOT NULL,
      action_text TEXT,
      status TEXT DEFAULT 'complete',
      confirmed_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await safeQuery('CREATE UNIQUE INDEX IF NOT EXISTS action_state_user_brief_key ON action_state(user_id, brief_id, action_key)');
  await safeQuery('CREATE INDEX IF NOT EXISTS idx_action_state_user_brief ON action_state(user_id, brief_id)');

  // --- Token usage tracking (per-user cost tracking) ---
  await query(`
    CREATE TABLE IF NOT EXISTS token_usage (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id),
      call_type TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      estimated_cost NUMERIC(8,6) DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await safeQuery('CREATE INDEX IF NOT EXISTS idx_token_usage_user ON token_usage(user_id)');
  await safeQuery('CREATE INDEX IF NOT EXISTS idx_token_usage_created ON token_usage(user_id, created_at)');

  console.log('Database ready');
}

// Helper that silently ignores errors (for idempotent schema changes)
async function safeQuery(sql) {
  try { await query(sql); } catch { /* already applied */ }
}

module.exports = { migrate };
