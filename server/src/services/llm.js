/**
 * Minimal Anthropic Messages API client shared by the AI features.
 * Returns parsed JSON from the model, or throws. Callers must validate the
 * result: model output is treated as untrusted input.
 */
const config = require('../config');

class LlmUnavailable extends Error {}

function available() {
  return !!config.ai.available;
}

/** Pull the first top-level JSON object out of the model's text. */
function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model did not return JSON');
  return JSON.parse(text.slice(start, end + 1));
}

async function completeJson({ system, user, maxTokens = 1200, timeoutMs }) {
  if (!available()) throw new LlmUnavailable('AI assist is not configured (set ANTHROPIC_API_KEY).');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || config.ai.timeoutMs);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.extraction.anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.extraction.anthropicModel,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
    const data = await res.json();
    return extractJson((data.content || []).map((c) => c.text || '').join(''));
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('AI request timed out');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Strip control characters and cap length of a model-produced string. */
function cleanText(s, max = 300) {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

module.exports = { available, completeJson, cleanText, extractJson, LlmUnavailable };
