import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useAuth } from '../auth';
import { doseLabel, fmtDate, fmtDateTime, frequencyLabel, TIMING_LABEL } from '../format';
import DoseClock from './DoseClock';
import { colorHex, labelText } from '../colors';
import Icon from './Icon';
import { Modal } from './ui';

const LANG_NAME = { en: 'English', hi: 'हिन्दी', ta: 'தமிழ்' };
const SLOT_LABELS = {
  en: { morning: 'Morning', afternoon: 'Noon', evening: 'Evening', night: 'Night' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम', night: 'रात' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை', night: 'இரவு' },
};

export function Qr({ text, size = 96 }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg).catch(() => setSvg(''));
  }, [text]);
  return <div className="qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Modal with a print button. Only the .print-area is printed. */
export function PrintModal({ title, onClose, children }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <button onClick={onClose}>Close</button>
          <button className="primary" onClick={() => window.print()}>
            <Icon name="printer" size={18} /> Print
          </button>
        </>
      }
    >
      <div className="print-area">{children}</div>
    </Modal>
  );
}

/** Patient ID card / registration slip (with QR so a USB scanner can fill search boxes). */
export function PatientCard({ patient, pin }) {
  const { meta } = useAuth();
  return (
    <div className="pcard">
      <div className="pcard-head">
        <Icon name="shield" size={18} />
        <div>
          <b>{meta.hospital ? meta.hospital.name : 'MedEasy'}</b>
          <small>{meta.hospital ? meta.hospital.address : ''}</small>
        </div>
      </div>
      <div className="pcard-body">
        <div>
          <div className="pcard-name">{patient.name}</div>
          <div className="faint">{patient.age} y · {patient.gender} · {LANG_NAME[patient.preferred_language] || patient.preferred_language}</div>
          <div className="pcard-id mono">{patient.id}</div>
          {pin && (
            <div className="pcard-pin">
              App PIN <span className="mono">{pin}</span>
            </div>
          )}
          <div className="faint text-xs" style={{ marginTop: 'var(--space-1)' }}>Registered {fmtDate(patient.created_at)}</div>
        </div>
        <Qr text={patient.id} size={92} />
      </div>
      <div className="pcard-foot">
        MedEasy will call {patient.mobile ? `+91 ${patient.mobile}` : 'your mobile'} to remind you about your medicines. Press 1 taken · 2 later · 3 help.
      </div>
    </div>
  );
}

/** Bilingual prescription with dose pictograms (English + patient language). */
export function PrescriptionSheet({ rx }) {
  const { meta } = useAuth();
  const lang = rx.preferred_language || 'en';
  return (
    <div className="rx-sheet">
      <header>
        <div>
          <b>{meta.hospital ? meta.hospital.name : 'MedEasy'}</b>
          <div className="faint">{meta.hospital ? meta.hospital.address : ''}</div>
        </div>
        <div className="rx-sym">℞</div>
      </header>
      <div className="rx-meta">
        <div><span>Patient</span><b>{rx.patient_name}</b> · {rx.patient_age}y · {rx.patient_gender}</div>
        <div><span>Patient ID</span><b className="mono">{rx.patient_id}</b></div>
        <div><span>Prescription</span>#{rx.id} · {fmtDateTime(rx.approved_at || rx.created_at)}</div>
        <div><span>Diagnosis</span>{rx.diagnosis || '—'}</div>
        {rx.allergies && <div><span>Allergies</span><b className="text-danger">{rx.allergies}</b></div>}
      </div>
      <table className="rx-print-table">
        <thead>
          <tr><th>#</th><th>Medicine</th><th>How to take</th><th>When</th></tr>
        </thead>
        <tbody>
          {rx.items.map((it, i) => (
            <tr key={it.id}>
              <td>{i + 1}</td>
              <td>
                {it.color_code && <span className="sheet-dot" style={{ background: colorHex(it.color_code) }} title={labelText(it.color_code)} />}
                <b>{it.medicine_name}</b> {it.strength}
                {it.color_code && <div className="faint" style={{ fontWeight: 700, color: colorHex(it.color_code) }}>{labelText(it.color_code)}{lang !== 'en' ? ` · ${labelText(it.color_code, lang)}` : ''}</div>}
                <div className="faint">Qty {it.dispensed_qty ?? it.quantity ?? '—'} · {it.duration_days} days</div>
              </td>
              <td>
                <div>{doseLabel(it)} · {frequencyLabel(it)}{it.timing ? ` · ${TIMING_LABEL[it.timing]}` : ''}</div>
                {lang !== 'en' && it.line_local && <div className="rx-local" lang={lang}>{it.line_local}</div>}
                {it.instructions && <div className="faint">{it.instructions}</div>}
              </td>
              <td><DoseClock item={it} lang={lang} size="sm" labels={SLOT_LABELS[lang]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer>
        <div className="rx-warn">
          <Icon name="alert" size={16} /> If you miss a dose, do not take an extra or double dose.
          {lang === 'ta' && ' ஒரு வேளை தவறினால், இரட்டை அளவு எடுக்க வேண்டாம்.'}
          {lang === 'hi' && ' खुराक छूट जाए तो दोगुनी खुराक न लें।'}
        </div>
        <div className="rx-sign">
          <div>{rx.doctor_name}</div>
          <small>Approved electronically</small>
        </div>
      </footer>
    </div>
  );
}

/**
 * Colour sticker labels for the pharmacy: one per medicine, in the patient's
 * language, matching the colour the patient sees in the MedEasy app.
 */
export function MedicineLabels({ rx }) {
  const lang = rx.preferred_language || 'en';
  return (
    <div className="label-sheet">
      {rx.items.map((it) => (
        <div key={it.id} className="med-label" style={{ '--c': colorHex(it.color_code) || 'var(--color-ink-2)' }}>
          <div className="ml-band">
            <span>{labelText(it.color_code, lang)}</span>
            <span>{labelText(it.color_code)}</span>
          </div>
          <div className="ml-body">
            <div className="ml-name"><b>{it.medicine_name}</b> {it.strength}</div>
            <DoseClock item={it} lang={lang} size="sm" labels={SLOT_LABELS[lang]} />
            {it.line_local && <div className="ml-line" lang={lang}>{it.line_local}</div>}
            <div className="ml-foot">{rx.patient_name} · <span className="mono">{rx.patient_id}</span> · Qty {it.dispensed_qty ?? it.quantity ?? '—'}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
