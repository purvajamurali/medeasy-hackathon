import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import Icon from './Icon';

const NAV = {
  staff: [
    ['/staff', 'Front desk', 'userPlus', null, true],
    ['/staff/followup', 'Follow-up', 'bell', 'followup'],
    ['/staff/history', 'Registrations', 'history'],
  ],
  // Doctors work from one voice-first screen — no tabs.
  doctor: [],
  pharmacist: [
    ['/pharmacist', 'Prescriptions', 'package', 'toVerify', true],
    ['/pharmacist/inventory', 'Stock', 'pill'],
  ],
};
const ROLE_NAME = { staff: 'Hospital staff', doctor: 'Doctor', pharmacist: 'Pharmacist', patient: 'Patient' };

export function Logo({ size = 30 }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1a8a70" />
          <stop offset="1" stopColor="#0b4a3d" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#lg)" />
      <rect x="27" y="13" width="10" height="38" rx="3.5" fill="#fff" />
      <rect x="13" y="27" width="38" height="10" rx="3.5" fill="#fff" />
      <circle cx="47" cy="47" r="9" fill="#f2a541" stroke="#0b4a3d" strokeWidth="3" />
    </svg>
  );
}

/**
 * After a route change, move keyboard and screen-reader focus to the page's main
 * content (not the first time the app loads), so nobody has to tab through the header again.
 */
export function useFocusOnRouteChange() {
  const ref = useRef(null);
  const loc = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (ref.current) ref.current.focus({ preventScroll: false });
  }, [loc.pathname]);
  return ref;
}

/** Polls small counters for nav badges (follow-ups, doctor queue, pharmacy queue). */
export function useCounts() {
  const [counts, setCounts] = useState({});
  const loc = useLocation();
  useEffect(() => {
    let alive = true;
    const load = () => api.get('/counts').then((c) => alive && setCounts(c)).catch(() => {});
    load();
    const t = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [loc.pathname]);
  return counts;
}

export default function Layout() {
  const { user, logout, meta } = useAuth();
  const nav = useNavigate();
  const counts = useCounts();
  const items = NAV[user.role] || [];
  // Leave the protected page first, so sign-out lands on the role picker.
  const out = async () => {
    nav('/login', { replace: true });
    await logout();
  };
  const mainRef = useFocusOnRouteChange();
  const initials = user.fullName.replace(/^Dr\.?\s*/, '').split(' ').map((w) => w[0]).slice(0, 2).join('');
  return (
    <div className={`app-shell role-${user.role}`}>
      <a className="skip-link" href="#main">Skip to main content</a>
      <header className="topbar">
        <NavLink to={`/${user.role}`} className="brand">
          <Logo />
          <span className="brand-text">
            MedEasy
            <small>{meta.hospital ? meta.hospital.name : ''}</small>
          </span>
        </NavLink>
        {items.length > 0 && (
        <nav className="nav" aria-label="Main">
          {items.map(([to, label, icon, badge, end]) => (
            <NavLink key={to} to={to} end={!!end}>
              <Icon name={icon} size={18} />
              <span>{label}</span>
              {badge && counts[badge] > 0 && <span className="nav-badge" aria-label={`${counts[badge]} waiting`}>{counts[badge]}</span>}
            </NavLink>
          ))}
        </nav>
        )}
        {user.role === 'doctor' && counts.queue > 0 && (
          <NavLink to="/doctor" className="queue-pill"><Icon name="bell" size={16} /> {counts.queue} {counts.queue === 1 ? 'needs' : 'need'} your review</NavLink>
        )}
        <span className="spacer" />
        <span className="user-chip">
          <span className="avatar-sm">{initials}</span>
          <span className="who">
            <b>{user.fullName}</b>
            <small>{ROLE_NAME[user.role]}</small>
          </span>
        </span>
        <button className="small ghost icon-btn" onClick={out} title="Sign out" aria-label="Sign out">
          <Icon name="logout" size={18} />
        </button>
      </header>
      <main className="main" id="main" tabIndex={-1} ref={mainRef}>
        <Outlet />
      </main>
    </div>
  );
}
