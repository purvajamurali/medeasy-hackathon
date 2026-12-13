import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { Alert } from './ui';
import { listenOnce, recognitionSupported, SPEECH_LANG, speak, stopListening, stopSpeaking } from '../voice/speech';
import { parseAge, parseGender, parseMobile, parseName, parseYesNo } from '../voice/parse';

/** What the app says, per language. */
const SAY = {
  en: {
    hello: 'Hello. I will ask a few questions to register you. Please answer after each question.',
    name: 'Please tell me your full name.',
    age: 'How old are you?',
    gender: 'Are you male, female, or other?',
    mobile: 'Please say your ten digit mobile number, one digit at a time.',
    mobileCheck: (d) => `I heard ${d}. Is that correct?`,
    address: 'Please tell me your address: street, village and district.',
    reason: 'Why have you come to the hospital today?',
    retry: 'Sorry, I did not catch that. Please say it again.',
    yes: 'Thank you. The staff will now check the details and complete your registration.',
    no: 'No problem. The staff will talk to you.',
  },
  hi: {
    hello: 'नमस्ते। आपका पंजीकरण करने के लिए मैं कुछ सवाल पूछूँगा। हर सवाल के बाद जवाब दीजिए।',
    name: 'कृपया अपना पूरा नाम बताइए।',
    age: 'आपकी उम्र कितनी है?',
    gender: 'आप पुरुष हैं, महिला हैं, या अन्य?',
    mobile: 'अपना दस अंकों का मोबाइल नंबर, एक-एक अंक करके बोलिए।',
    mobileCheck: (d) => `मैंने सुना ${d}। क्या यह सही है?`,
    address: 'अपना पता बताइए: गली, गाँव और ज़िला।',
    reason: 'आज आप अस्पताल क्यों आए हैं?',
    retry: 'माफ़ कीजिए, मैं समझ नहीं पाया। कृपया फिर से बोलिए।',
    yes: 'धन्यवाद। कर्मचारी अब जानकारी जाँचकर आपका पंजीकरण पूरा करेंगे।',
    no: 'कोई बात नहीं। कर्मचारी आपसे बात करेंगे।',
  },
  ta: {
    hello: 'வணக்கம். உங்களைப் பதிவு செய்ய சில கேள்விகள் கேட்கிறேன். ஒவ்வொரு கேள்விக்கும் பதில் சொல்லுங்கள்.',
    name: 'உங்கள் முழு பெயரைச் சொல்லுங்கள்.',
    age: 'உங்கள் வயது என்ன?',
    gender: 'நீங்கள் ஆணா, பெண்ணா, அல்லது மற்றவரா?',
    mobile: 'உங்கள் பத்து இலக்க கைபேசி எண்ணை, ஒவ்வொரு இலக்கமாகச் சொல்லுங்கள்.',
    mobileCheck: (d) => `நான் கேட்டது ${d}. இது சரியா?`,
    address: 'உங்கள் முகவரியைச் சொல்லுங்கள்: தெரு, ஊர், மாவட்டம்.',
    reason: 'இன்று எதற்காக மருத்துவமனைக்கு வந்தீர்கள்?',
    retry: 'மன்னிக்கவும், புரியவில்லை. மீண்டும் சொல்லுங்கள்.',
    yes: 'நன்றி. ஊழியர் இப்போது விவரங்களைச் சரிபார்த்து உங்கள் பதிவை முடிப்பார்.',
    no: 'பரவாயில்லை. ஊழியர் உங்களிடம் பேசுவார்.',
  },
};

// timeoutMs: give up if nothing is said. silenceMs: stop this long after the speaker pauses.
// complete: stop the moment the answer is usable (no waiting for the timeout).
const STEPS = [
  { key: 'name', label: 'Name', parse: parseName, timeoutMs: 9000, silenceMs: 1500 },
  // No early stop for age: "sixty…" would cut off "…eight". The short pause ends it instead.
  { key: 'age', label: 'Age', parse: parseAge, timeoutMs: 7000, silenceMs: 1200 },
  { key: 'gender', label: 'Gender', parse: parseGender, timeoutMs: 7000, silenceMs: 1200, complete: (t) => parseGender(t) !== null },
  // People pause between digit groups, so allow longer gaps — but stop as soon as 10 valid digits are heard.
  { key: 'mobile', label: 'Mobile', parse: parseMobile, timeoutMs: 15000, silenceMs: 3000, continuous: true, complete: (t) => parseMobile(t) !== null },
  { key: 'address', label: 'Address', parse: (t) => (t && t.trim().length >= 5 ? t.trim().slice(0, 300) : null), timeoutMs: 15000, silenceMs: 2200, continuous: true },
  { key: 'visitReason', label: 'Reason for visit', parse: (t) => (t && t.trim().length >= 3 ? t.trim().slice(0, 500) : null), timeoutMs: 12000, silenceMs: 2200, continuous: true, optional: true },
  { key: 'consent', label: 'Consent', parse: parseYesNo, timeoutMs: 8000, silenceMs: 1200, complete: (t) => parseYesNo(t) !== null },
];
const LANG_BUTTONS = [['ta', 'தமிழ்'], ['hi', 'हिन्दी'], ['en', 'English']];

/**
 * Guided spoken registration. The app asks each question aloud in the patient's
 * language, listens, and fills the form. Nothing is saved until the staff member
 * checks the form and presses Register.
 */
export default function VoiceRegistration({ language, onLanguage, onField, onConsent, consentText, enabledLangs, onDone }) {
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(null);
  const [live, setLive] = useState('');
  const [log, setLog] = useState({}); // key -> { heard, ok }
  const cancelled = useRef(false);

  useEffect(() => () => {
    cancelled.current = true;
    stopListening();
    stopSpeaking();
  }, []);

  if (!recognitionSupported) {
    return <Alert kind="info">Voice registration needs Chrome or Edge with a microphone. Type the details below.</Alert>;
  }

  const stop = () => {
    cancelled.current = true;
    stopListening();
    stopSpeaking();
    setRunning(false);
    setStep(null);
    setLive('');
  };

  const run = async (lang) => {
    onLanguage(lang);
    cancelled.current = false;
    setRunning(true);
    setLog({});
    const t = SAY[lang];
    const tag = SPEECH_LANG[lang];
    const say = (text) => (cancelled.current ? Promise.resolve() : speak(text, { lang: tag, rate: 0.92 }));
    const hear = async (s) => {
      setLive('');
      const r = await listenOnce({ lang: tag, timeoutMs: s.timeoutMs || 8000, silenceMs: s.silenceMs, isComplete: s.complete, continuous: !!s.continuous, onInterim: setLive });
      setLive('');
      return r.text;
    };

    await say(t.hello);
    for (const s of STEPS) {
      if (cancelled.current) return;
      setStep(s.key);
      let value = null;
      let heard = '';
      for (let attempt = 0; attempt < 2 && value === null && !cancelled.current; attempt++) {
        await say(attempt === 0 ? (s.key === 'consent' ? consentText(lang) : t[s.key]) : t.retry);
        heard = await hear(s);
        value = s.parse(heard);
        if (s.key === 'mobile' && value) {
          await say(t.mobileCheck(value.split('').join(' ')));
          const ok = parseYesNo(await hear({ timeoutMs: 6000, silenceMs: 1200, complete: (x) => parseYesNo(x) !== null }));
          if (ok === 'no') value = null;
        }
      }
      if (cancelled.current) return;
      setLog((l) => ({ ...l, [s.key]: { heard, ok: value !== null } }));
      if (value === null) continue; // staff fills it in
      if (s.key === 'consent') {
        onConsent(value === 'yes');
        await say(value === 'yes' ? t.yes : t.no);
      } else onField(s.key, s.key === 'age' ? String(value) : value);
    }
    setStep(null);
    setRunning(false);
    if (onDone) onDone();
  };

  return (
    <div className="card flat" style={{ marginBottom: 'var(--space-3)' }}>
      <div className="row between">
        <b><Icon name="mic" size={18} /> Register by voice</b>
        {running && <button type="button" className="small danger" onClick={stop}><Icon name="stop" size={14} /> Stop</button>}
      </div>
      {!running && (
        <>
          <p className="faint text-sm" style={{ margin: 'var(--space-1) 0 var(--space-2)' }}>
            The app asks each question aloud in the patient's language and fills the form from their answers. Check every field before registering.
          </p>
          <div className="row">
            {LANG_BUTTONS.filter(([c]) => !enabledLangs || enabledLangs.includes(c)).map(([c, l]) => (
              <button type="button" key={c} className={language === c ? 'primary' : ''} onClick={() => run(c)}>
                <Icon name="mic" size={16} /> Start in <span lang={c}>{l}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {(running || Object.keys(log).length > 0) && (
        <ol className="steps" style={{ marginTop: 'var(--space-2)' }}>
          {STEPS.map((s) => {
            const r = log[s.key];
            return (
              <li key={s.key} className={r ? 'done' : step === s.key ? 'now' : ''} title={r && r.heard ? `Heard: ${r.heard}` : undefined}>
                <span>{r ? <Icon name={r.ok ? 'check' : 'x'} size={14} stroke={3} /> : step === s.key ? <Icon name="mic" size={14} /> : '·'}</span>
                {s.label}
              </li>
            );
          })}
        </ol>
      )}
      {running && live && <p className="faint text-sm"><Icon name="waveform" size={14} /> {live}</p>}
      {!running && Object.values(log).some((r) => !r.ok) && (
        <Alert kind="warn">Some answers were not understood ({STEPS.filter((s) => log[s.key] && !log[s.key].ok).map((s) => s.label).join(', ')}). Fill those fields by hand.</Alert>
      )}
    </div>
  );
}
