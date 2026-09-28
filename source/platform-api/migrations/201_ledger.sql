-- migrate:up
-- PA-7 / pack W4.2. A double-entry ledger, so "what did we earn" has one answer
-- that can be checked from three directions instead of a number nobody can
-- reproduce. Append-only: a mistake is corrected by a compensating journal.

CREATE TABLE ledger_account (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  account_type ENUM('asset','liability','revenue','expense','equity') NOT NULL,
  normal_side ENUM('debit','credit') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ledger_account_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per side of a posting. journal_uuid groups the sides of one event,
-- and the service refuses to post a journal whose debits and credits differ.
CREATE TABLE ledger_entry (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  journal_uuid CHAR(36) NOT NULL,
  account_code VARCHAR(32) NOT NULL,
  side ENUM('debit','credit') NOT NULL,
  amount_micros BIGINT NOT NULL COMMENT 'always positive, the side says which way',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  company_uuid CHAR(36) NULL,
  organisation_uuid CHAR(36) NULL,
  ref_type VARCHAR(32) NOT NULL COMMENT 'invoice | payment | credit_note | write_off | wallet',
  ref_uuid VARCHAR(64) NOT NULL,
  memo VARCHAR(255) NULL,
  posted_at DATETIME NOT NULL COMMENT 'the accounting date, not the insert time',
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ledger_entry_uuid (uuid),
  KEY ix_ledger_journal (journal_uuid),
  KEY ix_ledger_account_date (account_code, posted_at),
  KEY ix_ledger_company (company_uuid, posted_at),
  KEY ix_ledger_ref (ref_type, ref_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A journal may be posted once per business event. This is what makes a
-- replayed issue, payment or credit note a no-op instead of a second posting.
CREATE TABLE ledger_journal (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  amount_micros BIGINT NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  posted_at DATETIME NOT NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ledger_journal_uuid (uuid),
  UNIQUE KEY uq_ledger_journal_key (idempotency_key),
  KEY ix_ledger_journal_kind (kind, posted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The chart of accounts. Credit notes debit 4000 directly rather than sitting in
-- a contra account, so "revenue" is one number that a credit note actually moves.
INSERT INTO ledger_account (code, name, account_type, normal_side) VALUES
  ('1000', 'Cash and card settlement', 'asset', 'debit'),
  ('1100', 'Accounts receivable', 'asset', 'debit'),
  ('2100', 'Customer wallet liability', 'liability', 'credit'),
  ('2200', 'Tax payable', 'liability', 'credit'),
  ('4000', 'Revenue', 'revenue', 'credit'),
  ('6000', 'Bad debt written off', 'expense', 'debit');

-- migrate:down
DROP TABLE ledger_journal;
DROP TABLE ledger_entry;
DROP TABLE ledger_account;
