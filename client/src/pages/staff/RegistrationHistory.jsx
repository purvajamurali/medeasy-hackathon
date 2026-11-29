import { Link } from 'react-router-dom';
import { api } from '../../api';
import { ErrorBox, Loading, useLoad } from '../../components/ui';
import { fmtDateTime } from '../../format';

const LABEL = { registered: ['green', 'Registered'], updated: ['blue', 'Updated'], pin_reset: ['grey', 'PIN reset'] };

export default function RegistrationHistory() {
  const { data, error, loading } = useLoad(() => api.get('/patients/registrations/history'), []);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Registration history</h1>
          <p className="muted">New registrations and every change to patient details.</p>
        </div>
      </div>
      <div className="card">
        <ErrorBox error={error} />
        {loading ? <Loading /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Action</th><th>Patient</th><th>Fields changed</th><th>By</th></tr></thead>
              <tbody>
                {data.history.map((h) => (
                  <tr key={h.id}>
                    <td>{fmtDateTime(h.changed_at)}</td>
                    <td><span className={`badge ${LABEL[h.action][0]}`}>{LABEL[h.action][1]}</span></td>
                    <td><Link to={`/staff/patients/${h.patient_id}`}>{h.patient_name}</Link> <span className="faint mono">{h.patient_id}</span></td>
                    <td>{h.action === 'updated' && h.changes ? Object.keys(h.changes).join(', ') : '—'}</td>
                    <td>{h.changed_by_name || 'system'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
