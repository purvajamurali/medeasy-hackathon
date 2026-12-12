const TZ = 'Asia/Kolkata';

export const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '—');

export const SLOTS = ['morning', 'afternoon', 'evening', 'night'];
export const SLOT_LABEL = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' };
export const TIMING_LABEL = {
  after_food: 'After food',
  before_food: 'Before food',
  with_food: 'With food',
  empty_stomach: 'Empty stomach',
  bedtime: 'At bedtime',
};
export const UNITS = ['tablet', 'capsule', 'ml', 'puff', 'drop', 'sachet', 'teaspoon'];

export const STATUS_LABEL = {
  pending_approval: 'Pending approval',
  approved: 'Approved — at pharmacy',
  clarification_requested: 'Pharmacy query',
  dispensed: 'Dispensed — reminders active',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
export const STATUS_TONE = {
  pending_approval: 'amber',
  approved: 'blue',
  clarification_requested: 'amber', // needs the doctor's attention, not an alarm
  dispensed: 'green',
  completed: 'grey',
  cancelled: 'grey',
};

export const FLAG_LABEL = {
  unanswered_calls: 'Calls not answered',
  help_request: 'Help requested',
  medication_problem: 'Medication problem',
  partial_dispense: 'Partial supply',
};

export function frequencyLabel(item) {
  if (item.frequency === 'SOS') return 'Only when needed (SOS)';
  const times = (item.slots || []).map((s) => SLOT_LABEL[s]).join(' & ');
  if (item.frequency === 'WEEKLY') return `Once a week${times ? ` (${times})` : ''}`;
  if (!times) return '—';
  return `${times}${item.frequency ? ` (${item.frequency})` : ''}`;
}

export function doseLabel(item) {
  if (item.dose_qty === null || item.dose_qty === undefined) return '—';
  const unit = item.dose_unit || '';
  return `${item.dose_qty} ${unit}${item.dose_qty > 1 && !['ml'].includes(unit) ? 's' : ''}`;
}

/** English read-back sentence used in the doctor voice flow. */
export function readBack(item) {
  const parts = [];
  parts.push(item.medicine_name || 'an unidentified medicine');
  parts.push(item.strength ? item.strength.replace('mg', 'milligram').replace('mcg', 'microgram') : 'strength not specified');
  parts.push(item.dose_qty ? doseLabel(item) : 'dose not specified');
  if (item.frequency === 'SOS') parts.push('only when needed');
  else if (item.slots && item.slots.length) {
    const n = item.slots.length;
    const word = { 1: 'once', 2: 'twice', 3: 'three times', 4: 'four times' }[n];
    parts.push(`${item.frequency === 'WEEKLY' ? 'once a week' : `${word} daily`}, ${item.slots.join(' and ')}`);
  } else parts.push('frequency not specified');
  if (item.timing) parts.push(TIMING_LABEL[item.timing].toLowerCase());
  const dur = item.duration_days ? `for ${item.duration_days} days` : 'duration not specified';
  return `You have prescribed ${parts.join(', ')}, ${dur}. Is this correct?`;
}

export const maskId = (s) => s;
