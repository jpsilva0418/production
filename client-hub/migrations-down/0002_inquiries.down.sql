-- Reverses migrations/0002_inquiries.sql. Destroys all inquiry records: export first.
DROP TABLE IF EXISTS inquiry_events;
DROP TABLE IF EXISTS inquiries;
