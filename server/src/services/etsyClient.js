const { getValidToken, refreshAccessToken, getUserShopId } = require('../routes/auth');

const BASE_URL = 'https://api.etsy.com/v3/application';

async function etsyFetch(userId, path) {
  let accessToken = await getValidToken(userId);

  if (!accessToken) {
    const err = new Error('No Etsy access token available');
    err.status = 401;
    throw err;
  }

  const shopId = await getUserShopId(userId);

  let res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      'x-api-key': process.env.ETSY_API_KEY,
      'Authorization': `Bearer ${accessToken}`,
    },
  });

  // On 401, try refreshing the token and retry once
  if (res.status === 401 && shopId) {
    accessToken = await refreshAccessToken(userId, shopId);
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

async function getShop(userId, shopId) {
  return etsyFetch(userId, `/shops/${shopId}`);
}

async function getActiveListings(userId, shopId) {
  return etsyFetch(userId, `/shops/${shopId}/listings/active`);
}

async function getReceipts(userId, shopId) {
  return etsyFetch(userId, `/shops/${shopId}/receipts`);
}

async function getListingStats(userId, shopId, listingId) {
  return etsyFetch(userId, `/listings/${listingId}`);
}

module.exports = { getShop, getActiveListings, getReceipts, getListingStats };
