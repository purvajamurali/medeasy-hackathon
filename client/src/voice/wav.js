/**
 * Audio conversion for the Wispr Flow Voice API, which takes a 16 kHz, mono,
 * 16-bit PCM WAV. The browser records in its own format (WebM/Opus in Chrome,
 * MP4/AAC in Safari); we decode it, resample to 16 kHz mono and wrap it in a WAV.
 */
export const WISPR_SAMPLE_RATE = 16000;

/** Float samples (-1..1, mono) -> WAV bytes (PCM 16-bit little-endian). */
export function encodeWav(samples, sampleRate = WISPR_SAMPLE_RATE) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const ascii = (offset, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0, o = 44; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/** Decode a recorded clip and resample it to 16 kHz mono. */
export async function decodeToMono16k(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * WISPR_SAMPLE_RATE));
    const offline = new OfflineCtx(1, frames, WISPR_SAMPLE_RATE); // 1 channel: stereo input is down-mixed
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    ctx.close().catch(() => {});
  }
}

/** Recorded clip -> WAV Blob ready for /api/voice/transcribe. */
export async function toWisprWav(blob) {
  const samples = await decodeToMono16k(blob);
  return new Blob([encodeWav(samples)], { type: 'audio/wav' });
}
