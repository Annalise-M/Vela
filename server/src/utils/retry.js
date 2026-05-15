// Retry with exponential backoff for transient Anthropic API errors
async function withRetry(fn, maxRetries = 5) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const status = err?.status || err?.statusCode;
      const errorType = err?.type || err?.error?.type;
      const isRetryable =
        errorType === 'overloaded_error' ||
        status === 429 ||
        status === 529 ||
        status === 503;

      if (!isRetryable || attempt === maxRetries) throw err;

      // Start at 3s, double each time: 3s, 6s, 12s, 24s, 48s
      const delay = Math.min(3000 * Math.pow(2, attempt), 60000);
      console.log(`API error (${errorType || status}), retrying in ${delay / 1000}s (attempt ${attempt + 1}/${maxRetries})...`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
}

module.exports = { withRetry };
