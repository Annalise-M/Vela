const express = require('express');
const multer = require('multer');
const Anthropic = require('@anthropic-ai/sdk');
const { generateBrief, getBriefHistory } = require('../services/briefService');
const { analyzeScreenshot } = require('../services/visionService');
const { hashFile, getCached, setCached } = require('../services/screenshotCache');
const { mergeExtracted, detectChanges } = require('../services/mergeExtracted');
const { getBriefs, getLastBriefExtracted, addExperiment, getShopMemory, appendShopMemory } = require('../db/database');
const { buildMemoryContext } = require('../services/memoryService');
const { withRetry } = require('../utils/retry');

const ai = new Anthropic();
const router = express.Router();

const BRIEF_TIMEOUT_MS = 8 * 60 * 1000; // 8 minutes (12+ screenshots + brief + validator)
const DAILY_BRIEF_LIMIT = parseInt(process.env.DAILY_BRIEF_LIMIT, 10) || 15;

// In-memory job progress tracking
const jobs = new Map();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    cb(null, allowed.includes(file.mimetype));
  },
});

router.post('/generate', upload.array('screenshots', 50), async (req, res) => {
  const jobId = `job_${Date.now()}`;
  const userId = req.session.userId;

  try {
    // Rate limit
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todaysBriefs = await getBriefs(userId, {});
    const todayCount = todaysBriefs.filter(b => new Date(b.date) >= todayStart).length;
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

      // Initialize job progress
      const totalFiles = req.files.length;
      jobs.set(jobId, {
        step: 'extract',
        current: 0,
        total: totalFiles,
        cacheHits: 0,
        detail: 'Starting extraction...',
      });

      // Extract each file SEQUENTIALLY with cache
      const extractions = [];
      for (let i = 0; i < totalFiles; i++) {
        const file = req.files[i];
        const label = labels[i] || 'Other';
        const fileHash = hashFile(file.buffer);

        // Update progress
        jobs.set(jobId, {
          step: 'extract',
          current: i + 1,
          total: totalFiles,
          cacheHits: extractions.filter(e => e.cached).length,
          detail: `Extracting ${label} (${i + 1}/${totalFiles})...`,
        });

        // Check cache first
        let extracted = await getCached(fileHash);
        let cached = false;

        if (extracted) {
          console.log(`Cache HIT for ${file.originalname || label} (${fileHash.slice(0, 8)})`);
          cached = true;
        } else {
          console.log(`Cache MISS — calling Vision for ${file.originalname || label} (${fileHash.slice(0, 8)})`);
          extracted = await analyzeScreenshot(file.buffer, file.mimetype);
          await setCached(fileHash, label, extracted);

          // Breathing room between Vision calls
          if (i < totalFiles - 1) {
            await new Promise(r => setTimeout(r, 500));
          }
        }

        extractions.push({ label, data: extracted, cached });
      }

      const cacheHits = extractions.filter(e => e.cached).length;
      console.log(`Extraction complete: ${cacheHits}/${totalFiles} cache hits, ${totalFiles - cacheHits} Vision calls`);

      // Merge all extractions
      jobs.set(jobId, { step: 'merge', detail: 'Merging data sources...' });
      screenshotAnalysis = mergeExtracted(extractions);

    } else if (req.body.screenshotAnalysis) {
      screenshotAnalysis = typeof req.body.screenshotAnalysis === 'string'
        ? JSON.parse(req.body.screenshotAnalysis)
        : req.body.screenshotAnalysis;
    }

    // Detect changes from previous brief's extracted data
    let detectedChanges = [];
    if (screenshotAnalysis) {
      try {
        const prevExtracted = await getLastBriefExtracted(userId);
        detectedChanges = detectChanges(screenshotAnalysis, prevExtracted);
        if (detectedChanges.length > 0) {
          console.log(`[changes] Detected ${detectedChanges.length} change(s)`);
          for (const change of detectedChanges) {
            await addExperiment(userId, {
              type: change.type,
              listing: change.listing,
              description: `[Auto-detected] ${change.description}`,
              date: change.date,
            });
          }
          screenshotAnalysis.detectedChanges = detectedChanges;
        }
      } catch (err) {
        console.error('[changes] Detection error (non-fatal):', err.message);
      }
    }

    // Manual changes from the user
    const manualChanges = req.body.manualChanges;
    if (manualChanges?.trim()) {
      screenshotAnalysis = screenshotAnalysis || {};
      screenshotAnalysis.manualChanges = manualChanges.trim();
    }

    // Generate brief
    jobs.set(jobId, { step: 'brief', detail: 'Writing your brief...' });
    const briefPromise = generateBrief({ userId, screenshotAnalysis });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Brief generation timed out')), BRIEF_TIMEOUT_MS)
    );

    const brief = await Promise.race([briefPromise, timeoutPromise]);

    // Pass through label corrections
    if (screenshotAnalysis?.labelCorrections?.length > 0) {
      brief.labelCorrections = screenshotAnalysis.labelCorrections;
    }

    jobs.set(jobId, { step: 'done', detail: 'Complete' });
    res.json(brief);
  } catch (err) {
    console.error('Brief generation error:', err);
    jobs.set(jobId, { step: 'error', detail: err.message });
    const status = err.message.includes('timed out') ? 504 : 500;
    res.status(status).json({ error: 'Failed to generate brief', details: err.message });
  } finally {
    // Clean up job after 60s
    setTimeout(() => jobs.delete(jobId), 60000);
  }
});

// Progress polling endpoint
router.get('/progress/:jobId', (req, res) => {
  const progress = jobs.get(req.params.jobId);
  if (!progress) {
    return res.json({ step: 'unknown', detail: 'Generating...' });
  }
  res.json(progress);
});

router.get('/history', async (req, res) => {
  try {
    const history = await getBriefHistory(req.session.userId);
    res.json(history);
  } catch (err) {
    console.error('Brief history error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Confirmation patterns — user telling Vela they did something
const CONFIRMATION_PATTERNS = [
  /\b(i did|i've done|already|completed|finished|swapped|toggled off|toggled on|changed|updated|switched|removed|added|launched|turned off|turned on|set up|replaced|deleted|uploaded|published)\b/i,
  /\b(done|did it|all set|took care of|went ahead|made the change|just did)\b/i,
];

function looksLikeConfirmation(text) {
  return CONFIRMATION_PATTERNS.some(p => p.test(text));
}

router.post('/ask', async (req, res) => {
  try {
    const { briefMarkdown, question, history } = req.body;
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }

    const userId = req.session.userId;

    // Always load shop memory for context
    const shopMemory = await getShopMemory(userId);
    const memoryContext = await buildMemoryContext(userId);

    // Build context layers
    const contextParts = [];
    if (shopMemory?.content) {
      contextParts.push(`## SHOP MEMORY\n${shopMemory.content}`);
    }
    if (briefMarkdown) {
      contextParts.push(`## CURRENT BRIEF\n${briefMarkdown}`);
    } else {
      // No brief provided — add recent brief + full memory context
      if (memoryContext) contextParts.push(memoryContext);
      const recentBriefs = await getBriefs(userId, { limit: 1 });
      const latestBrief = recentBriefs[0]?.markdown;
      if (latestBrief) contextParts.push(`## LATEST BRIEF\n${latestBrief}`);
    }

    const context = contextParts.length > 0
      ? contextParts.join('\n\n')
      : 'No shop data or briefs available yet. Answer general Etsy seller questions as best you can.';

    const messages = [];
    if (history && Array.isArray(history)) {
      for (const msg of history) {
        messages.push({ role: msg.role, content: msg.content });
      }
    }
    messages.push({ role: 'user', content: question });

    const response = await withRetry(() => ai.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: `You are Vela, an AI shop intelligence agent for Etsy sellers. Be concise, actionable, and encouraging. Reference specific data when relevant. If the seller has no data yet, give helpful general guidance.

${context}`,
      messages,
    }));

    const answer = response.content[0]?.text || 'Sorry, I could not generate a response.';

    // Check if the user's message confirms an action — log it to shop memory
    let memoryUpdated = false;
    if (looksLikeConfirmation(question)) {
      try {
        const extractRes = await ai.messages.create({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 100,
          system: 'Extract the confirmed action from the user message into a short factual summary (under 15 words). Output ONLY the summary, nothing else. Example: "Recipe Collection hero swap complete" or "Toggled off Fertility Tracker ads".',
          messages: [{ role: 'user', content: question }],
        });
        const actionSummary = extractRes.content[0]?.text?.trim();
        if (actionSummary && actionSummary.length < 200) {
          const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          const memoryLine = `[Confirmed ${today}] ${actionSummary}`;
          await appendShopMemory(userId, memoryLine);
          memoryUpdated = true;
          console.log(`[memory] Appended confirmation: ${memoryLine}`);
        }
      } catch (err) {
        console.error('[memory] Confirmation extraction error (non-fatal):', err.message);
      }
    }

    res.json({ answer, memoryUpdated });
  } catch (err) {
    console.error('Brief ask error:', err);
    res.status(500).json({ error: 'Failed to get answer' });
  }
});

// Explicit memory append — for structured updates from the client
router.post('/memory-append', express.json(), async (req, res) => {
  try {
    const { entry } = req.body;
    if (!entry || typeof entry !== 'string') {
      return res.status(400).json({ error: 'entry (string) is required' });
    }
    if (entry.length > 500) {
      return res.status(400).json({ error: 'entry must be under 500 characters' });
    }

    const userId = req.session.userId;
    const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const memoryLine = `[${today}] ${entry}`;
    await appendShopMemory(userId, memoryLine);
    console.log(`[memory] Manual append: ${memoryLine}`);
    res.json({ success: true, entry: memoryLine });
  } catch (err) {
    console.error('Memory append error:', err);
    res.status(500).json({ error: 'Failed to append to memory' });
  }
});

module.exports = router;
