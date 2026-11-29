import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Alert, Empty, ErrorBox, FlagBadge, Loading, Modal, useLoad, useToast } from '../../components/ui';
import { fmtDateTime } from '../../format';
import Icon from '../../components/Icon';

const LANG = { en: 'English', hi: 'Hindi', ta: 'Tamil' };

export default function FollowUp() {
  const { meta } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState('active');
  const { data, error, loading, reload } = useLoad(() => api.get(`/followup?status=${status}`), [status]);
  const [resolving, setResolving] = useState(null);
  const [note, setNote] = useState('');

  const update = async (flag, next, n) => {
    try {
      await api.put(`/followup/${flag.id}`, { status: next, note: n });
      toast(next === 'resolved' ? 'Marked as resolved' : 'Follow-up started');
      setResolving(null);
      setNote('');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const tick = async () => {
    await api.post('/demo/tick');
    toast('Reminder scheduler ran');
    reload();
  };

  const count = (t) => (data ? (data.stats.find((s) => s.type === t) || { c: 0 }).c : 0);
  const calls = (pred) => (data ? data.calls.filter(pred).reduce((a, r) => a + r.c, 0) : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Patients who need attention</h1>
          <p className="muted">Missed reminder calls, help requests and reported medicine problems.</p>
        </div>
        {meta.demoMode && (
          <button className="small" onClick={tick} title="Runs the call scheduler immediately (it also runs automatically)">
            <Icon name="refresh" size={16} /> Run reminder scheduler now
          </button>
        )}
      </div>

      <div className="grid three" style={{ marginBottom: '1rem' }}>
        <div className="card stat"><Icon name="help" className="stat-icon red" /><b style={{ color: 'var(--red)' }}>{count('help_request') + count('medication_problem')}</b><span>Help requests & medicine problems</span></div>
        <div className="card stat"><Icon name="phoneOff" className="stat-icon amber" /><b style={{ color: 'var(--amber)' }}>{count('unanswered_calls')}</b><span>Patients with repeated missed calls</span></div>
        <div className="card stat"><Icon name="checkCircle" className="stat-icon green" /><b style={{ color: 'var(--green)' }}>{calls((r) => r.response === 'taken')}<small className="faint" style={{ fontSize: '1rem' }}> / {calls(() => true)}</small></b><span>Reminder calls today answered "taken"</span></div>
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: '0.5rem' }}>
          <h2 style={{ margin: 0 }}>Follow-up list</h2>
          <div className="row">
            {[['active', 'Open'], ['resolved', 'Resolved']].map(([v, l]) => (
              <button key={v} className={`small toggle ${status === v ? 'on' : ''}`} onClick={() => setStatus(v)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <ErrorBox error={error} />
        {loading && !data ? (
          <Loading />
        ) : data && data.flags.length === 0 ? (
          <Empty>No patients need follow-up right now.</Empty>
        ) : (
          <ul className="list">
            {data &&
              data.flags.map((f) => (
                <li key={f.id}>
                  <div className="row between" style={{ alignItems: 'flex-start' }}>
                    <div className="stack" style={{ gap: '0.25rem', flex: 1, minWidth: 240 }}>
                      <div className="row">
                        <FlagBadge type={f.type} />
                        {f.status === 'in_progress' && <span className="badge blue">In progress</span>}
                        <Link to={`/staff/patients/${f.patient_id}`}>
                          <b>{f.patient_name}</b>
                        </Link>
                        <span className="faint mono">{f.patient_id}</span>
                      </div>
                      <div>{f.details}</div>
                      <div className="faint" style={{ fontSize: '0.85rem' }}>
                        Raised {fmtDateTime(f.created_at)} · Age {f.age} · Speaks {LANG[f.preferred_language] || f.preferred_language}
                        {f.handled_by_name ? ` · Handled by ${f.handled_by_name}` : ''}
                      </div>
                      {f.resolution_note && <div className="alert ok" style={{ margin: '0.3rem 0 0' }}>{f.resolution_note}</div>}
                    </div>
                    {f.status !== 'resolved' && (
                      <div className="row">
                        <a className="btn small" href={`tel:${f.mobile}`}><Icon name="phone" size={15} /> {f.mobile}</a>
                        {f.status === 'open' && (
                          <button className="small" onClick={() => update(f, 'in_progress')}>
                            Start follow-up
                          </button>
                        )}
                        <button className="small primary" onClick={() => setResolving(f)}>
                          Resolve
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        )}
      </div>

      {resolving && (
        <Modal
          title={`Resolve: ${resolving.patient_name}`}
          onClose={() => setResolving(null)}
          footer={
            <>
              <button onClick={() => setResolving(null)}>Cancel</button>
              <button className="primary" disabled={note.trim().length < 3} onClick={() => update(resolving, 'resolved', note)}>
                Mark resolved
              </button>
            </>
          }
        >
          <Alert kind="warn">Do not advise an extra or double dose for a missed dose. Escalate medical questions to the doctor.</Alert>
          <label htmlFor="note">What follow-up was done?</label>
          <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called patient, she had been travelling. Reminded to continue as prescribed." />
        </Modal>
      )}
    </>
  );
}
