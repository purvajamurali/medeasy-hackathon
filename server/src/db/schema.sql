-- MedEasy shared database schema (SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('staff','doctor','pharmacist','patient')),
  full_name     TEXT NOT NULL,
  patient_id    TEXT REFERENCES patients(id),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS patients (
  id                 TEXT PRIMARY KEY,           -- e.g. MED-2026-00001
  name               TEXT NOT NULL,
  age                INTEGER NOT NULL CHECK (age BETWEEN 0 AND 130),
  gender             TEXT NOT NULL CHECK (gender IN ('female','male','other')),
  mobile             TEXT NOT NULL,
  address            TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  consent_given      INTEGER NOT NULL DEFAULT 0,
  consent_at         TEXT,
  allergies          TEXT,                       -- clinical field, doctor-maintained
  registered_by      INTEGER REFERENCES users(id),
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by         INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_patients_mobile ON patients(mobile);
CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(name);

-- Registration + demographic edit history
CREATE TABLE IF NOT EXISTS patient_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id  TEXT NOT NULL REFERENCES patients(id),
  action      TEXT NOT NULL,           -- registered | updated | pin_reset
  changes     TEXT,                    -- JSON {field: [old, new]}
  changed_by  INTEGER REFERENCES users(id),
  changed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Each time the patient comes in: the reason for the visit (chief complaint),
-- usually spoken by the patient at the desk or to the doctor.
CREATE TABLE IF NOT EXISTS visits (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id  TEXT NOT NULL REFERENCES patients(id),
  reason      TEXT NOT NULL,
  channel     TEXT NOT NULL DEFAULT 'typed' CHECK (channel IN ('voice','typed')),
  recorded_by INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_visits_patient ON visits(patient_id, created_at);

CREATE TABLE IF NOT EXISTS medicines (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  aliases   TEXT NOT NULL DEFAULT '[]',   -- JSON array (brands, common mis-hearings)
  form      TEXT NOT NULL,                -- tablet | capsule | syrup | inhaler | drops | sachet | injection
  drug_class TEXT,
  strengths TEXT NOT NULL DEFAULT '[]',   -- JSON array e.g. ["500 mg","1000 mg"]
  name_hi   TEXT,
  name_ta   TEXT
);

CREATE TABLE IF NOT EXISTS inventory (
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  strength    TEXT NOT NULL,
  stock_qty   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (medicine_id, strength)
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id    TEXT NOT NULL REFERENCES patients(id),
  doctor_id     INTEGER NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'pending_approval'
                CHECK (status IN ('pending_approval','approved','clarification_requested','dispensed','completed','cancelled')),
  diagnosis     TEXT,
  notes         TEXT,
  transcript    TEXT,
  speech_lang   TEXT,
  engine        TEXT,
  revision      INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  approved_at   TEXT,
  approved_by   INTEGER REFERENCES users(id),
  dispensed_at  TEXT,
  dispensed_by  INTEGER REFERENCES users(id),
  pharmacy_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_rx_patient ON prescriptions(patient_id);
CREATE INDEX IF NOT EXISTS idx_rx_status ON prescriptions(status);

CREATE TABLE IF NOT EXISTS prescription_items (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  prescription_id INTEGER NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  position        INTEGER NOT NULL DEFAULT 0,
  medicine_id     TEXT REFERENCES medicines(id),
  medicine_name   TEXT,
  form            TEXT,
  strength        TEXT,
  dose_qty        REAL,
  dose_unit       TEXT,
  frequency       TEXT,       -- e.g. 1-0-1, 1-1-1, 0-0-1, SOS, WEEKLY
  slots           TEXT NOT NULL DEFAULT '[]',  -- JSON e.g. ["morning","night"]
  timing          TEXT,       -- after_food | before_food | with_food | empty_stomach | bedtime
  duration_days   INTEGER,
  quantity        INTEGER,
  instructions    TEXT,
  raw_text        TEXT,
  confidence      REAL,
  flags           TEXT NOT NULL DEFAULT '[]',  -- JSON [{field, level, message}]
  confirmed       TEXT NOT NULL DEFAULT '[]',  -- JSON [field] - doctor reviewed/edited
  pharmacy_status TEXT NOT NULL DEFAULT 'pending'
                  CHECK (pharmacy_status IN ('pending','verified','unavailable','clarification')),
  pharmacy_note   TEXT,
  dispensed_qty   INTEGER,
  color_code      TEXT        -- medicine colour code shared by pharmacy label and patient app
);

CREATE TABLE IF NOT EXISTS reminders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  prescription_id INTEGER NOT NULL REFERENCES prescriptions(id),
  patient_id      TEXT NOT NULL REFERENCES patients(id),
  slot            TEXT NOT NULL,
  item_ids        TEXT NOT NULL DEFAULT '[]',
  scheduled_at    TEXT NOT NULL,             -- ISO UTC
  status          TEXT NOT NULL DEFAULT 'scheduled'
                  CHECK (status IN ('scheduled','ringing','answered','unanswered','missed','cancelled')),
  attempt         INTEGER NOT NULL DEFAULT 1,
  parent_id       INTEGER REFERENCES reminders(id),
  kind            TEXT NOT NULL DEFAULT 'scheduled' CHECK (kind IN ('scheduled','retry','snooze','demo')),
  call_started_at TEXT,
  responded_at    TEXT,
  response        TEXT CHECK (response IN ('taken','later','help') OR response IS NULL),
  response_channel TEXT CHECK (response_channel IN ('voice','keypad','app') OR response_channel IS NULL),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_rem_due ON reminders(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_rem_patient ON reminders(patient_id);

CREATE TABLE IF NOT EXISTS call_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reminder_id INTEGER NOT NULL REFERENCES reminders(id),
  event       TEXT NOT NULL,       -- ringing | answered | unanswered | response | unclear | keypad_fallback | retry_scheduled | missed
  detail      TEXT,
  at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Follow-up flags for hospital staff
CREATE TABLE IF NOT EXISTS flags (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id      TEXT NOT NULL REFERENCES patients(id),
  type            TEXT NOT NULL CHECK (type IN ('unanswered_calls','help_request','medication_problem','partial_dispense')),
  reminder_id     INTEGER REFERENCES reminders(id),
  prescription_id INTEGER REFERENCES prescriptions(id),
  details         TEXT,
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  handled_by      INTEGER REFERENCES users(id),
  resolution_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_flags_status ON flags(status);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER,
  role        TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  detail      TEXT,
  ip          TEXT,
  at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_logs(at);

CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
