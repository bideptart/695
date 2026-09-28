-- 006 down: remove the deleted-company marking.
--
-- Safe at any time. This only drops an informational column and its index -
-- ledger rows metered for soft-deleted companies are NOT deleted by this,
-- and none of mode/klass/would_charge/etc changes. Only the record of which
-- company was deleted, and when, is lost, and usage-meter.py goes back to
-- refusing to meter a soft-deleted company at all (D-PA4-11 re-opens).
--
-- Read the count before running it, if that history matters to you:
--   SELECT COUNT(*) FROM usage_meter WHERE company_deleted_at IS NOT NULL;

DROP INDEX k_company_deleted ON usage_meter;

ALTER TABLE usage_meter DROP COLUMN company_deleted_at;
