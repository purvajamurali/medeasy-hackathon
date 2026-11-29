/** Medicine colour codes — mirror of server/src/services/colors.js */
export const PALETTE = {
  blue: { hex: '#2f6fd1', en: 'Blue', hi: 'नीला', ta: 'நீலம்' },
  orange: { hex: '#e07020', en: 'Orange', hi: 'नारंगी', ta: 'ஆரஞ்சு' },
  green: { hex: '#23955f', en: 'Green', hi: 'हरा', ta: 'பச்சை' },
  purple: { hex: '#8a4fd1', en: 'Purple', hi: 'बैंगनी', ta: 'ஊதா' },
  yellow: { hex: '#d4a514', en: 'Yellow', hi: 'पीला', ta: 'மஞ்சள்' },
  pink: { hex: '#d6457a', en: 'Pink', hi: 'गुलाबी', ta: 'இளஞ்சிவப்பு' },
  teal: { hex: '#1f9aa3', en: 'Teal', hi: 'फ़िरोज़ी', ta: 'நீலப்பச்சை' },
  brown: { hex: '#8a5a2b', en: 'Brown', hi: 'भूरा', ta: 'பழுப்பு' },
};
const LABEL = { en: 'label', hi: 'लेबल', ta: 'லேபிள்' };

export const colorHex = (code) => (PALETTE[code] ? PALETTE[code].hex : null);
export const colorName = (code, lang = 'en') => (PALETTE[code] ? PALETTE[code][lang] || PALETTE[code].en : null);
export const labelText = (code, lang = 'en') => (PALETTE[code] ? `${colorName(code, lang)} ${LABEL[lang] || LABEL.en}` : null);

/** Coloured sticker chip: the visual link between the pharmacy packet and the patient app. */
export function ColorTag({ code, lang = 'en', big = false }) {
  if (!PALETTE[code]) return null;
  return (
    <span className={`color-tag ${big ? 'big' : ''}`} style={{ '--c': PALETTE[code].hex }}>
      <i />
      {labelText(code, lang)}
    </span>
  );
}
