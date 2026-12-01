-- The journey follows what actually happens, and the deposit is collected right after
-- signing (owner decisions, 30 Nov 2026).
--   weddings.preview_date/time  the bridal preview (trial) Leti schedules
--   agreements.opened_at        first time the bride opened it to sign
--   agreements.deposit_cents / total_cents / balance_due
--                               the amounts written in the contract, used to set up her
--                               payment schedule automatically when she signs
--   charges.reminded_at         the one "complete your deposit" reminder was sent
ALTER TABLE weddings ADD COLUMN preview_date TEXT;
ALTER TABLE weddings ADD COLUMN preview_time TEXT NOT NULL DEFAULT '';
ALTER TABLE agreements ADD COLUMN opened_at TEXT;
ALTER TABLE agreements ADD COLUMN deposit_cents INTEGER;
ALTER TABLE agreements ADD COLUMN total_cents INTEGER;
ALTER TABLE agreements ADD COLUMN balance_due TEXT;
ALTER TABLE charges ADD COLUMN reminded_at TEXT;
