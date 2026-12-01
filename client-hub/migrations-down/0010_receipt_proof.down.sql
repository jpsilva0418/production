-- Reverses migrations/0010_receipt_proof.sql.
ALTER TABLE receipts DROP COLUMN proof_type;
ALTER TABLE receipts DROP COLUMN proof_key;
