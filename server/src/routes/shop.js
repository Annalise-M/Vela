const express = require('express');
const { getValidToken } = require('./auth');
const { getShop, getActiveListings } = require('../services/etsyClient');
const router = express.Router();

router.get('/overview', async (req, res) => {
  const shopId = process.env.ETSY_SHOP_ID;
  if (!shopId) {
    return res.status(400).json({ error: 'ETSY_SHOP_ID not configured' });
  }

  const hasToken = await getValidToken(shopId);
  if (!hasToken) {
    return res.status(401).json({ error: 'Not connected to Etsy' });
  }

  try {
    const [shopData, listingsData] = await Promise.all([
      getShop(shopId),
      getActiveListings(shopId),
    ]);

    res.json({
      shop: {
        name: shopData.shop_name,
        totalSales: shopData.transaction_sold_count,
        reviewCount: shopData.review_count,
        reviewAverage: shopData.review_average,
        numFavorers: shopData.num_favorers,
      },
      listings: (listingsData.results || []).map(l => ({
        id: l.listing_id,
        title: l.title,
        price: l.price,
        numFavorers: l.num_favorers,
        url: l.url,
      })),
      connectedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Shop overview error:', err);
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
