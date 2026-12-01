-- Reverses migrations/0003_avatars.sql (removes every profile photo).
ALTER TABLE users DROP COLUMN avatar_updated_at;
ALTER TABLE users DROP COLUMN avatar;
