-- 005 down: remove the void marking.
--
-- Rows that were voided become 'report' again, which means they count towards
-- allowances once more. Read the count before running it:
--   SELECT void_reason, COUNT(*) FROM usage_meter WHERE mode='voided' GROUP BY void_reason;
--
-- Any wallet reversal already written for a voided row is NOT undone by this,
-- and should not be: the money went back to the customer and that is a
-- financial fact, recorded in wallet_transaction.

UPDATE usage_meter SET mode = 'report' WHERE mode = 'voided';

DROP INDEX k_mode_void ON usage_meter;

ALTER TABLE usage_meter
  DROP COLUMN void_reason,
  DROP COLUMN voided_at;
