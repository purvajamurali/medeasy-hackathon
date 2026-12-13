/**
 * Browser voice layer: Web Speech API for recognition (doctor dictation,
 * patient replies) and speech synthesis (read-back, reminder calls).
 *
 * Works best in Chrome / Edge (desktop + Android). Everything has a non-voice
 * fallback (typing, keypad) so the workflow never depends on voice alone.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const recognitionSupported = !!SR;
export const synthesisSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

export const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };

let voicesCache = [];
function loadVoices() {
  if (!synthesisSupported) return [];
  voicesCache = window.speechSynthesis.getVoices();
  return voicesCache;
}
if (synthesisSupported) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

/** Is there an installed voice for this language? (Tamil voices are missing on some desktops.) */
export function hasVoiceFor(langTag) {
  const v = voicesCache.length ? voicesCache : loadVoices();
  const base = langTag.split('-')[0];
  return v.some((x) => x.lang && (x.lang === langTag || x.lang.startsWith(`${base}-`) || x.lang === base));
}

function pickVoice(langTag) {
  const v = voicesCache.length ? voicesCache : loadVoices();
  const base = langTag.split('-')[0];
  return v.find((x) => x.lang === langTag) || v.find((x) => x.lang && x.lang.startsWith(`${base}-`)) || null;
}

/** Speak text; resolves when finished (or immediately if TTS is unavailable). */
function speakOne(text, { lang, rate }) {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = rate;
    const voice = pickVoice(lang);
    if (voice) u.voice = voice;
    let done = false;
    const finish = (ok) => {
      if (!done) {
        done = true;
        resolve(ok);
      }
    };
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    // Safety net: some browsers never fire onend. Sentences are short, so this stays short too.
    setTimeout(() => finish(true), Math.max(2500, (text.length * 110) / rate));
    window.speechSynthesis.speak(u);
  });
}

/** Split into sentences (English, Hindi danda, Tamil), merging very short pieces. */
export function sentences(text) {
  const parts = String(text || '').match(/[^.!?।\n]+[.!?।]*/g) || [];
  const out = [];
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
    if (out.length && out[out.length - 1].length < 25) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out;
}

let speakGeneration = 0;
/**
 * Speak text, one sentence at a time. Chrome silently cuts off a single
 * utterance after ~15 s and then never reports that it ended, so long text
 * (like the consent) must be split. Resolves when everything has been said
 * or stopSpeaking() was called.
 */
export async function speak(text, { lang = 'en-IN', rate = 1 } = {}) {
  if (!synthesisSupported || !text) return false;
  const gen = speakGeneration; // only stopSpeaking() interrupts; other calls queue as before
  let ok = true;
  for (const part of sentences(text)) {
    if (gen !== speakGeneration) return false;
    ok = (await speakOne(part, { lang, rate })) && ok;
  }
  return gen === speakGeneration && ok;
}

export function stopSpeaking() {
  speakGeneration++;
  if (synthesisSupported) window.speechSynthesis.cancel();
}

/**
 * Ask for the microphone with noise suppression / echo cancellation so the
 * OS/browser audio pipeline cleans the signal before recognition.
 * Returns a MediaStream (used for the level meter) or null.
 */
export async function openMicrophone() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
  } catch {
    return null;
  }
}

/** Live input level 0..1 for a mic stream (shows doctors when the room is too noisy). */
export function useMicLevel(stream) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!stream) return undefined;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return undefined;
    const ctx = new Ctx();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    let raf;
    const loop = () => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const b of buf) sum += ((b - 128) / 128) ** 2;
      setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      ctx.close();
    };
  }, [stream]);
  return level;
}

/**
 * Speech recognition hook.
 * continuous=true for dictation; false for short replies.
 */
export function useSpeechRecognition({ lang = 'en-IN', continuous = true } = {}) {
  const recRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [finalText, setFinalText] = useState('');
  const [confidence, setConfidence] = useState(null);
  const [error, setError] = useState(null);
  const confs = useRef([]);
  const resolver = useRef(null);

  const stop = useCallback(() => {
    if (recRef.current) recRef.current.stop();
  }, []);

  const start = useCallback(
    (opts = {}) =>
      new Promise((resolve) => {
        if (!SR) {
          setError('not-supported');
          return resolve({ text: '', confidence: null });
        }
        const rec = new SR();
        rec.lang = opts.lang || lang;
        rec.continuous = opts.continuous ?? continuous;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        let text = opts.keep ? finalText : '';
        confs.current = [];
        setError(null);
        setInterim('');
        if (!opts.keep) setFinalText('');
        rec.onresult = (e) => {
          let live = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) {
              text = `${text} ${r[0].transcript}`.trim();
              if (typeof r[0].confidence === 'number' && r[0].confidence > 0) confs.current.push(r[0].confidence);
              setFinalText(text);
            } else live += r[0].transcript;
          }
          setInterim(live);
        };
        rec.onerror = (e) => setError(e.error);
        rec.onend = () => {
          setListening(false);
          setInterim('');
          const c = confs.current.length ? confs.current.reduce((a, b) => a + b, 0) / confs.current.length : null;
          setConfidence(c);
          resolve({ text, confidence: c });
          if (resolver.current) resolver.current = null;
        };
        recRef.current = rec;
        resolver.current = resolve;
        try {
          rec.start();
          setListening(true);
          if (opts.timeoutMs) setTimeout(() => rec.stop(), opts.timeoutMs);
        } catch (err) {
          setError(String(err.message || err));
          resolve({ text: '', confidence: null });
        }
      }),
    [lang, continuous, finalText],
  );

  useEffect(() => () => recRef.current && recRef.current.abort(), []);

  return { supported: !!SR, listening, interim, finalText, setFinalText, confidence, error, start, stop };
}

/** Simple ring tone using WebAudio (no audio files needed). */
export function ringTone() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return () => {};
  let ctx;
  try {
    ctx = new Ctx();
  } catch {
    return () => {};
  }
  let stopped = false;
  const beep = () => {
    if (stopped) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.06;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.35);
    setTimeout(beep, 1400);
  };
  beep();
  return () => {
    stopped = true;
    ctx.close();
  };
}

/**
 * Listen once for a short answer (no React state). Resolves with
 * { text, confidence, error } as soon as one of these happens:
 *  - isComplete(text) says the answer is complete (e.g. 10 mobile digits heard),
 *  - the speaker has been silent for silenceMs after starting to talk,
 *  - timeoutMs passes (also covers "nobody said anything").
 * Used by guided voice flows (registration, visit reason).
 * Also returns `alternatives`: the recogniser's other guesses for the whole
 * answer (best first), so a parser can try each one.
 */
let activeOnce = null;
export function listenOnce({ lang = 'en-IN', timeoutMs = 8000, continuous = false, onInterim, isComplete, silenceMs = 1800 } = {}) {
  return new Promise((resolve) => {
    if (!SR) return resolve({ text: '', alternatives: [], confidence: null, error: 'not-supported' });
    if (activeOnce) activeOnce.abort();
    const rec = new SR();
    rec.lang = lang;
    rec.continuous = continuous;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    let text = '';
    const finals = []; // per final result: its alternative transcripts
    let heard = ''; // final + interim: what we have so far, even if the engine hasn't finalised it
    let conf = null;
    let error = null;
    let silence = null;
    rec.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          finals.push(Array.from({ length: r.length }, (_, j) => r[j].transcript));
          text = `${text} ${r[0].transcript}`.trim();
          if (typeof r[0].confidence === 'number' && r[0].confidence > 0) conf = r[0].confidence;
        } else live += r[0].transcript;
      }
      heard = `${text} ${live}`.trim();
      if (onInterim) onInterim(heard);
      if (isComplete && isComplete(heard)) {
        rec.stop();
        return;
      }
      clearTimeout(silence);
      silence = setTimeout(() => rec.stop(), silenceMs);
    };
    rec.onerror = (e) => {
      error = e.error;
    };
    const timer = setTimeout(() => rec.stop(), timeoutMs);
    rec.onend = () => {
      clearTimeout(timer);
      clearTimeout(silence);
      if (activeOnce === rec) activeOnce = null;
      // Stopping early can drop the last interim words: keep the longer of the two.
      const out = heard.length > text.length ? heard : text;
      // Whole-answer alternatives: swap in the j-th guess for each part.
      const alternatives = [out.trim()];
      const maxAlt = Math.max(0, ...finals.map((f) => f.length));
      for (let j = 1; j < maxAlt; j++) {
        const alt = finals.map((f) => f[j] ?? f[0]).join(' ').trim();
        if (alt && !alternatives.includes(alt)) alternatives.push(alt);
      }
      resolve({ text: out.trim(), alternatives, confidence: conf, error });
    };
    activeOnce = rec;
    try {
      rec.start();
    } catch (err) {
      clearTimeout(timer);
      resolve({ text: '', alternatives: [], confidence: null, error: String(err.message || err) });
    }
  });
}

export function stopListening() {
  if (activeOnce) activeOnce.stop();
}
