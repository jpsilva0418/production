-- Profile photos for Leti and her brides. Each is a small square JPEG (resized on the
-- phone before upload, at most 300 KB), so it lives in the database, not file storage.
-- Rollback: migrations-down/0003_avatars.down.sql.
ALTER TABLE users ADD COLUMN avatar BLOB;
ALTER TABLE users ADD COLUMN avatar_updated_at TEXT;
