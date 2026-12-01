-- Messages between Leti and each bride, in-portal notifications, contract responses
-- (accept / decline with a comment), amendments, Leti's private notes and the bride's
-- product list. Rollback: migrations-down/0005_messages.down.sql.

-- One conversation per wedding. sender_role says which side wrote it.
CREATE TABLE messages (
  id           TEXT PRIMARY KEY,
  wedding_id   TEXT NOT NULL REFERENCES weddings (id),
  sender_role  TEXT NOT NULL CHECK (sender_role IN ('admin', 'client')),
  sender_id    TEXT NOT NULL REFERENCES users (id),
  body         TEXT NOT NULL DEFAULT '',
  storage_key  TEXT,                                 -- attached photo / PDF, if any
  content_type TEXT,
  file_name    TEXT,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  read_at      TEXT,                                 -- when the other side opened it
  deleted_at   TEXT,
  CHECK (body <> '' OR storage_key IS NOT NULL)
);
CREATE INDEX messages_thread ON messages (wedding_id, created_at);

-- Tapbacks: one reaction per person per message.
CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES messages (id),
  user_id    TEXT NOT NULL REFERENCES users (id),
  reaction   TEXT NOT NULL CHECK (reaction IN ('heart', 'like', 'dislike', 'laugh', 'emphasis', 'question')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

-- The bell: things that need someone's attention.
CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  href       TEXT NOT NULL DEFAULT '',
  wedding_id TEXT REFERENCES weddings (id),
  created_at TEXT NOT NULL,
  read_at    TEXT
);
CREATE INDEX notifications_user ON notifications (user_id, read_at, created_at);

-- A bride's answer to a contract or amendment. Signing itself stays in `signatures`;
-- this records declines (with her reason) and acceptances of amendments.
CREATE TABLE agreement_responses (
  id           TEXT PRIMARY KEY,
  agreement_id TEXT NOT NULL REFERENCES agreements (id),
  wedding_id   TEXT NOT NULL REFERENCES weddings (id),
  decision     TEXT NOT NULL CHECK (decision IN ('declined', 'accepted')),
  comment      TEXT NOT NULL DEFAULT '',
  user_id      TEXT NOT NULL REFERENCES users (id),
  created_at   TEXT NOT NULL
);
CREATE INDEX agreement_responses_agreement ON agreement_responses (agreement_id, created_at);

-- Amendments are agreements too (same immutability, signing and evidence), marked here.
ALTER TABLE agreements ADD COLUMN kind TEXT NOT NULL DEFAULT 'agreement';
ALTER TABLE agreements ADD COLUMN amends_id TEXT;

-- Leti's private notes about a bride. Never shown to the bride.
CREATE TABLE wedding_notes (
  id         TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings (id),
  body       TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX wedding_notes_wedding ON wedding_notes (wedding_id, created_at);

-- Products Leti recommends to this bride (e.g. her custom ShopMy collection).
CREATE TABLE wedding_products (
  id         TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings (id),
  title      TEXT NOT NULL,
  url        TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX wedding_products_wedding ON wedding_products (wedding_id, created_at);
