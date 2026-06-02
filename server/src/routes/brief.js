const express = require('express');
const multer = require('multer');
const Anthropic = require('@anthropic-ai/sdk');
const { generateBrief, getBriefHistory } = require('../services/briefService');
const { analyzeScreenshot } = require('../services/visionService');
const { hashFile, getCached, setCached } = require('../services/screenshotCache');
const { mergeExtracted, detectChanges } = require('../services/mergeExtracted');
const { buildAskStaticInstructions } = require('../prompts/dailyBrief');
const { resizeBase64ForVision } = require('../services/visionService');
const { getBriefs, dismissBrief, getLastBriefExtracted, addExperiment, getShopMemory, appendShopMemory, getActionState, saveActionComplete, deleteActionComplete, getListingPulse, upsertListingPulse, saveTokenUsage, getTokenUsageSummary, getSettings } = require('../db/database');
const { buildMemoryContext, compressShopMemory, wordCount, PROTECTED_HEADER } = require('../services/memoryService');
const { withRetry } = require('../utils/retry');

const ai = new Anthropic();
const router = express.Router();

async function trackUsage(userId, callType, model, response) {
  const usage = response?.usage;
  if (!usage) return;
  const cost = (usage.input_tokens / 1000000) * 3 + (usage.output_tokens / 1000000) * 15;
  saveTokenUsage(userId, { callType, model, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, estimatedCost: cost }).catch(() => {});
}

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
  console.log('[BRIEF REQUEST RECEIVED]', new Date().toISOString());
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
    const includeDismissed = req.query.includeDismissed === 'true';
    const history = await getBriefHistory(req.session.userId, { includeDismissed });
    res.json(history);
  } catch (err) {
    console.error('Brief history error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/dismiss', async (req, res) => {
  try {
    await dismissBrief(req.session.userId, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('Dismiss brief error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Confirmation patterns — user telling Vela they did something
const CONFIRMATION_PATTERNS = [
  /\b(i did|i've done|already|completed|confirmed|finished|swapped|toggled off|toggled on|changed|updated|switched|removed|added|launched|turned off|turned on|set up|replaced|deleted|uploaded|published|verified|checked)\b/i,
  /\b(done|did it|all set|took care of|went ahead|made the change|just did|can confirm)\b/i,
];

// Swap read pattern — user reporting CTR results for a listing
const SWAP_READ_PATTERN = /\b(ctr|click.through|clicks?)\b.*\b(\d+\.?\d*)\s*%/i;
const LISTING_NAME_PATTERN = /\b(supplement tracker|ttc journey bundle|ttc bundle|recipe collection|nutrition system|wellness foundations|blood work tracker|workout tracker|cycle tracker|meal planner|fertility tracker)\b/i;

// Swap frame pattern — user sharing a new hero frame/headline
const SWAP_FRAME_PATTERN = /\b(frame|headline|hero says|hook is|went with|new image says|new hero|hero image|swapped to|image says)\b/i;

// General shop-relevant content — triggers lightweight memory write
const SHOP_CONTEXT_PATTERN = /\b(ctr|impressions|clicks|conversion|organic|revenue|orders?|sale|ad status|ads? on|ads? off|toggle|coupon|warm lead|favorit|seo|hero|swap|frame|listing)\b/i;

function looksLikeConfirmation(text) {
  return CONFIRMATION_PATTERNS.some(p => p.test(text));
}

function looksLikeSwapRead(text) {
  return SWAP_READ_PATTERN.test(text) && LISTING_NAME_PATTERN.test(text);
}

function looksLikeSwapFrame(text) {
  return SWAP_FRAME_PATTERN.test(text) && LISTING_NAME_PATTERN.test(text);
}

function looksLikeShopContext(text) {
  return SHOP_CONTEXT_PATTERN.test(text);
}

// Detect user corrections or ground-truth facts that should be protected
const PROTECTED_FACT_PATTERN = /^(note:|remember:|actually:)/i;
const PROTECTED_TOPIC_KEYWORDS = /\b(real customers?|family orders?|test orders?|not a real|haven't purchased|hasn't purchased|has not purchased|didn't actually|isn't real revenue|fake orders?|gift orders?)\b/i;

function looksLikeProtectedFact(text) {
  return PROTECTED_FACT_PATTERN.test(text.trim()) || PROTECTED_TOPIC_KEYWORDS.test(text);
}

// Generate a stable key from action text for DB storage
function actionKey(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
}

// Generate a canonical slug for a listing name
function listingSlug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

// Image-related keywords that trigger auto-memory write
const IMAGE_CONTEXT_PATTERNS = /\b(hero|listing|image|photo|mockup|canva|thumbnail|picture|swap|current|before|after)\b/i;

router.post('/ask', async (req, res) => {
  try {
    const { briefMarkdown, question, history, actions, briefId, images, mode } = req.body;
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }

    const userId = req.session.userId;
    const hasImages = Array.isArray(images) && images.length > 0;
    const askMode = mode || (briefMarkdown ? 'brief' : 'general');

    // Fetch shop settings for identity context
    const settings = await getSettings(userId);
    const shopContextLines = [];
    if (settings.shop_name) shopContextLines.push(`Shop: ${settings.shop_name}`);
    if (settings.launch_date) {
      const daysSinceLaunch = Math.floor((Date.now() - new Date(settings.launch_date).getTime()) / 86400000);
      shopContextLines.push(`Launched: ${settings.launch_date} (Day ${daysSinceLaunch})`);
    }
    if (settings.niche) shopContextLines.push(`Niche: ${settings.niche}`);
    if (settings.stage) shopContextLines.push(`Stage: ${settings.stage}`);
    if (settings.notes) shopContextLines.push(`Seller notes: ${settings.notes}`);

    // Build context based on mode
    const contextParts = [];
    if (shopContextLines.length > 0) {
      contextParts.push(`## SHOP IDENTITY\n${shopContextLines.join('\n')}`);
    }

    if (askMode === 'brief') {
      // MODE: brief — BriefChat, scoped to the current brief
      if (briefMarkdown) {
        contextParts.push(`## CURRENT BRIEF\n${briefMarkdown}`);
      }
      // Compact: last 200 chars of shop memory for context
      const shopMemory = await getShopMemory(userId);
      if (shopMemory?.content) {
        const tail = shopMemory.content.length > 200
          ? '...' + shopMemory.content.slice(-200)
          : shopMemory.content;
        contextParts.push(`## SHOP MEMORY (recent)\n${tail}`);
      }
    } else {
      // MODE: general — AskVela, full shop context
      const shopMemory = await getShopMemory(userId);
      if (shopMemory?.content) {
        contextParts.push(`## SHOP MEMORY\n${shopMemory.content}`);
      }
      const memoryContext = await buildMemoryContext(userId);
      if (memoryContext) contextParts.push(memoryContext);

      // Use brief summary if available, otherwise full markdown or latest brief
      if (briefMarkdown) {
        contextParts.push(`## CURRENT BRIEF\n${briefMarkdown}`);
      } else {
        const recentBriefs = await getBriefs(userId, { limit: 1 });
        const latest = recentBriefs[0];
        if (latest?.brief_summary) {
          contextParts.push(`## LATEST BRIEF SUMMARY\n${latest.brief_summary}`);
        } else if (latest?.markdown) {
          contextParts.push(`## LATEST BRIEF\n${latest.markdown}`);
        }
      }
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

    // Build user message — text-only or multimodal with images
    if (hasImages) {
      const resizedImages = await Promise.all(
        images.slice(0, 12).map(img => resizeBase64ForVision(img.data, img.mediaType))
      );
      const contentParts = resizedImages.map(img => ({
        type: 'image',
        source: {
          type: 'base64',
          media_type: img.mediaType,
          data: img.data,
        },
      }));
      contentParts.push({ type: 'text', text: question });
      messages.push({ role: 'user', content: contentParts });
    } else {
      messages.push({ role: 'user', content: question });
    }

    const staticAskPrompt = buildAskStaticInstructions();

    const dynamicAskContext = [
      hasImages ? 'The user has attached images. Analyze them carefully and describe what you see. If the images show hero images, listing photos, or mockups, assess the framing style (feature-forward vs outcome/emotional-led), composition, and potential improvements.' : '',
      context,
    ].filter(Boolean).join('\n\n');

    const response = await withRetry(() => ai.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 2048,
      system: [
        {
          type: 'text',
          text: staticAskPrompt,
          cache_control: { type: 'ephemeral' },
        },
        {
          type: 'text',
          text: dynamicAskContext,
        },
      ],
      messages,
    }));

    console.log('[ASK TOKEN USAGE]', {
      mode: askMode,
      input_tokens: response.usage?.input_tokens,
      output_tokens: response.usage?.output_tokens,
      cache_creation: response.usage?.cache_creation_input_tokens || 0,
      cache_read: response.usage?.cache_read_input_tokens || 0,
      had_images: hasImages,
      image_count: images?.length || 0,
    });
    trackUsage(userId, hasImages ? 'ask_with_images' : `ask_${askMode}`, 'claude-sonnet-4-6', response);

    const answer = response.content[0]?.text || 'Sorry, I could not generate a response.';

    // Post-processing runs for BOTH modes — reads are lightweight, writes are full
    let memoryUpdated = false;
    let completedActions = [];
    let completedActionKeys = [];
    const needsImageMemory = hasImages && IMAGE_CONTEXT_PATTERNS.test(question);
    const needsConfirmation = looksLikeConfirmation(question);
    const needsShopContext = !needsConfirmation && !needsImageMemory && looksLikeShopContext(question);

    if (needsImageMemory || needsConfirmation || needsShopContext) {
      try {
        const hasActions = needsConfirmation && Array.isArray(actions) && actions.length > 0 && briefId;
        const actionsList = hasActions
          ? actions.map((a, i) => `Action ${i}: ${a}`).join('\n')
          : '';

        // Build a single consolidated prompt
        const promptParts = [];
        if (needsImageMemory) {
          promptParts.push('IMAGE_SUMMARY: Summarize the image analysis into a single shop memory line (under 100 chars). Focus on: which listing, framing style, key observation.');
        }
        if (needsConfirmation && hasActions) {
          promptParts.push(`CONFIRMATION: The user confirmed completing something.
1. Extract a short factual summary (under 15 words).
2. Match to the most relevant action items by topic and intent. Be generous with matching.

ACTION ITEMS:
${actionsList}

Format:
SUMMARY: <summary>
COMPLETED: <comma-separated indices, or "none">`);
        } else if (needsConfirmation) {
          promptParts.push('CONFIRMATION: Extract the confirmed action from the user message into a short factual summary (under 15 words).');
        }
        if (needsShopContext) {
          promptParts.push(`SHOP_CONTEXT: The user shared shop-relevant information. Extract a concise dated memory note (under 100 chars) capturing the key fact. If the message is just a question with no new information, respond with SHOP_CONTEXT: none

If the user is correcting a previous assumption or providing ground-truth facts about orders, customers, or revenue (e.g. "those orders were from family", "Cindy hasn't purchased yet", or messages starting with "note:", "remember:", "actually:"), prefix your response with PROTECTED: instead of SHOP_CONTEXT:. These facts must never be lost.`);
        }

        const systemPrompt = promptParts.join('\n\n') + '\n\nRespond with labeled sections matching what was requested. No other text.';

        const extractRes = await ai.messages.create({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 250,
          system: systemPrompt,
          messages: [{ role: 'user', content: needsImageMemory ? `User question: ${question}\n\nVela's response: ${answer}` : question }],
        });
        console.log('[HAIKU TOKEN USAGE]', { call_type: 'post_processing', mode: askMode, input_tokens: extractRes.usage?.input_tokens, output_tokens: extractRes.usage?.output_tokens });
        trackUsage(userId, 'ask_post_processing', 'claude-haiku-4-5-20251001', extractRes);
        const extractText = extractRes.content[0]?.text?.trim() || '';

        const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

        // Handle image memory
        if (needsImageMemory) {
          const imgMatch = extractText.match(/IMAGE_SUMMARY:\s*(.+)/i);
          const imgSummary = imgMatch?.[1]?.trim() || (needsConfirmation ? null : extractText.split('\n')[0]?.trim());
          if (imgSummary && imgSummary.length < 300) {
            await appendShopMemory(userId, `[${today}] Hero image review: ${imgSummary}`);
            memoryUpdated = true;
          }
        }

        // Handle confirmation
        if (needsConfirmation) {
          let actionSummary;
          if (hasActions && extractText.includes('SUMMARY:')) {
            const summaryMatch = extractText.match(/SUMMARY:\s*(.+)/i);
            const completedMatch = extractText.match(/COMPLETED:\s*(.+)/i);
            actionSummary = summaryMatch?.[1]?.trim();
            if (completedMatch) {
              const raw = completedMatch[1].trim();
              if (raw.toLowerCase() !== 'none') {
                completedActions = raw.split(',')
                  .map(s => parseInt(s.trim(), 10))
                  .filter(n => !isNaN(n) && n >= 0 && n < actions.length);
              }
            }
          } else if (!needsImageMemory) {
            actionSummary = extractText;
          } else {
            const confMatch = extractText.match(/CONFIRMATION:\s*(.+)/i);
            actionSummary = confMatch?.[1]?.trim();
          }

          if (actionSummary && actionSummary.length < 200) {
            await appendShopMemory(userId, `[Confirmed ${today}] ${actionSummary}`);
            memoryUpdated = true;
            console.log(`[memory] Appended confirmation: ${actionSummary}`);
          }

          if (completedActions.length > 0 && briefId) {
            for (const idx of completedActions) {
              const text = actions[idx];
              const key = actionKey(text);
              await saveActionComplete(userId, briefId, key, text);
              completedActionKeys.push(key);
            }
            console.log(`[actions] Saved ${completedActions.length} completed action(s) to DB for brief ${briefId}`);
          }
        }

        // Handle general shop context (no confirmation, no image — just new info)
        if (needsShopContext) {
          // Check for PROTECTED facts first (Haiku-flagged or pattern-detected)
          const protectedMatch = extractText.match(/PROTECTED:\s*(.+)/i);
          const ctxMatch = extractText.match(/SHOP_CONTEXT:\s*(.+)/i);

          if (protectedMatch) {
            const fact = protectedMatch[1].trim();
            if (fact.length < 300) {
              await appendShopMemory(userId, `[${today}] ${fact}`, { protected: true });
              memoryUpdated = true;
              console.log(`[memory] Protected fact saved: ${fact}`);
            }
          } else if (looksLikeProtectedFact(question)) {
            // Fallback: user message itself looks like a correction even if Haiku didn't flag it
            const ctxNote = ctxMatch?.[1]?.trim();
            if (ctxNote && ctxNote.toLowerCase() !== 'none' && ctxNote.length < 300) {
              await appendShopMemory(userId, `[${today}] ${ctxNote}`, { protected: true });
              memoryUpdated = true;
              console.log(`[memory] Protected fact saved (pattern-detected): ${ctxNote}`);
            }
          } else {
            const ctxNote = ctxMatch?.[1]?.trim();
            if (ctxNote && ctxNote.toLowerCase() !== 'none' && ctxNote.length < 300) {
              await appendShopMemory(userId, `[${today}] ${ctxNote}`);
              memoryUpdated = true;
              console.log(`[memory] Shop context noted: ${ctxNote}`);
            }
          }
        }

        // Compress if needed (once, after all appends)
        if (memoryUpdated) {
          compressShopMemory(userId).catch(() => {});
        }
      } catch (err) {
        console.error('[memory] Post-processing error (non-fatal):', err.message);
      }
    }

    // Swap frame detection — user sharing a new hero frame/headline
    if (looksLikeSwapFrame(question)) {
      try {
        const listingMatch = question.match(LISTING_NAME_PATTERN);
        if (listingMatch) {
          const listing = listingMatch[1];
          const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          // Extract the frame text — look for quoted strings or text after frame keywords
          const frameMatch = question.match(/['"\u201c\u201d]([^'"\u201c\u201d]{5,100})['"\u201c\u201d]/);
          const frame = frameMatch?.[1] || question.replace(LISTING_NAME_PATTERN, '').replace(SWAP_FRAME_PATTERN, '').trim().slice(0, 100);
          if (frame) {
            const memoryLine = `[${today}] ${listing} hero frame: '${frame}'`;
            await appendShopMemory(userId, memoryLine);
            memoryUpdated = true;
            console.log(`[memory] Swap frame recorded: ${memoryLine}`);
            compressShopMemory(userId).catch(() => {});
          }
        }
      } catch (err) {
        console.error('[memory] Swap frame processing error (non-fatal):', err.message);
      }
    }

    // Swap read detection — user reporting CTR results for a listing
    if (looksLikeSwapRead(question)) {
      try {
        const listingMatch = question.match(LISTING_NAME_PATTERN);
        const ctrMatch = question.match(/(\d+\.?\d*)\s*%/);
        if (listingMatch && ctrMatch) {
          const listing = listingMatch[1];
          const ctr = parseFloat(ctrMatch[1]);
          const slug = listingSlug(listing);
          const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

          // Write structured swap read result to shop memory
          const signal = ctr >= 1.5 ? 'strong' : ctr >= 0.5 ? 'watch' : 'pause';
          const memoryLine = `[${today}] ${listing} swap read complete: post-swap ${ctr}% CTR [${signal}].`;
          await appendShopMemory(userId, memoryLine);
          memoryUpdated = true;
          console.log(`[memory] Swap read recorded: ${memoryLine}`);

          // Update listing pulse with new CTR
          await upsertListingPulse(userId, listing, ctr, signal);
          console.log(`[listing_pulse] Updated ${listing}: ${ctr}% CTR [${signal}]`);

          // Mark swap_read action as complete
          const swapReadKey = `swap_read_${slug}`;
          if (briefId) {
            await saveActionComplete(userId, briefId, swapReadKey, `Pull ${listing} swap read`);
            completedActionKeys.push(swapReadKey);
            console.log(`[actions] Swap read complete: ${swapReadKey}`);
          }

          compressShopMemory(userId).catch(() => {});
        }
      } catch (err) {
        console.error('[memory] Swap read processing error (non-fatal):', err.message);
      }
    }

    res.json({ answer, memoryUpdated, completedActions, completedActionKeys });
  } catch (err) {
    console.error('Brief ask error:', err);
    res.status(500).json({ error: 'Failed to get answer' });
  }
});

// Get action completion state for a brief from DB (authoritative source)
router.get('/state', async (req, res) => {
  try {
    const userId = req.session.userId;
    const { briefId } = req.query;
    if (!briefId) {
      return res.status(400).json({ error: 'briefId query param is required' });
    }
    const rows = await getActionState(userId, briefId);
    const completedActions = rows.filter(r => r.status === 'complete').map(r => r.action_key);
    res.json({ completedActions, actions: rows });
  } catch (err) {
    console.error('Action state error:', err);
    res.status(500).json({ error: 'Failed to get action state' });
  }
});

// Save action completion from manual checkbox toggle
router.post('/state', express.json(), async (req, res) => {
  try {
    const userId = req.session.userId;
    const { briefId, actionKey: key, actionText, completed } = req.body;
    if (!briefId || !key) {
      return res.status(400).json({ error: 'briefId and actionKey are required' });
    }
    if (completed === false) {
      await deleteActionComplete(userId, briefId, key);
    } else {
      await saveActionComplete(userId, briefId, key, actionText);
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Action state save error:', err);
    res.status(500).json({ error: 'Failed to save action state' });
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

// Debug endpoint — memory and token stats
router.get('/debug/memory-stats', async (req, res) => {
  try {
    const userId = req.session.userId;
    const [shopMemory, listingPulse, tokenUsage] = await Promise.all([
      getShopMemory(userId),
      getListingPulse(userId),
      getTokenUsageSummary(userId, 30),
    ]);
    const { query: dbQuery } = require('../db/postgres');
    const { rows: actionRows } = await dbQuery(
      'SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status = \'complete\') AS complete FROM action_state WHERE user_id = $1',
      [userId]
    );
    const { rows: briefRows } = await dbQuery(
      'SELECT COUNT(*) AS count FROM briefs WHERE user_id = $1',
      [userId]
    );

    const content = shopMemory?.content || '';
    const words = wordCount(content);
    const chars = content.length;
    const estimatedTokens = Math.ceil(chars / 4);

    const stats = {
      shop_memory_chars: chars,
      shop_memory_words: words,
      shop_memory_estimated_tokens: estimatedTokens,
      shop_memory_preview_last_500_chars: content.slice(-500),
      action_state_count_total: parseInt(actionRows[0]?.total || 0),
      action_state_count_complete: parseInt(actionRows[0]?.complete || 0),
      listing_pulse_entries: listingPulse.length,
      total_briefs: parseInt(briefRows[0]?.count || 0),
    };

    if (words > 800) {
      stats.warning = `shop_memory exceeds 800 word target (${words} words) — summarization recommended`;
    }

    stats.token_usage_30d = tokenUsage;
    const totalCost = tokenUsage.reduce((sum, r) => sum + parseFloat(r.total_cost || 0), 0);
    stats.total_cost_30d = totalCost.toFixed(4) + ' USD';

    res.json(stats);
  } catch (err) {
    console.error('Debug memory stats error:', err);
    res.status(500).json({ error: err.message });
  }
});

// One-time manual trigger for memory compression
router.post('/debug/compress-memory', async (req, res) => {
  try {
    const userId = req.session.userId;
    const before = await getShopMemory(userId);
    const beforeWords = wordCount(before?.content || '');

    if (beforeWords <= 900) {
      return res.json({ triggered: false, before_words: beforeWords, reason: 'Under 900 word threshold' });
    }

    await compressShopMemory(userId);

    const after = await getShopMemory(userId);
    const afterWords = wordCount(after?.content || '');
    const ratio = ((1 - afterWords / beforeWords) * 100).toFixed(1);

    res.json({
      triggered: true,
      before_words: beforeWords,
      after_words: afterWords,
      compression_ratio: `${ratio}%`,
      preview_last_200_chars: (after?.content || '').slice(-200),
    });
  } catch (err) {
    console.error('Compress memory error:', err);
    res.status(500).json({ error: err.message });
  }
});

router._testHelpers = { looksLikeProtectedFact, looksLikeShopContext, looksLikeConfirmation };
module.exports = router;
