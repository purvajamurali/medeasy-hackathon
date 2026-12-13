import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import Icon from '../../components/Icon';
import { Alert, Empty } from '../../components/ui';
import { PatientCard, PrintModal } from '../../components/Printables';
import { fmtDate } from '../../format';
import { RegistrationForm } from './RegisterPatient';
import DictateButton from '../../components/DictateButton';
import { spokenDigits } from '../../voice/parse';

const LANG = { en: 'English', hi: 'हिन्दी', ta: 'தமிழ்' };
const initials = (n) => n.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

function Steps({ step }) {
  const steps = [['search', 'Search'], ['register', 'Register'], ['card', 'Hand over card']];
  const idx = steps.findIndex(([k]) => k === step);
  return (
    <ol className="steps">
      {steps.map(([k, l], i) => (
        <li key={k} className={i < idx ? 'done' : i === idx ? 'now' : ''}>
          <span>{i < idx ? <Icon name="check" size={14} stroke={3} /> : i + 1}</span>
          {l}
        </li>
      ))}
    </ol>
  );
}

/** First screen for hospital staff: search → register → print card. */
export default function FrontDesk() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [mode, setMode] = useState('search'); // search | register | card
  const [prefill, setPrefill] = useState({});
  const [created, setCreated] = useState(null);
  const [printing, setPrinting] = useState(null);
  const [stats, setStats] = useState({});
  const inputRef = useRef(null);

  const loadStats = () => api.get('/counts').then(setStats).catch(() => {});
  useEffect(() => {
    loadStats();
  }, []);
  useEffect(() => {
    if (mode !== 'search') return undefined;
    const t = setTimeout(() => {
      api.get(`/patients?q=${encodeURIComponent(q.trim())}`).then((r) => setRows(r.patients)).catch(() => setRows([]));
    }, 220);
    return () => clearTimeout(t);
  }, [q, mode]);

  const startRegister = () => {
    const v = q.trim();
    const digits = v.replace(/\D/g, '');
    setPrefill(/^MED-/i.test(v) ? {} : digits.length >= 6 && digits.length === v.replace(/\s/g, '').length ? { mobile: digits.slice(0, 10) } : { name: v });
    setMode('register');
  };
  const onCreated = (r) => {
    setCreated(r);
    setMode('card');
    loadStats();
  };
  const next = () => {
    setCreated(null);
    setQ('');
    setMode('search');
    setTimeout(() => inputRef.current && inputRef.current.focus(), 50);
  };
  const onKey = (e) => {
    if (e.key === 'Enter' && rows && rows.length === 1) nav(`/staff/patients/${rows[0].id}`);
  };

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <section className="desk-hero">
        <div>
          <div className="eyebrow">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1>{greet}, {user.fullName.split(' ')[0]}</h1>
          <p>Register patients and hand over their MedEasy card. Doctors can only see patients registered here.</p>
        </div>
        <div className="hero-stats">
          <div><b>{stats.registeredToday ?? '–'}</b><span>registered today</span></div>
          <div><b>{stats.patients ?? '–'}</b><span>patients on record</span></div>
          <Link to="/staff/followup" className={stats.followup ? 'alerting' : ''}><b>{stats.followup ?? '–'}</b><span>need follow-up</span></Link>
        </div>
      </section>

      <Steps step={mode} />

      {mode === 'search' && (
        <div className="card search-card">
          <div className="big-search">
            <Icon name="search" size={24} />
            <input
              ref={inputRef}
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder="Search name, mobile number or patient ID — or scan the card QR"
              aria-label="Search patients"
            />
            {q && <button className="ghost small icon-btn" onClick={() => setQ('')} aria-label="Clear"><Icon name="x" size={18} /></button>}
            <DictateButton
              label="Say name or number"
              continuous={false}
              timeoutMs={8000}
              onText={(t) => {
                // "nine eight seven..." -> digits; otherwise search by the spoken name
                const d = spokenDigits(t);
                setQ(d.length >= 4 && d.length >= t.replace(/\D/g, '').length ? d : t.replace(/[.?!]+$/, ''));
              }}
            />
            <button className="primary" onClick={startRegister}><Icon name="userPlus" size={18} /> New patient</button>
          </div>

          <div className="section-title">{q.trim() ? `Results for “${q.trim()}”` : 'Recently registered or updated'}</div>
          {rows === null ? null : rows.length === 0 ? (
            <Empty icon="users">
              No patient found for “{q}”.
              <div style={{ marginTop: '0.8rem' }}>
                <button className="primary" onClick={startRegister}><Icon name="userPlus" size={18} /> Register “{q.trim()}” as a new patient</button>
              </div>
            </Empty>
          ) : (
            <ul className="people">
              {rows.slice(0, q ? 20 : 8).map((p) => (
                <li key={p.id}>
                  <span className="avatar">{initials(p.name)}</span>
                  <div className="who">
                    <b>{p.name}</b>
                    <span className="faint">{p.age} y · {p.gender} · <span className="mono">{p.mobile}</span></span>
                  </div>
                  <span className="mono pid-chip">{p.id}</span>
                  <span className="badge grey" lang={p.preferred_language}>{LANG[p.preferred_language]}</span>
                  <span className="faint hide-sm">{fmtDate(p.created_at)}</span>
                  <div className="row">
                    <button className="small icon-btn" onClick={() => setPrinting(p)} title="Print patient card" aria-label={`Print card for ${p.name}`}><Icon name="printer" size={18} /></button>
                    <Link className="btn small" to={`/staff/patients/${p.id}`} aria-label={`Open ${p.name}`}>Open</Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {q.trim().length >= 3 && rows && rows.length > 0 && (
            <div className="not-found">
              Not the right person? <button className="link" onClick={startRegister}>Register a new patient</button>
            </div>
          )}
        </div>
      )}

      {mode === 'register' && <RegistrationForm initial={prefill} onCreated={onCreated} onCancel={() => setMode('search')} />}

      {mode === 'card' && created && (
        <div className="card success-card">
          <div className="success-burst"><Icon name="checkCircle" size={44} stroke={1.8} /></div>
          <h2>Registered — {created.patient.name}</h2>
          <p className="muted">Doctors can now find this patient. Give the card to the patient or caregiver — the PIN is shown only once.</p>
          <div className="print-area" style={{ display: 'flex', justifyContent: 'center', margin: '1rem 0' }}>
            <PatientCard patient={created.patient} pin={created.pin} />
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button onClick={() => window.print()}><Icon name="printer" size={18} /> Print card</button>
            <Link className="btn" to={`/staff/patients/${created.patient.id}`}>Open profile</Link>
            <button className="primary" onClick={next}><Icon name="userPlus" size={18} /> Next patient</button>
          </div>
          <Alert kind="info">The patient app works on any phone browser: sign in with the Patient ID (or mobile number) and PIN.</Alert>
        </div>
      )}

      {printing && (
        <PrintModal title="Patient card" onClose={() => setPrinting(null)}>
          <PatientCard patient={printing} />
        </PrintModal>
      )}
    </>
  );
}
