const express = require('express');
const { generateBrief, getBriefHistory } = require('../services/briefService');
const router = express.Router();

router.post('/generate', async (req, res) => {
  const { screenshotAnalysis } = req.body;

  try {
    const brief = await generateBrief({ screenshotAnalysis });
    res.json(brief);
  } catch (err) {
    console.error('Brief generation error:', err);
    res.status(500).json({ error: 'Failed to generate brief', details: err.message });
  }
});

router.get('/history', (req, res) => {
  res.json(getBriefHistory());
});

module.exports = router;
