import { SLOTS, SLOT_LABEL, TIMING_LABEL, UNITS } from '../../format';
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

/** Flags still open for a field, combining server flags and live missing-value checks. */
export function openFlags(item, field) {
  const confirmed = new Set(item.confirmed || []);
  const out = [];
  if (REQUIRED[field] && !REQUIRED[field](item)) out.push({ field, level: 'error', code: 'missing', message: MISSING_MSG[field] });
  for (const f of item.flags || []) {
    if (f.field !== field || f.code === 'missing' || f.code === 'invalid') continue;
    if (f.level === 'info') out.push(f);
    else if (!confirmed.has(field)) out.push(f);
  }
  return out;
}

export function itemBlocking(item) {
  return ['medicine', 'strength', 'dose_qty', 'dose_unit', 'frequency', 'timing', 'duration_days', 'allergy'].flatMap((f) => openFlags(item, f)).filter((f) => f.level !== 'info');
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
  const allergy = openFlags(item, 'allergy');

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
      {item.raw_text && <div className="raw" style={{ marginBottom: '0.5rem' }}>Understood as: “{item.raw_text}”</div>}
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }}>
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
              <input type="number" min="0.5" step="0.5" style={{ width: 72, flex: 'none' }} value={item.dose_qty ?? ''} onChange={(e) => touch(['dose_qty'], { dose_qty: e.target.value === '' ? null : Number(e.target.value) })} />
              <select value={item.dose_unit || ''} onChange={(e) => touch(['dose_unit'], { dose_unit: e.target.value || null })} aria-label="Dose unit">
                <option value="">unit…</option>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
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
          <div className="fld" style={{ gridColumn: 'span 2' }}>
            <label>Instructions</label>
            <input value={item.instructions || ''} onChange={(e) => onChange({ ...item, instructions: e.target.value })} placeholder="e.g. Complete the full course" />
          </div>
        </div>
      </fieldset>
      {allergy.length > 0 && (
        <div className="alert error" style={{ marginTop: '0.6rem', marginBottom: 0 }}>
          <FlagLines flags={allergy} />
          {!readOnly && (
            <label className="check" style={{ marginTop: '0.4rem' }}>
              <input type="checkbox" checked={(item.confirmed || []).includes('allergy')} onChange={(e) => onChange({ ...item, confirmed: e.target.checked ? [...(item.confirmed || []), 'allergy'] : (item.confirmed || []).filter((x) => x !== 'allergy') })} />
              I have reviewed the allergy and confirm this medicine is appropriate.
            </label>
          )}
        </div>
      )}
      {item.quantity ? <div className="faint" style={{ marginTop: '0.5rem', fontSize: '0.88rem' }}>Quantity to dispense: <b>{item.quantity}</b></div> : null}
    </div>
  );
}
