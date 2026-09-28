-- migrate:up
-- Append-only. Seven-year retention. The service's MySQL user gets INSERT and
-- SELECT only; see scripts/mysql-audit-grants.sql.
CREATE TABLE admin_action_audit (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  occurred_at DATETIME(3) NOT NULL,
  actor_uuid CHAR(36) NULL,
  actor_email VARCHAR(190) NULL,
  ip VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  permission_key VARCHAR(64) NULL,
  method VARCHAR(10) NOT NULL,
  route VARCHAR(255) NOT NULL,
  target_type VARCHAR(64) NULL,
  target_id VARCHAR(64) NULL,
  company_uuid CHAR(36) NULL,
  organisation_uuid CHAR(36) NULL,
  -- TEXT, not JSON: a JSON column reformats what it stores, which would break
  -- the hash chain on read-back. Kept valid JSON so CAST(changes AS JSON) works.
  changes LONGTEXT NULL,
  outcome ENUM('allowed','refused','pending','error') NOT NULL,
  reason VARCHAR(190) NULL,
  status_code SMALLINT UNSIGNED NOT NULL,
  request_id CHAR(36) NOT NULL,
  impersonation_uuid CHAR(36) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  prev_hash CHAR(64) NOT NULL,
  row_hash CHAR(64) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_audit_actor (actor_uuid, occurred_at),
  KEY ix_audit_occurred (occurred_at),
  KEY ix_audit_permission (permission_key, occurred_at),
  KEY ix_audit_outcome (outcome, occurred_at),
  KEY ix_audit_company (company_uuid, occurred_at),
  KEY ix_audit_request (request_id),
  CONSTRAINT ck_audit_changes_json CHECK (changes IS NULL OR JSON_VALID(changes))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE admin_action_audit;
