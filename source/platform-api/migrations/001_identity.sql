-- migrate:up
CREATE TABLE admin_user (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  email VARCHAR(190) NOT NULL,
  full_name VARCHAR(190) NULL,
  password_hash VARCHAR(255) NULL,
  status ENUM('invited','active','disabled') NOT NULL DEFAULT 'invited',
  mfa_secret_encrypted VARBINARY(512) NULL,
  mfa_enrolled_at DATETIME NULL,
  legacy_admin_uuid CHAR(36) NULL,
  invite_token_hash CHAR(64) NULL,
  invite_expires_at DATETIME NULL,
  failed_login_count INT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  last_login_at DATETIME NULL,
  created_by CHAR(36) NULL,
  disabled_at DATETIME NULL,
  disabled_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_user_uuid (uuid),
  UNIQUE KEY uq_admin_user_email (email),
  KEY ix_admin_user_legacy (legacy_admin_uuid),
  KEY ix_admin_user_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE admin_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  admin_user_uuid CHAR(36) NOT NULL,
  issued_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  -- Millisecond precision: a whole-second column rounds, which can stamp a
  -- re-authentication in the future and make a fresh one look invalid.
  last_reauth_at DATETIME(3) NULL,
  mfa_passed TINYINT(1) NOT NULL DEFAULT 0,
  ip VARCHAR(45) NULL,
  user_agent VARCHAR(255) NULL,
  revoked_at DATETIME NULL,
  revoked_reason VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_session_uuid (uuid),
  KEY ix_admin_session_admin (admin_user_uuid),
  KEY ix_admin_session_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE admin_permission (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  permission_key VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  reauth TINYINT(1) NOT NULL DEFAULT 0,
  two_person ENUM('no','yes','conditional') NOT NULL DEFAULT 'no',
  top_level_only TINYINT(1) NOT NULL DEFAULT 0,
  audit_as_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_permission_key (permission_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE admin_role (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  role_key VARCHAR(64) NOT NULL,
  name VARCHAR(190) NOT NULL,
  description VARCHAR(255) NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  alerts_on_use TINYINT(1) NOT NULL DEFAULT 0,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_role_uuid (uuid),
  UNIQUE KEY uq_admin_role_key (role_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE admin_role_permission (
  role_uuid CHAR(36) NOT NULL,
  permission_key VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (role_uuid, permission_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE admin_grant (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  admin_user_uuid CHAR(36) NOT NULL,
  role_uuid CHAR(36) NOT NULL,
  scope_kind ENUM('all','organisation','company') NOT NULL DEFAULT 'company',
  scope_organisations JSON NULL,
  scope_companies JSON NULL,
  includes_future TINYINT(1) NOT NULL DEFAULT 0,
  granted_by CHAR(36) NOT NULL,
  granted_at DATETIME NOT NULL,
  expires_at DATETIME NULL,
  revoked_at DATETIME NULL,
  revoked_by CHAR(36) NULL,
  revoke_reason VARCHAR(190) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_grant_uuid (uuid),
  KEY ix_admin_grant_admin (admin_user_uuid),
  KEY ix_admin_grant_role (role_uuid),
  KEY ix_admin_grant_live (admin_user_uuid, revoked_at, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE admin_grant;
DROP TABLE admin_role_permission;
DROP TABLE admin_role;
DROP TABLE admin_permission;
DROP TABLE admin_session;
DROP TABLE admin_user;
