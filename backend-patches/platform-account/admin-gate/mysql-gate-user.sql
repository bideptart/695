-- Create the platform_api user for the admin gate's mysql2 pool
-- The gate uses this SAME scoped user as platform-api itself, with identical
-- append-only grants on admin_action_audit (SELECT+INSERT only; UPDATE/DELETE revoked).
--
-- Before running, replace these placeholders:
--   SET @svc_user = 'platform_api';
--   SET @svc_host = '%';
--   SET @svc_pass = '<put the real password here, do not commit it>';
--
-- GATE-SPECIFIC: this script is for the admin gate's standalone pool.
-- The gate reads and writes mcm_control through this connection only,
-- never through default-api's Sequelize connection. This ensures the
-- append-only audit table cannot be tampered with by the gate user.
--
-- Grant the same permissions as platform-api/scripts/mysql-audit-grants.sql
-- (append-only on admin_action_audit, read-write on identity/grant/approval/impersonation tables).
--
-- D-PA2-13: the gate also reads one main-database table (`companies`, to
-- resolve which organisation a company belongs to), qualified in code with
-- PLATFORM_GATE_MAIN_DB_NAME. Replace `mycountrymobile_db` below if that env
-- var is set to a different schema name; the two must match.

CREATE USER IF NOT EXISTS 'platform_api'@'%' IDENTIFIED BY 'REPLACE_ME';

-- Identity and sessions
GRANT SELECT ON mcm_control.admin_user TO 'platform_api'@'%';
GRANT SELECT ON mcm_control.admin_session TO 'platform_api'@'%';

-- Grants and roles
GRANT SELECT ON mcm_control.admin_grant TO 'platform_api'@'%';
GRANT SELECT ON mcm_control.admin_role TO 'platform_api'@'%';
GRANT SELECT ON mcm_control.admin_role_permission TO 'platform_api'@'%';

-- Approvals: consume reads and writes the approval
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.approval_request TO 'platform_api'@'%';

-- Impersonation: gate writes impersonation records
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.impersonation_session TO 'platform_api'@'%';

-- Main database (D-PA2-13): every company-scoped route needs to know which
-- organisation the company belongs to. This is the ONLY main-database table
-- the gate reads today - grep src/platformGate for FROM `<schema>`.`table`
-- if that ever changes, and add a line here for each new one.
GRANT SELECT ON mycountrymobile_db.companies TO 'platform_api'@'%';

-- Append-only audit: SELECT and INSERT only, UPDATE/DELETE explicitly revoked
GRANT SELECT, INSERT ON mcm_control.admin_action_audit TO 'platform_api'@'%';
REVOKE UPDATE, DELETE ON mcm_control.admin_action_audit FROM 'platform_api'@'%';
