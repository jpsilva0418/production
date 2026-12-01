-- Reverses migrations/0006_provider_signatures.sql.
DROP TRIGGER IF EXISTS provider_signatures_no_delete;
DROP TRIGGER IF EXISTS provider_signatures_no_update;
DROP TABLE IF EXISTS provider_signatures;
