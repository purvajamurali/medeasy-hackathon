/**
 * Time helpers. India has a single, DST-free time zone, so local time is a
 * fixed offset (default IST, +05:30) — no tz library needed.
 */
const OFFSET_MIN = parseInt(process.env.TZ_OFFSET_MINUTES || '330', 10);

let clockOffsetMs = 0; // used by tests to move "now"

function now() {
  return new Date(Date.now() + clockOffsetMs);
}
function setClockOffset(ms) {
  clockOffsetMs = ms;
}

/** Local calendar date (YYYY-MM-DD) for a UTC Date. */
function localDate(d = now()) {
  const local = new Date(d.getTime() + OFFSET_MIN * 60000);
  return local.toISOString().slice(0, 10);
}

/** UTC Date for local date + "HH:MM" + whole-day offset. */
function atLocal(dateStr, hhmm, addDays = 0) {
  const [h, m] = hhmm.split(':').map(Number);
  const base = Date.parse(`${dateStr}T00:00:00Z`) + addDays * 86400000 + (h * 60 + m) * 60000 - OFFSET_MIN * 60000;
  return new Date(base);
}

function iso(d) {
  return new Date(d).toISOString();
}

/** SQLite datetime('now') compatible string for a Date */
function sqlTime(d = now()) {
  return new Date(d).toISOString().replace('T', ' ').slice(0, 19);
}

module.exports = { now, setClockOffset, localDate, atLocal, iso, sqlTime, OFFSET_MIN };
