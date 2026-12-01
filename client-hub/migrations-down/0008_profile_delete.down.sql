-- Reverses migrations/0008_profile_delete.sql (restores the unconditional protections).
DROP TRIGGER IF EXISTS provider_signatures_no_delete;
CREATE TRIGGER provider_signatures_no_delete BEFORE DELETE ON provider_signatures
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;
DROP TRIGGER IF EXISTS signatures_no_delete;
CREATE TRIGGER signatures_no_delete BEFORE DELETE ON signatures
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;
DROP TRIGGER IF EXISTS agreements_keep_history;
CREATE TRIGGER agreements_keep_history
BEFORE DELETE ON agreements
WHEN OLD.status <> 'draft'
BEGIN
  SELECT RAISE(ABORT, 'sent or signed agreements are never deleted');
END;
DROP TABLE IF EXISTS profile_purges;
