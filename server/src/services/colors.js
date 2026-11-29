/**
 * Medicine colour codes. Each medicine on a patient's active prescriptions gets
 * a distinct colour. The pharmacist puts a sticker of that colour on the strip /
 * bottle, and the patient app shows the same colour and its name in the
 * patient's language — so "take the BLUE one in the morning" is unambiguous.
 */
const { getDb } = require('../db');

const PALETTE = [
  { id: 'blue', hex: '#2f6fd1', en: 'Blue', hi: 'नीला', ta: 'நீலம்' },
  { id: 'orange', hex: '#e07020', en: 'Orange', hi: 'नारंगी', ta: 'ஆரஞ்சு' },
  { id: 'green', hex: '#23955f', en: 'Green', hi: 'हरा', ta: 'பச்சை' },
  { id: 'purple', hex: '#8a4fd1', en: 'Purple', hi: 'बैंगनी', ta: 'ஊதா' },
  { id: 'yellow', hex: '#d4a514', en: 'Yellow', hi: 'पीला', ta: 'மஞ்சள்' },
  { id: 'pink', hex: '#d6457a', en: 'Pink', hi: 'गुलाबी', ta: 'இளஞ்சிவப்பு' },
  { id: 'teal', hex: '#1f9aa3', en: 'Teal', hi: 'फ़िरोज़ी', ta: 'நீலப்பச்சை' },
  { id: 'brown', hex: '#8a5a2b', en: 'Brown', hi: 'भूरा', ta: 'பழுப்பு' },
];

/** Assign colours to a prescription's items, avoiding colours on the patient's other active medicines. */
function assignColors(prescriptionId) {
  const db = getDb();
  const rx = db.prepare('SELECT id, patient_id FROM prescriptions WHERE id = ?').get(prescriptionId);
  if (!rx) return;
  const used = new Set(
    db
      .prepare(
        `SELECT i.color_code FROM prescription_items i JOIN prescriptions p ON p.id = i.prescription_id
         WHERE p.patient_id = ? AND p.id != ? AND p.status IN ('approved','clarification_requested','dispensed') AND i.color_code IS NOT NULL`,
      )
      .all(rx.patient_id, rx.id)
      .map((r) => r.color_code),
  );
  const items = db.prepare('SELECT id FROM prescription_items WHERE prescription_id = ? ORDER BY position').all(rx.id);
  const free = PALETTE.map((c) => c.id).filter((c) => !used.has(c));
  const pool = free.length >= items.length ? free : PALETTE.map((c) => c.id);
  const upd = db.prepare('UPDATE prescription_items SET color_code = ? WHERE id = ?');
  items.forEach((it, i) => upd.run(pool[i % pool.length], it.id));
}

module.exports = { PALETTE, assignColors };
