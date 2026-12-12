/**
 * Doctor home — one voice-first screen.
 * Say the patient's name → pick the match → dictate the prescription.
 * Work that needs the doctor (pending approvals, pharmacy queries) sits below.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import Icon from '../../components/Icon';
import MicButton from '../../components/MicButton';
import { Empty, Loading, StatusBadge, useLoad } from '../../components/ui';
import { fmtDateTime } from '../../format';
import { openMicrophone, speak, speechEngineName, stopSpeaking, useMicLevel, useSpeechRecognition, voiceReady, voiceUnavailableReason } from '../../voice/speech';

const LANG = { en: 'English', hi: 'हिन्दी', ta: 'தமிழ்' };
const FILLER = /\b(patient|open|find|search|show|select|prescribe|for|the|please|mr|mrs|ms|shri|smt|thiru|thirumathi|ji|amma|madam|sir)\b/gi;
const initials = (n) => n.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

async function searchPatients(text) {
  const q = text.replace(FILLER, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return { q, rows: [] };
  let rows = (await api.get(`/patients?q=${encodeURIComponent(q)}`)).patients;
  if (!rows.length) {
    // Spoken full names rarely match exactly — fall back to each word (longest first).
    const words = q.split(' ').filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
    const seen = new Map();
    for (const w of words) {
      for (const p of (await api.get(`/patients?q=${encodeURIComponent(w)}`)).patients) seen.set(p.id, p);
    }
    rows = [...seen.values()];
  }
  return { q, rows };
}

export default function DoctorHome() {
  const { user } = useAuth();
  const nav = useNavigate();
  const sr = useSpeechRecognition({ lang: 'en-IN', continuous: false, purpose: 'patient_name' }); // Wispr Flow
  const [stream, setStream] = useState(null);
  const level = useMicLevel(stream);
  const [query, setQuery] = useState('');
  const [heard, setHeard] = useState('');
  const [rows, setRows] = useState(null);
  const [countdown, setCountdown] = useState(null);
  const [note, setNote] = useState(null);
  const queue = useLoad(() => api.get('/prescriptions/queue'), []);
  const timer = useRef(null);

  useEffect(() => () => { clearInterval(timer.current); stopSpeaking(); }, []);

  // Typed search (debounced)
  useEffect(() => {
    if (heard) return undefined;
    const t = setTimeout(() => {
      if (!query.trim()) return setRows(null);
      searchPatients(query).then((r) => setRows(r.rows));
    }, 250);
    return () => clearTimeout(t);
  }, [query, heard]);

  const go = (p) => {
    clearInterval(timer.current);
    setCountdown(null);
    nav(`/doctor/prescribe/${p.id}?start=1`);
  };
  const cancelCountdown = () => {
    clearInterval(timer.current);
    setCountdown(null);
  };

  const listen = async () => {
    cancelCountdown();
    setNote(null);
    setHeard('');
    const s = await openMicrophone();
    setStream(s);
    const r = await sr.start({ lang: 'en-IN', continuous: false, timeoutMs: 8000, stream: s, purpose: 'patient_name' });
    if (s) s.getTracks().forEach((t) => t.stop());
    setStream(null);
    const text = r.text.trim().replace(/[.!?।]+$/, '');
    if (!text && r.error) {
      setNote(`${r.error} Type the name instead.`);
      return;
    }
    if (!text) {
      setNote('I did not catch a name. Tap the microphone and say the patient’s name, or type it.');
      return;
    }
    setHeard(text);
    setQuery(text);
    const { rows: found } = await searchPatients(text);
    setRows(found);
    if (found.length === 1) {
      const p = found[0];
      speak(`${p.name}. Starting the prescription.`);
      let n = 3;
      setCountdown({ patient: p, n });
      timer.current = setInterval(() => {
        n -= 1;
        if (n <= 0) go(p);
        else setCountdown({ patient: p, n });
      }, 1000);
    } else if (found.length === 0) {
      setNote(`No registered patient matches “${text}”. Patients must be registered at the front desk first.`);
      speak('No registered patient found.');
    } else {
      speak(`${found.length} patients found. Please choose one.`);
    }
  };

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = user.fullName.replace(/^Dr\.?\s*/, '').split(' ')[0];

  return (
    <>
      <section className="doc-hero">
        <div className="doc-hero-text">
          <div className="eyebrow">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1>{greet}, Dr. {name}</h1>
          <p>Say the patient’s name, then dictate the prescription — in English, Hindi, Tamil or a mix.</p>
        </div>
        <div className="doc-voice">
          <MicButton listening={sr.listening} level={level} onStart={listen} onStop={sr.stop} disabled={!voiceReady() || sr.transcribing} label={sr.transcribing ? `Transcribing with ${speechEngineName()}…` : 'Say patient name'} />
          <div className="doc-type">
            <Icon name="search" size={18} />
            <input
              value={query}
              onChange={(e) => { setHeard(''); setQuery(e.target.value); cancelCountdown(); }}
              placeholder="…or type a name, mobile or patient ID"
              aria-label="Find patient"
            />
          </div>
          {sr.listening && <div className="heard live">“{sr.interim || '…'}”</div>}
          {!sr.listening && heard && <div className="heard">Heard: “{heard}”</div>}
          {sr.transcribing && <div className="heard live">Transcribing with {speechEngineName()}…</div>}
          {!voiceReady() && <div className="heard">{voiceUnavailableReason()} Type the name instead.</div>}
        </div>
      </section>

      {countdown && (
        <div className="countdown card">
          <span className="avatar">{initials(countdown.patient.name)}</span>
          <div style={{ flex: 1 }}>
            <b>{countdown.patient.name}</b> · {countdown.patient.age}y · <span className="mono">{countdown.patient.id}</span>
            <div className="faint">Opening voice prescription in {countdown.n}…</div>
          </div>
          <button className="primary" onClick={() => go(countdown.patient)}><Icon name="mic" size={18} /> Start now</button>
          <button onClick={cancelCountdown}>Cancel</button>
        </div>
      )}
      {note && <div className="alert warn"><Icon name="alert" size={18} className="alert-icon" /><div>{note}</div></div>}

      {rows && rows.length > 0 && !countdown && (
        <div className="card">
          <div className="card-title"><Icon name="users" /> <h3>{rows.length === 1 ? 'Patient found' : `Choose a patient (${rows.length})`}</h3></div>
          <ul className="people">
            {rows.map((p) => (
              <li key={p.id} className="doc-row">
                <span className="avatar">{initials(p.name)}</span>
                <div className="who">
                  <b>{p.name}</b>
                  <span className="faint">{p.age} y · {p.gender} · speaks {LANG[p.preferred_language]}</span>
                </div>
                <span className="mono pid-chip">{p.id}</span>
                {p.allergies ? <span className="badge red">Allergy: {p.allergies}</span> : <span />}
                <div className="row">
                  <Link className="btn small" to={`/doctor/patients/${p.id}`}>History</Link>
                  <button className="small primary" onClick={() => go(p)}><Icon name="mic" size={16} /> Prescribe</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid two" style={{ marginTop: '1rem' }}>
        <div className="card">
          <div className="card-title"><Icon name="bell" /> <h3>Needs your action</h3></div>
          {queue.loading ? <Loading /> : queue.data.queue.length === 0 ? <Empty icon="checkCircle">You’re all caught up.</Empty> : (
            <ul className="list">
              {queue.data.queue.map((r) => (
                <li key={r.id}>
                  <div className="row between">
                    <Link className="row-link" to={r.status === 'clarification_requested' ? `/doctor/prescribe/${r.patient_id}?rx=${r.id}` : `/doctor/prescriptions/${r.id}`}>{r.patient_name}</Link>
                    <StatusBadge status={r.status} />
                  </div>
                  <div className="faint text-sm">#{r.id} · {r.item_count} {r.item_count === 1 ? 'medicine' : 'medicines'} · {fmtDateTime(r.updated_at)}</div>
                  {r.status === 'clarification_requested' && r.pharmacy_note && <div className="pharm-q"><Icon name="package" size={15} /> {r.pharmacy_note}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="card-title"><Icon name="history" /> <h3>My recent prescriptions</h3></div>
          {queue.data && queue.data.recent.length === 0 && <Empty>None yet.</Empty>}
          <ul className="list">
            {queue.data && queue.data.recent.map((r) => (
              <li key={r.id}>
                <div className="row between"><Link className="row-link" to={`/doctor/prescriptions/${r.id}`}>{r.patient_name}</Link><StatusBadge status={r.status} /></div>
                <div className="faint text-sm">{r.diagnosis || '—'} · {fmtDateTime(r.updated_at)}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
