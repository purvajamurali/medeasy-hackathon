import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { Alert, ErrorBox, Loading, Modal, StatusBadge, useLoad, useToast } from '../../components/ui';
import { doseLabel, fmtDateTime, frequencyLabel, TIMING_LABEL } from '../../format';
import Icon from '../../components/Icon';
import DoseClock, { PillGlyph } from '../../components/DoseClock';
import { PrescriptionSheet, PrintModal } from '../../components/Printables';

const PH = { pending: ['grey', 'Not yet checked'], verified: ['green', 'Verified'], unavailable: ['red', 'Unavailable'], clarification: ['amber', 'Needs clarification'] };

export function RxTable({ rx, showPharmacy = true }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th>Medicine</th><th>Dose</th><th>When</th><th>Food</th><th>Days</th><th>Qty</th>{showPharmacy && <th>Pharmacy</th>}</tr>
        </thead>
        <tbody>
          {rx.items.map((it) => (
            <tr key={it.id}>
              <td>
                <div className="row" style={{ flexWrap: 'nowrap', gap: '0.5rem' }}>
                  <PillGlyph name={it.medicine_name} unit={it.dose_unit} size={28} />
                  <div><b>{it.medicine_name}</b> {it.strength}{it.instructions && <div className="faint" style={{ fontSize: '0.85rem' }}>{it.instructions}</div>}</div>
                </div>
              </td>
              <td>{doseLabel(it)}</td>
              <td><DoseClock item={{ ...it, timing: null }} size="sm" /><div className="faint" style={{ fontSize: '0.78rem' }}>{frequencyLabel(it)}</div></td>
              <td>{it.timing ? TIMING_LABEL[it.timing] : '—'}</td>
              <td>{it.duration_days}</td>
              <td>{it.dispensed_qty ?? it.quantity ?? '—'}</td>
              {showPharmacy && (
                <td>
                  <span className={`badge ${PH[it.pharmacy_status][0]}`}>{PH[it.pharmacy_status][1]}</span>
                  {it.pharmacy_note && <div style={{ fontSize: '0.85rem', marginTop: '0.2rem' }}>{it.pharmacy_note}</div>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DoctorPrescription() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api.get(`/prescriptions/${id}`), [id]);
  const [cancel, setCancel] = useState(null);
  const [printing, setPrinting] = useState(false);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const rx = data.prescription;
  const editable = ['pending_approval', 'clarification_requested'].includes(rx.status);
  const pendingFlags = rx.items.reduce((a, i) => a + (i.unresolved || []).length, 0);

  const approve = async () => {
    try {
      await api.post(`/prescriptions/${rx.id}/approve`);
      toast('Approved and sent to pharmacy');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const doCancel = async () => {
    try {
      await api.post(`/prescriptions/${rx.id}/cancel`, { reason: cancel });
      toast('Prescription cancelled; reminders stopped');
      setCancel(null);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <Link to={`/doctor/patients/${rx.patient_id}`} className="back-link"><Icon name="back" size={16} /> {rx.patient_name}</Link>
          <h1>Prescription #{rx.id}</h1>
          <p className="muted">{rx.patient_name} · {rx.patient_age}y · {rx.diagnosis || 'No diagnosis'} · Revision {rx.revision}</p>
        </div>
        <StatusBadge status={rx.status} />
      </div>
      {rx.status === 'clarification_requested' && <Alert kind="error"><b>Pharmacy query:</b> {rx.pharmacy_note}</Alert>}
      {rx.status === 'pending_approval' && <Alert kind="warn">Saved but <b>not approved</b>. It will not reach the pharmacy until you approve it.</Alert>}
      <div className="card">
        <RxTable rx={rx} />
        <dl className="kv" style={{ marginTop: '1rem' }}>
          <dt>Created</dt><dd>{fmtDateTime(rx.created_at)} by {rx.doctor_name}</dd>
          {rx.approved_at && <><dt>Approved</dt><dd>{fmtDateTime(rx.approved_at)}</dd></>}
          {rx.dispensed_at && <><dt>Dispensed</dt><dd>{fmtDateTime(rx.dispensed_at)} by {rx.dispensed_by_name}</dd></>}
          {rx.transcript && <><dt>Dictation</dt><dd className="raw">“{rx.transcript}”</dd></>}
        </dl>
        <div className="row" style={{ marginTop: '1rem' }}>
          {editable && <Link className="btn" to={`/doctor/prescribe/${rx.patient_id}?rx=${rx.id}`}><Icon name="edit" size={17} /> Review / edit</Link>}
          {['approved', 'dispensed', 'completed'].includes(rx.status) && <button onClick={() => setPrinting(true)}><Icon name="printer" size={17} /> Print prescription</button>}
          {rx.status === 'pending_approval' && (
            <button className="primary" onClick={approve} disabled={pendingFlags > 0} title={pendingFlags ? 'Open review to resolve highlighted fields' : ''}>
              Approve & send to pharmacy
            </button>
          )}
          {!['completed', 'cancelled'].includes(rx.status) && <button className="danger" onClick={() => setCancel('')}>{rx.status === 'dispensed' ? 'Stop medicines' : 'Cancel'}</button>}
        </div>
        {pendingFlags > 0 && rx.status === 'pending_approval' && <p className="faint" style={{ marginTop: '0.5rem' }}>{pendingFlags} field(s) still need review before approval.</p>}
      </div>
      {printing && (
        <PrintModal title="Prescription" onClose={() => setPrinting(false)}>
          <PrescriptionSheet rx={rx} />
        </PrintModal>
      )}
      {cancel !== null && (
        <Modal title="Cancel prescription" onClose={() => setCancel(null)} footer={<><button onClick={() => setCancel(null)}>Back</button><button className="danger solid" disabled={cancel.trim().length < 3} onClick={doCancel}>Cancel prescription</button></>}>
          <p>Any scheduled reminder calls will be stopped.</p>
          <label>Reason</label>
          <input value={cancel} onChange={(e) => setCancel(e.target.value)} autoFocus />
        </Modal>
      )}
    </>
  );
}
