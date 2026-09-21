-- C1 · the role model, forward. ADDITIVE and IDEMPOTENT.
--
-- Run by migrate.cjs, which is DRY-RUN BY DEFAULT. Never run by hand on 181.
--
-- THREE CHANGES, and nothing else:
--
--   1. A unique index on roles(company_uuid, name). Today all four rows are
--      company_uuid = 'PREDEFINED', so two companies CANNOT have different
--      trees. With this index a company may hold its own copy of a row, and
--      copy-on-write at runtime fills it in on first edit. The index adds no
--      row and changes no value.
--
--   2. users.settings.admin_scope.admin_office_ids, backfilled from the
--      location list that is already there. 0 of 4,189 people on 181 have any
--      admin_scope at all (measured 21 Sep; control: 4,170 have a non-empty
--      settings blob, negative control 'zzqqnothing' 0), so on the live data
--      this step touches NOBODY. It is written anyway, because a sandbox
--      fixture DOES carry one and the reverse has to be proven against it.
--
--   3. The AGENT tree stops granting listen / whisper / barge / hangup over
--      ALL_CALLS. This is the one step that changes a value somebody is using,
--      and it is a NARROWING: it takes a permission away, never adds one.
--
-- WHAT IS NOT DONE HERE. No column is added, dropped or retyped. No role row
-- is created or deleted. users.role keeps the string 'ADMIN' for the account
-- owner: the storage is NOT renamed by this work.

-- ---------------------------------------------------------------- step 1
-- Idempotent: MySQL 8 has no CREATE INDEX IF NOT EXISTS, so it is read first.
SET @have_ix := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'roles' AND index_name = 'ux_roles_company_name'
);
SET @sql := IF(@have_ix = 0,
  'ALTER TABLE `roles` ADD UNIQUE KEY `ux_roles_company_name` (`company_uuid`, `name`)',
  'DO 0');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------- step 2
-- ORDER MATTERS HERE, and getting it wrong is not a cosmetic mistake.
--
-- A company-wide admin is stored as level 'company' with an EMPTY
-- location_uuids. `[]` is not NULL, so a naive "copy the location list"
-- running first copies the empty list, and the company-wide admin silently
-- becomes an admin who covers NOBODY. The sandbox run on 21 Sep did exactly
-- that before this was reordered. The explicit ALL is therefore written
-- FIRST, and the copy below skips level 'company' outright.

-- 2a. level 'company' is the explicit "every office" choice. It stays explicit.
UPDATE `users`
   SET `settings` = JSON_SET(`settings`, '$.admin_scope.admin_office_ids', 'ALL')
 WHERE JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.admin_scope.level')) = 'company'
   AND JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NULL;

-- 2b. Every other stored scope copies its location list across, once. The
-- WHERE clause is the idempotence: a row that already has admin_office_ids is
-- not touched, whichever branch wrote it.
UPDATE `users`
   SET `settings` = JSON_SET(
         `settings`,
         '$.admin_scope.admin_office_ids',
         JSON_EXTRACT(`settings`, '$.admin_scope.location_uuids'))
 WHERE JSON_EXTRACT(`settings`, '$.admin_scope.location_uuids') IS NOT NULL
   AND JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NULL
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.admin_scope.level')), '') <> 'company';

-- ---------------------------------------------------------------- step 3
-- The AGENT row alone. MANAGER and SUB-ADMIN are byte-identical blobs in
-- separate rows and are NOT touched: narrowing them is a role-model decision
-- that is not C1's to make.
--
-- Idempotence and reversibility both hang on the WHERE clause: the update only
-- fires where the leaf is still true, and 002-down puts exactly those leaves
-- back.
UPDATE `roles`
   SET `permission` = JSON_SET(
         `permission`,
         '$.plan_features.monitoring.access.ALL_CALLS', CAST('false' AS JSON),
         '$.plan_features.monitoring.action.barge',     CAST('false' AS JSON),
         '$.plan_features.monitoring.action.hangup',    CAST('false' AS JSON),
         '$.plan_features.monitoring.action.listen',    CAST('false' AS JSON),
         '$.plan_features.monitoring.action.wishper',   CAST('false' AS JSON))
 WHERE `name` = 'AGENT'
   AND `company_uuid` = 'PREDEFINED'
   AND JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.listen') = CAST('true' AS JSON);
