const express = require('express');
const crypto = require('crypto');
const { getToken, getTokenByUserId, saveToken, saveOAuthState, getOAuthState, deleteOAuthState } = require('../db/database');
const router = express.Router();

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Refresh an expired access token
async function refreshAccessToken(userId, shopId) {
  const token = await getToken(userId, shopId);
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
  await saveToken(userId, shopId, {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt,
  });

  return data.access_token;
}

// Get a valid access token for a user, refreshing if expired
async function getValidToken(userId) {
  const token = await getTokenByUserId(userId);
  if (!token) return null;

  if (token.expires_at && new Date(token.expires_at) < new Date()) {
    return await refreshAccessToken(userId, token.shop_id);
  }

  return token.access_token;
}

// Get shop ID for a user
async function getUserShopId(userId) {
  const token = await getTokenByUserId(userId);
  return token ? token.shop_id : null;
}

// Step 1 — Start OAuth flow
router.get('/etsy/start', async (req, res) => {
  try {
    const userId = req.session.userId;
    const codeVerifier = base64url(crypto.randomBytes(32));
    const codeChallenge = base64url(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = base64url(crypto.randomBytes(16));

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await saveOAuthState(state, codeVerifier, expiresAt, userId);

    const serverUrl = process.env.SERVER_URL || 'http://localhost:3003';
    const params = new URLSearchParams({
      response_type: 'code',
      redirect_uri: `${serverUrl}/api/auth/etsy/callback`,
      scope: 'shops_r listings_r transactions_r',
      client_id: process.env.ETSY_API_KEY,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    res.redirect(`https://www.etsy.com/oauth/connect?${params}`);
  } catch (err) {
    console.error('OAuth start error:', err);
    res.status(500).json({ error: 'Failed to start OAuth flow' });
  }
});

// Step 2 — Handle callback
router.get('/etsy/callback', async (req, res) => {
  const { code, state } = req.query;

  const oauthRow = state ? await getOAuthState(state) : null;
  if (!oauthRow) {
    return res.status(403).json({ error: 'State mismatch or expired — possible CSRF attack' });
  }

  try {
    const serverUrl = process.env.SERVER_URL || 'http://localhost:3003';
    const tokenRes = await fetch('https://api.etsy.com/v3/public/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: process.env.ETSY_API_KEY,
        redirect_uri: `${serverUrl}/api/auth/etsy/callback`,
        code,
        code_verifier: oauthRow.verifier,
      }),
    });

    const tokenData = await tokenRes.json();

    if (!tokenRes.ok) {
      console.error('Token exchange failed:', tokenData);
      return res.status(tokenRes.status).json({ error: 'Token exchange failed', details: tokenData });
    }

    await deleteOAuthState(state);

    const userId = oauthRow.user_id;
    const shopId = process.env.ETSY_SHOP_ID || 'default';
    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000).toISOString();
    await saveToken(userId, shopId, {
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
router.get('/etsy/status', async (req, res) => {
  try {
    const token = await getTokenByUserId(req.session.userId);
    res.json({ connected: !!token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.getValidToken = getValidToken;
module.exports.getUserShopId = getUserShopId;
module.exports.refreshAccessToken = refreshAccessToken;
