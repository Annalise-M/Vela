const express = require('express');
const crypto = require('crypto');
const { getToken, saveToken, saveOAuthState, getOAuthState, deleteOAuthState } = require('../db/database');
const router = express.Router();

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Refresh an expired access token
async function refreshAccessToken(shopId) {
  const token = getToken(shopId);
  if (!token || !token.refresh_token) return null;

  const res = await fetch('https://api.etsy.com/v3/public/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.ETSY_API_KEY,
      refresh_token: token.refresh_token,
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    console.error('Token refresh failed:', data);
    return null;
  }

  const expiresAt = new Date(Date.now() + data.expires_in * 1000).toISOString();
  saveToken(shopId, {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
  });

  return data.access_token;
}

// Get a valid access token, refreshing if expired
async function getValidToken(shopId) {
  const token = getToken(shopId);
  if (!token) return null;

  if (token.expires_at && new Date(token.expires_at) < new Date()) {
    const refreshed = await refreshAccessToken(shopId);
    return refreshed;
  }

  return token.access_token;
}

// Step 1 — Start OAuth flow
router.get('/etsy/start', (req, res) => {
  const codeVerifier = base64url(crypto.randomBytes(32));
  const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = base64url(crypto.randomBytes(16));

  // Store in SQLite with 10-minute expiry
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  saveOAuthState(state, codeVerifier, expiresAt);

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

  const oauthRow = state ? getOAuthState(state) : null;
  if (!oauthRow) {
    return res.status(403).json({ error: 'State mismatch or expired — possible CSRF attack' });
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
        code_verifier: oauthRow.verifier,
      }),
    });

    const tokenData = await tokenRes.json();

    if (!tokenRes.ok) {
      console.error('Token exchange failed:', tokenData);
      return res.status(tokenRes.status).json({ error: 'Token exchange failed', details: tokenData });
    }

    // Clear OAuth flow state
    deleteOAuthState(state);

    // Save tokens to SQLite
    const shopId = process.env.ETSY_SHOP_ID || 'default';
    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000).toISOString();
    saveToken(shopId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt,
    });

    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    res.redirect(`${clientUrl}/dashboard?connected=true`);
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.status(500).json({ error: 'OAuth callback failed', details: err.message });
  }
});

// Step 3 — Check connection status
router.get('/etsy/status', (req, res) => {
  const shopId = process.env.ETSY_SHOP_ID || 'default';
  const token = getToken(shopId);
  res.json({ connected: !!token });
});

module.exports = router;
module.exports.getValidToken = getValidToken;
module.exports.refreshAccessToken = refreshAccessToken;
