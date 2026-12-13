import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Alert, Field } from '../../components/ui';
import Icon from '../../components/Icon';
import { speak, stopSpeaking } from '../../voice/speech';
import VoiceRegistration from '../../components/VoiceRegistration';
import DictateButton from '../../components/DictateButton';

export const EMPTY_FORM = { name: '', age: '', gender: '', mobile: '', address: '', preferred_language: '' };

/** Plain-language consent the desk can read aloud to patients who cannot read. */
export const CONSENT = {
  en: { tag: 'en-IN', label: 'English', text: 'Your name, phone number and prescriptions will be stored securely by the hospital. MedEasy will call your mobile at medicine times with automatic reminders. Only authorised hospital staff can see your record. Do you agree?' },
  hi: { tag: 'hi-IN', label: 'हिन्दी', text: 'आपका नाम, फ़ोन नंबर और दवा की पर्ची अस्पताल में सुरक्षित रखी जाएगी। दवा के समय आपके मोबाइल पर अपने-आप याद दिलाने वाली कॉल आएँगी। केवल अधिकृत अस्पताल कर्मचारी ही आपका रिकॉर्ड देख सकते हैं। क्या आप सहमत हैं?' },
  ta: { tag: 'ta-IN', label: 'தமிழ்', text: 'உங்கள் பெயர், தொலைபேசி எண் மற்றும் மருந்துச்சீட்டு விவரங்கள் மருத்துவமனையில் பாதுகாப்பாக சேமிக்கப்படும். மருந்து நேரத்தில் உங்கள் கைபேசிக்கு தானியங்கி நினைவூட்டல் அழைப்புகள் வரும். அனுமதி பெற்ற மருத்துவமனை ஊழியர்கள் மட்டுமே உங்கள் பதிவைப் பார்க்க முடியும். நீங்கள் சம்மதிக்கிறீர்களா?' },
};

export function DemographicFields({ form, set, languages }) {
  return (
    <>
      <div className="form-grid">
        <Field label="Full name *">
          <input value={form.name} onChange={(e) => set('name', e.target.value)} required maxLength={100} autoComplete="off" />
        </Field>
        <Field label="Age *">
          <input type="number" min="0" max="130" value={form.age} onChange={(e) => set('age', e.target.value)} required />
        </Field>
        <Field label="Gender *">
          <div className="seg">
            {[['female', 'Female'], ['male', 'Male'], ['other', 'Other']].map(([v, l]) => (
              <button type="button" key={v} className={form.gender === v ? 'on' : ''} onClick={() => set('gender', v)} aria-pressed={form.gender === v}>
                {l}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Mobile number *" hint="Reminder calls go to this number">
          <div className="prefix-input">
            <span>+91</span>
            <input inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={form.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, ''))} required aria-label="Mobile number" />
          </div>
        </Field>
      </div>
      <Field label="Address *">
        <textarea value={form.address} onChange={(e) => set('address', e.target.value)} required style={{ minHeight: 64 }} placeholder="House / street, village, district, state, PIN" />
      </Field>
      <Field label="Preferred language for voice calls *">
        <div className="lang-pick">
          {languages.map((l) => (
            <button
              type="button"
              key={l.code}
              disabled={!l.enabled}
              className={form.preferred_language === l.code ? 'on' : ''}
              onClick={() => set('preferred_language', l.code)}
              aria-pressed={form.preferred_language === l.code}
            >
              <b lang={l.code}>{l.native}</b>
              <small>{l.enabled ? l.name : 'coming soon'}</small>
            </button>
          ))}
        </div>
      </Field>
    </>
  );
}

/** Registration form with live duplicate check and spoken consent. */
export function RegistrationForm({ initial, onCreated, onCancel }) {
  const { meta } = useAuth();
  const [form, setForm] = useState({ ...EMPTY_FORM, ...initial });
  const [consent, setConsent] = useState(false);
  const [matches, setMatches] = useState([]);
  const [override, setOverride] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(null);
  const [visitReason, setVisitReason] = useState('');
  const submitRef = useRef(null);
  const [channel, setChannel] = useState('typed');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setFromVoice = (k, v) => {
    setChannel('voice');
    if (k === 'visitReason') setVisitReason(v);
    else set(k, v);
  };

  useEffect(() => {
    if (form.name.trim().length < 3 && form.mobile.length < 10) {
      setMatches([]);
      return undefined;
    }
    const t = setTimeout(() => {
      api.post('/patients/check-duplicates', { name: form.name, mobile: form.mobile }).then((r) => {
        setMatches(r.matches);
        setOverride(false);
      });
    }, 350);
    return () => clearTimeout(t);
  }, [form.name, form.mobile]);
  useEffect(() => () => stopSpeaking(), []);
  // Clear the "before registering" message once everything it listed is fixed.
  useEffect(() => {
    if (!problems.length && error && error.startsWith('Before registering')) setError(null);
  });

  const readConsent = async (code) => {
    stopSpeaking();
    if (reading === code) return setReading(null);
    setReading(code);
    await speak(CONSENT[code].text, { lang: CONSENT[code].tag, rate: 0.9 });
    setReading((r) => (r === code ? null : r));
  };

  const submit = async (e) => {
    e.preventDefault();
    // Never fail silently: say exactly what is still needed.
    if (problems.length) {
      setError(`Before registering: ${problems.join('; ')}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.post('/patients', { ...form, age: Number(form.age), consent, confirmNotDuplicate: override, channel, visitReason: visitReason.trim() || undefined });
      onCreated(r);
    } catch (err) {
      if (err.status === 409) setMatches(err.body.matches || []);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const missing = [
    !form.name.trim() && 'full name',
    form.age === '' && 'age',
    !form.gender && 'gender',
    form.mobile.length !== 10 && 'a 10-digit mobile number',
    form.address.trim().length < 5 && 'address',
    !form.preferred_language && 'preferred language',
  ].filter(Boolean);
  const filled = missing.length === 0;
  const problems = [
    missing.length && `fill in ${missing.join(', ')}`,
    !consent && 'tick patient consent',
    matches.length > 0 && !override && 'review the possible existing record and tick "this is a different person"',
  ].filter(Boolean);
  const consentLangs = form.preferred_language && CONSENT[form.preferred_language] ? [form.preferred_language, ...Object.keys(CONSENT).filter((c) => c !== form.preferred_language)] : Object.keys(CONSENT);

  return (
    <div className="grid side">
      <form className="card" onSubmit={submit}>
        <div className="card-title"><Icon name="userPlus" /> <h2>New registration</h2></div>
        {error && <Alert kind="error">{error}</Alert>}
        <VoiceRegistration
          language={form.preferred_language}
          onLanguage={(l) => set('preferred_language', l)}
          onField={setFromVoice}
          enabledLangs={(meta.languages || []).filter((l) => l.enabled).map((l) => l.code)}
          onDone={() => submitRef.current && submitRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })}
        />
        <DemographicFields form={form} set={set} languages={meta.languages || []} />
        <Field label="Reason for visit today" hint="Optional — goes to the doctor">
          <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <textarea value={visitReason} onChange={(e) => setVisitReason(e.target.value)} maxLength={500} style={{ minHeight: 48, flex: 1 }} placeholder="e.g. Fever and cough for three days" />
            <DictateButton lang={{ hi: 'hi-IN', ta: 'ta-IN' }[form.preferred_language] || 'en-IN'} label="Speak" onText={(t) => setFromVoice('visitReason', `${visitReason} ${t}`.trim())} />
          </div>
        </Field>
        <div className={`consent ${consent ? 'given' : ''}`}>
          <div className="row between">
            <b><Icon name="shield" size={18} /> Patient consent</b>
            <div className="row">
              {consentLangs.map((c) => (
                <button type="button" key={c} className={`small ${reading === c ? 'on toggle' : ''}`} onClick={() => readConsent(c)} title="Read consent aloud">
                  <Icon name={reading === c ? 'stop' : 'volume'} size={16} /> <span lang={c}>{CONSENT[c].label}</span>
                </button>
              ))}
            </div>
          </div>
          <p lang={form.preferred_language || 'en'} style={{ margin: '0.5rem 0' }}>{(CONSENT[form.preferred_language] || CONSENT.en).text}</p>
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>The patient (or caregiver) understood and <b>agreed</b>.</span>
          </label>
          <p className="faint text-sm" style={{ margin: '0.3rem 0 0' }}>Consent is always taken by staff: read it aloud with the buttons above, then tick the box yourself.</p>
        </div>
        <div className="row" style={{ marginTop: '1rem' }}>
          <button ref={submitRef} className="primary big" disabled={busy} aria-disabled={problems.length > 0}>
            <Icon name="check" /> {busy ? 'Registering…' : 'Register & generate ID'}
          </button>
          {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
          {problems.length > 0 && <span className="faint">Still needed: {problems.join('; ')}.</span>}
        </div>
        {matches.length > 0 && (
          <div className="alert warn" style={{ marginTop: 'var(--space-3)', marginBottom: 0 }}>
            <Icon name="alert" size={18} className="alert-icon" />
            <div>
              <b>Possible existing record:</b> {matches.map((m) => `${m.name} (${m.id}, ${m.reason.toLowerCase()})`).join('; ')}.
              <label className="check" style={{ marginTop: '0.4rem' }}>
                <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                I have checked — this is a different person.
              </label>
            </div>
          </div>
        )}
      </form>

      <aside className="stack">
        <div className={`card ${matches.length ? 'warn-card' : ''}`}>
          <div className="card-title"><Icon name="search" /> <h3>Existing records check</h3></div>
          {matches.length === 0 ? (
            <p className="faint">{form.name || form.mobile ? 'No similar patients found.' : 'Checks automatically as you type the name and mobile number.'}</p>
          ) : (
            <>
              <Alert kind="warn">Possible existing record{matches.length > 1 ? 's' : ''}. Confirm this is a new patient.</Alert>
              <ul className="list">
                {matches.map((m) => (
                  <li key={m.id} className="row between">
                    <div>
                      <b>{m.name}</b> <span className="faint">{m.age}{m.gender[0].toUpperCase()}</span>
                      <div className="faint mono text-sm">{m.id} · {m.mobile}</div>
                      <span className="badge amber">{m.reason}</span>
                    </div>
                    <Link className="btn small" to={`/staff/patients/${m.id}`} aria-label={`Open ${m.name}`}>Open</Link>
                  </li>
                ))}
              </ul>
              <label className="check" style={{ marginTop: '0.5rem' }}>
                <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                I have checked — this is a different person.
              </label>
            </>
          )}
        </div>
        <div className="card tip-card">
          <div className="card-title"><Icon name="sparkles" /> <h3>Desk tips</h3></div>
          <ul className="tips">
            <li>Search first — most patients have visited before.</li>
            <li>A USB barcode scanner works in the search box (scan the QR on the patient card).</li>
            <li>Read the consent aloud in the patient's language before ticking it.</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}

export default function RegisterPatient() {
  return null;
}
