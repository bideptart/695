-- TARGET DATABASE: mycountrymobile_db (NOT mcm_control).
-- Contract 3.5. Additive, defaults to ACTIVE, so applying it changes nothing
-- until somebody sets a value. Deploy order: this column first, then the Go
-- service that reads it.
-- Run with: npm run migrate -- --set main up

-- migrate:up
ALTER TABLE companies
  ADD COLUMN service_status ENUM('ACTIVE','RESTRICTED','SUSPENDED','CANCELLED')
    NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN service_status_reason VARCHAR(64) NULL,
  ADD COLUMN service_status_at DATETIME NULL;

ALTER TABLE companies
  ADD INDEX ix_companies_service_status (service_status);

-- migrate:down
ALTER TABLE companies DROP INDEX ix_companies_service_status;

ALTER TABLE companies
  DROP COLUMN service_status_at,
  DROP COLUMN service_status_reason,
  DROP COLUMN service_status;
