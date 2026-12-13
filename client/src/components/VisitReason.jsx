import { useState } from 'react';
import { api } from '../api';
import Icon from './Icon';
import DictateButton from './DictateButton';
import { useToast } from './ui';
import { fmtDateTime } from '../format';
import { SPEECH_LANG, speak } from '../voice/speech';

const ASK = {
  en: 'Why have you come to the hospital today?',
  hi: 'आज आप अस्पताल क्यों आए हैं?',
  ta: 'இன்று எதற்காக மருத்துவமனைக்கு வந்தீர்கள்?',
};

/**
 * "Reason for visit" (chief complaint). The patient can answer by voice in their
 * own language; staff or the doctor can also type it. Shown to the doctor and fed
 * into the history summary.
 */
export default function VisitReason({ patient, visits = [], onSaved }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [channel, setChannel] = useState('typed');
  const [live, setLive] = useState('');
  const [busy, setBusy] = useState(false);
  const lang = patient.preferred_language || 'en';
  const today = visits.find((v) => Date.now() - Date.parse(v.created_at) < 86400000);

  const ask = async () => {
    await speak(ASK[lang] || ASK.en, { lang: SPEECH_LANG[lang] || 'en-IN', rate: 0.95 });
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.post(`/patients/${patient.id}/visits`, { reason: text.trim(), channel });
      toast('Visit reason saved');
      setText('');
      setChannel('typed');
      onSaved && onSaved();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-title"><Icon name="stethoscope" /> <h3>Reason for visit</h3></div>
      {today ? (
        <p style={{ margin: '0 0 var(--space-2)' }}>
          <b>Today:</b> {today.reason} <span className="faint text-sm">· {today.channel === 'voice' ? 'spoken' : 'typed'} · {fmtDateTime(today.created_at)}</span>
        </p>
      ) : (
        <p className="faint" style={{ margin: '0 0 var(--space-2)' }}>Not recorded today. Ask the patient and let them answer by voice.</p>
      )}
      <div className="row" style={{ marginBottom: 'var(--space-2)' }}>
        <button type="button" className="small" onClick={ask}><Icon name="volume" size={16} /> Ask the patient</button>
        <DictateButton
          lang={SPEECH_LANG[lang] || 'en-IN'}
          label="Record answer"
          onInterim={setLive}
          onText={(t) => {
            setLive('');
            setText((cur) => `${cur} ${t}`.trim());
            setChannel('voice');
          }}
        />
      </div>
      {live && <p className="faint text-sm"><Icon name="mic" size={14} /> {live}</p>}
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Fever and cough for three days" style={{ minHeight: 56 }} maxLength={500} />
      <div className="row" style={{ marginTop: 'var(--space-2)' }}>
        <button className="small primary" onClick={save} disabled={busy || text.trim().length < 3}>{today ? 'Add another reason' : 'Save reason'}</button>
      </div>
      {visits.length > (today ? 1 : 0) && (
        <details style={{ marginTop: 'var(--space-2)' }}>
          <summary className="faint text-sm">Earlier visits ({visits.length - (today ? 1 : 0)})</summary>
          <ul className="list">
            {visits.filter((v) => v !== today).map((v) => (
              <li key={v.id} style={{ padding: 'var(--space-1) 0' }}>
                <span className="faint text-sm">{fmtDateTime(v.created_at)}</span> — {v.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
