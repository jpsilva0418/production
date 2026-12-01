-- Owner decision (30 Nov 2026): Leti can permanently delete a bride's profile at any
-- point, including signed contracts and payments. The "never delete" protections stay
-- for every other path: a sent/signed agreement or a signature can only be deleted while
-- its wedding is listed in profile_purges, which exists only inside the single
-- delete-profile transaction (added first, removed last).
CREATE TABLE profile_purges (
  wedding_id TEXT PRIMARY KEY
);

DROP TRIGGER IF EXISTS agreements_keep_history;
CREATE TRIGGER agreements_keep_history
BEFORE DELETE ON agreements
WHEN OLD.status <> 'draft' AND NOT EXISTS (SELECT 1 FROM profile_purges WHERE wedding_id = OLD.wedding_id)
BEGIN
  SELECT RAISE(ABORT, 'sent or signed agreements are never deleted');
END;

DROP TRIGGER IF EXISTS signatures_no_delete;
CREATE TRIGGER signatures_no_delete BEFORE DELETE ON signatures
WHEN NOT EXISTS (SELECT 1 FROM profile_purges WHERE wedding_id = OLD.wedding_id)
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;

DROP TRIGGER IF EXISTS provider_signatures_no_delete;
CREATE TRIGGER provider_signatures_no_delete BEFORE DELETE ON provider_signatures
WHEN NOT EXISTS (SELECT 1 FROM profile_purges WHERE wedding_id = OLD.wedding_id)
BEGIN
  SELECT RAISE(ABORT, 'signature evidence is immutable');
END;
