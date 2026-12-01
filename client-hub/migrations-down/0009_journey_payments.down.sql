-- Reverses migrations/0009_journey_payments.sql.
ALTER TABLE charges DROP COLUMN reminded_at;
ALTER TABLE agreements DROP COLUMN balance_due;
ALTER TABLE agreements DROP COLUMN total_cents;
ALTER TABLE agreements DROP COLUMN deposit_cents;
ALTER TABLE agreements DROP COLUMN opened_at;
ALTER TABLE weddings DROP COLUMN preview_time;
ALTER TABLE weddings DROP COLUMN preview_date;
