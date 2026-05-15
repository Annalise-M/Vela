const Anthropic = require('@anthropic-ai/sdk');
const { SCREENSHOT_ANALYSIS_PROMPT } = require('../prompts/screenshotAnalysis');
const { withRetry } = require('../utils/retry');

const client = new Anthropic();

// Analyze a single screenshot — used per-file with cache in brief route
async function analyzeScreenshot(imageBuffer, mimeType) {
  const base64 = imageBuffer.toString('base64');
  const mediaType = mimeType || 'image/png';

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

module.exports = { analyzeScreenshot };
