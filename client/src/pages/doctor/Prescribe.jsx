import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Alert, ErrorBox, Loading, Modal, useLoad, useToast } from '../../components/ui';
import { readBack } from '../../format';
import { openMicrophone, speak, speechEngineName, stopSpeaking, useMicLevel, useSpeechRecognition, voiceReady, voiceUnavailableReason } from '../../voice/speech';
import RxItemEditor, { itemBlocking } from './RxItemEditor';
import Icon from '../../components/Icon';
import MicButton from '../../components/MicButton';

const PROMPT = 'Dictate the prescription, or type it below.';
const SAMPLES = [
  ['Tamil–English', 'Tablet Metformin 500 mg, oru maathirai, kaalai iravu saapattukku appuram, 30 naal. Next, Amlodipine 5 mg once daily morning for 30 days.'],
  ['Hindi–English', 'Tab Telma 40 mg ek goli subah khane se pehle 30 din, aur Pantoprazole 40 mg ek goli khali pet roz subah 14 din'],
  ['English', 'Paracetamol 650 mg one tablet thrice daily after food for 3 days, then Cetirizine 10 mg one tablet at bedtime for 5 days'],
];
const LANGS = [
  ['en-IN', 'English (India)'],
  ['hi-IN', 'हिन्दी / Hinglish'],
  ['ta-IN', 'தமிழ் / Tanglish'],
];
const CONFIRM_WORDS = /\b(confirm|confirmed|correct|yes|right|ok|okay|sahi|haan|theek|seri|sari|aamaa|aama)\b|சரி|ஆமாம்|सही|हाँ/i;
const EDIT_WORDS = /\b(edit|change|no|wrong|galat|nahi|illa|maattru)\b|இல்லை|बदल|गलत/i;

function calcQuantity(it) {
  if (!it.dose_qty || !it.duration_days || it.frequency === 'SOS' || !['tablet', 'capsule', 'sachet'].includes(it.dose_unit)) return null;
  const n = (it.slots || []).length;
  if (!n) return null;
  const days = it.frequency === 'WEEKLY' ? Math.ceil(it.duration_days / 7) : it.duration_days;
  return Math.ceil(it.dose_qty * n * days);
}

const blankItem = () => ({ medicine_id: null, medicine_name: '', strength: '', dose_qty: null, dose_unit: null, frequency: null, slots: [], timing: null, duration_days: null, instructions: '', flags: [], confirmed: [] });

export default function Prescribe() {
  const { patientId } = useParams();
  const [params] = useSearchParams();
  const rxParam = params.get('rx');
  const nav = useNavigate();
  const toast = useToast();
  const { meta } = useAuth();
  const patientQ = useLoad(() => api.get(`/patients/${patientId}`), [patientId]);
  const formQ = useLoad(() => api.get('/formulary'), []);
  const [speechLang, setSpeechLang] = useState('en-IN');
  const sr = useSpeechRecognition({ lang: speechLang, continuous: true, purpose: 'dictation' }); // Wispr Flow
  const [stream, setStream] = useState(null);
  const level = useMicLevel(stream);
  const [transcript, setTranscript] = useState('');
  const [confidence, setConfidence] = useState(null);
  const [items, setItems] = useState([]);
  const [diagnosis, setDiagnosis] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [failures, setFailures] = useState(0);
  const [notice, setNotice] = useState(null);
  const [rx, setRx] = useState(null);
  const [saving, setSaving] = useState(false);
  const [blocking, setBlocking] = useState(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [readingIdx, setReadingIdx] = useState(null);
  const prompted = useRef(false);
  const autoStarted = useRef(false);
  const [engineWarnings, setEngineWarnings] = useState([]);

  // Editing an existing pending / queried prescription
  useEffect(() => {
    if (!rxParam) return;
    api.get(`/prescriptions/${rxParam}`).then((r) => {
      setRx(r.prescription);
      setItems(r.prescription.items);
      setDiagnosis(r.prescription.diagnosis || '');
      setTranscript(r.prescription.transcript || '');
    });
  }, [rxParam]);

  useEffect(() => () => {
    stopSpeaking();
    if (stream) stream.getTracks().forEach((t) => t.stop());
  }, [stream]);

  if (patientQ.loading || formQ.loading) return <Loading />;
  if (patientQ.error) return <ErrorBox error={patientQ.error} />;
  const patient = patientQ.data.patient;
  const formulary = formQ.data ? formQ.data.medicines : [];
  const editable = !rx || ['pending_approval', 'clarification_requested'].includes(rx.status);

  const startDictation = async () => {
    setNotice(null);
    if (!prompted.current) {
      prompted.current = true;
      await speak(PROMPT, { lang: 'en-IN' });
    }
    const s = await openMicrophone();
    setStream(s);
    const res = await sr.start({ lang: speechLang, keep: false, stream: s, purpose: 'dictation' });
    if (s) s.getTracks().forEach((t) => t.stop());
    setStream(null);
    const text = res.text.trim();
    if (!text && res.error) {
      setNotice({ kind: 'error', text: `${res.error} You can type the dictation below instead.` });
      return;
    }
    if (!text) {
      const n = failures + 1;
      setFailures(n);
      setNotice({ kind: 'warn', text: 'I did not catch that. Please repeat, speaking close to the microphone.' });
      speak('I did not catch that. Please repeat.');
      return;
    }
    const merged = `${transcript} ${text}`.trim();
    setTranscript(merged);
    setConfidence(res.confidence);
    extract(text, res.confidence);
  };

  // Arriving from the voice-first doctor home: start listening straight away.
  if (params.get('start') === '1' && !rxParam && !autoStarted.current && voiceReady()) {
    autoStarted.current = true;
    setTimeout(() => startDictation().catch(() => {}), 450);
  }

  const extract = async (text = transcript, conf = confidence) => {
    if (!text.trim()) return;
    setExtracting(true);
    try {
      const r = await api.post('/prescriptions/extract', { patientId, transcript: text, speechConfidence: conf ?? undefined });
      setEngineWarnings(r.warnings || []);
      if (r.unclear || !r.items.length) {
        const n = failures + 1;
        setFailures(n);
        const msg = r.message || 'I could not understand the prescription clearly. Please repeat.';
        setNotice({ kind: 'warn', text: msg });
        speak(msg);
        return;
      }
      setFailures(0);
      const next = r.items.map((it) => ({ ...it, quantity: calcQuantity(it) }));
      setItems((cur) => [...cur.filter((c) => c.medicine_name || c.strength), ...next]);
      const issues = next.reduce((a, it) => a + itemBlocking(it).length, 0);
      setNotice({ kind: issues ? 'warn' : 'ok', text: `${next.length} medicine${next.length > 1 ? 's' : ''} extracted.${issues ? ` ${issues} highlighted field${issues > 1 ? 's' : ''} need your review — nothing has been guessed.` : ''}` });
    } catch (e) {
      setNotice({ kind: 'error', text: e.message });
    } finally {
      setExtracting(false);
    }
  };

  const updateItem = (i, it) => setItems((cur) => cur.map((x, j) => (j === i ? { ...it, quantity: calcQuantity(it) } : x)));
  const removeItem = (i) => setItems((cur) => cur.filter((_, j) => j !== i));

  /** Doctor voice flow: read back -> "Confirm" or "Edit". Confirm resolves warnings only; errors need explicit edits. */
  const doReadBack = async (item) => {
    const idx = items.indexOf(item);
    setReadingIdx(idx);
    await speak(readBack(item), { lang: 'en-IN', rate: 0.95 });
    let answer = null;
    if (voiceReady()) {
      const r = await sr.start({ lang: 'en-IN', continuous: false, timeoutMs: 6000, purpose: 'confirm' });
      if (CONFIRM_WORDS.test(r.text)) answer = 'confirm';
      else if (EDIT_WORDS.test(r.text)) answer = 'edit';
    }
    setReadingIdx(null);
    if (answer) applyReadBack(idx, answer);
    else setReadingIdx(idx); // show buttons
  };
  const applyReadBack = (idx, answer) => {
    setReadingIdx(null);
    if (answer === 'edit') {
      toast('Edit the highlighted fields, then read back again.');
      return;
    }
    const it = items[idx];
    const warnFields = itemBlocking(it).filter((f) => f.level === 'warning').map((f) => f.field);
    const errors = itemBlocking(it).filter((f) => f.level === 'error');
    updateItem(idx, { ...it, confirmed: [...new Set([...(it.confirmed || []), ...warnFields])] });
    if (errors.length) {
      speak('Some details are missing. Please complete the highlighted fields.');
      toast(`${errors.length} required field(s) still need input`, 'error');
    } else toast('Confirmed');
  };

  const save = async () => {
    setSaving(true);
    setBlocking(null);
    try {
      const body = { diagnosis, transcript, speechLang, engine: meta.extractionEngine, items };
      const r = rx ? await api.put(`/prescriptions/${rx.id}`, body) : await api.post('/prescriptions', { ...body, patientId });
      setRx(r.prescription);
      setItems(r.prescription.items);
      toast('Saved as pending — not yet sent to pharmacy');
      return r.prescription;
    } catch (e) {
      toast(e.message, 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const approve = async () => {
    setConfirmApprove(false);
    const saved = await save();
    if (!saved) return;
    try {
      await api.post(`/prescriptions/${saved.id}/approve`);
      toast('Approved and sent to pharmacy');
      nav(`/doctor/prescriptions/${saved.id}`);
    } catch (e) {
      if (e.status === 422) setBlocking(e.body.blocking);
      toast(e.message, 'error');
    }
  };

  const totalOpen = items.reduce((a, it) => a + itemBlocking(it).length, 0);

  return (
    <>
      <datalist id="formulary-names">{formulary.map((m) => <option key={m.id} value={m.name}>{m.form}</option>)}</datalist>
      <div className="page-head">
        <div>
          <Link to={`/doctor/patients/${patient.id}`} className="back-link"><Icon name="back" size={16} /> {patient.name}</Link>
          <h1>{rx ? `Prescription #${rx.id}` : 'New prescription'}</h1>
          <p className="muted">
            {patient.name} · {patient.age}y · {patient.gender} · <span className="mono">{patient.id}</span> · Allergies: <b className={patient.allergies ? 'text-danger' : undefined}>{patient.allergies || 'none recorded'}</b>
          </p>
        </div>
        {rx && <span className="badge amber">{rx.status === 'clarification_requested' ? 'Pharmacy query' : 'Pending approval'}</span>}
      </div>

      {rx && rx.status === 'clarification_requested' && rx.pharmacy_note && (
        <Alert kind="warn"><b>Pharmacy query:</b> {rx.pharmacy_note}. Revise the prescription and approve again — the pharmacist cannot change medicines or doses.</Alert>
      )}

      {editable && (
        <div className={`card dictation ${sr.listening ? 'live' : ''}`}>
          <div className="prompt" style={{ marginBottom: '0.8rem' }}>
            <Icon name="mic" size={18} /> {PROMPT}
            <button className="small ghost icon-btn" onClick={() => speak(PROMPT)} aria-label="Play prompt"><Icon name="volume" size={18} /></button>
          </div>
          <div className="dictate-row">
            <MicButton listening={sr.listening} level={level} onStart={startDictation} onStop={sr.stop} disabled={!voiceReady() || extracting || sr.transcribing} label={sr.transcribing ? `Transcribing with ${speechEngineName()}…` : 'Tap to dictate'} />
            <div className="stack" style={{ gap: '0.45rem', flex: 1, minWidth: 240 }}>
              <label style={{ margin: 0 }}>Speech language <span className="faint" style={{ fontWeight: 500 }}>· mixed-language dictation supported</span></label>
              <div className="seg">
                {LANGS.map(([v, l]) => (
                  <button key={v} type="button" className={speechLang === v ? 'on' : ''} onClick={() => setSpeechLang(v)} disabled={sr.listening}>
                    {l}
                  </button>
                ))}
              </div>
              {sr.listening && level > 0.65 && <div className="noise-warn"><Icon name="alert" size={16} /> Very loud or noisy — move closer to the microphone</div>}
              {!voiceReady() && <Alert kind="info">{voiceUnavailableReason()} Type or paste the dictation below.</Alert>}
            </div>
          </div>
          <div className="field" style={{ marginTop: '0.8rem' }}>
            <label>Dictation transcript (editable)</label>
            {sr.listening || sr.transcribing ? (
              <div className="transcript card flat" aria-live="polite">
                {transcript} {sr.finalText}{' '}
                <span className="interim">
                  {sr.interim || (sr.transcribing ? `Transcribing with ${speechEngineName()}…` : 'Listening… tap the mic when you finish, or pause for 4 seconds.')}
                </span>
              </div>
            ) : (
              <textarea value={transcript} onChange={(e) => { setTranscript(e.target.value); setConfidence(null); }} placeholder="Dictate with the microphone, or type here, e.g. “Metformin 500 mg one tablet twice daily after food for 30 days”" />
            )}
          </div>
          <div className="row between">
            <div className="row">
              <span className="faint text-sm"><Icon name="sparkles" size={15} /> Try a sample:</span>
              {SAMPLES.map(([l, t]) => (
                <button key={l} className="small" onClick={() => { setTranscript(t); setConfidence(null); }}>{l}</button>
              ))}
            </div>
            <div className="row">
              <span className="engine-chip" title="Speech-to-text engine">
                <Icon name="mic" size={14} /> Speech: {speechEngineName()}
              </span>
              <span className="engine-chip" title={meta.aiKey === 'not_set' ? 'Set ANTHROPIC_API_KEY to enable the AI engine' : ''}>
                <Icon name="shield" size={14} />{' '}
                {meta.extractionEngine === 'claude' ? 'Claude AI + safety rules' : meta.aiKey === 'not_set' ? 'AI key not set — using offline rules' : 'Offline rules engine'}
              </span>
              <button className="primary" onClick={() => extract()} disabled={!transcript.trim() || extracting || sr.listening || sr.transcribing}>
                <Icon name="sparkles" size={18} /> {extracting ? 'Structuring…' : 'Convert to prescription'}
              </button>
            </div>
          </div>
          {notice && <div style={{ marginTop: '0.8rem' }}><Alert kind={notice.kind}>{notice.text}</Alert></div>}
          {engineWarnings.map((w) => <Alert key={w.code} kind="warn">{w.message}</Alert>)}
          {failures >= 3 && (
            <Alert kind="info">Voice recognition is struggling (background noise or accent). Type the dictation above, or add medicines manually below.</Alert>
          )}
        </div>
      )}

      <div className="card">
        <div className="row between" style={{ marginBottom: '0.6rem' }}>
          <h2 style={{ margin: 0 }}>Review prescription</h2>
          {items.length > 0 && (totalOpen ? <span className="badge amber">{totalOpen} field{totalOpen > 1 ? 's' : ''} to review</span> : <span className="badge green">All fields reviewed</span>)}
        </div>
        <div className="field">
          <label>Diagnosis / indication</label>
          <input value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} disabled={!editable} placeholder="e.g. Type 2 diabetes mellitus" />
        </div>
        {items.length === 0 && <p className="faint">Dictate or type a prescription above, or add a medicine manually.</p>}
        {items.map((it, i) => (
          <div key={i}>
            <RxItemEditor item={it} index={i} formulary={formulary} onChange={(x) => updateItem(i, x)} onRemove={() => removeItem(i)} onReadBack={doReadBack} readOnly={!editable} />
            {readingIdx === i && (
              <div className="alert info row between" style={{ marginTop: '0.4rem' }}>
                <span>{sr.listening ? <><Icon name="mic" size={16} /> Say “Confirm” or “Edit”…</> : sr.transcribing ? 'Checking your answer…' : readBack(it)}</span>
                <span className="row">
                  <button className="small primary" onClick={() => applyReadBack(i, 'confirm')}>Confirm</button>
                  <button className="small" onClick={() => applyReadBack(i, 'edit')}>Edit</button>
                </span>
              </div>
            )}
          </div>
        ))}
        {editable && (
          <div className="row between" style={{ marginTop: '1rem' }}>
            <button onClick={() => setItems((c) => [...c, blankItem()])}><Icon name="plus" size={18} /> Add medicine manually</button>
            <div className="row">
              <button onClick={save} disabled={!items.length || saving}>{saving ? 'Saving…' : 'Save as pending'}</button>
              <button className="primary" onClick={() => setConfirmApprove(true)} disabled={!items.length || saving || totalOpen > 0} title={totalOpen ? 'Review all highlighted fields first' : ''}>
                <Icon name="send" size={17} /> Approve & send to pharmacy
              </button>
            </div>
          </div>
        )}
        {blocking && (
          <Alert kind="error">
            <b>Cannot approve yet:</b>
            <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.2rem' }}>{blocking.map((b, i) => <li key={i}>{b.item}: {b.message}</li>)}</ul>
          </Alert>
        )}
      </div>

      {confirmApprove && (
        <Modal
          title="Approve prescription?"
          onClose={() => setConfirmApprove(false)}
          footer={<><button onClick={() => setConfirmApprove(false)}>Back</button><button className="primary" onClick={approve}>Approve</button></>}
        >
          <p>Only approved prescriptions go to the pharmacist. Reminders start after the pharmacist verifies and dispenses.</p>
          <ul className="list">
            {items.map((it, i) => <li key={i}>{readBack(it).replace('You have prescribed ', '').replace(' Is this correct?', '')}</li>)}
          </ul>
        </Modal>
      )}
    </>
  );
}
