import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from './api';
import { configureVoice } from './voice/speech';

const AuthContext = createContext(null);

export const HOME = { staff: '/staff', doctor: '/doctor', pharmacist: '/pharmacist', patient: '/patient' };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState({ languages: [], demoMode: false });

  const refresh = useCallback(async () => {
    try {
      const r = await api.get('/auth/me');
      setUser(r.user || null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    api
      .get('/meta')
      .then((m) => {
        configureVoice(m); // speech-to-text engine (Wispr Flow) before pages render with it
        setMeta(m);
      })
      .catch(() => {});
    const onUnauth = () => setUser(null);
    window.addEventListener('medeasy:unauthorized', onUnauth);
    return () => window.removeEventListener('medeasy:unauthorized', onUnauth);
  }, [refresh]);

  const login = async (username, password, portal, role) => {
    const r = await api.post('/auth/login', { username, password, portal, role: role || undefined });
    setUser(r.user);
    return r.user;
  };
  const logout = async () => {
    try {
      window.speechSynthesis && window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    await api.post('/auth/logout');
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, loading, login, logout, meta }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/** Client-side guard (the server enforces the same rules on every API call and page URL). */
export function RequireRole({ role, children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="page-loading">Loading…</div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (user.role !== role) return <Navigate to="/forbidden" replace />;
  return children;
}
