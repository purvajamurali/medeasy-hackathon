/**
 * Browser voice layer.
 *
 * Speech-to-text: Wispr Flow. The mic is recorded in the browser, converted to a
 * 16 kHz mono WAV and sent to our server (/api/voice/transcribe), which calls the
 * Wispr Flow Voice API with the server-side key. Used for doctor dictation, the
 * read-back "Confirm / Edit" answer, saying a patient's name, and patient replies
 * on reminder calls.
 *
 * Text-to-speech (read-back, reminder calls) uses the browser's speech synthesis.
 * Everything has a non-voice fallback (typing, keypad) so the workflow never
 * depends on voice alone.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { toWisprWav } from './wav';

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const canRecord =
  typeof window !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && typeof window.MediaRecorder !== 'undefined';

// Set from /api/meta when the app loads (see auth.jsx).
const voice = { engine: 'wispr', key: 'unknown' };
export function configureVoice(meta) {
  if (meta && meta.speechEngine) {
    voice.engine = meta.speechEngine;
    voice.key = meta.speechKey;
  }
}
/** Can this browser take voice input right now? */
export function voiceReady() {
  return voice.engine === 'browser' ? !!SR : canRecord && voice.key === 'set';
}
/** Why voice input is unavailable (null when it is available). */
export function voiceUnavailableReason() {
  if (voice.engine === 'browser') return SR ? null : 'Voice input needs Chrome or Edge.';
  if (!canRecord) return 'This browser cannot record audio.';
  if (voice.key === 'not_set') return 'Wispr Flow is not configured on the server (WISPR_API_KEY is missing).';
  if (voice.key !== 'set') return 'Voice input is loading…';
  return null;
}
export const speechEngineName = () => (voice.engine === 'wispr' ? 'Wispr Flow' : 'Browser speech (dev)');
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
export function speak(text, { lang = 'en-IN', rate = 1 } = {}) {
  return new Promise((resolve) => {
    if (!synthesisSupported || !text) return resolve(false);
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
    // Safety net: some browsers never fire onend.
    setTimeout(() => finish(true), Math.max(4000, text.length * 120 / rate));
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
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
 * Record one utterance until the speaker goes quiet, `stop()` is called, or the time cap.
 * Resolves with the recorded clip.
 */
function recordClip(stream, { continuous, timeoutMs, register, onStarted }) {
  return new Promise((resolve) => {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    const mime = window.MediaRecorder.isTypeSupported ? types.find((t) => window.MediaRecorder.isTypeSupported(t)) : undefined;
    let rec;
    try {
      rec = new window.MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    } catch (e) {
      resolve({ reason: 'error', error: e.message });
      return;
    }
    const chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };

    // Simple voice-activity detection: adaptive noise floor, stop after a pause.
    let ctx = null;
    let an = null;
    let buf = null;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      ctx = new Ctx();
      an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      buf = new Float32Array(an.fftSize);
    } catch {
      an = null;
    }
    const t0 = performance.now();
    const silenceMs = continuous ? 4000 : 1300; // dictation allows thinking pauses
    const noSpeechMs = continuous ? 15000 : timeoutMs || 8000;
    const maxMs = continuous ? 5 * 60 * 1000 : timeoutMs || 8000; // Wispr limit is 6 minutes
    let floor = null;
    let voiced = 0;
    let heard = false;
    let lastVoice = t0;
    let done = false;

    const finish = (reason) => {
      if (done) return;
      done = true;
      clearInterval(poll);
      const settle = () => {
        if (ctx) ctx.close().catch(() => {});
        const blob = chunks.length ? new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }) : null;
        resolve({ reason, heard, blob, durationMs: performance.now() - t0 });
      };
      if (rec.state === 'inactive') settle();
      else {
        rec.onstop = settle;
        rec.stop();
      }
    };
    const poll = setInterval(() => {
      const now = performance.now();
      if (an) {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        floor = floor === null ? rms : Math.min(rms, floor * 1.005 + 0.00002);
        if (rms > Math.max(0.012, floor * 3)) {
          voiced += 1;
          if (voiced >= 2) {
            heard = true;
            lastVoice = now;
          }
        } else voiced = 0;
        if (heard && now - lastVoice > silenceMs) return finish('silence');
      }
      if (!heard && now - t0 > noSpeechMs) return finish('no-speech');
      if (now - t0 > maxMs) return finish('max');
    }, 100);

    register({ stop: finish });
    rec.start(500);
    onStarted();
  });
}

/**
 * Speech recognition hook (Wispr Flow).
 * continuous=true for dictation (stops after a 4 s pause or when stop() is called);
 * false for short replies (stops after a 1.3 s pause or timeoutMs).
 * start() resolves { text, confidence, error? }. stop() ends recording and transcribes;
 * cancel() ends it without transcribing.
 */
export function useSpeechRecognition({ lang = 'en-IN', continuous = true, purpose = 'dictation' } = {}) {
  const recRef = useRef(null); // browser engine
  const session = useRef(null); // wispr engine
  const mounted = useRef(true);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [interim, setInterim] = useState('');
  const [finalText, setFinalText] = useState('');
  const [confidence, setConfidence] = useState(null);
  const [error, setError] = useState(null);
  const finalRef = useRef('');
  finalRef.current = finalText;
  const confs = useRef([]);

  const stop = useCallback(() => {
    if (session.current) session.current.stop('stop');
    if (recRef.current) recRef.current.stop();
  }, []);
  const cancel = useCallback(() => {
    if (session.current) session.current.stop('abort');
    if (recRef.current) recRef.current.abort();
  }, []);

  const startWispr = useCallback(
    async (opts = {}) => {
      if (session.current) session.current.stop('abort');
      const sLang = opts.lang || lang;
      const sPurpose = opts.purpose || purpose;
      const before = opts.keep ? finalRef.current : '';
      setError(null);
      setInterim('');
      setConfidence(null);
      if (!opts.keep) setFinalText('');
      const fail = (msg) => {
        if (mounted.current) setError(msg);
        return { text: '', confidence: null, error: msg };
      };
      if (!voiceReady()) return fail(voiceUnavailableReason());

      const own = !opts.stream;
      const stream = opts.stream || (await openMicrophone());
      if (!stream) return fail('Microphone permission was denied, or no microphone was found.');
      api.get('/voice/warmup').catch(() => {});

      const clip = await recordClip(stream, {
        continuous: opts.continuous ?? continuous,
        timeoutMs: opts.timeoutMs,
        register: (s) => (session.current = s),
        onStarted: () => mounted.current && setListening(true),
      });
      session.current = null;
      if (own) stream.getTracks().forEach((t) => t.stop());
      if (mounted.current) setListening(false);
      if (clip.reason === 'error') return fail(`Could not record audio (${clip.error}).`);
      if (clip.reason === 'abort' || !mounted.current || !clip.blob || clip.durationMs < 400) return { text: '', confidence: null };

      setTranscribing(true);
      try {
        const wav = await toWisprWav(clip.blob);
        const r = await api.postAudio(`/voice/transcribe?lang=${encodeURIComponent(sLang)}&purpose=${sPurpose}`, wav);
        const text = `${before} ${r.text || ''}`.trim();
        if (mounted.current) setFinalText(text);
        return { text, confidence: null, engine: 'wispr' };
      } catch (e) {
        return fail(e.message || 'Transcription failed.');
      } finally {
        if (mounted.current) setTranscribing(false);
      }
    },
    [lang, continuous, purpose],
  );

  // Developer fallback (SPEECH_ENGINE=browser): Chrome / Edge Web Speech API.
  const startBrowser = useCallback(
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
        let text = opts.keep ? finalRef.current : '';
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
          recRef.current = null;
          const c = confs.current.length ? confs.current.reduce((a, b) => a + b, 0) / confs.current.length : null;
          setConfidence(c);
          resolve({ text, confidence: c });
        };
        recRef.current = rec;
        try {
          rec.start();
          setListening(true);
          if (opts.timeoutMs) setTimeout(() => rec.stop(), opts.timeoutMs);
        } catch (err) {
          setError(String(err.message || err));
          resolve({ text: '', confidence: null });
        }
      }),
    [lang, continuous],
  );

  const start = useCallback((opts) => (voice.engine === 'browser' ? startBrowser(opts) : startWispr(opts)), [startBrowser, startWispr]);

  useEffect(() => {
    mounted.current = true; // (re)mounted — React StrictMode runs effects twice in development
    return () => {
      mounted.current = false;
      if (session.current) session.current.stop('abort');
      if (recRef.current) recRef.current.abort();
    };
  }, []);

  return { supported: voiceReady(), listening, transcribing, interim, finalText, setFinalText, confidence, error, start, stop, cancel };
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
