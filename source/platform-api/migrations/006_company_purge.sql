-- migrate:up
-- Records a purge decision and what a purge WOULD drop. No execution path exists
-- in this lane; executed_at is always NULL. See README, "What is a stub".
CREATE TABLE company_purge_job (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  approval_uuid CHAR(36) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  requested_by CHAR(36) NOT NULL,
  requested_at DATETIME NOT NULL,
  status ENUM('recorded','dry_run_complete','refused') NOT NULL DEFAULT 'recorded',
  dry_run_report JSON NULL,
  executed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purge_uuid (uuid),
  KEY ix_purge_company (company_uuid, requested_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE company_purge_job;
