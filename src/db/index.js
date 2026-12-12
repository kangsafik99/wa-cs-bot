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
  `,
  // 3: knowledge base (fase 3)
  `
  CREATE TABLE knowledge_sources (
    id          INTEGER PRIMARY KEY,
    type        TEXT NOT NULL,             -- text | faq | pdf | docx | url
    title       TEXT NOT NULL,
    content     TEXT NOT NULL DEFAULT '',  -- teks (text/pdf/docx/url) atau JSON [{q,a}] (faq)
    url         TEXT,
    filename    TEXT,
    enabled     INTEGER NOT NULL DEFAULT 1,
    status      TEXT NOT NULL DEFAULT 'pending', -- pending | indexing | indexed | error
    error       TEXT,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE knowledge_chunks (
    id          INTEGER PRIMARY KEY,
    source_id   INTEGER NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
    idx         INTEGER NOT NULL,
    text        TEXT NOT NULL,
    tokens      INTEGER NOT NULL,
    embedding   BLOB,     -- Float32Array mentah
    embed_model TEXT      -- nama model embedding yang membuat vektor ini
  );
  CREATE INDEX idx_chunks_source ON knowledge_chunks(source_id, idx);

  -- Index kata kunci (BM25). Tokenizer trigram = pencocokan sebagian kata, supaya
  -- kata dasar ("bayar", "cicil") cocok dengan kata berimbuhan ("pembayaran", "dicicil").
  CREATE VIRTUAL TABLE knowledge_fts USING fts5(
    text, content='knowledge_chunks', content_rowid='id', tokenize='trigram remove_diacritics 1'
  );
  CREATE TRIGGER knowledge_chunks_ai AFTER INSERT ON knowledge_chunks BEGIN
    INSERT INTO knowledge_fts(rowid, text) VALUES (new.id, new.text);
  END;
  CREATE TRIGGER knowledge_chunks_ad AFTER DELETE ON knowledge_chunks BEGIN
    INSERT INTO knowledge_fts(knowledge_fts, rowid, text) VALUES ('delete', old.id, old.text);
  END;
  CREATE TRIGGER knowledge_chunks_au AFTER UPDATE OF text ON knowledge_chunks BEGIN
    INSERT INTO knowledge_fts(knowledge_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO knowledge_fts(rowid, text) VALUES (new.id, new.text);
  END;
  `,
  // 4: belajar (fase 4): contoh, import, panduan gaya, draf, log mode
  `
  ALTER TABLE contacts ADD COLUMN exclude_learning INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE imports (
    id             INTEGER PRIMARY KEY,
    filename       TEXT NOT NULL,
    business_names TEXT NOT NULL,         -- JSON array nama pengirim pihak bisnis
    messages       INTEGER NOT NULL DEFAULT 0,
    examples       INTEGER NOT NULL DEFAULT 0,
    skipped        INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL
  );

  CREATE TABLE examples (
    id           INTEGER PRIMARY KEY,
    question     TEXT NOT NULL,
    answer       TEXT NOT NULL,
    source       TEXT NOT NULL,            -- live | import | edit | correction
    contact_id   INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    import_id    INTEGER REFERENCES imports(id) ON DELETE SET NULL,
    answer_msg_id INTEGER,                 -- (live) id pesan balasan pertama, kunci pembaruan
    starred      INTEGER NOT NULL DEFAULT 0,
    hash         TEXT NOT NULL,            -- deduplikasi pasangan yang sama persis
    q_ts         INTEGER,
    a_ts         INTEGER,
    embedding    BLOB,
    embed_model  TEXT,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX idx_examples_hash ON examples(hash);
  CREATE UNIQUE INDEX idx_examples_answer_msg ON examples(answer_msg_id) WHERE answer_msg_id IS NOT NULL;
  CREATE INDEX idx_examples_created ON examples(created_at DESC);
  CREATE INDEX idx_examples_contact ON examples(contact_id);

  CREATE VIRTUAL TABLE examples_fts USING fts5(
    question, answer, content='examples', content_rowid='id', tokenize='trigram remove_diacritics 1'
  );
  CREATE TRIGGER examples_ai AFTER INSERT ON examples BEGIN
    INSERT INTO examples_fts(rowid, question, answer) VALUES (new.id, new.question, new.answer);
  END;
  CREATE TRIGGER examples_ad AFTER DELETE ON examples BEGIN
    INSERT INTO examples_fts(examples_fts, rowid, question, answer) VALUES ('delete', old.id, old.question, old.answer);
  END;
  CREATE TRIGGER examples_au AFTER UPDATE OF question, answer ON examples BEGIN
    INSERT INTO examples_fts(examples_fts, rowid, question, answer) VALUES ('delete', old.id, old.question, old.answer);
    INSERT INTO examples_fts(rowid, question, answer) VALUES (new.id, new.question, new.answer);
  END;

  CREATE TABLE style_guides (
    id            INTEGER PRIMARY KEY,
    content       TEXT NOT NULL,
    source        TEXT NOT NULL,           -- ai | manual | restore
    example_count INTEGER NOT NULL DEFAULT 0,
    provider      TEXT,
    model         TEXT,
    created_at    INTEGER NOT NULL
  );

  -- Draf agen. Fase 4: draf bayangan (kind = shadow). Fase 5+: draf persetujuan.
  CREATE TABLE drafts (
    id               INTEGER PRIMARY KEY,
    contact_id       INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    kind             TEXT NOT NULL,        -- shadow | approval
    mode             TEXT NOT NULL,
    status           TEXT NOT NULL,        -- membuat | menunggu | dinilai | kedaluwarsa | gagal
    trigger_msg_id   INTEGER NOT NULL,     -- pesan pelanggan terakhir yang dijawab draf
    question         TEXT NOT NULL,
    reply            TEXT,
    data             TEXT,                 -- JSON draf lengkap (confidence, grounded, sources, ...)
    chunks           TEXT,                 -- JSON potongan knowledge yang dipakai
    example_ids      TEXT,                 -- JSON id contoh yang dipakai
    provider         TEXT,
    model            TEXT,
    error            TEXT,
    human_reply      TEXT,
    score_content    REAL,
    score_style      REAL,
    score_cosine     REAL,
    score            REAL,                 -- rata-rata isi & gaya (1–5)
    score_notes      TEXT,
    score_provider   TEXT,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL,
    scored_at        INTEGER
  );
  CREATE INDEX idx_drafts_contact ON drafts(contact_id, id DESC);
  CREATE INDEX idx_drafts_status ON drafts(kind, status);
  CREATE INDEX idx_drafts_scored ON drafts(kind, scored_at DESC);

  CREATE TABLE mode_log (
    id         INTEGER PRIMARY KEY,
    from_mode  TEXT,
    to_mode    TEXT NOT NULL,
    actor      TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
  // 5: mode Persetujuan + notifikasi (fase 5)
  //   status draf persetujuan: membuat | menunggu | mengirim | disetujui | diedit | ditolak | kedaluwarsa | didahului | gagal
  `
  ALTER TABLE drafts ADD COLUMN final_reply TEXT;          -- teks yang benar-benar dikirim
  ALTER TABLE drafts ADD COLUMN reject_reason TEXT;
  ALTER TABLE drafts ADD COLUMN decided_by TEXT;
  ALTER TABLE drafts ADD COLUMN decided_at INTEGER;
  ALTER TABLE drafts ADD COLUMN sent_msg_id INTEGER;
  ALTER TABLE drafts ADD COLUMN guard_reason TEXT;         -- alasan masuk antrian (fase 6: aturan pengecualian)
  ALTER TABLE drafts ADD COLUMN telegram_at INTEGER;       -- notifikasi Telegram pertama terkirim
  ALTER TABLE drafts ADD COLUMN reminders INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE drafts ADD COLUMN reminded_at INTEGER;
  CREATE INDEX idx_drafts_decided ON drafts(kind, decided_at DESC);

  ALTER TABLE messages ADD COLUMN draft_id INTEGER;        -- pesan bot hasil draf yang disetujui

  CREATE TABLE notifications (
    id         INTEGER PRIMARY KEY,
    type       TEXT NOT NULL,
    title      TEXT NOT NULL,
    body       TEXT,
    contact_id INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
    draft_id   INTEGER,
    read       INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_notifications_created ON notifications(id DESC);
  `,
  // 6: mode Otomatis, handover, menu (fase 6)
  //   status draf tambahan: otomatis (terkirim sendiri oleh agen) | handover (pelanggan minta manusia)
  `
  ALTER TABLE drafts ADD COLUMN rating TEXT;               -- up | down (balasan otomatis dinilai admin)
  ALTER TABLE drafts ADD COLUMN correction TEXT;           -- jawaban koreksi saat 👎
  ALTER TABLE drafts ADD COLUMN rated_at INTEGER;
  CREATE INDEX idx_drafts_rated ON drafts(rated_at DESC);

  ALTER TABLE contacts ADD COLUMN status_at INTEGER;       -- kapan status agent/human terakhir berubah
  ALTER TABLE contacts ADD COLUMN status_reason TEXT;      -- alasan handover
  ALTER TABLE contacts ADD COLUMN menu_at INTEGER;         -- menu angka terakhir ditampilkan
  -- Kontak yang sudah human sebelum fase 6: hitung timeout kembali-ke-agen mulai sekarang.
  UPDATE contacts SET status_at = CAST(strftime('%s','now') AS INTEGER) WHERE status = 'human';
  `,
  // 7: anti-spam, hot lead, jam operasional (fase 7)
  `
  ALTER TABLE contacts ADD COLUMN lead_score INTEGER;      -- skor AI 0–100 dari draf terakhir
  ALTER TABLE contacts ADD COLUMN hot_lead INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE contacts ADD COLUMN hot_lead_at INTEGER;
  ALTER TABLE contacts ADD COLUMN lead_reason TEXT;        -- mis. kata kunci "harga" / skor AI 85
  ALTER TABLE contacts ADD COLUMN hours_notice_at INTEGER; -- pesan "di luar jam kerja" terakhir
  CREATE INDEX idx_contacts_hot ON contacts(hot_lead, hot_lead_at DESC);

  ALTER TABLE messages ADD COLUMN ignored TEXT;            -- spam: tersimpan, tapi tidak diproses agen
  `,
  // 8: atribusi iklan, closing, log Conversions API (fase 8)
  `
  ALTER TABLE contacts ADD COLUMN ad_source_type TEXT;     -- sourceType dari externalAdReply (mis. ad)
  ALTER TABLE contacts ADD COLUMN ad_clicked_at INTEGER;   -- waktu klik iklan terakhir yang terdeteksi
  ALTER TABLE contacts ADD COLUMN closed_at INTEGER;       -- closing terakhir
  CREATE INDEX idx_contacts_source ON contacts(source);

  CREATE TABLE closings (
    id          INTEGER PRIMARY KEY,
    contact_id  INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    value       INTEGER NOT NULL,                -- IDR
    note        TEXT,
    created_by  TEXT,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX idx_closings_contact ON closings(contact_id, created_at DESC);

  CREATE TABLE capi_events (
    id              INTEGER PRIMARY KEY,
    contact_id      INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    closing_id      INTEGER REFERENCES closings(id) ON DELETE SET NULL,
    event_name      TEXT NOT NULL,               -- LeadSubmitted | Purchase
    event_id        TEXT NOT NULL UNIQUE,
    value           INTEGER,
    payload         TEXT NOT NULL,               -- JSON satu event (tanpa access token)
    status          TEXT NOT NULL,               -- pending | sent | failed
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER,
    response        TEXT,                        -- respons Meta terakhir (JSON)
    error           TEXT,
    test            INTEGER NOT NULL DEFAULT 0,  -- 1 = test event (test_event_code)
    created_by      TEXT,
    created_at      INTEGER NOT NULL,
    sent_at         INTEGER
  );
  CREATE INDEX idx_capi_contact ON capi_events(contact_id, event_name);
  CREATE INDEX idx_capi_status ON capi_events(status, next_attempt_at);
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
