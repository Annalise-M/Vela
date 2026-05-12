const express = require('express');
const multer = require('multer');
const { analyzeScreenshot } = require('../services/visionService');
const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPEG, WebP, and GIF images are accepted'));
    }
  },
});

router.post('/screenshot', upload.single('screenshot'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No image file provided' });
  }

  try {
    const result = await analyzeScreenshot(req.file.buffer, req.file.mimetype);
    res.json({
      success: true,
      filename: req.file.originalname,
      size: req.file.size,
      analysis: result,
    });
  } catch (err) {
    console.error('Screenshot analysis error:', err);
    res.status(500).json({ error: 'Failed to analyze screenshot', details: err.message });
  }
});

module.exports = router;
