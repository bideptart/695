-- 006 up: let the ledger say a company was already soft-deleted (D-PA4-11)
--
-- usage-meter.py used to select `deleted_at is null`, so a soft-deleted
-- company's calls were never metered - permanently, not just delayed.
-- Measured on 104.194.8.181, 22 Sep 2026: 4 companies soft-deleted
-- 2026-09-08, 35 real billable outbound calls since 3 Aug, none ever
-- metered. Deletion must not erase usage that already happened.
--
-- `company_deleted_at` is NULL for every row of a company that is not
-- deleted. For a deleted company it carries that company's own deleted_at,
-- on every row of theirs the meter writes - not only the ones placed after
-- deletion. A row is a finding for the switch lane when start_stamp is
-- AFTER company_deleted_at: the company placed a call after it was deleted,
-- worth knowing about independently of whether the call gets billed:
--   SELECT * FROM usage_meter
--    WHERE company_deleted_at IS NOT NULL AND start_stamp > company_deleted_at;
--
-- Additive only. No existing column is dropped or retyped. usage-meter.py
-- tests for this column (column_exists) and REFUSES to meter a soft-deleted
-- company until it is present, so a database that has not run this
-- migration yet keeps exactly today's behaviour for deleted companies.

ALTER TABLE usage_meter
  ADD COLUMN company_deleted_at DATETIME NULL
      COMMENT 'deleted_at of the company this row belongs to, when that company is soft-deleted; NULL otherwise'
      AFTER company_uuid;

CREATE INDEX k_company_deleted ON usage_meter (company_deleted_at, start_stamp);
