const express = require('express');
const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const response = await fetch('https://api.etsy.com/v3/application/openapi-ping', {
      headers: { 'x-api-key': process.env.ETSY_API_KEY },
    });
    const data = await response.json();
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'Failed to reach Etsy API', details: err.message });
  }
});

module.exports = router;
