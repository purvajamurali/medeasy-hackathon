import { api } from '../api';
import Icon from './Icon';
import { Alert, useLoad } from './ui';
import { speak } from '../voice/speech';

/**
 * Doctor's at-a-glance history: why the patient came today, past visits and
 * diagnoses, current medicines, allergies and adherence. Always shows the
 * rule-built summary; adds an AI narrative when the server has AI assist on.
 */
export default function PatientSummary({ patientId, refreshKey }) {
  const { data, error, loading, reload } = useLoad(() => api.get(`/patients/${patientId}/summary`), [patientId, refreshKey]);
  if (loading && !data) return <div className="card"><p className="faint">Preparing patient summary…</p></div>;
  if (error) return <div className="card"><Alert kind="warn">Summary unavailable: {error.message}</Alert></div>;
  const ai = data.ai || {};
  const lines = ai.status === 'ok' ? [ai.reasonForVisit && `Reason for visit: ${ai.reasonForVisit}`, ...(ai.points || [])].filter(Boolean) : data.rules;
  const readAloud = () => speak(lines.join('. '), { lang: 'en-IN', rate: 0.98 });

  return (
    <div className="card">
      <div className="row between">
        <div className="card-title" style={{ margin: 0 }}><Icon name="history" /> <h2 style={{ margin: 0 }}>Patient summary</h2></div>
        <div className="row">
          <span className="badge grey">{ai.status === 'ok' ? <><Icon name="sparkles" size={12} /> AI summary · from the record only</> : 'From the record'}</span>
          <button className="small" onClick={readAloud} title="Read the summary aloud"><Icon name="volume" size={16} /> Listen</button>
          <button className="small ghost" onClick={reload} aria-label="Refresh summary"><Icon name="refresh" size={16} /></button>
        </div>
      </div>
      {data.todayVisit ? (
        <div className="alert info" style={{ margin: 'var(--space-2) 0' }}>
          <Icon name="stethoscope" size={18} className="alert-icon" />
          <div><b>Came in today for:</b> {data.todayVisit.reason}</div>
        </div>
      ) : (
        <p className="faint" style={{ margin: 'var(--space-2) 0' }}>No reason for visit recorded today.</p>
      )}
      <ul className="tips" style={{ marginTop: 0 }}>
        {lines.filter((l) => !(data.todayVisit && l.startsWith('Today:'))).map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      {ai.status === 'ok' && (
        <details>
          <summary className="faint text-sm">Facts from the record</summary>
          <ul className="tips">{data.rules.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </details>
      )}
      {ai.status && ai.status !== 'ok' && <p className="faint text-xs" style={{ marginBottom: 0 }}>{ai.message}</p>}
    </div>
  );
}
