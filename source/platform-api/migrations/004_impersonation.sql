-- migrate:up
CREATE TABLE impersonation_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  admin_user_uuid CHAR(36) NOT NULL,
  admin_session_uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  target_user_uuid CHAR(36) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  ticket_hash CHAR(64) NOT NULL,
  ticket_expires_at DATETIME(3) NOT NULL,
  ticket_redeemed_at DATETIME(3) NULL,
  started_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  ended_at DATETIME NULL,
  end_reason ENUM('explicit','expired','revoked') NULL,
  ip VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_impersonation_uuid (uuid),
  UNIQUE KEY uq_impersonation_ticket (ticket_hash),
  KEY ix_impersonation_admin (admin_user_uuid, started_at),
  KEY ix_impersonation_company (company_uuid, started_at),
  KEY ix_impersonation_open (ended_at, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE impersonation_session;
