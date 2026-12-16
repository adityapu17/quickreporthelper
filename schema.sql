CREATE TABLE IF NOT EXISTS periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  label TEXT,
  row_count INTEGER DEFAULT 0,
  uploaded_at TEXT DEFAULT (datetime('now')),
  UNIQUE(year, month)
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL,
  channel TEXT,
  category TEXT,
  main_category TEXT,
  sub_category_raw TEXT,
  detail_sub_category TEXT,
  escalated INTEGER,
  date_start TEXT,
  date_open TEXT,
  date_end TEXT,
  phone TEXT,
  customer_email TEXT,
  customer_category TEXT,
  company TEXT,
  raw_json TEXT,
  FOREIGN KEY(period_id) REFERENCES periods(id)
);
CREATE INDEX IF NOT EXISTS idx_tickets_period ON tickets(period_id);

-- Response-time gaps, one row per IN->OUT reply pair, from the "Detail
-- Interaction (non-voice)" file. Powers the Response Time (Email/WhatsApp)
-- calculations when loading a saved period from the database.
CREATE TABLE IF NOT EXISTS response_gaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL,
  channel TEXT,
  gap_min REAL,
  gap_date TEXT,
  FOREIGN KEY(period_id) REFERENCES periods(id)
);
CREATE INDEX IF NOT EXISTS idx_gaps_period ON response_gaps(period_id);
-- kolom tambahan response_gaps (waktu pesan masuk, session, ID interaksi) ditambahkan otomatis oleh functions/_lib/gap-cols.js

-- Voice call records from the "Detail Interaction Voice" (CDR) file. Powers
-- AHT / Call Offered / Abandoned / N-FCR for the Voice channel when loading
-- a saved period from the database.
CREATE TABLE IF NOT EXISTS voice_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL,
  event TEXT,
  talktime_min REAL,
  call_date TEXT,
  FOREIGN KEY(period_id) REFERENCES periods(id)
);
CREATE INDEX IF NOT EXISTS idx_voice_period ON voice_records(period_id);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_email TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

-- Column-name overrides: lets Dit remap which Excel/CSV header each parser
-- looks for, in case a source file's column layout changes later. Missing
-- key = use the built-in default (see FIELD_DEFAULTS in public/index.html).
CREATE TABLE IF NOT EXISTS column_config (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- "Summary Interaction" (formerly the standalone dcc-data-source app): manual
-- monthly interaction totals per channel and per product. Table/column names
-- are kept identical to the old dcc-data-source-db so existing rows can be
-- imported as-is (see README/migration note).
CREATE TABLE IF NOT EXISTS channel_records (
  id TEXT PRIMARY KEY,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  channel TEXT NOT NULL,
  totalInteraksi REAL NOT NULL,
  responseTime REAL,
  aht REAL,
  scr REAL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE(bulan, tahun, channel)
);

CREATE TABLE IF NOT EXISTS produk_records (
  id TEXT PRIMARY KEY,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  produk TEXT NOT NULL,
  totalInteraksi REAL NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

-- Rostering table for monthly workforce planning
CREATE TABLE IF NOT EXISTS rosterings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bulan INTEGER NOT NULL,
  tahun INTEGER NOT NULL,
  jumlah_karyawan INTEGER NOT NULL,
  hari_libur_nasional INTEGER DEFAULT 0,
  cuti_bersama INTEGER DEFAULT 0,
  agent_names TEXT DEFAULT '{}',  -- JSON: {"1": "Name", "2": "Name"}
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(bulan, tahun)
);

-- Daily shift assignments per agent per rostering
CREATE TABLE IF NOT EXISTS roster_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rostering_id INTEGER NOT NULL,
  agent_index INTEGER NOT NULL,  -- 1-based index matching agent order
  tanggal INTEGER NOT NULL,       -- day of month (1-31)
  shift_code TEXT,                -- e.g. 'P', 'S', 'M', 'L', 'C', etc.
  catatan TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(rostering_id) REFERENCES rosterings(id) ON DELETE CASCADE,
  UNIQUE(rostering_id, agent_index, tanggal)
);
CREATE INDEX IF NOT EXISTS idx_shifts_rostering ON roster_shifts(rostering_id);

-- Login rate-limiting: tracks failed attempts per IP to enforce a
-- 5-strike lockout window (15 min) before the account can be retried.
CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  failed_count INTEGER DEFAULT 0,
  locked_until TEXT
);

-- Master data karyawan rostering (juga dibuat otomatis oleh API saat pertama dipakai)
CREATE TABLE IF NOT EXISTS roster_teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color TEXT,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS roster_employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  team TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
