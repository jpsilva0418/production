-- Reverses migrations/0011_timeline.sql.
ALTER TABLE weddings DROP COLUMN timeline;
ALTER TABLE weddings DROP COLUMN timeline_notes;
ALTER TABLE weddings DROP COLUMN venue_access_time;
ALTER TABLE weddings DROP COLUMN photos_ready_time;
ALTER TABLE weddings DROP COLUMN ceremony_time;
