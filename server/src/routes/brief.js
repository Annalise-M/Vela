const express = require('express');
const multer = require('multer');
const Anthropic = require('@anthropic-ai/sdk');
const { generateBrief, getBriefHistory } = require('../services/briefService');
const { analyzeScreenshot, analyzeMultipleScreenshots } = require('../services/visionService');
const { getBriefs } = require('../db/database');

const ai = new Anthropic();
const router = express.Router();

const BRIEF_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes
const DAILY_BRIEF_LIMIT = 5;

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
    // Rate limit: max 5 briefs per day
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todaysBriefs = await getBriefs({});
    const todayCount = todaysBriefs.filter(
      b => new Date(b.date) >= todayStart
    ).length;
    if (todayCount >= DAILY_BRIEF_LIMIT) {
      return res.status(429).json({
        error: `Daily limit reached (${DAILY_BRIEF_LIMIT} briefs per day). Try again tomorrow.`,
      });
    }

    let screenshotAnalysis = null;

    if (req.files && req.files.length > 0) {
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
      screenshotAnalysis = typeof req.body.screenshotAnalysis === 'string'
        ? JSON.parse(req.body.screenshotAnalysis)
        : req.body.screenshotAnalysis;
    }

    // Timeout: 2 minutes max for brief generation
    const briefPromise = generateBrief({ screenshotAnalysis });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Brief generation timed out after 2 minutes')), BRIEF_TIMEOUT_MS)
    );

    const brief = await Promise.race([briefPromise, timeoutPromise]);
    res.json(brief);
  } catch (err) {
    console.error('Brief generation error:', err);
    const status = err.message.includes('timed out') ? 504 : 500;
    res.status(status).json({ error: 'Failed to generate brief', details: err.message });
  }
});

router.get('/history', async (req, res) => {
  try {
    const history = await getBriefHistory();
    res.json(history);
  } catch (err) {
    console.error('Brief history error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/ask', express.json(), async (req, res) => {
  try {
    const { briefMarkdown, question, history } = req.body;
    if (!briefMarkdown || !question) {
      return res.status(400).json({ error: 'briefMarkdown and question are required' });
    }

    const messages = [];
    if (history && Array.isArray(history)) {
      for (const msg of history) {
        messages.push({ role: msg.role, content: msg.content });
      }
    }
    messages.push({ role: 'user', content: question });

    const response = await ai.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: `You are Vela, an AI shop intelligence agent for Etsy sellers. The user is asking about their daily brief. Be concise, actionable, and encouraging. Reference specific data from the brief when relevant.

Here is the brief they're asking about:
${briefMarkdown}`,
      messages,
    });

    const answer = response.content[0]?.text || 'Sorry, I could not generate a response.';
    res.json({ answer });
  } catch (err) {
    console.error('Brief ask error:', err);
    res.status(500).json({ error: 'Failed to get answer' });
  }
});

module.exports = router;
