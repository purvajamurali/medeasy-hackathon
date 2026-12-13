import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import Icon from './Icon';
import { Alert } from './ui';
import { listenOnce, recognitionSupported, SPEECH_LANG, speak, stopListening, stopSpeaking } from '../voice/speech';
import { parseAge, parseGender, parseLanguage, parseMobile, parseName, parseYesNo } from '../voice/parse';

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
    language: 'Which language do you want for reminder calls and medicine instructions: Tamil, Hindi or English?',
    languageOk: { ta: 'Tamil, thank you.', hi: 'Hindi, thank you.', en: 'English, thank you.' },
    reason: 'Why have you come to the hospital today?',
    retry: 'Sorry, I did not catch that. Please say it again.',
    done: 'Thank you. The staff will now read the consent to you, check the details and complete your registration.',
  },
  hi: {
    hello: 'नमस्ते। आपका पंजीकरण करने के लिए मैं कुछ सवाल पूछूँगा। हर सवाल के बाद जवाब दीजिए।',
    name: 'कृपया अपना पूरा नाम बताइए।',
    age: 'आपकी उम्र कितनी है?',
    gender: 'आप पुरुष हैं, महिला हैं, या अन्य?',
    mobile: 'अपना दस अंकों का मोबाइल नंबर, एक-एक अंक करके बोलिए।',
    mobileCheck: (d) => `मैंने सुना ${d}। क्या यह सही है?`,
    address: 'अपना पता बताइए: गली, गाँव और ज़िला।',
    language: 'दवा की याद दिलाने वाली कॉल और निर्देश किस भाषा में चाहिए: तमिल, हिंदी या अंग्रेज़ी?',
    languageOk: { ta: 'तमिल, धन्यवाद।', hi: 'हिंदी, धन्यवाद।', en: 'अंग्रेज़ी, धन्यवाद।' },
    reason: 'आज आप अस्पताल क्यों आए हैं?',
    retry: 'माफ़ कीजिए, मैं समझ नहीं पाया। कृपया फिर से बोलिए।',
    done: 'धन्यवाद। कर्मचारी अब आपको सहमति पढ़कर सुनाएँगे, जानकारी जाँचेंगे और पंजीकरण पूरा करेंगे।',
  },
  ta: {
    hello: 'வணக்கம். உங்களைப் பதிவு செய்ய சில கேள்விகள் கேட்கிறேன். ஒவ்வொரு கேள்விக்கும் பதில் சொல்லுங்கள்.',
    name: 'உங்கள் முழு பெயரைச் சொல்லுங்கள்.',
    age: 'உங்கள் வயது என்ன?',
    gender: 'நீங்கள் ஆணா, பெண்ணா, அல்லது மற்றவரா?',
    mobile: 'உங்கள் பத்து இலக்க கைபேசி எண்ணை, ஒவ்வொரு இலக்கமாகச் சொல்லுங்கள்.',
    mobileCheck: (d) => `நான் கேட்டது ${d}. இது சரியா?`,
    address: 'உங்கள் முகவரியைச் சொல்லுங்கள்: தெரு, ஊர், மாவட்டம்.',
    language: 'மருந்து நினைவூட்டல் அழைப்புகளும் வழிமுறைகளும் எந்த மொழியில் வேண்டும்: தமிழ், இந்தி அல்லது ஆங்கிலம்?',
    languageOk: { ta: 'தமிழ், நன்றி.', hi: 'இந்தி, நன்றி.', en: 'ஆங்கிலம், நன்றி.' },
    reason: 'இன்று எதற்காக மருத்துவமனைக்கு வந்தீர்கள்?',
    retry: 'மன்னிக்கவும், புரியவில்லை. மீண்டும் சொல்லுங்கள்.',
    done: 'நன்றி. ஊழியர் இப்போது சம்மதப் படிவத்தை உங்களுக்குப் படித்துக் காட்டி, விவரங்களைச் சரிபார்த்து பதிவை முடிப்பார்.',
  },
};

// timeoutMs: give up if nothing is said. silenceMs: stop this long after the speaker pauses.
// complete: stop the moment the answer is usable (no waiting for the timeout).
const STEPS = [
  { key: 'name', label: 'Name', parse: parseName, timeoutMs: 9000, silenceMs: 1500 },
  // No early stop for age: "sixty…" would cut off "…eight". The short pause ends it instead.
  { key: 'age', label: 'Age', parse: parseAge, ai: 'age', timeoutMs: 7000, silenceMs: 1200 },
  { key: 'gender', label: 'Gender', parse: parseGender, ai: 'gender', timeoutMs: 7000, silenceMs: 1200, complete: (t) => parseGender(t) !== null },
  // People pause between digit groups, so allow longer gaps — but stop as soon as 10 valid digits are heard.
  { key: 'mobile', label: 'Mobile', parse: parseMobile, ai: 'mobile', timeoutMs: 15000, silenceMs: 3000, continuous: true, complete: (t) => parseMobile(t) !== null },
  { key: 'address', label: 'Address', parse: (t) => (t && t.trim().length >= 5 ? t.trim().slice(0, 300) : null), timeoutMs: 15000, silenceMs: 2200, continuous: true },
  { key: 'language', label: 'Language', parse: parseLanguage, ai: 'language', timeoutMs: 8000, silenceMs: 1200, complete: (t) => parseLanguage(t) !== null },
  { key: 'visitReason', label: 'Reason for visit', parse: (t) => (t && t.trim().length >= 3 ? t.trim().slice(0, 500) : null), timeoutMs: 12000, silenceMs: 2200, continuous: true, optional: true },
];
const LANG_BUTTONS = [['ta', 'தமிழ்'], ['hi', 'हिन्दी'], ['en', 'English']];

/**
 * Guided spoken registration. The app asks each question aloud in the patient's
 * language, listens, and fills the form. Nothing is saved until the staff member
 * checks the form and presses Register.
 */
export default function VoiceRegistration({ language, onLanguage, onField, enabledLangs, onDone }) {
  const { meta } = useAuth();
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
    // Questions start in the language chosen on the button; after the patient names
    // their preferred language, the rest (reason for visit) switches to it.
    let cur = lang;
    let t = SAY[cur];
    let tag = SPEECH_LANG[cur];
    const say = (text) => (cancelled.current ? Promise.resolve() : speak(text, { lang: tag, rate: 0.92 }));
    const hear = async (s) => {
      setLive('');
      const r = await listenOnce({ lang: tag, timeoutMs: s.timeoutMs || 8000, silenceMs: s.silenceMs, isComplete: s.complete, continuous: !!s.continuous, onInterim: setLive });
      setLive('');
      return r.alternatives && r.alternatives.length ? r.alternatives : [r.text].filter(Boolean);
    };
    // Rules first, on every guess the recogniser made; then the AI (if on), which must
    // ground its answer in the words heard (server-side check).
    const understand = async (s, guesses) => {
      for (const g of guesses) {
        const v = s.parse(g);
        if (v !== null && v !== undefined) return { value: v, source: 'rules' };
      }
      if (!s.ai || !meta.aiAssist || !guesses.length || cancelled.current) return { value: null };
      setLive('Understanding…');
      try {
        const r = await api.post('/voice/interpret', { field: s.ai, heard: guesses, lang: cur });
        return { value: r.value ?? null, source: 'ai' };
      } catch {
        return { value: null };
      } finally {
        setLive('');
      }
    };

    await say(t.hello);
    for (const s of STEPS) {
      if (cancelled.current) return;
      setStep(s.key);
      let value = null;
      let heard = '';
      let source = null;
      for (let attempt = 0; attempt < 2 && value === null && !cancelled.current; attempt++) {
        await say(attempt === 0 ? t[s.key] : t.retry);
        const guesses = await hear(s);
        heard = guesses[0] || '';
        ({ value, source } = await understand(s, guesses));
        if (s.key === 'mobile' && value) {
          await say(t.mobileCheck(value.split('').join(' ')));
          const answers = await hear({ timeoutMs: 6000, silenceMs: 1200, complete: (x) => parseYesNo(x) !== null });
          const ok = answers.map(parseYesNo).find((x) => x) || null;
          if (ok === 'no') value = null;
        }
      }
      if (cancelled.current) return;
      setLog((l) => ({ ...l, [s.key]: { heard, ok: value !== null, ai: source === 'ai' && value !== null } }));
      if (value === null) continue; // staff fills it in
      if (s.key === 'language') {
        if (enabledLangs && !enabledLangs.includes(value)) continue;
        onLanguage(value);
        cur = value;
        t = SAY[cur];
        tag = SPEECH_LANG[cur];
        await say(t.languageOk[cur]);
      } else onField(s.key, s.key === 'age' ? String(value) : value);
    }
    // Consent is never taken by voice: staff read it out and tick it by hand.
    if (!cancelled.current) await say(t.done);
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
                {r && r.ai && <span className="badge grey" title="Understood with AI help" style={{ marginLeft: 4 }}>AI</span>}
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
