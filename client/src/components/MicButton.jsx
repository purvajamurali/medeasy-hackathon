import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

/**
 * Dictation control: a large mic button whose halo breathes with the live input
 * level, a scrolling waveform and an elapsed timer. Alt+M toggles it.
 */
export default function MicButton({ listening, level = 0, onStart, onStop, disabled, label = 'Dictate' }) {
  const [seconds, setSeconds] = useState(0);
  const [bars, setBars] = useState(() => Array(28).fill(0.05));
  const lvl = useRef(level);
  lvl.current = level;

  useEffect(() => {
    if (!listening) {
      setSeconds(0);
      setBars(Array(28).fill(0.05));
      return undefined;
    }
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    const w = setInterval(() => setBars((b) => [...b.slice(1), Math.max(0.06, Math.min(1, lvl.current * 1.4 + Math.random() * 0.05))]), 90);
    return () => {
      clearInterval(t);
      clearInterval(w);
    };
  }, [listening]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        if (disabled) return;
        if (listening) onStop();
        else onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listening, disabled, onStart, onStop]);

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return (
    <div className={`mic ${listening ? 'live' : ''}`}>
      <button
        type="button"
        className="mic-core"
        onClick={listening ? onStop : onStart}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={listening ? 'Stop dictation (Alt+M)' : `${label} (Alt+M)`}
        style={{ '--lvl': listening ? Math.min(1, level * 1.6) : 0 }}
      >
        <span className="mic-halo" />
        <span className="mic-halo two" />
        <Icon name={listening ? 'stop' : 'mic'} size={34} stroke={2.2} />
      </button>
      <div className="mic-side">
        <div className="mic-status">
          {listening ? (
            <>
              <span className="rec-dot" /> Listening <span className="mono">{mm}:{ss}</span>
            </>
          ) : (
            <>
              {label} <kbd>Alt</kbd>+<kbd>M</kbd>
            </>
          )}
        </div>
        <div className="wave" aria-hidden="true">
          {bars.map((b, i) => (
            <i key={i} style={{ transform: `scaleY(${b})` }} />
          ))}
        </div>
      </div>
    </div>
  );
}
