-- Leti Silva Beauty · The Bridal Atelier — initial schema.
-- Rollback: migrations-down/0001_init.down.sql (tested in test/schema.test.ts).

-- ── People ────────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,              -- always stored lower-case
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin', 'client')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at    TEXT NOT NULL,
  last_login_at TEXT
);

-- ── Weddings: ONE record per bride. Local vs destination is a property, not a
--    second table — changing it never moves or copies data. ────────────────────
CREATE TABLE weddings (
  id             TEXT PRIMARY KEY,
  category       TEXT NOT NULL CHECK (category IN ('local', 'destination')),
  bride_name     TEXT NOT NULL,
  bride_email    TEXT NOT NULL,
  phone          TEXT NOT NULL DEFAULT '',
  wedding_date   TEXT,                             -- YYYY-MM-DD, NULL while undecided
  timezone       TEXT NOT NULL DEFAULT 'America/New_York',
  ready_by       TEXT NOT NULL DEFAULT '',
  venue          TEXT NOT NULL DEFAULT '',
  location       TEXT NOT NULL DEFAULT '',
  getting_ready  TEXT NOT NULL DEFAULT '',
  party_size     INTEGER NOT NULL DEFAULT 1 CHECK (party_size BETWEEN 1 AND 99),
  collection     TEXT NOT NULL DEFAULT '',
  quote_cents    INTEGER CHECK (quote_cents IS NULL OR quote_cents >= 0),  -- NULL until Leti reviews a quote
  stage          TEXT NOT NULL DEFAULT 'inquiry'
                   CHECK (stage IN ('inquiry', 'proposal', 'agreement', 'preview', 'wedding', 'complete')),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'archived')),
  date_reserved  INTEGER NOT NULL DEFAULT 0 CHECK (date_reserved IN (0, 1)),
  travel_notes   TEXT NOT NULL DEFAULT '',
  client_notes   TEXT NOT NULL DEFAULT '',         -- shown to the bride
  private_notes  TEXT NOT NULL DEFAULT '',         -- never shown to the bride
  client_user_id TEXT UNIQUE REFERENCES users (id),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX weddings_category ON weddings (category, status, wedding_date);

-- ── Access: invitations (clients only — there is no role column, so an invitation
--    can never grant admin), one-time sign-in links, sessions ────────────────────
CREATE TABLE invitations (
  id          TEXT PRIMARY KEY,
  wedding_id  TEXT NOT NULL REFERENCES weddings (id),
  email       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,                -- SHA-256 of the emailed token
  expires_at  TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at  TEXT,
  created_by  TEXT NOT NULL REFERENCES users (id),
  created_at  TEXT NOT NULL
);
CREATE INDEX invitations_wedding ON invitations (wedding_id, created_at);

CREATE TABLE login_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,                   -- SHA-256 of the cookie value
  user_id      TEXT NOT NULL REFERENCES users (id),
  csrf         TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ip           TEXT NOT NULL DEFAULT '',
  user_agent   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE rate_limits (
  key          TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);

-- ── Inspiration & files. wedding_id NULL = a studio-wide document (e.g. the
--    pricing guide) that every invited bride may see once marked visible. ───────
CREATE TABLE files (
  id             TEXT PRIMARY KEY,
  wedding_id     TEXT REFERENCES weddings (id),
  kind           TEXT NOT NULL CHECK (kind IN ('photo', 'video', 'document', 'link')),
  title          TEXT NOT NULL,
  storage_key    TEXT,
  content_type   TEXT,
  size_bytes     INTEGER NOT NULL DEFAULT 0,
  url            TEXT,
  client_visible INTEGER NOT NULL DEFAULT 0 CHECK (client_visible IN (0, 1)),
  uploaded_by    TEXT NOT NULL REFERENCES users (id),
  created_at     TEXT NOT NULL,
  deleted_at     TEXT,
  CHECK ((kind = 'link') = (url IS NOT NULL)),
  CHECK ((kind = 'link') = (storage_key IS NULL))
);
CREATE INDEX files_wedding ON files (wedding_id, created_at);

-- ── Agreements: every upload is a new immutable version ───────────────────────
CREATE TABLE agreements (
  id               TEXT PRIMARY KEY,
  wedding_id       TEXT NOT NULL REFERENCES weddings (id),
  version          INTEGER NOT NULL,
  title            TEXT NOT NULL,
  storage_key      TEXT NOT NULL,
  sha256           TEXT NOT NULL,                  -- digest of the exact PDF bytes
  size_bytes       INTEGER NOT NULL,
  status           TEXT NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'sent', 'signed', 'superseded', 'void')),
  created_by       TEXT NOT NULL REFERENCES users (id),
  created_at       TEXT NOT NULL,
  sent_at          TEXT,
  reminder_sent_at TEXT,
  UNIQUE (wedding_id, version)
);

CREATE TRIGGER agreements_content_immutable
BEFORE UPDATE OF wedding_id, version, title, storage_key, sha256, size_bytes ON agreements
BEGIN
  SELECT RAISE(ABORT, 'agreement content is immutable - upload a new version');
END;

CREATE TRIGGER agreements_signed_is_final
BEFORE UPDATE OF status ON agreements
WHEN OLD.status = 'signed' AND NEW.status <> 'signed'
BEGIN
  SELECT RAISE(ABORT, 'a signed agreement cannot change status');
END;

CREATE TRIGGER agreements_keep_history
BEFORE DELETE ON agreements
WHEN OLD.status <> 'draft'
BEGIN
  SELECT RAISE(ABORT, 'sent or signed agreements are never deleted');
END;

CREATE TABLE signatures (
  id              TEXT PRIMARY KEY,
  agreement_id    TEXT NOT NULL UNIQUE REFERENCES agreements (id),
  wedding_id      TEXT NOT NULL REFERENCES weddings (id),
  signer_user_id  TEXT NOT NULL REFERENCES users (id),
  signer_name     TEXT NOT NULL,                   -- typed by the signer
  signer_email    TEXT NOT NULL,
  document_sha256 TEXT NOT NULL,                   -- digest of the bytes she was shown
  consent_text    TEXT NOT NULL,                   -- the exact consent wording agreed to
  mode            TEXT NOT NULL CHECK (mode IN ('demo', 'live')),
  ip              TEXT NOT NULL DEFAULT '',
  user_agent      TEXT NOT NULL DEFAULT '',
  signed_at       TEXT NOT NULL
);

CREATE TRIGGER signatures_no_update BEFORE UPDATE ON signatures
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;

CREATE TRIGGER signatures_no_delete BEFORE DELETE ON signatures
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;

-- ── Money. charges = what is owed; receipts = money received.
--    Only a trusted Stripe settlement can ever be "verified": the CHECK below makes
--    a verified manual entry impossible at the database level. ───────────────────
CREATE TABLE charges (
  id           TEXT PRIMARY KEY,
  wedding_id   TEXT NOT NULL REFERENCES weddings (id),
  kind         TEXT NOT NULL CHECK (kind IN ('retainer', 'balance', 'adjustment', 'other')),
  label        TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,                   -- adjustments may be negative
  due_date     TEXT,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'void')),
  created_by   TEXT NOT NULL REFERENCES users (id),
  created_at   TEXT NOT NULL
);
CREATE INDEX charges_wedding ON charges (wedding_id, created_at);

CREATE TABLE receipts (
  id           TEXT PRIMARY KEY,
  wedding_id   TEXT NOT NULL REFERENCES weddings (id),
  charge_id    TEXT REFERENCES charges (id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  source       TEXT NOT NULL CHECK (source IN ('manual', 'stripe')),
  verified     INTEGER NOT NULL CHECK (verified IN (0, 1)),
  provider_ref TEXT UNIQUE,                        -- Stripe payment reference; prevents double credit
  method       TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  received_on  TEXT NOT NULL,
  created_by   TEXT REFERENCES users (id),
  created_at   TEXT NOT NULL,
  voided_at    TEXT,
  CHECK ((source = 'stripe') = (verified = 1)),
  CHECK ((source = 'stripe') = (provider_ref IS NOT NULL))
);
CREATE INDEX receipts_wedding ON receipts (wedding_id, created_at);

CREATE TABLE stripe_events (
  id          TEXT PRIMARY KEY,                    -- Stripe event id: makes webhooks idempotent
  type        TEXT NOT NULL,
  outcome     TEXT NOT NULL,
  received_at TEXT NOT NULL
);

-- ── Email outbox (every message, sent or captured), audit trail, settings ─────
CREATE TABLE email_outbox (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  to_email    TEXT NOT NULL,
  subject     TEXT NOT NULL,
  body_text   TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('captured', 'sent', 'failed', 'blocked')),
  provider_id TEXT,
  error       TEXT,
  dedupe_key  TEXT UNIQUE,                         -- prevents duplicate automated emails
  wedding_id  TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE audit_log (
  id         TEXT PRIMARY KEY,
  at         TEXT NOT NULL,
  actor_id   TEXT,
  actor_role TEXT NOT NULL,
  action     TEXT NOT NULL,
  wedding_id TEXT,
  target_id  TEXT,
  ip         TEXT NOT NULL DEFAULT '',
  detail     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX audit_wedding ON audit_log (wedding_id, at);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
