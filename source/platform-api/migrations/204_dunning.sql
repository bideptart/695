-- migrate:up
-- PA-7 / pack E4 and section 1.4. Sixty-nine per cent of billed value failed to
-- collect and nothing happened, because there is no ladder. This is the ladder.
-- Default mode is 'shadow': it records what it WOULD do and changes no company.

CREATE TABLE dunning_policy (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  scope ENUM('platform','organisation','company') NOT NULL,
  organisation_uuid CHAR(36) NULL,
  company_uuid CHAR(36) NULL,
  name VARCHAR(120) NOT NULL,
  mode ENUM('off','shadow','enforce') NOT NULL DEFAULT 'shadow',
  grace_days INT NOT NULL DEFAULT 0,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dunning_policy_uuid (uuid),
  UNIQUE KEY uq_dunning_policy_org (scope, organisation_uuid, company_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE dunning_policy_step (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  policy_uuid CHAR(36) NOT NULL,
  step_no INT NOT NULL,
  action ENUM('remind','warn','restrict','suspend') NOT NULL,
  day_offset INT NOT NULL COMMENT 'days after the invoice due date',
  channel VARCHAR(24) NOT NULL DEFAULT 'email',
  template_key VARCHAR(64) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dunning_step_uuid (uuid),
  UNIQUE KEY uq_dunning_step_no (policy_uuid, step_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE dunning_state (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NOT NULL,
  policy_uuid CHAR(36) NOT NULL,
  current_step INT NOT NULL DEFAULT 0,
  status ENUM('active','paused','resolved','cancelled') NOT NULL DEFAULT 'active',
  paused_until DATE NULL,
  pause_reason VARCHAR(500) NULL,
  last_action_at DATETIME NULL,
  opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at DATETIME NULL,
  closed_reason VARCHAR(255) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dunning_state_uuid (uuid),
  UNIQUE KEY uq_dunning_state (company_uuid, invoice_uuid),
  KEY ix_dunning_state_status (status, current_step)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every step taken, or that would have been taken in shadow mode, with the
-- company state it moved so the move can be reversed by name.
CREATE TABLE dunning_event (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  state_uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NOT NULL,
  step_no INT NOT NULL,
  action ENUM('remind','warn','restrict','suspend','reverse','override','resolve') NOT NULL,
  mode ENUM('off','shadow','enforce') NOT NULL,
  applied TINYINT(1) NOT NULL DEFAULT 0 COMMENT '0 in shadow mode: nothing was changed',
  would_have VARCHAR(255) NULL COMMENT 'what enforce mode would have done',
  company_status_from VARCHAR(16) NULL,
  company_status_to VARCHAR(16) NULL,
  reason VARCHAR(500) NULL,
  actor CHAR(36) NULL,
  reversal_of CHAR(36) NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dunning_event_uuid (uuid),
  UNIQUE KEY uq_dunning_step_once (state_uuid, step_no, action),
  KEY ix_dunning_event_company (company_uuid, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Nothing in this service sends mail. A notification is written here and that
-- is the whole of it, until somebody deliberately builds a sender.
CREATE TABLE notification_outbox (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  channel VARCHAR(24) NOT NULL,
  template_key VARCHAR(64) NOT NULL,
  company_uuid CHAR(36) NULL,
  subject VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  ref_type VARCHAR(32) NULL,
  ref_uuid VARCHAR(64) NULL,
  status ENUM('queued','sent','suppressed') NOT NULL DEFAULT 'queued',
  suppressed_reason VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_outbox_uuid (uuid),
  KEY ix_outbox_status (status, created_at),
  KEY ix_outbox_ref (ref_type, ref_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE notification_outbox;
DROP TABLE dunning_event;
DROP TABLE dunning_state;
DROP TABLE dunning_policy_step;
DROP TABLE dunning_policy;
