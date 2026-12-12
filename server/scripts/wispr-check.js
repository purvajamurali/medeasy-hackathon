#!/usr/bin/env node
/**
 * Check the Wispr Flow connection before a demo.
 *
 *   npm run wispr:check                     -> key + endpoint check (sends 1 s of silence)
 *   npm run wispr:check -- dictation.wav    -> transcribes your recording and parses it
 *
 * The WAV must be 16 kHz, mono, 16-bit. Convert any recording with:
 *   ffmpeg -i input.m4a -ar 16000 -ac 1 -c:a pcm_s16le dictation.wav
 */
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '..', '..', '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);
process.env.DB_PATH = ':memory:';

const config = require('../src/config');
const db = require('../src/db');
const { seedFormulary } = require('../src/db/seed');
const wispr = require('../src/services/speech/wispr');
const { parse } = require('../src/services/parser/rules');

function silence(seconds = 1) {
  const frames = 16000 * seconds;
  const buf = Buffer.alloc(44 + frames * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + frames * 2, 4);
  buf.write('WAVEfmt ', 8, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(frames * 2, 40);
  return buf;
}

async function main() {
  console.log(`Wispr Flow API: ${config.speech.wisprApiUrl}`);
  if (!config.speech.wisprApiKey) {
    console.error('✗ WISPR_API_KEY is not set. Add it to .env (or export it) and run again.');
    process.exit(1);
  }
  console.log(`  key: ${config.speech.wisprApiKey.slice(0, 5)}…`);

  db.open(':memory:');
  seedFormulary(db.getDb());

  console.log(`  warm-up: ${(await wispr.warmup()) ? 'ok' : 'no response (not fatal)'}`);

  const file = process.argv[2];
  const audio = file ? fs.readFileSync(file) : silence();
  const problem = wispr.checkWav(audio);
  if (problem) {
    console.error(`✗ ${problem}\n  Convert it with: ffmpeg -i "${file}" -ar 16000 -ac 1 -c:a pcm_s16le out.wav`);
    process.exit(1);
  }
  const lang = process.env.LANG_HINT || 'en-IN';
  const out = await wispr.transcribe(audio, { lang, purpose: 'dictation' });
  console.log(`✓ Wispr Flow accepted the request (${out.roundTripMs} ms round trip${out.wisprMs != null ? `, ${out.wisprMs} ms processing` : ''}).`);
  console.log(`  detected language: ${out.detectedLanguage || '—'}`);
  console.log(`  transcript: ${out.text ? `"${out.text}"` : '(empty — expected for silence)'}`);
  if (out.text) {
    const r = parse(out.text);
    for (const it of r.items) {
      console.log(`  → ${it.medicine_name || '?'} ${it.strength || ''} | ${it.dose_qty ?? '?'} ${it.dose_unit || ''} | ${it.frequency || '?'} | ${it.timing || '-'} | ${it.duration_days ?? '?'} days`);
    }
    if (!r.items.length) console.log('  → no prescription items recognised');
  }
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
