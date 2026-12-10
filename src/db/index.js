// Database SQLite (better-sqlite3), satu file di data/bot.db.
// Migrasi sederhana: daftar langkah berurutan, versi tersimpan di PRAGMA user_version.
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { config } from '../config.js'

const MIGRATIONS = [
  // 1: dasar (fase 2)
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE contacts (
    id              INTEGER PRIMARY KEY,
    lid             TEXT UNIQUE,
    pn              TEXT UNIQUE,
    phone           TEXT,
    reply_jid       TEXT NOT NULL,
    name            TEXT,
    status          TEXT NOT NULL DEFAULT 'agent',  -- agent | human
    source          TEXT NOT NULL DEFAULT 'organic', -- ad | organic
    ctwa_clid       TEXT,
    ad_id           TEXT,
    ad_source_url   TEXT,
    ad_headline     TEXT,
    first_seen_at   INTEGER NOT NULL,
    last_message_at INTEGER,
    last_message    TEXT,
    unread          INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_contacts_last ON contacts(last_message_at DESC);

  CREATE TABLE messages (
    id           INTEGER PRIMARY KEY,
    contact_id   INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    wa_id        TEXT,
    direction    TEXT NOT NULL,  -- in | out
    sender       TEXT NOT NULL,  -- customer | bot | human_phone | human_dashboard
    type         TEXT,
    text         TEXT NOT NULL DEFAULT '',
    ts           INTEGER NOT NULL, -- detik (unix)
    status       TEXT,             -- pending | sent | failed
    raw          TEXT,             -- JSON mentah (hanya untuk pesan tertentu)
    created_at   INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX idx_messages_wa ON messages(contact_id, wa_id) WHERE wa_id IS NOT NULL;
  CREATE INDEX idx_messages_contact_ts ON messages(contact_id, ts);
  CREATE INDEX idx_messages_ts ON messages(ts);

  CREATE TABLE sessions (
    sid     TEXT PRIMARY KEY,
    expires INTEGER NOT NULL,
    data    TEXT NOT NULL
  );
  `,
  // 2: antrian inbox & waktu tunggu (fase 2, dashboard React)
  `
  ALTER TABLE contacts ADD COLUMN last_direction TEXT;     -- in | out (pesan terakhir)
  ALTER TABLE contacts ADD COLUMN waiting_since INTEGER;   -- ts pesan pelanggan pertama yang belum dibalas
  UPDATE contacts SET last_direction = (
    SELECT direction FROM messages m WHERE m.contact_id = contacts.id ORDER BY ts DESC, id DESC LIMIT 1
  );
  UPDATE contacts SET waiting_since = (
    SELECT MIN(ts) FROM messages m WHERE m.contact_id = contacts.id AND m.direction = 'in'
      AND m.ts >= COALESCE((SELECT MAX(ts) FROM messages o WHERE o.contact_id = contacts.id AND o.direction = 'out'), 0)
  ) WHERE last_direction = 'in';
  CREATE INDEX idx_contacts_waiting ON contacts(last_direction, waiting_since);
  `
]

export function migrate(db) {
  const current = db.pragma('user_version', { simple: true })
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v])
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
}

export function openDb(file = path.join(config.dataDir, 'bot.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  migrate(db)
  return db
}

let _db = null
/** Koneksi DB bersama aplikasi. */
export function getDb() {
  if (!_db) _db = openDb()
  return _db
}

/** Untuk tes: pakai DB lain (mis. ':memory:'). */
export function setDb(db) {
  _db = db
}

export function closeDb() {
  if (_db) {
    _db.close()
    _db = null
  }
}
