-- One line per person: the role they EFFECTIVELY hold.
--
-- Printed BEFORE and AFTER the migration so "existing people are unchanged" is
-- a diff somebody reads rather than a claim somebody makes. The md5 at the end
-- is of the role tree that actually decides for that person, so a change to a
-- shared tree shows up on every person it reaches -- which is the whole point,
-- since one PREDEFINED row serves all 82 companies.
--
-- The MySQL half only. Contact-centre memberships live in MongoDB and are
-- fingerprinted separately by fingerprint-memberships.cjs; this file does not
-- pretend to cover them.
SELECT CONCAT_WS('|',
  u.uuid,
  CASE WHEN u.role = 'ADMIN' THEN 'owner' ELSE '-' END,
  CASE WHEN u.role IN ('ADMIN', 'MANAGER', 'SUB-ADMIN') THEN 'admin' ELSE '-' END,
  COALESCE(u.site_uuid, '-'),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.settings, '$.admin_scope.level')), '-'),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.settings, '$.admin_scope.admin_office_ids')), '-'),
  COALESCE(JSON_UNQUOTE(JSON_EXTRACT(u.settings, '$.admin_scope.location_uuids')), '-'),
  COALESCE(u.role, '-'),
  COALESCE(cr.name, r.name, '-'),
  COALESCE(MD5(COALESCE(cr.permission, r.permission)), '-')
) AS fingerprint
FROM users u
LEFT JOIN roles r ON r.uuid = u.role_uuid
LEFT JOIN custom_roles cr ON cr.uuid = u.custom_role_uuid
ORDER BY u.uuid;
