-- migrate:up
CREATE TABLE approval_request (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  permission_key VARCHAR(64) NOT NULL,
  method VARCHAR(10) NOT NULL,
  route VARCHAR(255) NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  payload JSON NULL,
  target_type VARCHAR(64) NULL,
  target_id VARCHAR(64) NULL,
  company_uuid CHAR(36) NULL,
  organisation_uuid CHAR(36) NULL,
  reason VARCHAR(500) NOT NULL,
  requested_by CHAR(36) NOT NULL,
  requested_at DATETIME NOT NULL,
  status ENUM('pending','approved','rejected','consumed','expired') NOT NULL DEFAULT 'pending',
  decided_by CHAR(36) NULL,
  decided_at DATETIME NULL,
  decision_note VARCHAR(500) NULL,
  consumed_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_approval_uuid (uuid),
  KEY ix_approval_status (status, expires_at),
  KEY ix_approval_requester (requested_by, status),
  KEY ix_approval_key (permission_key, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE approval_request;
