-- 005 up: let a ledger row be voided rather than deleted
--
-- The mirror of D-PA4-1. A call can stop being billable AFTER it was metered:
-- cdr-ingest.py later decides the row was a hidden child leg, or marks it
-- voicemail, and the ledger keeps charging for a call that is no longer there.
-- Measured on 104.194.8.181 on 22 September 2026: 113 such rows since 3 August
-- across 11 companies (72 hidden child legs, 41 voicemail).
--
-- A ledger row is NEVER deleted. `mode` becomes 'voided' and the row says why,
-- so the history stays readable and a reversal has something to point at.
--
-- Additive. No existing column is dropped or retyped.

ALTER TABLE usage_meter
  ADD COLUMN void_reason VARCHAR(64) NULL
      COMMENT 'why the source stopped being billable: hidden_child_leg | voicemail | zero_billsec | direction_changed | source_row_gone'
      AFTER mode,
  ADD COLUMN voided_at DATETIME NULL AFTER void_reason;

CREATE INDEX k_mode_void ON usage_meter (mode, voided_at);
