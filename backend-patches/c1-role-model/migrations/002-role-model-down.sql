-- C1 · the role model, REVERSE. Undoes 001 exactly, and is itself idempotent.
--
-- The reverse is run in the sandbox as part of proving the forward one. A
-- migration whose reverse has never executed is not a reversible migration.
--
-- What comes back, and what deliberately does not:
--
--   step 3 reversed   the four AGENT monitoring leaves go back to true
--   step 2 reversed   admin_office_ids is removed; location_uuids, which was
--                     only ever read, is untouched and still there
--   step 1 reversed   the unique index is dropped
--
-- NOT reversed: nothing. 001 adds no column and deletes no row, so there is
-- nothing this file has to reconstruct from a backup.

-- ---------------------------------------------------------------- step 3 back
UPDATE `roles`
   SET `permission` = JSON_SET(
         `permission`,
         '$.plan_features.monitoring.access.ALL_CALLS', CAST('true' AS JSON),
         '$.plan_features.monitoring.action.barge',     CAST('true' AS JSON),
         '$.plan_features.monitoring.action.hangup',    CAST('true' AS JSON),
         '$.plan_features.monitoring.action.listen',    CAST('true' AS JSON),
         '$.plan_features.monitoring.action.wishper',   CAST('true' AS JSON))
 WHERE `name` = 'AGENT'
   AND `company_uuid` = 'PREDEFINED'
   AND JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.listen') = CAST('false' AS JSON);

-- ---------------------------------------------------------------- step 2 back
UPDATE `users`
   SET `settings` = JSON_REMOVE(`settings`, '$.admin_scope.admin_office_ids')
 WHERE JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NOT NULL;

-- ---------------------------------------------------------------- step 1 back
SET @have_ix := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'roles' AND index_name = 'ux_roles_company_name'
);
SET @sql := IF(@have_ix > 0,
  'ALTER TABLE `roles` DROP INDEX `ux_roles_company_name`',
  'DO 0');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
