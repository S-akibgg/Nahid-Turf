import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(process.env.DB_FILE || 'turf.db');
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('client','owner')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS turfs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  location TEXT NOT NULL,
  price_per_hour REAL NOT NULL,
  description TEXT,
  image TEXT,
  open_hour INTEGER NOT NULL DEFAULT 6,
  close_hour INTEGER NOT NULL DEFAULT 23
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  turf_id INTEGER NOT NULL REFERENCES turfs(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  start_hour INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','cancelled','blocked')),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- The database itself refuses double-booking of an active slot.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_slot
  ON bookings(turf_id, date, start_hour)
  WHERE status IN ('pending','confirmed','blocked');
`);

// Safe upgrades for an existing database (adds payment columns if missing)
const addCol = (table, col, def) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col))
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};
// A manager is stored as an 'owner' row with is_manager=1 (the role CHECK can't be altered in SQLite)
addCol('users', 'is_manager', 'INTEGER DEFAULT 0');
addCol('users', 'phone', "TEXT DEFAULT ''");
addCol('users', 'supabase_uid', 'TEXT');
addCol('bookings', 'coupon_code', 'TEXT');
addCol('bookings', 'discount', 'REAL DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('percent','fixed')),
  value REAL NOT NULL,
  min_total REAL NOT NULL DEFAULT 0,
  max_uses INTEGER,
  expires TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  read_at TEXT
);`);
db.exec(`CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL CHECK (length(comment) BETWEEN 8 AND 800),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS reviews_recent ON reviews(created_at DESC, id DESC);`);
db.exec(`CREATE TABLE IF NOT EXISTS review_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL,
  image_data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS review_photos_review ON review_photos(review_id, id);`);
db.exec(`CREATE TABLE IF NOT EXISTS owner_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS owner_notifications_unread ON owner_notifications(owner_id, is_read, id DESC);`);
db.exec(`CREATE TABLE IF NOT EXISTS bkash_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  payment_id TEXT UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  turf_id INTEGER NOT NULL REFERENCES turfs(id),
  booking_ids TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  format TEXT NOT NULL CHECK (format IN ('5v5','7v7')),
  status TEXT NOT NULL CHECK (status IN ('creating','pending','paid','failed','expired')),
  trx_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS bkash_payments_pending_expiry ON bkash_payments(status, expires_at);
`);
addCol('turfs', 'slot_minutes', 'INTEGER DEFAULT 60');
addCol('bookings', 'start_min', 'INTEGER');
db.exec('UPDATE bookings SET start_min = start_hour * 60 WHERE start_min IS NULL');
addCol('turfs', 'phone', "TEXT DEFAULT ''");
addCol('turfs', 'amenities', "TEXT DEFAULT ''");
addCol('turfs', 'price_afternoon', 'REAL');
addCol('turfs', 'price_night', 'REAL');
addCol('turfs', 'price_midnight', 'REAL');
addCol('turfs', 'bkash_number', "TEXT DEFAULT ''");
addCol('turfs', 'nagad_number', "TEXT DEFAULT ''");
addCol('bookings', 'payment_method', 'TEXT');
addCol('bookings', 'trx_id', 'TEXT');
addCol('bookings', 'payer_number', 'TEXT');
addCol('bookings', 'payment_status', "TEXT DEFAULT 'unpaid'");
addCol('bookings', 'format', 'TEXT');
db.exec('CREATE INDEX IF NOT EXISTS bookings_user_date ON bookings(user_id, date DESC, start_min DESC); CREATE INDEX IF NOT EXISTS bookings_payment_reference ON bookings(payment_method, trx_id);');
db.exec('CREATE INDEX IF NOT EXISTS bookings_turf_date_status ON bookings(turf_id, date, status);');
// One payment (TrxID) can now cover several slots, so TrxID reuse is checked in code instead
db.exec('DROP INDEX IF EXISTS uniq_trx');
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_min ON bookings(turf_id, date, start_min) WHERE status IN ('pending','confirmed','blocked')");
// Per-month booking mode: open (online booking), preview (trial, view only), closed
db.exec(`CREATE TABLE IF NOT EXISTS turf_months (
  turf_id INTEGER NOT NULL REFERENCES turfs(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('open','preview','closed')),
  PRIMARY KEY (turf_id, month)
)`);

// Password reset: only the SHA-256 hash of a single-use token is stored.
addCol('users', 'token_version', 'INTEGER DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user ON password_reset_tokens(user_id, expires_at);`);

// AI usage is counted per user per day so one account cannot exhaust a provider budget.
db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);`);

export default db;
