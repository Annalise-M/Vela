const { getValidToken, refreshAccessToken } = require('../routes/auth');

const BASE_URL = 'https://api.etsy.com/v3/application';

async function etsyFetch(path) {
  const shopId = process.env.ETSY_SHOP_ID || 'default';
  let accessToken = await getValidToken(shopId);

  if (!accessToken) {
    const err = new Error('No Etsy access token available');
    err.status = 401;
    throw err;
  }

  let res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      'x-api-key': process.env.ETSY_API_KEY,
      'Authorization': `Bearer ${accessToken}`,
    },
  });

  // On 401, try refreshing the token and retry once
  if (res.status === 401) {
    accessToken = await refreshAccessToken(shopId);
    if (accessToken) {
      res = await fetch(`${BASE_URL}${path}`, {
        headers: {
          'x-api-key': process.env.ETSY_API_KEY,
          'Authorization': `Bearer ${accessToken}`,
        },
      });
    }
  }

  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Etsy API error ${res.status}: ${body}`);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

async function getShop(shopId) {
  return etsyFetch(`/shops/${shopId}`);
}

async function getActiveListings(shopId) {
  return etsyFetch(`/shops/${shopId}/listings/active`);
}

async function getReceipts(shopId) {
  return etsyFetch(`/shops/${shopId}/receipts`);
}

async function getListingStats(shopId, listingId) {
  return etsyFetch(`/listings/${listingId}`);
}

module.exports = { getShop, getActiveListings, getReceipts, getListingStats };
