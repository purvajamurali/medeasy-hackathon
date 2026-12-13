import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Alert, Empty, Loading, useToast } from '../../components/ui';
import { Logo, useFocusOnRouteChange } from '../../components/Layout';
import Icon, { SLOT_ICON } from '../../components/Icon';
import DoseClock, { PillGlyph } from '../../components/DoseClock';
import { patientStrings } from '../../i18n/patient';
import { fmtDateTime, fmtTime } from '../../format';
import { hasVoiceFor, SPEECH_LANG, speak, stopSpeaking } from '../../voice/speech';
import CallScreen from './CallScreen';
import PatientProfile from './PatientProfile';
import { ColorTag, PALETTE, colorHex, colorName } from '../../colors';

function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// A slot with no confirmation is "not recorded" (amber): we don't know the dose was missed.
const STATUS_TONE = { taken: 'green', missed: 'amber', upcoming: 'grey', ringing: 'blue', help: 'red', pending: 'grey' };

function NextDose({ today, t, lang, onTaken }) {
  const now = useNow();
  const next = today.next;
  if (!next) return null;
  const due = new Date(next.scheduled_at).getTime();
  const mins = Math.max(0, Math.round((due - now) / 60000));
  const canMark = now >= due - 60 * 60000;
  return (
    <section className={`next-dose ${next.slot}`}>
      <div className="nd-icon"><Icon name={SLOT_ICON[next.slot]} size={44} stroke={1.8} /></div>
      <div className="nd-body">
        <div className="eyebrow">{t.nextDose}</div>
        <h2>{t.slot[next.slot]} · {fmtTime(next.scheduled_at)}</h2>
        <div className="nd-when">{mins <= 0 ? t.dueNow : t.inTime(Math.floor(mins / 60), mins % 60)}</div>
        <div className="nd-meds">
          {next.medicines.map((m) => (
            <span key={m.name} title={colorName(m.color_code, lang) || ''}>
              {m.color_code && <i className="nd-dot" style={{ background: colorHex(m.color_code) }} />}
              {m.name}
            </span>
          ))}
        </div>
        {canMark ? (
          <button className="nd-btn" onClick={() => onTaken(next.id)}><Icon name="checkCircle" size={22} /> {t.takenIt}</button>
        ) : (
          <div className="nd-note"><Icon name="phone" size={15} /> {t.callNote}</div>
        )}
      </div>
    </section>
  );
}

function Today({ today, t, onTaken }) {
  if (!today.slots.length) return null;
  return (
    <section className="card">
      <div className="card-title"><Icon name="clock" /> <h3>{t.today}</h3></div>
      <div className="timeline">
        {today.slots.map((s) => (
          <div key={s.slot} className={`tl-slot ${s.status}`}>
            <div className="tl-icon"><Icon name={SLOT_ICON[s.slot]} size={22} /></div>
            <b>{t.slot[s.slot]}</b>
            <small>{fmtTime(s.time)}</small>
            <span className={`badge ${STATUS_TONE[s.status]}`}>{s.status === 'taken' && <Icon name="check" size={12} stroke={3} />} {t[`st_${s.status}`]}</span>
            {s.canMarkTaken && s.reminderId && (
              <button className="small" onClick={() => onTaken(s.reminderId)}>{t.takenIt}</button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Medicines({ data, today, t, lang, onRing, demoMode, onTaken }) {
  const [playing, setPlaying] = useState(null);
  const tag = SPEECH_LANG[lang] || 'en-IN';
  const listen = async (key, text, rate) => {
    stopSpeaking();
    if (playing === key) {
      setPlaying(null);
      return;
    }
    setPlaying(key);
    await speak(text, { lang: tag, rate });
    setPlaying((p) => (p === key ? null : p));
  };
  const items = data.active.flatMap((rx) => rx.items.map((it) => ({ ...it, rxId: rx.id, doctor: rx.doctor_name })));
  const allText = items.map((i) => i.line).join(' ');

  return (
    <>
      {today && <NextDose today={today} t={t} lang={lang} onTaken={onTaken} />}
      {today && <Today today={today} t={t} onTaken={onTaken} />}
      {!hasVoiceFor(tag) && <Alert kind="info">{t.noCaptionsVoice}</Alert>}

      <div className="row between section-head">
        <h2 style={{ margin: 0 }}>{t.myMedicines}</h2>
        {items.length > 0 && (
          <div className="row">
            <button onClick={() => listen('all', allText, 0.95)}><Icon name={playing === 'all' ? 'stop' : 'volume'} size={18} /> {playing === 'all' ? t.stop : t.listen}</button>
            <button onClick={() => listen('all-slow', allText, 0.7)}><Icon name={playing === 'all-slow' ? 'stop' : 'slow'} size={18} /> {playing === 'all-slow' ? t.stop : t.listenSlow}</button>
          </div>
        )}
      </div>
      {items.length > 0 && <p className="color-hint"><span className="rainbow" aria-hidden="true" style={{ '--c1': PALETTE.blue.hex, '--c2': PALETTE.orange.hex, '--c3': PALETTE.green.hex, '--c4': PALETTE.purple.hex }} /> {t.colorHint}</p>}
      {items.length === 0 && <div className="card"><Empty icon="pill">{t.noMedicines}</Empty></div>}
      {data.pendingCount > 0 && <Alert kind="info">{t.pendingNote}</Alert>}
      <div className="stack">
        {items.map((it) => (
          <article className="card med-card color-coded" key={it.id} style={{ '--c': colorHex(it.color_code) || 'var(--color-line)' }}>
            <PillGlyph name={it.medicine_name} unit={it.dose_unit} size={56} color={colorHex(it.color_code)} />
            <div>
              <div className="med-name">{it.medicine_name} <span className="faint">{it.strength}</span></div>
              <ColorTag code={it.color_code} lang={lang} big />
              <DoseClock item={it} lang={lang} labels={t.slot} />
              <div className="med-line" lang={lang}>{it.line}</div>
              {lang !== 'en' && <div className="faint text-sm">{it.line_en}</div>}
              <div className="row" style={{ marginTop: '0.6rem' }}>
                <button className="small" onClick={() => listen(it.id, it.line, 0.95)}><Icon name={playing === it.id ? 'stop' : 'volume'} size={16} /> {t.listen}</button>
                <button className="small" onClick={() => listen(`${it.id}s`, it.line, 0.7)} aria-label={t.listenSlow}><Icon name="slow" size={16} /> {t.slow}</button>
              </div>
            </div>
          </article>
        ))}
      </div>
      <Alert kind="warn">{t.missedDoseNote}</Alert>

      <div className="card">
        <div className="card-title"><Icon name="phone" /> <h3>{t.nextCalls}</h3></div>
        {data.upcoming.length === 0 ? <p className="faint">—</p> : (
          <ul className="list">
            {data.upcoming.map((u) => <li key={u.id} className="row"><Icon name={SLOT_ICON[u.slot]} size={18} /> {t.slot[u.slot]} · {fmtDateTime(u.scheduled_at)}</li>)}
          </ul>
        )}
        {demoMode && data.upcoming.length > 0 && (
          <button className="primary" style={{ marginTop: '0.6rem' }} onClick={onRing}>
            <Icon name="phone" size={18} /> {t.demoRing}
          </button>
        )}
      </div>
    </>
  );
}

const HELP_ICON = { side_effect: 'alert', cannot_get_medicine: 'package', do_not_understand: 'help', missed_dose: 'clock', other: 'phone' };

function Help({ t, lang }) {
  const toast = useToast();
  const [category, setCategory] = useState(null);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const send = async () => {
    await api.post('/me/help', { category, message: message || undefined });
    setSent(true);
    toast(t.sent);
    speak(t.sent, { lang: SPEECH_LANG[lang] });
  };
  if (sent) return <div className="card"><Alert kind="ok">{t.sent}</Alert></div>;
  return (
    <>
      <h2>{t.helpTitle}</h2>
      <p className="muted">{t.helpIntro}</p>
      <div className="help-grid">
        {['side_effect', 'cannot_get_medicine', 'do_not_understand', 'missed_dose', 'other'].map((c) => (
          <button key={c} className={`help-tile ${category === c ? 'on' : ''}`} onClick={() => setCategory(c)} aria-pressed={category === c}>
            <Icon name={HELP_ICON[c]} size={26} />
            <span>{t[`cat_${c}`]}</span>
          </button>
        ))}
      </div>
      {category === 'missed_dose' && <Alert kind="warn">{t.missedDoseNote}</Alert>}
      <div className="field" style={{ marginTop: '1rem' }}>
        <label>{t.message}</label>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} />
      </div>
      <button className="primary big" disabled={!category} onClick={send}><Icon name="send" size={18} /> {t.send}</button>
    </>
  );
}

export default function PatientHome() {
  const { logout } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [today, setToday] = useState(null);
  const [call, setCall] = useState(null);
  const lang = data ? data.patient.preferred_language : 'en';
  const t = patientStrings(lang);
  const [demoMode, setDemoMode] = useState(false);
  const mainRef = useFocusOnRouteChange();

  const load = useCallback(() => {
    api.get('/me/medicines').then(setData);
    api.get('/me/today').then(setToday);
  }, []);
  useEffect(() => {
    load();
    api.get('/me').then((r) => setDemoMode(r.demoMode));
  }, [load]);

  // Poll for an incoming reminder call (the scheduler rings at medication times).
  useEffect(() => {
    if (call) return undefined;
    const check = () => api.get('/me/call').then((r) => r.call && setCall(r.call)).catch(() => {});
    check();
    const timer = setInterval(check, 8000);
    return () => clearInterval(timer);
  }, [call]);

  const ring = async () => {
    try {
      const r = await api.post('/me/ring-now');
      setCall(r.call);
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const markTaken = async (id) => {
    try {
      await api.post(`/me/reminders/${id}/taken`);
      toast(t.markedTaken);
      speak(t.markedTaken, { lang: SPEECH_LANG[lang] });
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const done = () => {
    setCall(null);
    load();
  };
  // Leave the protected page first, so sign-out lands on the role picker.
  const out = async () => {
    nav('/login', { replace: true });
    await logout();
  };

  if (!data) return <Loading />;
  return (
    <div className="app-shell role-patient patient" lang={lang}>
      <a className="skip-link" href="#main">{t.skipToContent}</a>
      <header className="topbar">
        <span className="brand"><Logo /> <span className="brand-text">MedEasy</span></span>
        <nav className="nav patient-tabs" aria-label={t.menu}>
          <NavLink to="/patient" end><Icon name="home" size={20} /><span>{t.home}</span></NavLink>
          <NavLink to="/patient/profile"><Icon name="idCard" size={20} /><span>{t.profile}</span></NavLink>
          <NavLink to="/patient/help"><Icon name="help" size={20} /><span>{t.help}</span></NavLink>
        </nav>
        <span className="spacer" />
        <button className="ghost icon-btn" onClick={out} aria-label={t.signOut} title={t.signOut}><Icon name="logout" size={20} /></button>
      </header>
      <main className="main" id="main" tabIndex={-1} ref={mainRef}>
        <Routes>
          <Route path="profile" element={<h1 className="hello">{t.profile}</h1>} />
          <Route path="*" element={<h1 className="hello">{t.hello(data.patient.name.split(' ')[0])}</h1>} />
        </Routes>
        <Routes>
          <Route index element={<Medicines data={data} today={today} t={t} lang={lang} onRing={ring} demoMode={demoMode} onTaken={markTaken} />} />
          <Route path="profile" element={<PatientProfile t={t} lang={lang} onSignOut={out} />} />
          <Route path="help" element={<Help t={t} lang={lang} />} />
        </Routes>
      </main>
      {call && <CallScreen call={call} onDone={done} />}
    </div>
  );
}
