-- Leti Silva Academy: courses, mini trainings and resources sold to students, with
-- progress, to-dos, check-ins, questions and detailed viewing analytics.
-- Students are ordinary 'client' accounts plus a row in `students` (the users.role CHECK
-- is untouched). Brides are clients linked to a wedding; the two never see each other's
-- pages — the dispatcher decides from these tables.
-- Rollback: migrations-down/0007_academy.down.sql.

CREATE TABLE students (
  user_id        TEXT PRIMARY KEY REFERENCES users (id),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  note           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  last_active_at TEXT
);

CREATE TABLE student_invitations (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  name        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at  TEXT,
  created_by  TEXT NOT NULL REFERENCES users (id),
  created_at  TEXT NOT NULL
);
CREATE INDEX student_invitations_email ON student_invitations (email);

-- Courses ("course"), mini trainings ("mini") and resources ("resource").
CREATE TABLE academy_items (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('course', 'mini', 'resource')),
  title         TEXT NOT NULL,
  subtitle      TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  cover_key     TEXT,
  cover_type    TEXT,
  cover_static  TEXT,                                -- sample covers shipped with the app
  color         TEXT NOT NULL DEFAULT '#b49a78',     -- resource thumbnail colour
  video_key     TEXT,
  video_type    TEXT,
  video_size    INTEGER NOT NULL DEFAULT 0,
  workbook_key  TEXT,
  workbook_name TEXT,
  workbook_size INTEGER NOT NULL DEFAULT 0,
  file_key      TEXT,
  file_name     TEXT,
  file_type     TEXT,
  file_size     INTEGER NOT NULL DEFAULT 0,
  position      INTEGER NOT NULL DEFAULT 0,
  published     INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX academy_items_kind ON academy_items (kind, position);

CREATE TABLE academy_progress (
  user_id      TEXT NOT NULL REFERENCES users (id),
  item_id      TEXT NOT NULL REFERENCES academy_items (id),
  max_position REAL NOT NULL DEFAULT 0,             -- furthest second watched
  duration     REAL NOT NULL DEFAULT 0,
  finished_at  TEXT,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

-- Cheap event log: view, play, q25/q50/q75/q100 (watch milestones), complete, download, click.
CREATE TABLE academy_events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  item_id TEXT,
  kind    TEXT NOT NULL,
  detail  TEXT NOT NULL DEFAULT '',
  at      TEXT NOT NULL
);
CREATE INDEX academy_events_item ON academy_events (item_id, kind);
CREATE INDEX academy_events_user ON academy_events (user_id, at);

CREATE TABLE academy_todo_sections (
  id       TEXT PRIMARY KEY,
  period   TEXT NOT NULL DEFAULT '',                -- e.g. "Month one"
  title    TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE academy_todo_items (
  id         TEXT PRIMARY KEY,
  section_id TEXT NOT NULL REFERENCES academy_todo_sections (id),
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  item_id    TEXT REFERENCES academy_items (id),    -- optional "Open it →"
  position   INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE academy_todo_done (
  user_id TEXT NOT NULL REFERENCES users (id),
  todo_id TEXT NOT NULL REFERENCES academy_todo_items (id),
  done_at TEXT NOT NULL,
  PRIMARY KEY (user_id, todo_id)
);

CREATE TABLE academy_checkin_questions (
  id       TEXT PRIMARY KEY,
  prompt   TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  active   INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);
CREATE TABLE academy_checkins (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  answers    TEXT NOT NULL,                         -- JSON [{q, a}]
  reply      TEXT NOT NULL DEFAULT '',
  replied_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX academy_checkins_user ON academy_checkins (user_id, created_at);

-- Questions & discussion under a module (visible to every student with access).
CREATE TABLE academy_discussion (
  id         TEXT PRIMARY KEY,
  item_id    TEXT NOT NULL REFERENCES academy_items (id),
  user_id    TEXT NOT NULL REFERENCES users (id),
  role       TEXT NOT NULL CHECK (role IN ('admin', 'student')),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX academy_discussion_item ON academy_discussion (item_id, created_at);

CREATE TABLE academy_faq (
  id        TEXT PRIMARY KEY,
  category  TEXT NOT NULL,
  question  TEXT NOT NULL,
  answer    TEXT NOT NULL DEFAULT '',               -- empty = "Coming"
  position  INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1))
);

-- "Ask Leticia": one private conversation per student.
CREATE TABLE academy_messages (
  id           TEXT PRIMARY KEY,
  student_id   TEXT NOT NULL REFERENCES users (id),
  sender_role  TEXT NOT NULL CHECK (sender_role IN ('admin', 'student')),
  sender_id    TEXT NOT NULL REFERENCES users (id),
  body         TEXT NOT NULL DEFAULT '',
  storage_key  TEXT,
  content_type TEXT,
  file_name    TEXT,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  read_at      TEXT,
  CHECK (body <> '' OR storage_key IS NOT NULL)
);
CREATE INDEX academy_messages_student ON academy_messages (student_id, created_at);

-- Selling, prepared: products and enrollments. Payments stay switched off; access is
-- granted by hand ("manual") until Stripe is connected at the final stage.
CREATE TABLE academy_products (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at  TEXT NOT NULL
);
CREATE TABLE academy_enrollments (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id),
  product_id TEXT REFERENCES academy_products (id),
  source     TEXT NOT NULL CHECK (source IN ('manual', 'stripe')),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX academy_enrollments_user ON academy_enrollments (user_id);

-- To-do items may be due a number of days after a student starts (reminders use it).
ALTER TABLE academy_todo_items ADD COLUMN due_days INTEGER;

-- ── The Academy CRM: one profile per person, from first inquiry onwards ──────
-- stage: lead (inquired) → checkout (started checkout) → active (subscriber with access)
--        → inactive (expired/cancelled); optout = unsubscribed (no automated email, ever).
CREATE TABLE academy_people (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL DEFAULT '',
  phone              TEXT NOT NULL DEFAULT '',
  user_id            TEXT UNIQUE REFERENCES users (id),
  stage              TEXT NOT NULL DEFAULT 'lead'
                       CHECK (stage IN ('lead', 'checkout', 'active', 'inactive', 'optout')),
  source             TEXT NOT NULL DEFAULT '',
  interest           TEXT NOT NULL DEFAULT '',
  paused             INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
  unsub_token        TEXT NOT NULL UNIQUE,
  seq_step           INTEGER NOT NULL DEFAULT 0,       -- automated steps sent in the current sequence
  stage_at           TEXT NOT NULL,                    -- when the current stage began
  next_followup_at   TEXT,
  last_contacted_at  TEXT,
  contact_count      INTEGER NOT NULL DEFAULT 0,
  last_reply_at      TEXT,
  last_activity_at   TEXT,
  created_at         TEXT NOT NULL
);
CREATE INDEX academy_people_stage ON academy_people (stage, next_followup_at);

CREATE TABLE academy_notes (
  id         TEXT PRIMARY KEY,
  person_id  TEXT NOT NULL REFERENCES academy_people (id),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

-- Every automated or one-off email, with its delivery status (updated by the Resend webhook).
CREATE TABLE academy_emails (
  id          TEXT PRIMARY KEY,
  person_id   TEXT NOT NULL REFERENCES academy_people (id),
  template    TEXT NOT NULL,
  subject     TEXT NOT NULL,
  to_email    TEXT NOT NULL,
  provider_id TEXT,
  status      TEXT NOT NULL DEFAULT 'queued',  -- queued, captured, sent, delivered, opened, clicked, bounced, complained, failed, blocked
  automated   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX academy_emails_person ON academy_emails (person_id, created_at);
CREATE INDEX academy_emails_provider ON academy_emails (provider_id);

-- Full timeline per person: emails, replies, messages, logins, meetings, stage changes.
CREATE TABLE academy_timeline (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id TEXT NOT NULL REFERENCES academy_people (id),
  kind      TEXT NOT NULL,
  title     TEXT NOT NULL,
  detail    TEXT NOT NULL DEFAULT '',
  at        TEXT NOT NULL
);
CREATE INDEX academy_timeline_person ON academy_timeline (person_id, at);

CREATE TABLE academy_meetings (
  id         TEXT PRIMARY KEY,
  person_id  TEXT NOT NULL REFERENCES academy_people (id),
  starts_at  TEXT NOT NULL,                     -- local date-time as typed (America/New_York)
  link       TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  invited_at TEXT,
  created_at TEXT NOT NULL
);

-- Editable email wording (subject/body with {first_name}, {course}, {portal_link} …).
CREATE TABLE academy_templates (
  key        TEXT PRIMARY KEY,
  subject    TEXT NOT NULL,
  body       TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
