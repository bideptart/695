-- plan-status-active-default: the plans table's own column DEFAULT for
-- `status` was 'D' (Inactive). Sequelize's model-level default
-- (patch_plan_status_default.py) covers every insert that goes through this
-- app, but the column default is what protects a row inserted any other way
-- (a script, a console query, a future service) from being born invisible.
--
-- This changes ONLY the column's default for future inserts. It does not
-- UPDATE a single existing row - a plan an admin deliberately deactivated
-- stays deactivated. Safe to run more than once.
ALTER TABLE `plans`
  MODIFY COLUMN `status` ENUM('A','D') NOT NULL DEFAULT 'A';
