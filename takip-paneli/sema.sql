-- Is Paneli - v0.5
-- SQLite schema. All stored values are canonical English codes;
-- Turkish labels are resolved by the frontend dictionary.
-- Statements are idempotent (IF NOT EXISTS) so re-running is safe.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  username      TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,                 -- argon2id
  role          TEXT    NOT NULL CHECK (role IN ('ADMIN', 'STAFF')),
  is_active     INTEGER NOT NULL DEFAULT 1,       -- 0 -> cannot sign in
  totp_secret   TEXT,                             -- 2FA scaffold; unused while flag is off
  totp_enabled  INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------ qualities
CREATE TABLE IF NOT EXISTS qualities (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

-- --------------------------------------------------------------- stocks
CREATE TABLE IF NOT EXISTS stocks (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  quality_id INTEGER NOT NULL REFERENCES qualities(id),
  thickness  REAL    NOT NULL,
  size       TEXT    NOT NULL,                    -- "100x200" (unitless)
  quantity   INTEGER NOT NULL DEFAULT 0,
  is_visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (quality_id, thickness, size)
);

-- Movement rows carry text snapshots so history survives deletions,
-- including the acting user's name (users can be deleted permanently).
CREATE TABLE IF NOT EXISTS stock_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_name  TEXT    NOT NULL,
  type       TEXT    NOT NULL CHECK (type IN ('ADD', 'REMOVE')),
  quality    TEXT    NOT NULL,
  thickness  REAL    NOT NULL,
  quantity   INTEGER NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- --------------------------------------------------------------- orders
CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  company          TEXT NOT NULL,
  product          TEXT NOT NULL,
  quality          TEXT NOT NULL,
  thickness        REAL NOT NULL,
  size             TEXT NOT NULL,
  quantity         INTEGER NOT NULL,
  price            TEXT NOT NULL,                 -- stored as entered; no currency, no tax
  status           TEXT NOT NULL DEFAULT 'NEW'
                   CHECK (status IN ('NEW', 'PREPARING', 'READY', 'DELIVERED')),
  note             TEXT,
  deduction_status TEXT NOT NULL DEFAULT 'PENDING'
                   CHECK (deduction_status IN ('PENDING', 'DONE', 'NOT_NEEDED')),
  created_by_name  TEXT NOT NULL,                 -- snapshot; users can be deleted
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS order_movements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  user_name   TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN
              ('CREATED', 'EDITED', 'DELETED', 'STATUS', 'DEDUCTED', 'NO_DEDUCTION')),
  company     TEXT NOT NULL,                      -- snapshot
  product     TEXT NOT NULL,                      -- snapshot
  from_status TEXT,
  to_status   TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------- products
-- Products and stocks are fully independent: no FK, no sync.
CREATE TABLE IF NOT EXISTS products (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  quantity   INTEGER NOT NULL DEFAULT 0,
  quality    TEXT NOT NULL,
  price      TEXT NOT NULL,
  heat       TEXT NOT NULL CHECK (heat  IN ('YES', 'NO', 'PARTIAL')),
  paint      TEXT NOT NULL CHECK (paint IN ('YES', 'NO', 'PARTIAL')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS product_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_name  TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN
             ('CREATED', 'EDITED', 'DELETED', 'INCREASED', 'DECREASED')),
  code       TEXT NOT NULL,                       -- snapshot
  name       TEXT NOT NULL,                       -- snapshot
  quantity   INTEGER,
  reason     TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------- sessions
CREATE TABLE IF NOT EXISTS sessions (
  sid        TEXT PRIMARY KEY,
  user_id    INTEGER,
  data       TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- Brute-force protection: failed sign-in attempts (approved addition)
CREATE TABLE IF NOT EXISTS login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL,
  ip         TEXT NOT NULL,
  success    INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(username, ip, created_at);

-- ------------------------------------------------------ uploaded files
-- Every upload is an independent file; nothing is versioned or
-- replaced. Same-name files are told apart by their upload timestamp.
-- Files are deleted only together with their parent record.
CREATE TABLE IF NOT EXISTS order_files (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  file_key   TEXT    NOT NULL,
  file_name  TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_order_files ON order_files(order_id);

CREATE TABLE IF NOT EXISTS product_files (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  file_key   TEXT    NOT NULL,
  file_name  TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_product_files ON product_files(product_id);
