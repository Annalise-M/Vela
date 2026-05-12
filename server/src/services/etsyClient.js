const { store } = require('../routes/auth');

const BASE_URL = 'https://api.etsy.com/v3/application';

async function etsyFetch(path) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      'x-api-key': process.env.ETSY_API_KEY,
      'Authorization': `Bearer ${store.accessToken}`,
    },
  });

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
  // Note: Etsy API v3 does not have a /stats endpoint for listings.
  // The closest data is num_favorers on the listing itself.
  // This function is stubbed for future use if Etsy adds stats endpoints.
  return etsyFetch(`/listings/${listingId}`);
}

module.exports = { getShop, getActiveListings, getReceipts, getListingStats };
