const { getDb, parseJson } = require('../db');

let cache = null;

function load() {
  if (cache) return cache;
  const rows = getDb().prepare('SELECT * FROM medicines ORDER BY name').all();
  cache = rows.map((r) => {
    parseJson(r, ['aliases', 'strengths']);
    return r;
  });
  return cache;
}

function invalidate() {
  cache = null;
}

function byId(id) {
  return load().find((m) => m.id === id) || null;
}

function normalise(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function similarity(a, b) {
  a = normalise(a);
  b = normalise(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length);
}

/**
 * Score a heard phrase against every formulary entry (name + aliases).
 * Returns candidates sorted by score (desc).
 */
function candidates(phrase) {
  const p = normalise(phrase);
  if (!p) return [];
  const out = [];
  for (const m of load()) {
    let best = similarity(p, m.name);
    let via = 'name';
    for (const a of m.aliases || []) {
      const s = similarity(p, a);
      // exact alias (brand) counts as near-exact
      const adj = s === 1 ? 0.97 : s;
      if (adj > best) {
        best = adj;
        via = `alias:${a}`;
      }
    }
    out.push({ medicine: m, score: Number(best.toFixed(3)), via });
  }
  return out.sort((x, y) => y.score - x.score);
}

/** All searchable surface forms, longest first (used by the parser to spot medicines in free speech). */
function surfaceForms() {
  const forms = [];
  for (const m of load()) {
    forms.push({ text: normalise(m.name), id: m.id, alias: false });
    for (const a of m.aliases || []) forms.push({ text: normalise(a), id: m.id, alias: true });
  }
  return forms.sort((a, b) => b.text.length - a.text.length);
}

function stockFor(medicineId, strength) {
  const row = getDb().prepare('SELECT stock_qty FROM inventory WHERE medicine_id = ? AND strength = ?').get(medicineId, strength);
  return row ? row.stock_qty : null;
}

function inventoryFor(medicineId) {
  return getDb().prepare('SELECT strength, stock_qty FROM inventory WHERE medicine_id = ? ORDER BY strength').all(medicineId);
}

module.exports = { load, invalidate, byId, candidates, surfaceForms, similarity, normalise, stockFor, inventoryFor };
