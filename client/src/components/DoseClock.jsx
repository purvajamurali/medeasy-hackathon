import Icon, { SLOT_ICON } from './Icon';

const SLOTS = ['morning', 'afternoon', 'evening', 'night'];
const FOOD = {
  after_food: { en: 'After food', hi: 'खाने के बाद', ta: 'உணவுக்குப் பின்' },
  before_food: { en: 'Before food', hi: 'खाने से पहले', ta: 'உணவுக்கு முன்' },
  with_food: { en: 'With food', hi: 'खाने के साथ', ta: 'உணவுடன்' },
  empty_stomach: { en: 'Empty stomach', hi: 'खाली पेट', ta: 'வெறும் வயிற்றில்' },
  bedtime: { en: 'At bedtime', hi: 'सोने से पहले', ta: 'தூங்கும் முன்' },
};
const SOS = { en: 'Only when needed', hi: 'ज़रूरत पड़ने पर', ta: 'தேவைப்படும் போது' };

/**
 * Picture-based dose chart (sunrise / sun / sunset / moon) so patients who
 * cannot read still see when, and how many, to take.
 */
export default function DoseClock({ item, lang = 'en', size = 'md', labels }) {
  const slots = item.slots || [];
  const qty = item.dose_qty;
  const fmt = (n) => (n === 0.5 ? '½' : n);
  if (item.frequency === 'SOS') {
    return (
      <div className={`dose-clock ${size}`}>
        <span className="dose-sos"><Icon name="clock" size={16} /> {SOS[lang] || SOS.en}</span>
      </div>
    );
  }
  return (
    <div className={`dose-clock ${size}`}>
      {SLOTS.map((s) => {
        const on = slots.includes(s);
        return (
          <div key={s} className={`dose-cell ${s} ${on ? 'on' : ''}`} title={labels ? labels[s] : s}>
            <Icon name={SLOT_ICON[s]} size={size === 'sm' ? 16 : 22} />
            <b>{on ? fmt(qty) : '–'}</b>
            {labels && <small>{labels[s]}</small>}
          </div>
        );
      })}
      {item.timing && (
        <div className="dose-food">
          <Icon name="utensils" size={size === 'sm' ? 14 : 18} />
          <span>{(FOOD[item.timing] || {})[lang] || FOOD[item.timing].en}</span>
        </div>
      )}
    </div>
  );
}

/** Stable per-medicine colour so a patient can recognise "the blue one". */
export function medColor(name = '') {
  const palette = ['#2f7dd1', '#d1622f', '#2f9d6b', '#8a4fd1', '#c7a224', '#d13f6b', '#2aa1a8', '#6b7a2f'];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

export function PillGlyph({ name, unit, size = 52, color }) {
  const c = color || medColor(name);
  if (unit === 'ml' || unit === 'teaspoon') {
    return (
      <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
        <rect x="16" y="6" width="20" height="8" rx="2" fill={c} opacity=".55" />
        <rect x="12" y="14" width="28" height="32" rx="8" fill={c} />
        <rect x="17" y="24" width="18" height="12" rx="3" fill="#fff" opacity=".85" />
      </svg>
    );
  }
  if (unit === 'capsule') {
    return (
      <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
        <g transform="rotate(-35 26 26)">
          <rect x="8" y="17" width="36" height="18" rx="9" fill="#fff" stroke={c} strokeWidth="2" />
          <path d="M26 17h9a9 9 0 0 1 0 18h-9Z" fill={c} />
        </g>
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r="17" fill={c} />
      <circle cx="26" cy="26" r="17" fill="url(#shine)" opacity=".35" />
      <path d="M14 26h24" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".8" />
      <defs>
        <radialGradient id="shine" cx="35%" cy="30%" r="60%">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}
