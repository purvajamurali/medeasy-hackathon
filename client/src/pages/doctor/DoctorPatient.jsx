import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { Empty, ErrorBox, Loading, StatusBadge, useLoad, useToast } from '../../components/ui';
import { doseLabel, fmtDate, frequencyLabel, TIMING_LABEL } from '../../format';
import Icon from '../../components/Icon';
import PatientSummary from '../../components/PatientSummary';
import VisitReason from '../../components/VisitReason';

const LANG = { en: 'English', hi: 'Hindi', ta: 'Tamil' };

export default function DoctorPatient() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api.get(`/patients/${id}`), [id]);
  const [editAllergy, setEditAllergy] = useState(null);
  const [summaryKey, setSummaryKey] = useState(0);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const p = data.patient;
  const a = data.adherence;
  const total = a.taken + a.later + a.help + a.missed;

  const saveAllergy = async () => {
    await api.put(`/patients/${p.id}/allergies`, { allergies: editAllergy.trim() || null });
    toast('Allergies updated');
    setEditAllergy(null);
    reload();
    setSummaryKey((k) => k + 1);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/doctor" className="back-link"><Icon name="back" size={16} /> Home</Link>
          <div className="faint mono">{p.id}</div>
          <h1>{p.name}</h1>
          <p className="muted">{p.age} y · {p.gender} · Speaks {LANG[p.preferred_language]} · Mobile {p.mobile}</p>
        </div>
        <Link className="btn primary big" to={`/doctor/prescribe/${p.id}?start=1`}><Icon name="mic" size={22} /> New voice prescription</Link>
      </div>
      <div className="grid side">
        <div className="stack">
        <PatientSummary patientId={p.id} refreshKey={summaryKey} />
        <div className="card">
          <h2>Prescription history</h2>
          {data.prescriptions.length === 0 && <Empty>No prescriptions yet.</Empty>}
          {data.prescriptions.map((rx) => (
            <div key={rx.id} className="card flat" style={{ marginTop: '0.6rem' }}>
              <div className="row between">
                <div><Link to={`/doctor/prescriptions/${rx.id}`}><b>#{rx.id}</b></Link> · {fmtDate(rx.created_at)} · {rx.diagnosis || 'No diagnosis recorded'}</div>
                <StatusBadge status={rx.status} />
              </div>
              <ul className="list" style={{ marginTop: '0.3rem' }}>
                {rx.items.map((it) => (
                  <li key={it.id} style={{ padding: 'var(--space-1) 0' }}>
                    <b>{it.medicine_name}</b> {it.strength} — {doseLabel(it)}, {frequencyLabel(it)}{it.timing ? `, ${TIMING_LABEL[it.timing].toLowerCase()}` : ''}, {it.duration_days} days
                  </li>
                ))}
              </ul>
              <div className="faint text-xs">By {rx.doctor_name}</div>
            </div>
          ))}
        </div>
        </div>
        <aside className="stack">
          <VisitReason patient={p} visits={data.visits || []} onSaved={() => { reload(); setSummaryKey((k) => k + 1); }} />
          <div className="card">
            <h3>Allergies</h3>
            {editAllergy === null ? (
              <div className="row between">
                <span className={p.allergies ? 'text-danger' : undefined} style={{ fontWeight: 600 }}>{p.allergies || 'None recorded'}</span>
                <button className="small" onClick={() => setEditAllergy(p.allergies || '')}>Edit</button>
              </div>
            ) : (
              <div className="stack">
                <input value={editAllergy} onChange={(e) => setEditAllergy(e.target.value)} placeholder="e.g. Penicillin, Sulfa" />
                <div className="row"><button className="small primary" onClick={saveAllergy}>Save</button><button className="small" onClick={() => setEditAllergy(null)}>Cancel</button></div>
              </div>
            )}
            <p className="faint text-sm" style={{ marginTop: 'var(--space-2)' }}>Used for automatic allergy checks during prescribing.</p>
          </div>
          <div className="card">
            <h3>Reminder adherence</h3>
            {total === 0 ? <p className="faint">No reminder calls yet.</p> : (
              <dl className="kv">
                <dt>Taken</dt><dd><b className="text-success">{a.taken}</b> of {total} ({Math.round((a.taken / total) * 100)}%)</dd>
                <dt>Remind later</dt><dd>{a.later}</dd>
                <dt>Asked for help</dt><dd>{a.help}</dd>
                <dt>Calls not answered</dt><dd className={a.missed ? 'text-warning' : undefined}>{a.missed}</dd>
              </dl>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
