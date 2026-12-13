import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { Alert, ErrorBox, Loading, Modal, StatusBadge, useLoad, useToast } from '../../components/ui';
import { doseLabel, fmtDateTime, frequencyLabel, TIMING_LABEL } from '../../format';
import Icon from '../../components/Icon';
import DoseClock, { PillGlyph } from '../../components/DoseClock';
import { MedicineLabels, PrescriptionSheet, PrintModal } from '../../components/Printables';
import { ColorTag, colorHex } from '../../colors';
import { listenOnce, recognitionSupported, SPEECH_LANG, speak, stopListening, stopSpeaking } from '../../voice/speech';
import { parsePharmacyCommand } from '../../voice/pharmacy';

const LANG_NAME = { ta: 'தமிழ்', hi: 'हिन्दी', en: 'English' };

/** What the pharmacist hears for one medicine (English, for checking). */
function lineFor(it, i) {
  const base = it.line_en || `${it.medicine_name} ${it.strength || ''}, ${doseLabel(it)}, ${frequencyLabel(it)}${it.timing ? `, ${TIMING_LABEL[it.timing].toLowerCase()}` : ''}, for ${it.duration_days} days`;
  return `Item ${i + 1}. ${base}. Quantity ${it.quantity ?? 'as per pack'}.`;
}

const STATUS = {
  pending: ['grey', 'Not checked'],
  verified: ['green', 'Verified'],
  unavailable: ['red', 'Unavailable'],
  clarification: ['amber', 'Needs clarification'],
};

export default function PharmacyPrescription() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api.get(`/pharmacy/prescriptions/${id}`), [id]);
  const [noteFor, setNoteFor] = useState(null); // { item, status }
  const [note, setNote] = useState('');
  const [dispensing, setDispensing] = useState(false);
  const [qty, setQty] = useState({});
  const [dNote, setDNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [labels, setLabels] = useState(false);
  // Listening: read-aloud and hands-free voice commands
  const [voiceOn, setVoiceOn] = useState(false);
  const [heard, setHeard] = useState('');
  const voiceRef = useRef(false);
  const latest = useRef({});
  useEffect(() => () => {
    voiceRef.current = false;
    stopListening();
    stopSpeaking();
  }, []);

  useEffect(() => {
    if (data) setQty(Object.fromEntries(data.prescription.items.map((i) => [i.id, i.quantity || ''])));
  }, [data]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const rx = data.prescription;
  const active = rx.status === 'approved';
  const allVerified = rx.items.every((i) => i.pharmacy_status === 'verified');
  const issues = rx.items.filter((i) => ['unavailable', 'clarification'].includes(i.pharmacy_status));

  const setStatus = async (item, status, n) => {
    try {
      await api.put(`/pharmacy/items/${item.id}`, { status, note: n });
      setNoteFor(null);
      setNote('');
      reload();
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return e.message;
    }
  };
  const flagDoctor = async () => {
    setBusy(true);
    try {
      await api.post(`/pharmacy/prescriptions/${rx.id}/request-clarification`, {});
      toast('Sent to the doctor for clarification');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const dispense = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/pharmacy/prescriptions/${rx.id}/dispense`, {
        items: rx.items.map((i) => ({ id: i.id, dispensed_qty: Number(qty[i.id]) })),
        note: dNote || undefined,
      });
      toast(`Dispensed. ${r.remindersScheduled} reminder calls scheduled.`);
      setDispensing(false);
      reload();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const patientLang = rx.preferred_language || 'en';
  const readAll = () => speak(`Prescription ${rx.id} for ${rx.patient_name}. ${rx.items.map(lineFor).join(' ')}`, { lang: 'en-IN', rate: 0.95 });
  // Counselling: read each medicine to the patient in their own language.
  const counsel = () => speak(rx.items.map((it) => it.line_local || it.line_en || it.medicine_name).join('. '), { lang: SPEECH_LANG[patientLang] || 'en-IN', rate: 0.9 });

  latest.current = { rx, active, allVerified, issues, setStatus, flagDoctor, readAll, counsel };

  const execute = async (cmd) => {
    const L = latest.current;
    const items = L.rx.items;
    if (!cmd) return speak('Sorry. Say a command like, item one verified.');
    const it = cmd.index !== undefined ? items[cmd.index] : null;
    const needsActive = ['verified', 'verify_all', 'unavailable', 'clarification', 'query_doctor', 'dispense'].includes(cmd.action);
    if (needsActive && !L.active) return speak('This prescription is not waiting for verification.');
    const enough = (x) => x.stock !== null && (x.quantity === null || x.stock >= x.quantity);
    switch (cmd.action) {
      case 'stop':
        voiceRef.current = false;
        return speak('Voice commands off.');
      case 'read':
        return speak(lineFor(it, cmd.index), { lang: 'en-IN', rate: 0.95 });
      case 'read_all':
        return L.readAll();
      case 'counsel':
        return L.counsel();
      case 'verified': {
        if (!enough(it)) return speak(`Not enough stock of ${it.medicine_name}. Say, item ${cmd.index + 1} unavailable.`);
        const ok = await L.setStatus(it, 'verified');
        return speak(ok === true ? `${it.medicine_name} verified.` : `Could not verify. ${ok}`);
      }
      case 'verify_all': {
        const todo = items.filter((x) => x.pharmacy_status !== 'verified' && enough(x));
        for (const x of todo) await L.setStatus(x, 'verified');
        const left = items.filter((x) => !enough(x)).map((x) => x.medicine_name);
        return speak(`${todo.length} verified.${left.length ? ` Not enough stock for ${left.join(' and ')}.` : ''}`);
      }
      case 'unavailable':
      case 'clarification': {
        const n = cmd.note && cmd.note.length >= 3 ? cmd.note : cmd.action === 'unavailable' ? `${it.medicine_name} ${it.strength || ''} not available (stock ${it.stock ?? 0}).` : 'Pharmacist needs clarification (spoken).';
        const ok = await L.setStatus(it, cmd.action, n);
        return speak(ok === true ? `${it.medicine_name} marked ${cmd.action === 'unavailable' ? 'unavailable' : 'for clarification'}.` : `Could not update. ${ok}`);
      }
      case 'query_doctor':
        if (!L.issues.length) return speak('No medicine is flagged yet.');
        await L.flagDoctor();
        return speak('Query sent to the doctor.');
      case 'dispense':
        if (!L.allVerified) return speak('Verify every medicine first.');
        setDispensing(true);
        return speak('Check the quantities on screen and confirm dispensing.');
      default:
        return undefined;
    }
  };

  const startVoice = async () => {
    voiceRef.current = true;
    setVoiceOn(true);
    await speak('Voice commands on. For example, say: item one verified.', { lang: 'en-IN' });
    let failures = 0;
    while (voiceRef.current) {
      const r = await listenOnce({ lang: 'en-IN', timeoutMs: 9000, onInterim: setHeard });
      if (!voiceRef.current) break;
      if (!r.text) {
        if (r.error && r.error !== 'no-speech' && ++failures >= 3) break; // mic blocked / unavailable
        continue;
      }
      failures = 0;
      setHeard(r.text);
      await execute(parsePharmacyCommand(r.text, latest.current.rx.items));
    }
    voiceRef.current = false;
    setVoiceOn(false);
  };
  const stopVoice = () => {
    voiceRef.current = false;
    stopListening();
    stopSpeaking();
    setVoiceOn(false);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/pharmacist" className="back-link"><Icon name="back" size={16} /> Pharmacy queue</Link>
          <h1>Prescription #{rx.id}</h1>
          <p className="muted">
            {rx.patient_name} · {rx.patient_age}y · {rx.patient_gender} · <span className="mono">{rx.patient_id}</span> · Prescribed by {rx.doctor_name} · Approved {fmtDateTime(rx.approved_at)}
          </p>
        </div>
        <StatusBadge status={rx.status} />
      </div>

      <Alert kind="info">Check each medicine against the prescription and stock. <b>Do not substitute medicines or change doses</b> — flag any issue to the doctor.</Alert>
      <div className={`card ${voiceOn ? 'dictation live' : ''}`}>
        <div className="row between">
          <div className="card-title" style={{ margin: 0 }}><Icon name="volume" /> <h3 style={{ margin: 0 }}>Listen & speak</h3></div>
          <div className="row">
            <button className="small" onClick={readAll}><Icon name="volume" size={16} /> Read prescription</button>
            <button className="small" onClick={counsel} title="Read the medicines to the patient in their language"><Icon name="globe" size={16} /> Counsel patient (<span lang={patientLang}>{LANG_NAME[patientLang] || patientLang}</span>)</button>
            <button className="small ghost" onClick={stopSpeaking} aria-label="Stop reading"><Icon name="stop" size={14} /></button>
            {recognitionSupported && (voiceOn ? (
              <button className="small danger" onClick={stopVoice}><Icon name="stop" size={14} /> Stop voice commands</button>
            ) : (
              <button className="small primary" onClick={startVoice}><Icon name="mic" size={16} /> Voice commands</button>
            ))}
          </div>
        </div>
        {voiceOn ? (
          <p className="text-sm" style={{ margin: 'var(--space-2) 0 0' }}>
            <span className="rec-dot" /> Listening… {heard ? <>Heard: “<b>{heard}</b>”</> : null}
            <span className="faint"> — try “item one verified”, “item two unavailable out of stock”, “read item three”, “verify all”, “counsel patient”, “send to doctor”, “dispense”, “stop listening”.</span>
          </p>
        ) : (
          <p className="faint text-sm" style={{ margin: 'var(--space-2) 0 0' }}>Hands busy? Turn on voice commands and say what you see. Dispensing still needs your tap to confirm.</p>
        )}
      </div>
      {rx.status === 'clarification_requested' && <Alert kind="warn">Waiting for the doctor: {rx.pharmacy_note}</Alert>}
      {['dispensed', 'completed', 'approved'].includes(rx.status) && (
        <div className="row" style={{ justifyContent: 'flex-end', marginBottom: '0.6rem' }}>
          <button onClick={() => setLabels(true)}><Icon name="printer" size={18} /> Print colour labels</button>
          <button onClick={() => setPrinting(true)}><Icon name="printer" size={17} /> Print patient sheet ({rx.preferred_language === 'ta' ? 'தமிழ்' : rx.preferred_language === 'hi' ? 'हिन्दी' : 'English'})</button>
        </div>
      )}
      {labels && (
        <PrintModal title="Colour labels for the medicines" onClose={() => setLabels(false)}>
          <MedicineLabels rx={rx} />
        </PrintModal>
      )}
      {printing && (
        <PrintModal title="Patient medicine sheet" onClose={() => setPrinting(false)}>
          <PrescriptionSheet rx={rx} />
        </PrintModal>
      )}
      {rx.status === 'dispensed' && <Alert kind="ok">Dispensed {fmtDateTime(rx.dispensed_at)} by {rx.dispensed_by_name}. Patient reminder calls are active.{rx.pharmacy_note ? ` Note: ${rx.pharmacy_note}` : ''}</Alert>}

      <div className="stack">
        {rx.items.map((it) => {
          const st = STATUS[it.pharmacy_status];
          const enough = it.stock !== null && (it.quantity === null || it.stock >= it.quantity);
          return (
            <div key={it.id} className="card color-coded" style={{ '--c': colorHex(it.color_code) || 'var(--color-line)' }}>
              <div className="row between" style={{ alignItems: 'flex-start' }}>
                <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                  <PillGlyph name={it.medicine_name} unit={it.dose_unit} size={40} color={colorHex(it.color_code)} />
                  <div>
                  <h3 style={{ marginBottom: '0.2rem' }}>{it.medicine_name} {it.strength}</h3>
                  <div>{doseLabel(it)} · {frequencyLabel(it)}{it.timing ? ` · ${TIMING_LABEL[it.timing]}` : ''} · {it.duration_days} days</div>
                  {it.instructions && <div className="faint">{it.instructions}</div>}
                  {it.color_code && (
                    <div className="row" style={{ marginTop: '0.4rem' }}>
                      <ColorTag code={it.color_code} big />
                      <span className="faint text-sm">Stick this colour label on the strip / bottle — the patient's app shows the same colour.</span>
                    </div>
                  )}
                  </div>
                </div>
                <div className="stack" style={{ alignItems: 'flex-end' }}>
                  <div className="row">
                    <button className="small ghost icon-btn" onClick={() => speak(lineFor(it, rx.items.indexOf(it)), { lang: 'en-IN', rate: 0.95 })} aria-label={`Read ${it.medicine_name} aloud`} title="Read aloud"><Icon name="volume" size={16} /></button>
                    <span className={`badge ${st[0]}`}>{st[1]}</span>
                  </div>
                  <DoseClock item={it} size="sm" />
                </div>
              </div>
              <dl className="kv" style={{ marginTop: '0.6rem' }}>
                <dt>Quantity required</dt><dd><b>{it.quantity ?? 'as per pack'}</b>{it.dispensed_qty ? ` · dispensed ${it.dispensed_qty}` : ''}</dd>
                <dt>Stock ({it.strength})</dt>
                <dd>
                  {it.stock === null ? <span className="badge red">Not stocked</span> : <span className={`badge ${enough ? 'green' : 'red'}`}>{it.stock} in stock</span>}
                  {it.inventory.length > 1 && <span className="faint" style={{ marginLeft: 8 }}>Other strengths: {it.inventory.filter((s) => s.strength !== it.strength).map((s) => `${s.strength} (${s.stock_qty})`).join(', ')}</span>}
                </dd>
                {it.pharmacy_note && <><dt>Note to doctor</dt><dd>{it.pharmacy_note}</dd></>}
              </dl>
              {active && (
                <div className="row" style={{ marginTop: '0.7rem' }}>
                  <button className={`small ${it.pharmacy_status === 'verified' ? 'success' : ''}`} onClick={() => setStatus(it, 'verified')} disabled={!enough} aria-label="Verified"><Icon name="check" size={15} stroke={3} /> Verified</button>
                  <button className="small danger" onClick={() => { setNoteFor({ item: it, status: 'unavailable' }); setNote(enough ? '' : `${it.medicine_name} ${it.strength} out of stock (${it.stock ?? 0} available).`); }}>Unavailable</button>
                  <button className="small" onClick={() => { setNoteFor({ item: it, status: 'clarification' }); setNote(''); }}>Needs clarification</button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {active && (
        <div className="card row between" style={{ marginTop: '1rem' }}>
          <span className="muted">{allVerified ? 'All medicines verified.' : issues.length ? `${issues.length} medicine(s) flagged.` : 'Verify every medicine to dispense.'}</span>
          <div className="row">
            <button onClick={flagDoctor} disabled={!issues.length || busy}>Send query to doctor</button>
            <button className="primary" onClick={() => setDispensing(true)} disabled={!allVerified || busy}>Confirm dispensing</button>
          </div>
        </div>
      )}

      {noteFor && (
        <Modal title={noteFor.status === 'unavailable' ? 'Mark as unavailable' : 'Needs clarification'} onClose={() => setNoteFor(null)} footer={<><button onClick={() => setNoteFor(null)}>Cancel</button><button className="primary" disabled={note.trim().length < 3} onClick={() => setStatus(noteFor.item, noteFor.status, note)}>Save</button></>}>
          <p>{noteFor.item.medicine_name} {noteFor.item.strength}</p>
          <label>Note for the doctor</label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Describe the issue. The doctor decides any change." />
        </Modal>
      )}

      {dispensing && (
        <Modal title="Confirm medicines dispensed" onClose={() => setDispensing(false)} footer={<><button onClick={() => setDispensing(false)}>Back</button><button className="primary" onClick={dispense} disabled={busy}>Dispense & start reminders</button></>}>
          <p className="muted">Record what was actually handed to the patient. Dispensing date is recorded automatically.</p>
          {rx.items.map((it) => (
            <div key={it.id} className="row between" style={{ marginBottom: '0.5rem' }}>
              <span>{it.medicine_name} {it.strength} <span className="faint">(prescribed {it.quantity ?? '—'})</span></span>
              <input type="number" min="1" max={it.quantity || undefined} style={{ width: 100 }} value={qty[it.id] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [it.id]: e.target.value }))} />
            </div>
          ))}
          <label>Note {rx.items.some((i) => i.quantity && Number(qty[i.id]) < i.quantity) && <span className="text-danger">(required for partial supply)</span>}</label>
          <input value={dNote} onChange={(e) => setDNote(e.target.value)} placeholder="e.g. Remaining 30 tablets on 15 Dec" />
        </Modal>
      )}
    </>
  );
}
