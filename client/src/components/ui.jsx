import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { FLAG_LABEL, STATUS_LABEL, STATUS_TONE } from '../format';
import Icon from './Icon';

export function Badge({ tone = 'grey', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  return <Badge tone={STATUS_TONE[status] || 'grey'}>{STATUS_LABEL[status] || status}</Badge>;
}

export function FlagBadge({ type }) {
  const tone = { help_request: 'red', medication_problem: 'red', unanswered_calls: 'amber', partial_dispense: 'amber' }[type] || 'grey';
  return <Badge tone={tone}>{FLAG_LABEL[type] || type}</Badge>;
}

export function CallStatus({ status, response }) {
  if (status === 'answered') {
    const map = { taken: ['green', 'Taken'], later: ['blue', 'Remind later'], help: ['red', 'Needs help'] };
    const [tone, label] = map[response] || ['grey', 'Answered'];
    return <Badge tone={tone}>{label}</Badge>;
  }
  const map = { missed: ['amber', 'Not answered'], unanswered: ['amber', 'No answer — will retry'], ringing: ['blue', 'Ringing'], scheduled: ['grey', 'Scheduled'], cancelled: ['grey', 'Cancelled'] };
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

/**
 * Native modal dialog: focus is trapped, the page behind is inert, Escape and a
 * backdrop click close it (unless there is no onClose — then it cannot be dismissed
 * by accident). The close button sits in the head.
 */
export function Modal({ title, onClose, children, footer, wide }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d && d.open) d.close();
    };
  }, []);
  const onCancel = (e) => {
    e.preventDefault();
    if (onClose) onClose();
  };
  const onBackdrop = (e) => {
    if (e.target !== e.currentTarget || !onClose) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
  };
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} aria-labelledby={titleId} onCancel={onCancel} onMouseDown={onBackdrop}>
      <div className="modal-head">
        <h2 id={titleId}>{title}</h2>
        {onClose && (
          <button type="button" className="ghost icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={20} />
          </button>
        )}
      </div>
      {children}
      {footer && <div className="modal-foot">{footer}</div>}
    </dialog>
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
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'} aria-atomic="true">
          <Icon name={toast.kind === 'error' ? 'alert' : 'checkCircle'} size={18} />
          <span>{toast.message}</span>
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
    <div className="skeleton-wrap" role="status" aria-busy="true">
      <span className="sr-only">Loading…</span>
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
