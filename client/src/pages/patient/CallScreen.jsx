/**
 * Simulated automated voice reminder call (IVR):
 * greeting -> medicine instructions -> "Have you taken your medicine?"
 * Patient answers by voice or keypad (1 taken, 2 later, 3 help, 9 repeat).
 * Repeated recognition failure -> keypad-only mode with language selection.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { hasVoiceFor, recognitionSupported, ringTone, SPEECH_LANG, speak, stopSpeaking, useSpeechRecognition } from '../../voice/speech';
import { patientStrings } from '../../i18n/patient';
import Icon from '../../components/Icon';
import { Logo } from '../../components/Layout';

const LANG_BTN = [['ta', 'தமிழ்'], ['hi', 'हिन्दी'], ['en', 'English']];

export default function CallScreen({ call: initial, onDone }) {
  const [call, setCall] = useState(initial);
  const lang = call.script.lang;
  const t = patientStrings(lang);
  const tag = SPEECH_LANG[lang] || 'en-IN';
  const [phase, setPhase] = useState('ringing'); // ringing | playing | asking | listening | closing
  const [segment, setSegment] = useState(-1);
  const [slow, setSlow] = useState(false);
  const slowRef = useRef(false);
  slowRef.current = slow;
  const [keypadOnly, setKeypadOnly] = useState(!recognitionSupported);
  const [failures, setFailures] = useState(0);
  const [caption, setCaption] = useState(null);
  const sr = useSpeechRecognition({ lang: tag, continuous: false });
  const token = useRef(0);
  const finished = useRef(false);
  const noVoice = !hasVoiceFor(tag);
  const id = call.reminder.id;

  const segments = [call.script.greeting, call.script.intro, ...call.script.medicines, call.script.caution, call.script.question];
  const en = call.script.english ? [call.script.english.greeting, call.script.english.intro, ...call.script.english.medicines, call.script.english.caution, call.script.english.question] : null;

  // ring tone while ringing
  useEffect(() => {
    if (phase !== 'ringing') return undefined;
    const stop = ringTone();
    return stop;
  }, [phase]);
  useEffect(() => () => { token.current++; stopSpeaking(); sr.stop(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (text, my) => (my === token.current ? speak(text, { lang: tag, rate: slowRef.current ? 0.72 : 0.95 }) : Promise.resolve());
  const logEvent = (event, detail) => api.post(`/me/call/${id}/event`, { event, detail }).catch(() => {});

  const finish = useCallback(
    async (response, text) => {
      finished.current = true;
      const my = ++token.current;
      stopSpeaking();
      sr.stop();
      setPhase('closing');
      setCaption(text);
      await speak(text, { lang: tag, rate: slowRef.current ? 0.72 : 0.95 });
      if (my !== token.current) return;
      setCaption(call.script.goodbye);
      await speak(call.script.goodbye, { lang: tag });
      onDone(response);
    },
    [call, tag, onDone, sr],
  );

  const respond = async (response, channel) => {
    if (finished.current) return;
    try {
      await api.post(`/me/call/${id}/respond`, { response, channel });
      finish(response, call.script.responses[response]);
    } catch (e) {
      setCaption(e.message);
      setTimeout(() => onDone(null), 2500);
    }
  };

  const listen = async (my, fails) => {
    if (my !== token.current || finished.current) return;
    setPhase('listening');
    const r = await sr.start({ lang: tag, continuous: false, timeoutMs: 7000 });
    if (my !== token.current || finished.current) return;
    if (r.text) {
      const res = await api.post(`/me/call/${id}/voice`, { transcript: r.text, confidence: r.confidence ?? undefined });
      if (res.understood) return finish(res.response, call.script.responses[res.response]);
    }
    const n = fails + 1;
    setFailures(n);
    if (n >= 2) {
      setKeypadOnly(true);
      logEvent('keypad_fallback');
      setPhase('asking');
      setCaption(call.script.keypadOnly);
      await say(call.script.keypadOnly, my);
      return;
    }
    setPhase('asking');
    setCaption(call.script.unclear);
    await say(call.script.unclear, my);
    listen(my, n);
  };

  const play = async (from = 0) => {
    const my = ++token.current;
    stopSpeaking();
    sr.stop();
    setCaption(null);
    setPhase('playing');
    for (let i = from; i < segments.length; i++) {
      if (my !== token.current) return;
      setSegment(i);
      await say(segments[i], my);
      if (noVoice) await new Promise((r) => setTimeout(r, 1800));
    }
    if (my !== token.current) return;
    setPhase('asking');
    if (keypadOnly) {
      setCaption(call.script.keypadOnly);
      await say(call.script.keypadOnly, my);
    } else listen(my, failures);
  };

  const answer = () => {
    logEvent('answered');
    play(0);
  };
  const decline = async () => {
    finished.current = true;
    token.current++;
    await api.post(`/me/call/${id}/decline`).catch(() => {});
    onDone('declined');
  };
  const key = (k) => {
    if (phase === 'ringing' || phase === 'closing') return;
    if (k === '1') respond('taken', 'keypad');
    else if (k === '2') respond('later', 'keypad');
    else if (k === '3') respond('help', 'keypad');
    else if (k === '9') {
      logEvent('repeat');
      play(0);
    }
  };
  const switchLang = async (l) => {
    const r = await api.get(`/me/call?lang=${l}`);
    if (r.call) {
      logEvent('language_selected', l);
      token.current++;
      stopSpeaking();
      setCall(r.call);
    }
  };
  // replay after language switch
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    play(0);
  }, [call]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (['1', '2', '3', '9'].includes(e.key)) key(e.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="call-overlay" role="dialog" aria-label={t.incoming}>
      <div className="phone">
        <div className={`caller ${phase === 'ringing' ? 'ringing' : ''}`}>
          <div className="avatar"><Logo size={46} /></div>
          <h2 style={{ margin: 0 }}>MedEasy</h2>
          <div style={{ color: '#a9c6bd' }}>{phase === 'ringing' ? t.incoming : phase === 'closing' ? '…' : '00:' + String(Math.max(0, segment + 1) * 7).padStart(2, '0')}</div>
        </div>

        {phase === 'ringing' ? (
          <div className="row" style={{ justifyContent: 'space-around', marginTop: '2rem' }}>
            <div className="call-act">
              <button className="round hang" onClick={decline} aria-label={t.decline}><Icon name="phoneOff" size={30} /></button>
              <span>{t.decline}</span>
            </div>
            <div className="call-act">
              <button className="round answer wiggle" onClick={answer} aria-label={t.answer}><Icon name="phone" size={30} /></button>
              <span>{t.answer}</span>
            </div>
          </div>
        ) : (
          <>
            {noVoice && <div className="caption" style={{ minHeight: 0, fontSize: '0.85rem', marginBottom: '0.5rem', color: '#ffd38a' }}>{t.noCaptionsVoice}</div>}
            <div className="caption" aria-live="polite">
              {caption ? (
                <span className="now">{caption}</span>
              ) : (
                segments.map((s, i) => (
                  <div key={i} style={{ marginBottom: '0.35rem', opacity: i === segment ? 1 : i < segment ? 0.55 : 0.3 }}>
                    <span className={i === segment ? 'now' : ''}>{s}</span>
                    {en && i === segment && <span className="en">{en[i]}</span>}
                  </div>
                ))
              )}
            </div>
            {phase === 'listening' && <div className="listening"><Icon name="mic" size={16} /> {t.speakNow} {sr.interim}</div>}
            {keypadOnly && <div className="listening"><Icon name="keyboard" size={16} /> {t.keypadOnly}</div>}

            <div className="keypad">
              {[['1', t.taken], ['2', t.later], ['3', t.needHelp], ['4'], ['5'], ['6'], ['7'], ['8'], ['9', t.repeat]].map(([k, label]) => (
                <button key={k} className={label ? 'hot' : ''} onClick={() => key(k)} disabled={!label || phase === 'closing'} aria-label={label ? `${k} ${label}` : k}>
                  {k}
                  {label && <small>{label}</small>}
                </button>
              ))}
            </div>
            <div className="row" style={{ justifyContent: 'center', marginTop: '0.8rem' }}>
              <button className={`small ${slow ? 'on' : ''}`} onClick={() => { setSlow((s) => !s); logEvent('slow_playback'); }}><Icon name="slow" size={16} /> {t.slow}</button>
              <button className="small" onClick={() => key('9')}><Icon name="repeat" size={16} /> {t.repeat}</button>
              <button className="small hang" onClick={() => { token.current++; stopSpeaking(); sr.stop(); onDone(null); }}><Icon name="phoneOff" size={16} /> {t.hangUp}</button>
            </div>
            {(keypadOnly || failures > 0) && (
              <div className="langs">
                <span style={{ fontSize: '0.8rem', color: '#a9c6bd', alignSelf: 'center' }}><Icon name="globe" size={14} /> {t.chooseLanguage}:</span>
                {LANG_BTN.map(([l, label]) => (
                  <button key={l} className={`small ${l === lang ? 'on' : ''}`} onClick={() => switchLang(l)}>{label}</button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
