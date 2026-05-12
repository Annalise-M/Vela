const Anthropic = require('@anthropic-ai/sdk');
const { SCREENSHOT_ANALYSIS_PROMPT } = require('../prompts/screenshotAnalysis');

const client = new Anthropic();

async function analyzeScreenshot(imageBuffer, mimeType) {
  const base64 = imageBuffer.toString('base64');
  const mediaType = mimeType || 'image/png';

  const response = await client.messages.create({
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
  });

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

async function analyzeMultipleScreenshots(files, labels) {
  const content = [];

  for (const file of files) {
    content.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: file.mimetype || 'image/png',
        data: file.buffer.toString('base64'),
      },
    });
  }

  const labelList = labels.length
    ? `Labels for each image in order: [${labels.join(', ')}].`
    : `${files.length} screenshots uploaded without labels.`;

  content.push({
    type: 'text',
    text: `You are receiving ${files.length} Etsy dashboard screenshots. ${labelList}

Extract ALL available data from each screenshot and merge into ONE unified JSON object. If the same metric appears in multiple screenshots, use the most specific or most recent value.

${SCREENSHOT_ANALYSIS_PROMPT}`,
  });

  const response = await client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages: [{ role: 'user', content }],
  });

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

module.exports = { analyzeScreenshot, analyzeMultipleScreenshots };
