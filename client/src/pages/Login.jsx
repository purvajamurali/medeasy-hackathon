/**
 * Landing / sign-in (shown at / and /login, also when signed in). Step 1: "Who's signing in?" (four role cards).
 * Step 2: a sign-in form worded for that role. The server checks the account
 * really has the chosen role.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { HOME, useAuth } from '../auth';
import { Alert } from '../components/ui';
import { Logo } from '../components/Layout';
import Icon from '../components/Icon';

const ROLES = [
  {
    id: 'staff',
    icon: 'userPlus',
    title: 'Front desk',
    sub: 'Hospital staff',
    text: 'Register patients, print their card and follow up on missed calls.',
    demo: [['staff', 'Staff@123', 'Meena — registration desk']],
  },
  {
    id: 'doctor',
    icon: 'mic',
    title: 'Doctor',
    sub: 'Voice prescriptions',
    text: 'Say the patient’s name, dictate the prescription, approve.',
    demo: [['doctor', 'Doctor@123', 'Dr. Arun Prakash']],
  },
  {
    id: 'pharmacist',
    icon: 'package',
    title: 'Pharmacy',
    sub: 'Verify & dispense',
    text: 'Check stock, colour-label each medicine and dispense.',
    demo: [['pharmacist', 'Pharma@123', 'Selvi — pharmacist']],
  },
  {
    id: 'patient',
    icon: 'pill',
    title: 'Patient',
    sub: 'நோயாளி · मरीज़',
    text: 'My medicines, when to take them, and help.',
    demo: [
      ['MED-2026-00001', '1234', 'Lakshmi · 68 · தமிழ்'],
      ['MED-2026-00002', '2345', 'Ramesh · 52 · हिन्दी'],
      ['MED-2026-00005', '5678', 'John · 34 · English'],
    ],
  },
];

const FLOW = [
  ['userPlus', 'Register', 'Front desk records consent and issues a card'],
  ['mic', 'Dictate', 'Doctor speaks; nothing missing is ever guessed'],
  ['package', 'Dispense', 'Pharmacist verifies and colour-labels each medicine'],
  ['phone', 'Remind', 'Patient gets calls in Tamil, Hindi or English'],
  ['bell', 'Follow up', 'Missed calls and help requests reach staff'],
];

export default function Login() {
  const { login, logout, user, loading, meta } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const fromPath = (params.get('next') || '').split('/')[1];
  const [role, setRole] = useState(ROLES.find((r) => r.id === (params.get('role') || fromPath)) ? params.get('role') || fromPath : null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const userRef = useRef(null);
  const R = ROLES.find((r) => r.id === role);
  const isPatient = role === 'patient';

  useEffect(() => {
    setError(null);
    setUsername('');
    setPassword('');
    if (role && userRef.current) userRef.current.focus();
  }, [role]);

  const submit = async (e, u = username, p = password) => {
    if (e) e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await login(u, p, isPatient ? 'patient' : 'hospital', role);
      const next = params.get('next');
      nav(next && next.startsWith(HOME[user.role]) ? next : HOME[user.role], { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <header className="landing-top">
        <div className="brand">
          <Logo size={36} />
          <span className="brand-text">
            MedEasy
            <small>{meta.hospital ? `${meta.hospital.name}, ${meta.hospital.address}` : ''}</small>
          </span>
        </div>
        <span className="landing-langs"><Icon name="phone" size={14} /> Reminder calls in English · हिन्दी · தமிழ்</span>
      </header>

      <section className="landing-hero">
        <h1>
          Prescriptions patients understand. Reminders in their own language.
        </h1>
        <p>For government hospitals and primary health centres — voice dictation for doctors, colour-coded medicines from the pharmacy, and reminder calls in Tamil, Hindi or English.</p>
      </section>

      <section className={`role-stage ${R ? 'picked' : ''}`}>
        {!R ? (
          <>
            {!loading && user && (
              <div className={`signed-in-bar role-${user.role}`}>
                <span>
                  Signed in as <b>{user.fullName}</b> · {ROLES.find((r) => r.id === user.role)?.title || user.role}
                </span>
                <span className="signed-in-actions">
                  <button className="primary" onClick={() => nav(HOME[user.role])}>
                    Continue as {(ROLES.find((r) => r.id === user.role)?.title || user.role).toLowerCase()}{' '}
                    <Icon name="back" size={16} style={{ transform: 'rotate(180deg)' }} />
                  </button>
                  <button className="ghost" onClick={signOut} disabled={busy}><Icon name="logout" size={16} /> Sign out</button>
                </span>
              </div>
            )}
            <h2 className="who-title">{user ? 'Or sign in as someone else' : 'Who’s signing in?'}</h2>
            <div className="role-grid">
              {ROLES.map((r) => (
                <button key={r.id} className={`role-card role-${r.id}`} onClick={() => setRole(r.id)}>
                  <span className="rc-icon"><Icon name={r.icon} size={30} stroke={1.9} /></span>
                  <span className="rc-title">{r.title}</span>
                  <span className="rc-sub">{r.sub}</span>
                  <span className="rc-text">{r.text}</span>
                  <span className="rc-go">Continue <Icon name="back" size={16} style={{ transform: 'rotate(180deg)' }} /></span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className={`signin role-${R.id}`}>
            <aside className="signin-side">
              <button className="small back-btn" onClick={() => setRole(null)}><Icon name="back" size={16} /> Change role</button>
              <span className="rc-icon big"><Icon name={R.icon} size={40} stroke={1.8} /></span>
              <h2>{R.title}</h2>
              <p>{R.text}</p>
              {meta.demoMode && (
                <div className="demo-list">
                  <div className="eyebrow">Demo {R.demo.length > 1 ? 'accounts' : 'account'} · fictional</div>
                  {R.demo.map(([u, p, label]) => (
                    <button key={u} type="button" onClick={() => { setUsername(u); setPassword(p); submit(null, u, p); }} disabled={busy}>
                      <span>{label}</span>
                      <Icon name="back" size={16} style={{ transform: 'rotate(180deg)' }} />
                    </button>
                  ))}
                </div>
              )}
            </aside>
            <form className="signin-form" onSubmit={submit}>
              <h3>Sign in</h3>
              {error && <Alert kind="error">{error}</Alert>}
              <div className="field">
                <label htmlFor="u">{isPatient ? <>Patient ID or mobile number <span className="faint" lang="ta">· நோயாளி எண் / கைபேசி</span></> : 'Username'}</label>
                <input id="u" ref={userRef} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required placeholder={isPatient ? 'MED-2026-00001 or 98765 43210' : ''} />
              </div>
              <div className="field">
                <label htmlFor="p">{isPatient ? <>4-digit PIN <span className="faint" lang="hi">· पिन</span></> : 'Password'}</label>
                <input
                  id="p"
                  type="password"
                  className={isPatient ? 'pin-input' : ''}
                  value={password}
                  onChange={(e) => setPassword(isPatient ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value)}
                  autoComplete="current-password"
                  inputMode={isPatient ? 'numeric' : undefined}
                  required
                />
              </div>
              <button className="primary big" style={{ width: '100%', justifyContent: 'center' }} disabled={busy}>
                {busy ? 'Signing in…' : <>Sign in as {R.title.toLowerCase()}</>}
              </button>
              <p className="faint signin-note">
                <Icon name="shield" size={14} /> {isPatient ? 'Forgot your PIN? The registration desk can reset it.' : 'Access is limited to your role and every action is logged.'}
              </p>
            </form>
          </div>
        )}
      </section>

      <section className="flow-strip">
        {FLOW.map(([icon, title, text], i) => (
          <div key={title} className="flow-step">
            <span className="fs-icon"><Icon name={icon} size={22} /></span>
            <b><small>{i + 1}</small> {title}</b>
            <span>{text}</span>
          </div>
        ))}
      </section>
      <footer className="landing-foot">Prototype with fictional patients · Role-based access · Consent recorded at registration</footer>
    </div>
  );
}
