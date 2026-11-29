import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { FLAG_LABEL, STATUS_LABEL, STATUS_TONE } from '../format';
import Icon from './Icon';

export function Badge({ tone = 'grey', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  return <Badge tone={STATUS_TONE[status] || 'grey'}>{STATUS_LABEL[status] || status}</Badge>;
}

export function FlagBadge({ type }) {
  const tone = { help_request: 'red', medication_problem: 'red', unanswered_calls: 'amber', partial_dispense: 'blue' }[type] || 'grey';
  return <Badge tone={tone}>{FLAG_LABEL[type] || type}</Badge>;
}

export function CallStatus({ status, response }) {
  if (status === 'answered') {
    const map = { taken: ['green', 'Taken'], later: ['blue', 'Remind later'], help: ['red', 'Needs help'] };
    const [tone, label] = map[response] || ['grey', 'Answered'];
    return <Badge tone={tone}>{label}</Badge>;
  }
  const map = { missed: ['red', 'Missed'], unanswered: ['amber', 'No answer'], ringing: ['blue', 'Ringing'], scheduled: ['grey', 'Scheduled'], cancelled: ['grey', 'Cancelled'] };
  const [tone, label] = map[status] || ['grey', status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Empty({ children, icon = 'inbox' }) {
  return (
    <div className="empty">
      <Icon name={icon} size={28} stroke={1.6} />
      <div>{children}</div>
    </div>
  );
}

const ALERT_ICON = { info: 'info', warn: 'alert', error: 'alert', ok: 'checkCircle' };
export function Alert({ kind = 'info', children }) {
  return (
    <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={ALERT_ICON[kind]} size={18} className="alert-icon" />
      <div>{children}</div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between" style={{ marginBottom: '0.75rem' }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          {onClose && (
            <button className="ghost small" onClick={onClose} aria-label="Close">
              <Icon name="x" size={18} />
            </button>
          )}
        </div>
        {children}
        {footer && <div className="row" style={{ justifyContent: 'flex-end', marginTop: '1rem' }}>{footer}</div>}
      </div>
    </div>
  );
}

const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const show = useCallback((message, kind = 'ok') => {
    setToast({ message, kind, id: Date.now() });
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          {toast.message}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Small data-loading hook: { data, error, loading, reload } */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const run = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fn();
      setState({ data, error: null, loading: false });
    } catch (error) {
      setState({ data: null, error, loading: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    run();
  }, [run]);
  return { ...state, reload: run };
}

export function Loading() {
  return (
    <div className="skeleton-wrap" aria-busy="true" aria-label="Loading">
      <div className="skel w40" />
      <div className="skel w70" />
      <div className="skel block" />
    </div>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return <Alert kind="error">{error.message || String(error)}</Alert>;
}
