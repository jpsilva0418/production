-- A payment Leti records by hand can carry the receipt from where it was paid (e.g. a
-- GlossGenius receipt photo or PDF) — owner decision, 30 Nov 2026.
ALTER TABLE receipts ADD COLUMN proof_key TEXT;
ALTER TABLE receipts ADD COLUMN proof_type TEXT;
