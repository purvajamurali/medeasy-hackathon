const config = require('../../config');
const rules = require('./rules');
const { parseWithClaude } = require('./claude');
const { validateItem, mergeFlags } = require('./validate');

/**
 * Convert a dictated transcript into structured prescription items.
 * Always returns items with flags (parse + validation) — never throws on bad speech.
 */
async function extractPrescription(transcript, { patient, speechConfidence, engine } = {}) {
  let result;
  const useClaude = engine ? engine === 'claude' && !!config.extraction.anthropicApiKey : config.extraction.useClaude;
  if (useClaude) {
    try {
      result = await parseWithClaude(transcript);
    } catch (err) {
      result = rules.parse(transcript, { speechConfidence });
      result.warnings.push({ level: 'info', code: 'engine_fallback', message: `AI engine unavailable (${err.message}); used offline rules.` });
    }
  } else {
    result = rules.parse(transcript, { speechConfidence });
  }
  for (const item of result.items) {
    item.confirmed = [];
    item.flags = mergeFlags(item.flags, validateItem(item, patient));
  }
  return result;
}

module.exports = { extractPrescription };
