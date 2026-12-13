import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { Loading, ErrorBox, Modal } from '../../components/ui';
import Icon, { SLOT_ICON } from '../../components/Icon';
import { Qr } from '../../components/Printables';
import { SPEECH_LANG, speak, stopSpeaking } from '../../voice/speech';

const TZ = 'Asia/Kolkata';
const LOCALE = { en: 'en-IN', hi: 'hi-IN', ta: 'ta-IN' };
const LANG_NAME = { en: 'English', hi: 'हिन्दी', ta: 'தமிழ்' };
const SLOT_ORDER = ['morning', 'afternoon', 'evening', 'night'];

const fmt = (lang, iso, opts) => (iso ? new Date(iso).toLocaleString(LOCALE[lang] || 'en-IN', { timeZone: TZ, ...opts }) : '');
const fmtDay = (lang, iso) => fmt(lang, iso, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtWhen = (lang, iso) => fmt(lang, iso, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** "08:00" (local) → localised clock time. */
const fmtClock = (lang, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 0, 1, h, m)).toLocaleTimeString(LOCALE[lang] || 'en-IN', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
};

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

/** Groups digits so a mobile number is easy to read aloud: 98765 43210 */
const prettyMobile = (m) => (m && m.length === 10 ? `${m.slice(0, 5)} ${m.slice(5)}` : m);

function dayTone(d) {
  if (!d.planned) return 'off';
  if (d.help) return 'help';
  if (d.due === 0) return 'off';
  if (d.taken >= d.due) return 'all';
  if (d.taken > 0) return 'some';
  return 'none';
}

function Row({ icon, label, children }) {
  return (
    <div className="pf-row">
      <span className="pf-row-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <div className="pf-row-body">
        <div className="pf-row-label">{label}</div>
        <div className="pf-row-value">{children}</div>
      </div>
    </div>
  );
}

function Week({ week, t, lang }) {
  const due = week.reduce((a, d) => a + d.due, 0);
  const taken = week.reduce((a, d) => a + Math.min(d.taken, d.due), 0);
  const TONE_ICON = { all: 'check', some: 'clock', none: 'clock', help: 'help', off: null };
  const TONE_LABEL = { all: t.legendAll, some: t.legendSome, none: t.legendNone, help: t.st_help, off: t.legendOff };
  return (
    <section className="card pf-card" aria-labelledby="pf-week">
      <div className="card-title"><Icon name="activity" /> <h3 id="pf-week">{t.myWeek}</h3></div>
      {due === 0 ? (
        <p className="muted">{t.weekNone}</p>
      ) : (
        <>
          <p className="pf-week-sum"><b>{t.weekSummary(taken, due)}</b></p>
          <div className="pf-meter" role="img" aria-label={t.weekSummary(taken, due)}>
            <span style={{ width: `${Math.round((taken / due) * 100)}%` }} />
          </div>
        </>
      )}
      <ol className="pf-days">
        {week.map((d) => {
          const tone = dayTone(d);
          const date = `${d.date}T06:30:00Z`;
          return (
            <li key={d.date} className={`pf-day ${tone}`}>
              <span className="pf-day-name">{fmt(lang, date, { weekday: 'narrow' })}</span>
              <span className="pf-dot" aria-hidden="true">{TONE_ICON[tone] && <Icon name={TONE_ICON[tone]} size={16} stroke={3} />}</span>
              <span className="sr-only">{fmt(lang, date, { weekday: 'long', day: 'numeric', month: 'long' })}: {TONE_LABEL[tone]}{d.due ? ` (${d.taken}/${d.due})` : ''}</span>
            </li>
          );
        })}
      </ol>
      <ul className="pf-legend" aria-hidden="true">
        <li><i className="all" /> {t.legendAll}</li>
        <li><i className="some" /> {t.legendSome}</li>
        <li><i className="none" /> {t.legendNone}</li>
      </ul>
      {due > 0 && taken < due && <p className="faint text-sm pf-note">{t.weekNote}</p>}
    </section>
  );
}

function AccessLog({ t, lang }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(false);
  const toggle = () => {
    setOpen((o) => !o);
    if (!rows) api.get('/me/access-log').then((r) => setRows(r.log)).catch(() => setRows([]));
  };
  return (
    <section className="card pf-card" aria-labelledby="pf-privacy">
      <div className="card-title"><Icon name="shield" /> <h3 id="pf-privacy">{t.privacy}</h3></div>
      <button className="pf-wide" onClick={toggle} aria-expanded={open}>
        <Icon name="history" size={20} /> {t.accessShow}
      </button>
      {open && (rows === null ? <Loading /> : rows.length === 0 ? <p className="muted">{t.accessNone}</p> : (
        <ul className="pf-log">
          {rows.slice(0, 8).map((r, i) => (
            <li key={i}>
              <b>{t.role[r.role] || r.role}</b>
              <span className="faint">{fmtWhen(lang, r.at)}</span>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

export default function PatientProfile({ t, lang, onSignOut }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [card, setCard] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    api.get('/me/profile').then(setData).catch(setError);
    return () => stopSpeaking();
  }, []);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;

  const { patient: p, careTeam, conditions, activeMedicines, week, nextReminder, slotTimes, hospital } = data;
  const nextText = nextReminder ? `${t.slot[nextReminder.slot]} · ${fmtWhen(lang, nextReminder.scheduled_at)}` : null;

  const listen = async () => {
    stopSpeaking();
    if (speaking) return setSpeaking(false);
    setSpeaking(true);
    await speak(
      t.speakProfile({
        name: p.name,
        age: p.age,
        id: p.id.split('').join(' '),
        allergy: p.allergies,
        meds: t.activeMeds(activeMedicines),
        doctor: careTeam[0] && careTeam[0].name,
        next: nextText,
      }),
      { lang: SPEECH_LANG[lang] || 'en-IN', rate: 0.85 },
    );
    setSpeaking(false);
  };

  return (
    <div className="pf">
      {/* ---------- Identity */}
      <section className="pf-hero" aria-labelledby="pf-name">
        <div className="pf-avatar" aria-hidden="true">{initials(p.name)}</div>
        <div className="pf-id">
          <h2 id="pf-name">{p.name}</h2>
          <div className="pf-sub">{t.ageGender(p.age, t.gender[p.gender] || p.gender)}</div>
          <div className="pf-chips">
            <span className="pf-chip"><Icon name="idCard" size={16} /> <span className="sr-only">{t.patientId}: </span>{p.id}</span>
            <span className="pf-chip"><Icon name="globe" size={16} /> {LANG_NAME[p.preferred_language] || p.preferred_language}</span>
          </div>
        </div>
        <div className="pf-hero-actions">
          <button className="pf-hero-btn" onClick={() => setCard(true)}><Icon name="qr" size={22} /> {t.showCard}</button>
          <button className="pf-hero-btn ghosted" onClick={listen} aria-pressed={speaking}>
            <Icon name={speaking ? 'stop' : 'volume'} size={22} /> {speaking ? t.stop : t.listenProfile}
          </button>
        </div>
      </section>

      {/* ---------- Health: allergies first, it is the safety-critical line */}
      <section className="card pf-card" aria-labelledby="pf-health">
        <div className="card-title"><Icon name="pill" /> <h3 id="pf-health">{t.health}</h3></div>
        {p.allergies ? (
          <div className="pf-allergy" role="note">
            <Icon name="alert" size={26} />
            <div>
              <div className="pf-allergy-label">{t.allergies}</div>
              <div className="pf-allergy-value">{p.allergies}</div>
              <div className="text-sm">{t.allergyWarn}</div>
            </div>
          </div>
        ) : (
          <div className="pf-no-allergy"><Icon name="checkCircle" size={22} /> {t.noAllergies}</div>
        )}
        {conditions.length > 0 && (
          <>
            <div className="pf-row-label pf-gap">{t.treatedFor}</div>
            <ul className="pf-conditions">
              {conditions.map((c, i) => (
                <li key={i} className={c.active ? 'on' : ''}>
                  <span>{c.diagnosis}</span>
                  <small>{c.active ? t.ongoing : `${t.past} · ${fmtDay(lang, c.since)}`}</small>
                </li>
              ))}
            </ul>
          </>
        )}
        <Link className="pf-meds-link" to="/patient">
          <Icon name="pill" size={20} /> <span>{t.activeMeds(activeMedicines)}</span> <Icon name="back" size={18} className="pf-chev" />
        </Link>
      </section>

      <Week week={week} t={t} lang={lang} />

      {/* ---------- Care team */}
      <section className="card pf-card" aria-labelledby="pf-team">
        <div className="card-title"><Icon name="stethoscope" /> <h3 id="pf-team">{t.careTeam}</h3></div>
        <Row icon="home" label={t.myHospital}>
          {hospital.name}
          <div className="faint text-sm">{hospital.address}</div>
        </Row>
        {careTeam.map((d) => (
          <Row key={d.name} icon="stethoscope" label={t.role.doctor}>
            {d.name}
            <div className="faint text-sm">{t.lastVisit(fmtDay(lang, d.last_visit))}</div>
          </Row>
        ))}
        <Link className="btn primary pf-wide" to="/patient/help"><Icon name="help" size={20} /> {t.askTeam}</Link>
      </section>

      {/* ---------- Reminder calls */}
      <section className="card pf-card" aria-labelledby="pf-calls">
        <div className="card-title"><Icon name="phone" /> <h3 id="pf-calls">{t.myCalls}</h3></div>
        <Row icon="globe" label={t.callLanguage}>{LANG_NAME[p.preferred_language] || p.preferred_language}</Row>
        <Row icon="bell" label={t.nextCall}>{nextText || <span className="faint">{t.noNextCall}</span>}</Row>
        <div className="pf-row-label pf-gap">{t.callTimes}</div>
        <ul className="pf-slots">
          {SLOT_ORDER.map((s) => (
            <li key={s} className={`pf-slot ${s}`}>
              <Icon name={SLOT_ICON[s]} size={22} />
              <span>{t.slot[s]}</span>
              <b>{fmtClock(lang, slotTimes[s])}</b>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- Contact */}
      <section className="card pf-card" aria-labelledby="pf-contact">
        <div className="card-title"><Icon name="idCard" /> <h3 id="pf-contact">{t.contact}</h3></div>
        <Row icon="phone" label={t.mobile}><span className="pf-mono">{prettyMobile(p.mobile)}</span></Row>
        <Row icon="home" label={t.address}>{p.address}</Row>
        <Row icon="clock" label={t.registered(fmtDay(lang, p.created_at))}>
          {p.consent_given ? <span className="pf-ok"><Icon name="check" size={16} stroke={3} /> {t.consentYes}</span> : null}
        </Row>
        <p className="faint text-sm pf-note"><Icon name="info" size={16} /> {t.wrongDetails}</p>
      </section>

      <AccessLog t={t} lang={lang} />

      <button className="pf-wide pf-signout" onClick={onSignOut}><Icon name="logout" size={20} /> {t.signOut}</button>

      {card && (
        <Modal title={t.cardTitle} onClose={() => setCard(false)} footer={<button className="primary big" onClick={() => setCard(false)}>{t.close}</button>}>
          <div className="pf-card-qr">
            <Qr text={p.id} size={220} />
            <div className="pf-card-id">{p.id}</div>
            <div className="pf-card-name">{p.name}</div>
            <p className="muted">{t.cardHint}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
