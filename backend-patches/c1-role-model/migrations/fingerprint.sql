-- One line per person, 12 pipe-separated fields, printed before and after so "unchanged" is a diff, not a claim.
--
--   1 uuid  2 owner  3 admin  4 site  5 scope level  6 admin_office_ids  7 location_uuids  8 role string
--   9 role name  10 perm_md5  11 settings_md5  12 eff_md5
--
-- perm_md5      md5 of the WHOLE role tree that decides for this person, not a sample of three paths.
-- settings_md5  md5 of the WHOLE settings blob, so a change anywhere in it shows up.
-- eff_md5       the decisions themselves, read new-key-shape-first then old, so a pure reshape does not move it
--               while a wrong VALUE written into the new shape does.
--
-- The MySQL half only. Contact-centre memberships live in MongoDB and are fingerprinted separately.
SELECT CONCAT_WS('|',
  x.uuid,
  CASE WHEN x.role = 'ADMIN' THEN 'owner' ELSE '-' END,
  CASE WHEN x.role IN ('ADMIN', 'MANAGER', 'SUB-ADMIN') THEN 'admin' ELSE '-' END,
  COALESCE(x.site_uuid, '-'),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(x.settings, '$.admin_scope.level')), '-'),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(x.settings, '$.admin_scope.admin_office_ids')), '-'),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(x.settings, '$.admin_scope.location_uuids')), '-'),
  COALESCE(x.role, '-'),
  COALESCE(x.rname, '-'),
  COALESCE(MD5(x.p), '-'),
  COALESCE(MD5(x.settings), '-'),
  MD5(CONCAT_WS('~',
    IFNULL(CAST(JSON_EXTRACT(x.p, '$.plan_features.monitoring.access.ALL_CALLS') AS CHAR), '-'),
    IFNULL(CAST(JSON_EXTRACT(x.p, '$.plan_features.monitoring.action') AS CHAR), '-'),
    IFNULL(CAST(COALESCE(
      JSON_EXTRACT(x.p, '$.plan_features.virtual_numbers.action'),
      JSON_EXTRACT(x.p, '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action')) AS CHAR), '-'),
    -- A section absent from `access` is not reachable however the verbs are stored, so it reads '-' either way.
    IF(JSON_CONTAINS_PATH(x.p, 'one', '$.plan_features.phone_system_action.access.IVR'),
       IFNULL(CAST(COALESCE(
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.action'),
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.access.IVR.action')) AS CHAR), '-'), '-'),
    IF(JSON_CONTAINS_PATH(x.p, 'one', '$.plan_features.phone_system_action.access.QUEUE'),
       IFNULL(CAST(COALESCE(
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.action'),
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.access.QUEUE.action')) AS CHAR), '-'), '-'),
    IF(JSON_CONTAINS_PATH(x.p, 'one', '$.plan_features.phone_system_action.access.DEPARTMENT'),
       IFNULL(CAST(COALESCE(
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.action'),
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.access.DEPARTMENT.action')) AS CHAR), '-'), '-'),
    IF(JSON_CONTAINS_PATH(x.p, 'one', '$.plan_features.phone_system_action.access.ANNOUNCEMENT'),
       IFNULL(CAST(COALESCE(
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.action'),
         JSON_EXTRACT(x.p, '$.plan_features.phone_system_action.access.ANNOUNCEMENT.action')) AS CHAR), '-'), '-')
  ))
) AS fingerprint
FROM (
  SELECT u.uuid, u.role, u.site_uuid, u.settings,
         COALESCE(cr.permission, r.permission) AS p,
         COALESCE(cr.name, r.name) AS rname
    FROM users u
    LEFT JOIN roles r ON r.uuid = u.role_uuid
    LEFT JOIN custom_roles cr ON cr.uuid = u.custom_role_uuid
) x
ORDER BY x.uuid;
