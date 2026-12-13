import { useEffect, useState } from 'react';
import { SLOTS, SLOT_LABEL, TIMING_LABEL, UNITS } from '../../format';
import { interpretDose } from '../../lib/doseInput';
import Icon, { SLOT_ICON } from '../../components/Icon';
import { PillGlyph } from '../../components/DoseClock';

const REQUIRED = {
  medicine: (i) => !!i.medicine_name,
  strength: (i) => !!i.strength,
  dose_qty: (i) => i.dose_qty !== null && i.dose_qty !== '' && i.dose_qty !== undefined,
  dose_unit: (i) => !!i.dose_unit,
  frequency: (i) => i.frequency === 'SOS' || (i.slots && i.slots.length > 0),
  duration_days: (i) => !!i.duration_days,
};
const MISSING_MSG = {
  medicine: 'Medicine name is required.',
  strength: 'Strength not dictated — enter it. The system never assumes a strength.',
  dose_qty: 'Dose not dictated (e.g. 1 tablet).',
  dose_unit: 'Choose a unit.',
  frequency: 'Select the time(s) of day.',
  duration_days: 'Duration not dictated.',
};

// Guardrail flags that no confirmation can clear: the value itself has to change.
export const HARD_STOP = new Set(['overdose']);
// Clinical guardrail groups shown as their own review boxes under each medicine.
export const GUARD_FIELDS = [
  ['allergy', 'Allergy check', 'I have reviewed the allergy and confirm this medicine is appropriate.'],
  ['interaction', 'Interactions & duplicate therapy', 'I have reviewed these interactions and want to continue.'],
  ['safety', 'Dose & patient safety', 'I have reviewed these safety warnings and want to continue.'],
];

/** Flags still open for a field, combining server flags and live missing-value checks. */
export function openFlags(item, field) {
  const confirmed = new Set(item.confirmed || []);
  const out = [];
  if (REQUIRED[field] && !REQUIRED[field](item)) out.push({ field, level: 'error', code: 'missing', message: MISSING_MSG[field] });
  for (const f of item.flags || []) {
    if (f.field !== field || f.code === 'missing' || f.code === 'invalid') continue;
    if (f.level === 'info' || HARD_STOP.has(f.code)) out.push(f);
    else if (!confirmed.has(field)) out.push(f);
  }
  return out;
}

export function itemBlocking(item) {
  return ['medicine', 'strength', 'dose_qty', 'dose_unit', 'frequency', 'timing', 'duration_days', ...GUARD_FIELDS.map(([f]) => f)].flatMap((f) => openFlags(item, f)).filter((f) => f.level !== 'info');
}

/** A guardrail box: every flag for the field (even once reviewed) plus the review tick. */
function GuardBox({ item, field, title, tick, onChange, readOnly }) {
  const flags = (item.flags || []).filter((f) => f.field === field && f.level !== 'info');
  if (!flags.length) return null;
  const confirmed = (item.confirmed || []).includes(field);
  const isError = flags.some((f) => f.level === 'error');
  const ai = flags.some((f) => f.source === 'ai');
  return (
    <div className={`alert ${confirmed ? 'info' : isError ? 'error' : 'warn'}`} style={{ marginTop: '0.6rem', marginBottom: 0 }}>
      <Icon name="shield" size={18} className="alert-icon" />
      <div>
      <div className="row" style={{ gap: 'var(--space-2)' }}>
        <b>{title}</b>
        {ai && <span className="badge grey"><Icon name="sparkles" size={12} /> includes AI check</span>}
        {confirmed && <span className="badge green">Reviewed</span>}
      </div>
      <FlagLines flags={flags} />
      {!readOnly && (
        <label className="check" style={{ marginTop: '0.4rem' }}>
          <input type="checkbox" checked={confirmed} onChange={(e) => onChange({ ...item, confirmed: e.target.checked ? [...new Set([...(item.confirmed || []), field])] : (item.confirmed || []).filter((x) => x !== field) })} />
          {tick}
        </label>
      )}
      </div>
    </div>
  );
}

function FlagLines({ flags, onConfirm }) {
  return flags.map((f, i) => (
    <div key={i} className={`flag-msg ${f.level}`}>
      <Icon name={f.level === 'info' ? 'info' : 'alert'} size={14} />
      <span style={{ flex: 1 }}>{f.message}</span>
      {f.level === 'warning' && onConfirm && (
        <button type="button" className="small" onClick={onConfirm}>
          Confirm
        </button>
      )}
    </div>
  ));
}

function Fld({ item, field, label, children, onConfirm, wide }) {
  const flags = openFlags(item, field);
  const level = flags.some((f) => f.level === 'error') ? 'flag-error' : flags.some((f) => f.level === 'warning') ? 'flag-warning' : (item.confirmed || []).includes(field) ? 'confirmed' : '';
  return (
    <div className={`fld ${level}`} style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label>{label}</label>
      {children}
      <FlagLines flags={flags} onConfirm={() => onConfirm(field)} />
    </div>
  );
}

export default function RxItemEditor({ item, index, formulary, onChange, onRemove, onReadBack, readOnly }) {
  const med = formulary.find((m) => m.id === item.medicine_id);
  const touch = (fields, patch) => onChange({ ...item, ...patch, confirmed: [...new Set([...(item.confirmed || []), ...fields])] });
  const confirm = (field) => touch([field], {});
  const [doseDraft, setDoseDraft] = useState(item.dose_qty == null ? '' : String(item.dose_qty));
  const [doseNote, setDoseNote] = useState(null);
  // keep the box in step when the dose changes elsewhere (dictation, read-back)
  useEffect(() => {
    setDoseDraft((d) => {
      if (item.dose_qty == null) return /^\s*[\d.]+\s*$/.test(d) && Number(d) <= 4 ? '' : d; // keep text still being typed
      return d.trim() !== '' && Number(d) === item.dose_qty ? d : String(item.dose_qty);
    });
  }, [item.dose_qty]);
  const applyDose = (text) => {
    const r = interpretDose(text, med);
    if (!r) return;
    const patch = {};
    const fields = [];
    if (r.strength) { patch.strength = r.strength; fields.push('strength'); }
    if (r.dose_qty !== undefined) { patch.dose_qty = r.dose_qty; fields.push('dose_qty'); }
    else if (r.strength) patch.dose_qty = item.dose_qty != null && item.dose_qty <= 4 ? item.dose_qty : null;
    if (r.dose_unit) { patch.dose_unit = r.dose_unit; fields.push('dose_unit'); }
    else if (patch.dose_qty != null && !item.dose_unit && med) patch.dose_unit = med.form === 'syrup' ? 'ml' : med.form;
    setDoseDraft(patch.dose_qty == null ? '' : String(patch.dose_qty));
    setDoseNote(r.note || null);
    touch(fields, patch);
  };
  const blocking = itemBlocking(item);
  const hasError = blocking.some((f) => f.level === 'error');

  const setMedicine = (name) => {
    const m = formulary.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    touch(['medicine'], { medicine_name: name, medicine_id: m ? m.id : null, form: m ? m.form : null });
  };
  const toggleSlot = (s) => {
    const slots = (item.slots || []).includes(s) ? item.slots.filter((x) => x !== s) : [...(item.slots || []), s];
    touch(['frequency'], { slots: SLOTS.filter((x) => slots.includes(x)), frequency: item.frequency === 'WEEKLY' ? 'WEEKLY' : null });
  };

  return (
    <div className={`rx-item ${hasError ? 'has-error' : blocking.length ? 'has-warning' : ''}`}>
      <div className="item-head">
        <div className="row">
          <PillGlyph name={item.medicine_name || '?'} unit={item.dose_unit} size={30} />
          <b>{item.medicine_name || `Medicine ${index + 1}`}</b>
          {blocking.length === 0 ? <span className="badge green"><Icon name="check" size={13} stroke={3} /> Reviewed</span> : <span className={`badge ${hasError ? 'red' : 'amber'}`}>{blocking.length} to review</span>}
          {item.confidence !== undefined && item.confidence !== null && item.confidence < 1 && item.raw_text && <span className="badge grey">match {Math.round(item.confidence * 100)}%</span>}
        </div>
        {!readOnly && (
          <div className="row">
            <button type="button" className="small" onClick={() => onReadBack(item)} title="Read back and confirm by voice">
              <Icon name="volume" size={16} /> Read back
            </button>
            <button type="button" className="small danger" onClick={onRemove}>
              Remove
            </button>
          </div>
        )}
      </div>
      {item.raw_text && <div className="raw" style={{ marginBottom: 'var(--space-2)' }}>Understood as: “{item.raw_text}”</div>}
      <fieldset className="bare" disabled={readOnly}>
        <div className="rx-fields">
          <Fld item={item} field="medicine" label="Medicine" onConfirm={confirm}>
            <input list="formulary-names" value={item.medicine_name || ''} onChange={(e) => setMedicine(e.target.value)} placeholder="Search formulary" />
          </Fld>
          <Fld item={item} field="strength" label="Strength" onConfirm={confirm}>
            <input list={`str-${index}`} value={item.strength || ''} onChange={(e) => touch(['strength'], { strength: e.target.value })} placeholder={med ? med.strengths.join(' / ') : 'e.g. 500 mg'} />
            <datalist id={`str-${index}`}>{(med ? med.strengths : []).map((s) => <option key={s} value={s} />)}</datalist>
          </Fld>
          <Fld item={item} field="dose_qty" label="Dose per time" onConfirm={confirm}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                inputMode="decimal"
                style={{ width: 88, flex: 'none' }}
                value={doseDraft}
                placeholder="e.g. 1"
                aria-label="Dose per time"
                onChange={(e) => {
                  const v = e.target.value;
                  setDoseDraft(v);
                  setDoseNote(null);
                  if (v.trim() === '') touch(['dose_qty'], { dose_qty: null });
                  // plain small numbers apply at once; anything else is read when the box loses focus
                  else if (/^\d+(\.\d+)?$/.test(v.trim()) && Number(v) <= 4) touch(['dose_qty'], { dose_qty: Number(v) });
                }}
                onBlur={() => applyDose(doseDraft)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), applyDose(doseDraft))}
              />
              <select value={item.dose_unit || ''} onChange={(e) => touch(['dose_unit'], { dose_unit: e.target.value || null })} aria-label="Dose unit">
                <option value="">unit…</option>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            {doseNote && <div className="faint" style={{ fontSize: '0.85rem', marginTop: 4 }}><Icon name="info" size={14} /> {doseNote}</div>}
            {item.dose_qty == null && med && (med.form === 'tablet' || med.form === 'capsule') && !readOnly && (
              <button type="button" className="small" style={{ marginTop: 4 }} onClick={() => { setDoseDraft('1'); touch(['dose_qty', 'dose_unit'], { dose_qty: 1, dose_unit: med.form }); }}>
                1 {med.form}
              </button>
            )}
            {openFlags(item, 'dose_unit').length > 0 && <FlagLines flags={openFlags(item, 'dose_unit')} onConfirm={() => confirm('dose_unit')} />}
          </Fld>
          <Fld item={item} field="duration_days" label="Duration (days)" onConfirm={confirm}>
            <input type="number" min="1" value={item.duration_days ?? ''} onChange={(e) => touch(['duration_days'], { duration_days: e.target.value === '' ? null : Number(e.target.value) })} />
          </Fld>
          <Fld item={item} field="frequency" label="When to take" onConfirm={confirm} wide>
            <div className="slot-toggles">
              {SLOTS.map((s) => (
                <button type="button" key={s} className={`toggle ${(item.slots || []).includes(s) ? 'on' : ''}`} disabled={item.frequency === 'SOS'} onClick={() => toggleSlot(s)}>
                  <Icon name={SLOT_ICON[s]} size={16} /> {SLOT_LABEL[s]}
                </button>
              ))}
              <button type="button" className={`toggle ${item.frequency === 'SOS' ? 'on' : ''}`} onClick={() => touch(['frequency'], item.frequency === 'SOS' ? { frequency: null } : { frequency: 'SOS', slots: [] })}>
                Only when needed (SOS)
              </button>
              <button type="button" className={`toggle ${item.frequency === 'WEEKLY' ? 'on' : ''}`} onClick={() => touch(['frequency'], { frequency: item.frequency === 'WEEKLY' ? null : 'WEEKLY' })}>
                Weekly
              </button>
            </div>
          </Fld>
          <Fld item={item} field="timing" label="Food timing" onConfirm={confirm}>
            <select value={item.timing || ''} onChange={(e) => touch(['timing'], { timing: e.target.value || null })}>
              <option value="">Not specified</option>
              {Object.entries(TIMING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Fld>
          <div className="fld span-2">
            <label>Instructions</label>
            <input value={item.instructions || ''} onChange={(e) => onChange({ ...item, instructions: e.target.value })} placeholder="e.g. Complete the full course" />
          </div>
        </div>
      </fieldset>
      {GUARD_FIELDS.map(([field, title, tick]) => (
        <GuardBox key={field} item={item} field={field} title={title} tick={tick} onChange={onChange} readOnly={readOnly} />
      ))}
      {item.quantity ? <div className="faint text-sm" style={{ marginTop: 'var(--space-2)' }}>Quantity to dispense: <b>{item.quantity}</b></div> : null}
    </div>
  );
}
