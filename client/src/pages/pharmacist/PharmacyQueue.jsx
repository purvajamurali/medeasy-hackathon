import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { Empty, ErrorBox, Loading, StatusBadge, useLoad } from '../../components/ui';
import { fmtDateTime } from '../../format';

function Section({ title, rows, hint, nav }) {
  return (
    <div className="card">
      <h2>{title} <span className="faint">({rows.length})</span></h2>
      {hint && <p className="muted">{hint}</p>}
      {rows.length === 0 ? <Empty>None</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Rx</th><th>Patient</th><th>Doctor</th><th className="num">Medicines</th><th>Updated</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => nav(`/pharmacist/prescriptions/${r.id}`)}>
                  <td className="mono">#{r.id}{r.revision > 1 && <> <span className="badge blue">revision {r.revision}</span></>}</td>
                  <td><Link className="row-link" to={`/pharmacist/prescriptions/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.patient_name}</Link><div className="faint text-sm">{r.age} y · {r.gender} · <span className="mono">{r.patient_id}</span></div></td>
                  <td>{r.doctor_name}</td>
                  <td className="num">{r.item_count}</td>
                  <td>{fmtDateTime(r.updated_at)}</td>
                  <td><StatusBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function PharmacyQueue() {
  const nav = useNavigate();
  const { data, error, loading } = useLoad(() => api.get('/pharmacy/queue'), []);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Pharmacy</h1>
          <p className="muted">Only doctor-approved prescriptions appear here.</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {loading ? <Loading /> : (
        <div className="stack">
          <Section title="To verify & dispense" rows={data.toVerify} nav={nav} />
          <Section title="Recently dispensed" rows={data.dispensed} nav={nav} />
        </div>
      )}
    </>
  );
}
