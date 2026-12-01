-- Inquiries: every bridal inquiry from the website (or added by Leti) and what happened
-- to it. Rollback: migrations-down/0002_inquiries.down.sql.
CREATE TABLE inquiries (
  id                TEXT PRIMARY KEY,
  source            TEXT NOT NULL CHECK (source IN ('website', 'manual')),
  external_id       TEXT UNIQUE,                     -- the website's id for this submission: no duplicates
  status            TEXT NOT NULL DEFAULT 'new'
                      CHECK (status IN ('new', 'pending', 'booked', 'declined', 'completed')),
  bride_name        TEXT NOT NULL,
  email             TEXT NOT NULL,
  phone             TEXT NOT NULL DEFAULT '',
  wedding_date      TEXT NOT NULL DEFAULT '',
  venue             TEXT NOT NULL DEFAULT '',
  city              TEXT NOT NULL DEFAULT '',
  region            TEXT NOT NULL DEFAULT '',
  scope             TEXT NOT NULL DEFAULT '',        -- "Bride only", "Destination wedding", ...
  party_size        TEXT NOT NULL DEFAULT '',
  ready_by          TEXT NOT NULL DEFAULT '',
  getting_ready     TEXT NOT NULL DEFAULT '',
  travel            TEXT NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',        -- style / skin notes, inspiration, how she heard
  details_json      TEXT NOT NULL DEFAULT '{}',      -- every field the form sent, as received
  category          TEXT CHECK (category IS NULL OR category IN ('local', 'destination')),
  category_source   TEXT CHECK (category_source IS NULL OR category_source IN ('auto', 'bride', 'leti')),
  choice_token_hash TEXT UNIQUE,                     -- lets the bride answer "local or destination?"
  pricing_sent_at   TEXT,
  followups_sent    INTEGER NOT NULL DEFAULT 0,
  next_followup_at  TEXT,
  followups_paused  INTEGER NOT NULL DEFAULT 0 CHECK (followups_paused IN (0, 1)),
  decline_reason    TEXT NOT NULL DEFAULT '',
  wedding_id        TEXT REFERENCES weddings (id),
  received_at       TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX inquiries_status ON inquiries (status, received_at);
CREATE INDEX inquiries_followup ON inquiries (status, next_followup_at);

CREATE TABLE inquiry_events (
  id         TEXT PRIMARY KEY,
  inquiry_id TEXT NOT NULL REFERENCES inquiries (id),
  at         TEXT NOT NULL,
  actor      TEXT NOT NULL CHECK (actor IN ('leti', 'system', 'bride')),
  kind       TEXT NOT NULL,                          -- received, note, email, status, ...
  text       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX inquiry_events_inquiry ON inquiry_events (inquiry_id, at);
