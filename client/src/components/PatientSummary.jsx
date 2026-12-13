import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Icon from './Icon';
import { Alert, useLoad } from './ui';
import { speak } from '../voice/speech';

/**
 * Doctor's at-a-glance history: why the patient came today, past visits and
 * diagnoses, current medicines, allergies and adherence. Always shows the
 * rule-built summary; adds an AI narrative when the server has AI assist on.
 */
const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const daysAgo = (iso) => {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};

/** Earlier consultations: reason, doctor, diagnosis, medicines. */
function Timeline({ entries, linkRx }) {
  const [all, setAll] = useState(false);
  if (!entries || !entries.length) return <p className="faint" style={{ margin: 0 }}>No earlier consultations on record — this is the first visit.</p>;
  const shown = all ? entries : entries.slice(0, 3);
  return (
    <>
      <ol className="consult-timeline">
        {shown.map((e, i) => (
          <li key={`${e.rxId || 'v'}-${i}`}>
            <div className="row between" style={{ gap: '0.4rem' }}>
              <b>{fmtDay(e.date)} <span className="faint" style={{ fontWeight: 500 }}>· {daysAgo(e.date)}</span></b>
              {e.doctor && <span className="faint text-sm">{e.doctor}</span>}
            </div>
            {e.reason && <div><span className="faint">Came for:</span> {e.reason}</div>}
            {e.diagnosis && <div><span className="faint">Diagnosis:</span> <b>{e.diagnosis}</b></div>}
            {e.medicines.length > 0 && (
              <div className="text-sm">
                <span className="faint">Given:</span> {e.medicines.join('; ')}
                {e.rxId && linkRx && <> · <Link to={`/doctor/prescriptions/${e.rxId}`}>#{e.rxId}</Link></>}
              </div>
            )}
          </li>
        ))}
      </ol>
      {entries.length > 3 && (
        <button type="button" className="small ghost" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${entries.length} consultations`}</button>
      )}
    </>
  );
}

export default function PatientSummary({ patientId, refreshKey, linkRx = true }) {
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
      <h3 style={{ margin: 'var(--space-3) 0 var(--space-2)' }}>Previous consultations</h3>
      <Timeline entries={(data.timeline || []).filter((e) => !(e.rxId == null && data.todayVisit && e.date === data.todayVisit.created_at))} linkRx={linkRx} />
      {ai.status && ai.status !== 'ok' && <p className="faint text-xs" style={{ marginBottom: 0 }}>{ai.message}</p>}
    </div>
  );
}
