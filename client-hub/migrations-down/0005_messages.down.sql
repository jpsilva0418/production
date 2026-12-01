-- Reverses migrations/0005_messages.sql.
DROP TABLE IF EXISTS wedding_products;
DROP TABLE IF EXISTS wedding_notes;
ALTER TABLE agreements DROP COLUMN amends_id;
ALTER TABLE agreements DROP COLUMN kind;
DROP TABLE IF EXISTS agreement_responses;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS message_reactions;
DROP TABLE IF EXISTS messages;
