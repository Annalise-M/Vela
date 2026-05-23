const Anthropic = require('@anthropic-ai/sdk');
const sharp = require('sharp');
const { SCREENSHOT_ANALYSIS_PROMPT } = require('../prompts/screenshotAnalysis');
const { withRetry } = require('../utils/retry');

const client = new Anthropic();

// Max dimension for vision input — keeps tokens reasonable without losing readability
const MAX_DIMENSION = 1568;

async function resizeForVision(imageBuffer) {
  const metadata = await sharp(imageBuffer).metadata();
  const { width, height } = metadata;
  if (width <= MAX_DIMENSION && height <= MAX_DIMENSION) {
    return imageBuffer;
  }
  const resized = await sharp(imageBuffer)
    .resize(MAX_DIMENSION, MAX_DIMENSION, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  console.log(`[vision] Resized ${width}x${height} → ${Math.min(width, MAX_DIMENSION)}x${Math.round(height * (MAX_DIMENSION / Math.max(width, height)))} (${(imageBuffer.length / 1024).toFixed(0)}KB → ${(resized.length / 1024).toFixed(0)}KB)`);
  return resized;
}

// Analyze a single screenshot — used per-file with cache in brief route
async function analyzeScreenshot(imageBuffer, mimeType) {
  const resizedBuffer = await resizeForVision(imageBuffer);
  const base64 = resizedBuffer.toString('base64');
  // If we resized to JPEG, update the media type
  const mediaType = resizedBuffer !== imageBuffer ? 'image/jpeg' : (mimeType || 'image/png');

  const response = await withRetry(() => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'base64', media_type: mediaType, data: base64 },
          },
          {
            type: 'text',
            text: SCREENSHOT_ANALYSIS_PROMPT,
          },
        ],
      },
    ],
  }));

  const text = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('Claude did not return valid JSON');
  }

  return JSON.parse(jsonMatch[0]);
}

// Resize a base64 image for vision (used by Ask Vela)
async function resizeBase64ForVision(base64Data, mediaType) {
  const buffer = Buffer.from(base64Data, 'base64');
  const resized = await resizeForVision(buffer);
  if (resized === buffer) {
    return { data: base64Data, mediaType };
  }
  return { data: resized.toString('base64'), mediaType: 'image/jpeg' };
}

module.exports = { analyzeScreenshot, resizeBase64ForVision };
