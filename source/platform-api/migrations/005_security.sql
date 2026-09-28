-- migrate:up
-- An empty (or all-inactive) allow list means allow; see README.
CREATE TABLE admin_ip_allowlist (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  cidr VARCHAR(64) NOT NULL,
  label VARCHAR(190) NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_allowlist_uuid (uuid),
  UNIQUE KEY uq_allowlist_cidr (cidr),
  KEY ix_allowlist_active (active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE admin_login_attempt (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(190) NOT NULL,
  ip VARCHAR(45) NOT NULL,
  succeeded TINYINT(1) NOT NULL,
  failure_reason VARCHAR(64) NULL,
  attempted_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_attempt_email (email, attempted_at),
  KEY ix_attempt_ip (ip, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE admin_login_attempt;
DROP TABLE admin_ip_allowlist;
