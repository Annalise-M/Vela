const express = require('express');
const multer = require('multer');
const { generateBrief, getBriefHistory } = require('../services/briefService');
const { analyzeScreenshot, analyzeMultipleScreenshots } = require('../services/visionService');
const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    cb(null, allowed.includes(file.mimetype));
  },
});

router.post('/generate', upload.array('screenshots', 6), async (req, res) => {
  try {
    let screenshotAnalysis = null;

    if (req.files && req.files.length > 0) {
      // Parse labels from form data (JSON string or comma-separated)
      let labels = [];
      if (req.body.labels) {
        try {
          labels = JSON.parse(req.body.labels);
        } catch {
          labels = req.body.labels.split(',').map(l => l.trim());
        }
      }

      if (req.files.length === 1) {
        screenshotAnalysis = await analyzeScreenshot(
          req.files[0].buffer,
          req.files[0].mimetype,
        );
      } else {
        screenshotAnalysis = await analyzeMultipleScreenshots(req.files, labels);
      }
    } else if (req.body.screenshotAnalysis) {
      // Backward compat: accept pre-analyzed JSON
      screenshotAnalysis = typeof req.body.screenshotAnalysis === 'string'
        ? JSON.parse(req.body.screenshotAnalysis)
        : req.body.screenshotAnalysis;
    }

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
