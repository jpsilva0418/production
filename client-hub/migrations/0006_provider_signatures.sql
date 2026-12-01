-- Leti's own signature on a contract or amendment (the bride's stays in `signatures`).
-- She signs when she sends; the record is evidence and can never be changed or removed.
-- Rollback: migrations-down/0006_provider_signatures.down.sql.
CREATE TABLE provider_signatures (
  id              TEXT PRIMARY KEY,
  agreement_id    TEXT NOT NULL UNIQUE REFERENCES agreements (id),
  wedding_id      TEXT NOT NULL REFERENCES weddings (id),
  signer_user_id  TEXT NOT NULL REFERENCES users (id),
  signer_name     TEXT NOT NULL,
  signer_email    TEXT NOT NULL,
  document_sha256 TEXT NOT NULL,
  consent_text    TEXT NOT NULL,
  ip              TEXT NOT NULL DEFAULT '',
  user_agent      TEXT NOT NULL DEFAULT '',
  signed_at       TEXT NOT NULL
);

CREATE TRIGGER provider_signatures_no_update BEFORE UPDATE ON provider_signatures
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;

CREATE TRIGGER provider_signatures_no_delete BEFORE DELETE ON provider_signatures
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;
