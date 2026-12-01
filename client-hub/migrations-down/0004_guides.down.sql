-- Reverses migrations/0004_guides.sql (removes uploaded pricing guides).
DROP TABLE IF EXISTS guide_chunks;
DROP TABLE IF EXISTS guides;
