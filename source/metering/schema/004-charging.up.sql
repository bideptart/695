-- 004 up: the charging switch and the wallet ledger (contract 3.7, pack W4.1)
--
-- Stage 4 of the pipeline: turning would_charge into did_charge. The script's
-- own header prescribes the gate - the ledger read against real calls for a
-- week - and decision 3 in pack section 14 says per company, after that week.
-- So the switch is PER COMPANY and an absent row means 'report'. There is no
-- global switch and there is deliberately no way to write one.

CREATE TABLE IF NOT EXISTS company_billing_mode (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'report' COMMENT 'report | charge',
  enabled_by VARCHAR(36) NULL COMMENT 'the admin who asked',
  approved_by VARCHAR(36) NULL COMMENT 'a DIFFERENT admin who agreed - two-person',
  enabled_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_company_billing_mode (company_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Append-only. Nothing in this repository updates or deletes a row here; a
-- mistake is corrected by a compensating row, never by an edit, so the history
-- of a wallet is always the sum of its rows.
CREATE TABLE IF NOT EXISTS wallet_transaction (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL COMMENT 'usage_debit | reversal | topup | credit | adjustment',
  amount_micros BIGINT NOT NULL COMMENT 'negative debits the wallet, positive credits it',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  idempotency_key VARCHAR(64) NOT NULL COMMENT 'usage:<usage_meter.id> for a usage debit',
  ref VARCHAR(64) NULL,
  reason VARCHAR(255) NULL,
  created_by VARCHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_idempotency (idempotency_key),
  KEY k_company (company_uuid, created_at),
  KEY k_kind (kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
