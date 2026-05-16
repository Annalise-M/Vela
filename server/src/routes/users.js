const express = require('express');
const bcrypt = require('bcrypt');
const { query } = require('../db/postgres');

const router = express.Router();
const SALT_ROUNDS = 12;

// Register
router.post('/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    const { rows: existing } = await query(
      'SELECT id FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const { rows } = await query(
      `INSERT INTO users (email, password_hash, name)
       VALUES ($1, $2, $3)
       RETURNING id, email, name, created_at`,
      [email.toLowerCase().trim(), passwordHash, name || null]
    );

    const user = rows[0];
    req.session.userId = user.id;

    // Claim any orphaned data (pre-auth) for the first user
    await claimOrphanedData(user.id);

    // Seed default data for new user (only creates if not already claimed)
    await seedUserData(user.id);

    res.status(201).json({ user: { id: user.id, email: user.email, name: user.name } });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const { rows } = await query(
      'SELECT id, email, name, password_hash FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    req.session.userId = user.id;
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Logout
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Logout failed' });
    }
    res.clearCookie('vela.sid');
    res.json({ ok: true });
  });
});

// Get current user
router.get('/me', (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.json({ user: null });
  }
  query('SELECT id, email, name FROM users WHERE id = $1', [req.session.userId])
    .then(({ rows }) => {
      res.json({ user: rows[0] || null });
    })
    .catch(() => res.json({ user: null }));
});

// Seed default settings and milestones for a new user
async function seedUserData(userId) {
  // Settings
  const defaults = [
    ['shop_name', ''],
    ['launch_date', ''],
    ['niche', ''],
    ['stage', 'pre-first-sale'],
    ['seo_update_date', ''],
    ['brief_tone', 'balanced'],
    ['priority_focus', 'all'],
    ['notes', ''],
  ];
  for (const [key, value] of defaults) {
    await query(
      'INSERT INTO settings (key, value, user_id, updated_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT DO NOTHING',
      [key, value, userId]
    );
  }

  // Milestones
  const milestones = [
    ['shop_launched', 'Shop launched', 1, false],
    ['first_impression', 'First ad impression', 2, false],
    ['first_favorite', 'First favorite', 3, false],
    ['first_sale', 'First sale', 4, false],
    ['first_review', 'First review', 5, false],
    ['ten_sales', '10 sales', 6, false],
    ['first_repeat', 'First repeat buyer', 7, false],
    ['fifty_sales', '50 sales', 8, false],
    ['first_niche', 'Expanded to new niche', 9, false],
  ];
  for (const [id, label, sort_order, achieved] of milestones) {
    await query(
      'INSERT INTO milestones (id, label, sort_order, achieved, user_id) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
      [id, label, sort_order, achieved, userId]
    );
  }

  // Shop pulse
  await query(
    `INSERT INTO shop_pulse (user_id, visits_30d, ad_impressions, ad_clicks, blended_ctr, warm_leads, sales, updated_at)
     VALUES ($1, 0, 0, 0, '0%', 0, 0, NOW()) ON CONFLICT DO NOTHING`,
    [userId]
  );
}

// Claim all orphaned (pre-auth) data for this user
async function claimOrphanedData(userId) {
  const tables = [
    'briefs',
    'experiments',
    'milestones',
    'settings',
    'shop_pulse',
    'listing_pulse',
    'listing_pulse_history',
    'tokens',
  ];
  for (const table of tables) {
    await query(`UPDATE ${table} SET user_id = $1 WHERE user_id IS NULL`, [userId]);
  }
  console.log(`Claimed orphaned data for user ${userId}`);
}

module.exports = router;
