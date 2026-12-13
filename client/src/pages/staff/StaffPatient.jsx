import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Alert, CallStatus, Empty, ErrorBox, FlagBadge, Loading, Modal, useLoad, useToast } from '../../components/ui';
import { fmtDateTime, SLOT_LABEL } from '../../format';
import { DemographicFields } from './RegisterPatient';
import Icon from '../../components/Icon';
import VisitReason from '../../components/VisitReason';
import { PatientCard, PrintModal } from '../../components/Printables';

const FIELD = { name: 'Name', age: 'Age', gender: 'Gender', mobile: 'Mobile', address: 'Address', preferred_language: 'Language' };

export default function StaffPatient() {
  const { id } = useParams();
  const { meta } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api.get(`/patients/${id}`), [id]);
  const [form, setForm] = useState(null);
  const [pin, setPin] = useState(null);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (data) {
      const p = data.patient;
      setForm({ name: p.name, age: String(p.age), gender: p.gender, mobile: p.mobile, address: p.address, preferred_language: p.preferred_language });
    }
  }, [data]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const p = data.patient;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = form && Object.keys(form).some((k) => String(form[k]) !== String(p[k]));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put(`/patients/${p.id}`, { ...form, age: Number(form.age) });
      toast('Details updated');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const resetPin = async () => {
    const r = await api.post(`/patients/${p.id}/reset-pin`);
    setPin(r.pin);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <div className="faint mono">{p.id}</div>
          <h1>{p.name}</h1>
          <p className="muted">
            {p.age} y · {p.gender} · Consent recorded {fmtDateTime(p.consent_at)}
          </p>
        </div>
        <div className="row">
          <a className="btn" href={`tel:${p.mobile}`}><Icon name="phone" size={17} /> Call</a>
          <button onClick={() => setPrinting(true)}><Icon name="printer" size={17} /> Print card</button>
          <button onClick={resetPin}><Icon name="refresh" size={17} /> Reset app PIN</button>
        </div>
      </div>

      <div className="grid side">
        <div className="stack">
          <form className="card" onSubmit={save}>
            <h2>Demographic & contact details</h2>
            <Alert kind="info">Hospital staff can edit registration details. Prescriptions are managed by doctors only.</Alert>
            {form && <DemographicFields form={form} set={set} languages={meta.languages || []} />}
            <button className="primary" disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save changes'}</button>
          </form>

          <div className="card">
            <h2>Reminder calls</h2>
            {data.upcoming.length > 0 && (
              <p className="muted">
                Next: {data.upcoming.map((u) => `${SLOT_LABEL[u.slot]} ${fmtDateTime(u.scheduled_at)}`).slice(0, 3).join(' · ')}
              </p>
            )}
            {data.calls.length === 0 ? (
              <Empty>No reminder calls yet. Calls start after the pharmacy dispenses an approved prescription.</Empty>
            ) : (
              <table className="table">
                <thead><tr><th>When</th><th>Slot</th><th>Attempt</th><th>Outcome</th><th>Channel</th></tr></thead>
                <tbody>
                  {data.calls.map((c) => (
                    <tr key={c.id}>
                      <td>{fmtDateTime(c.scheduled_at)}</td>
                      <td>{SLOT_LABEL[c.slot]}{c.kind !== 'scheduled' && <span className="faint"> ({c.kind})</span>}</td>
                      <td>{c.attempt}</td>
                      <td><CallStatus status={c.status} response={c.response} /></td>
                      <td>{c.response_channel || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <aside className="stack">
          <VisitReason patient={data.patient} visits={data.visits || []} onSaved={reload} />
          <div className="card">
            <h3>Follow-up flags</h3>
            {data.flags.length === 0 ? <p className="faint">None</p> : (
              <ul className="list">
                {data.flags.map((f) => (
                  <li key={f.id}>
                    <div className="row"><FlagBadge type={f.type} /><span className="badge grey">{f.status.replace('_', ' ')}</span></div>
                    <div style={{ marginTop: 'var(--space-1)' }}>{f.details}</div>
                    <div className="faint text-xs">{fmtDateTime(f.created_at)}</div>
                  </li>
                ))}
              </ul>
            )}
            <Link to="/staff/followup">Open follow-up dashboard →</Link>
          </div>
          <div className="card">
            <h3>Registration history</h3>
            <ul className="list">
              {data.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <b>{h.action === 'registered' ? 'Registered' : h.action === 'pin_reset' ? 'App PIN reset' : 'Details updated'}</b> · {fmtDateTime(h.changed_at)}
                  <div className="faint">by {h.changed_by_name || 'system'}</div>
                  {h.changes && h.action === 'updated' && (
                    <div style={{ marginTop: '0.2rem' }}>
                      {Object.entries(h.changes).map(([k, [a, b]]) => (
                        <div key={k}>{FIELD[k] || k}: <s className="faint">{String(a)}</s> → {String(b)}</div>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {printing && (
        <PrintModal title="Patient card" onClose={() => setPrinting(false)}>
          <PatientCard patient={p} />
        </PrintModal>
      )}
      {pin && (
        <Modal title="New app PIN" onClose={() => setPin(null)}>
          <div className="idcard"><div className="pid">{p.id}</div><div className="pin">{pin}</div></div>
          <p className="muted" style={{ marginTop: '0.75rem' }}>Share this PIN with the patient. It will not be shown again.</p>
        </Modal>
      )}
    </>
  );
}
