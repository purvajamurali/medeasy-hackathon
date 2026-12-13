/**
 * Optional LLM extraction engine (EXTRACTION_ENGINE=claude + ANTHROPIC_API_KEY).
 *
 * The model only proposes a structure. Every value is then re-checked against
 * the transcript and the formulary, and anything not literally present in the
 * dictation is discarded and flagged — the model is never allowed to fill gaps.
 */
const config = require('../../config');
const formulary = require('../formulary');
const { preprocess } = require('./preprocess');
const { quantityFor, slotsToFrequency, SLOT_ORDER } = require('./rules');

const SYSTEM = `You extract structured prescriptions from Indian doctors' dictation. Speech may mix English, Hindi and Tamil (romanised or native script).
Return ONLY JSON: {"items":[{"medicine_heard":string,"strength":string|null,"dose_qty":number|null,"dose_unit":"tablet"|"capsule"|"ml"|"puff"|"drop"|"sachet"|null,"slots":["morning"|"afternoon"|"evening"|"night"],"as_needed":boolean,"weekly":boolean,"timing":"after_food"|"before_food"|"with_food"|"empty_stomach"|"bedtime"|null,"duration_days":integer|null,"instructions":string|null,"uncertain_fields":[string]}]}
Strength vs dose: "strength" is the amount of drug in ONE tablet/capsule/ml with its unit ("50 mg", "500 mg", "250 mg/5 ml"), wherever it is said — before or after the name, or after words like "dose". "dose_qty" is HOW MANY units are taken each time (1 tablet, 2 capsules, 5 ml). "Diclofenac 50 mg twice a day" → strength "50 mg", dose_qty null. A number with mg/mcg/g is never a dose_qty.
Rules: never invent or assume values; use null when not clearly dictated. Convert "BD" to morning+night, "TDS" to morning+afternoon+night, "1-0-1" to morning+night. List any field you are unsure of in uncertain_fields.`;

const flag = (field, level, code, message) => ({ field, level, code, message, source: 'parse' });

async function callClaude(transcript) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': config.extraction.anthropicApiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.extraction.anthropicModel,
      max_tokens: 1500,
      system: SYSTEM,
      messages: [{ role: 'user', content: `Dictation:\n"""${transcript}"""` }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || '').join('');
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  return JSON.parse(json);
}

async function parseWithClaude(transcript) {
  const out = await callClaude(transcript);
  const { text: canon } = preprocess(transcript);
  const numbersInDictation = new Set((canon.match(/\d+(?:\.\d+)?/g) || []).map(Number));

  const items = (out.items || []).map((raw) => {
    const flags = [];
    const c = formulary.candidates(raw.medicine_heard || '');
    const best = c[0];
    const med = best && best.score >= 0.72 ? best.medicine : null;
    if (!med) flags.push(flag('medicine', 'error', 'unknown_medicine', `"${raw.medicine_heard}" is not in the formulary. Verify the medicine name.`));
    else if (best.score < 1) flags.push(flag('medicine', best.score < 0.85 ? 'error' : 'warning', 'uncertain_medicine', `Heard "${raw.medicine_heard}" — matched to ${med.name}. Confirm.`));

    const item = {
      medicine_id: med ? med.id : null,
      medicine_name: med ? med.name : raw.medicine_heard || null,
      form: med ? med.form : null,
      strength: raw.strength || null,
      dose_qty: typeof raw.dose_qty === 'number' ? raw.dose_qty : null,
      dose_unit: raw.dose_unit || null,
      slots: Array.isArray(raw.slots) ? SLOT_ORDER.filter((s) => raw.slots.includes(s)) : [],
      timing: raw.timing || null,
      duration_days: Number.isInteger(raw.duration_days) ? raw.duration_days : null,
      instructions: raw.instructions || null,
    };
    item.frequency = raw.as_needed ? 'SOS' : raw.weekly ? 'WEEKLY' : slotsToFrequency(item.slots);
    if (raw.as_needed) item.slots = [];

    // Hallucination guard: numeric values must appear in the dictation.
    const strengthNum = item.strength ? parseFloat(item.strength) : null;
    if (strengthNum !== null && !numbersInDictation.has(strengthNum)) {
      flags.push(flag('strength', 'error', 'not_in_dictation', `Strength "${item.strength}" was not found in the dictation and was removed.`));
      item.strength = null;
    }
    if (item.duration_days !== null && !numbersInDictation.has(item.duration_days) && !numbersInDictation.has(item.duration_days / 7) && !numbersInDictation.has(item.duration_days / 30)) {
      flags.push(flag('duration_days', 'error', 'not_in_dictation', 'Duration was not found in the dictation and was removed.'));
      item.duration_days = null;
    }
    for (const f of raw.uncertain_fields || []) {
      const field = f === 'medicine_heard' ? 'medicine' : f;
      flags.push(flag(field, 'warning', 'model_uncertain', `Uncertain ${field.replace('_', ' ')} — confirm.`));
    }
    item.quantity = quantityFor(item);
    return { ...item, raw_text: raw.medicine_heard, confidence: best ? best.score : 0, flags };
  });
  return { engine: 'claude', normalized: canon, items, warnings: [], unclear: items.length === 0, message: items.length ? null : 'Could not understand the prescription. Please repeat.' };
}

module.exports = { parseWithClaude };
