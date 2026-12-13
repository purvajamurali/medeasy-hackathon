import { useEffect, useState } from 'react';
import Icon from './Icon';
import { listenOnce, recognitionSupported, stopListening } from '../voice/speech';

/**
 * Small mic button that listens once and hands the words to onText(text).
 * Used to speak into any text box (visit reason, notes, search).
 */
export default function DictateButton({ onText, lang = 'en-IN', label = 'Speak', timeoutMs = 12000, continuous = true, className = 'small', onInterim }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => stopListening(), []);
  if (!recognitionSupported) return null;
  const toggle = async () => {
    if (on) {
      stopListening();
      return;
    }
    setOn(true);
    const r = await listenOnce({ lang, timeoutMs, continuous, onInterim });
    setOn(false);
    if (r.text) onText(r.text);
  };
  return (
    <button type="button" className={`${className} ${on ? 'on toggle' : ''}`} onClick={toggle} aria-pressed={on} aria-label={on ? 'Stop listening' : label} title={on ? 'Listening… tap to stop' : label}>
      <Icon name={on ? 'stop' : 'mic'} size={16} /> {on ? 'Listening…' : label}
    </button>
  );
}
