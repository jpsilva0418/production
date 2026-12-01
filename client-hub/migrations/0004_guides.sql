-- Pricing guide PDFs uploaded by Leti (local and destination). Stored in the database in
-- pieces so they work without file storage. Each has an unguessable link for brides.
-- Rollback: migrations-down/0004_guides.down.sql.
CREATE TABLE guides (
  kind       TEXT PRIMARY KEY CHECK (kind IN ('local', 'destination')),
  filename   TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  token      TEXT NOT NULL UNIQUE,
  updated_at TEXT NOT NULL
);
CREATE TABLE guide_chunks (
  kind TEXT NOT NULL,
  idx  INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (kind, idx)
);
