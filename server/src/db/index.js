const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('../config');

let db;

function open(dbPath = config.dbPath) {
  if (db) return db;
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  migrate(db);
  return db;
}

/** Small forward-only migrations for databases created by earlier versions. */
function migrate(d) {
  const cols = d.prepare('PRAGMA table_info(prescription_items)').all().map((c) => c.name);
  if (!cols.includes('color_code')) d.exec('ALTER TABLE prescription_items ADD COLUMN color_code TEXT');
}

function getDb() {
  return db || open();
}

function close() {
  if (db) db.close();
  db = undefined;
}

/** Parse JSON columns on a row in place. */
function parseJson(row, fields) {
  if (!row) return row;
  for (const f of fields) {
    if (typeof row[f] === 'string') {
      try {
        row[f] = JSON.parse(row[f]);
      } catch {
        row[f] = null;
      }
    }
  }
  return row;
}

function nextCounter(name) {
  const d = getDb();
  d.prepare('INSERT INTO counters(name, value) VALUES (?, 0) ON CONFLICT(name) DO NOTHING').run(name);
  d.prepare('UPDATE counters SET value = value + 1 WHERE name = ?').run(name);
  return d.prepare('SELECT value FROM counters WHERE name = ?').get(name).value;
}

module.exports = { open, getDb, close, parseJson, nextCounter };
