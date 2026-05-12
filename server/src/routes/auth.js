const express = require('express');
const crypto = require('crypto');
const router = express.Router();

// In-memory token store (swap for Redis/DB later)
const store = {
  codeVerifier: null,
  state: null,
  accessToken: null,
  refreshToken: null,
  userId: null,
};

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Step 1 — Start OAuth flow
router.get('/etsy/start', (req, res) => {
  const codeVerifier = base64url(crypto.randomBytes(32));
  const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = base64url(crypto.randomBytes(16));

  store.codeVerifier = codeVerifier;
  store.state = state;

  const params = new URLSearchParams({
    response_type: 'code',
    redirect_uri: 'http://localhost:3003/auth/etsy/callback',
    scope: 'shops_r listings_r transactions_r',
    client_id: process.env.ETSY_API_KEY,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  res.redirect(`https://www.etsy.com/oauth/connect?${params}`);
});

// Step 2 — Handle callback
router.get('/etsy/callback', async (req, res) => {
  const { code, state } = req.query;

  if (!state || state !== store.state) {
    return res.status(403).json({ error: 'State mismatch — possible CSRF attack' });
  }

  try {
    const tokenRes = await fetch('https://api.etsy.com/v3/public/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env.ETSY_API_KEY,
        redirect_uri: 'http://localhost:3003/auth/etsy/callback',
        code,
        code_verifier: store.codeVerifier,
      }),
    });

    const tokenData = await tokenRes.json();

    if (!tokenRes.ok) {
      console.error('Token exchange failed:', tokenData);
      return res.status(tokenRes.status).json({ error: 'Token exchange failed', details: tokenData });
    }

    store.accessToken = tokenData.access_token;
    store.refreshToken = tokenData.refresh_token;
    store.userId = tokenData.user_id;
    store.codeVerifier = null;
    store.state = null;

    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    res.redirect(`${clientUrl}/dashboard?connected=true`);
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.status(500).json({ error: 'OAuth callback failed', details: err.message });
  }
});

// Step 3 — Check connection status
router.get('/etsy/status', (req, res) => {
  res.json({ connected: !!store.accessToken });
});

// Export store so other routes can access the token
module.exports = router;
module.exports.store = store;
