-- 402: one invoice per customer per period, enforced by the database.
--
-- Audit defect D-PA7-1, reproduced end to end: a company already holding an
-- ISSUED invoice for 2026-08 was given a second, DRAFT invoice for the same
-- month by `tick invoice-run --month 2026-08`, and the run called itself
-- `complete` and flagged nothing.
--
-- The idempotency anchor was the RUN row: UNIQUE (run_uuid, company_uuid) on
-- `invoice`, plus UNIQUE (period_start, period_end) on `invoice_run`. That
-- makes a run idempotent with ITSELF, which is what pack L4 asks for and what
-- the kill-and-resume test proves. It says nothing about a second run, or about
-- an invoice raised by hand, over the same period. Nothing was keyed on
-- (company_uuid, period_start).
--
-- `billable` is 1 while the invoice counts and NULL once it is void. MySQL
-- allows duplicate NULLs in a UNIQUE key, so this reads as: at most one
-- non-void invoice per customer per period, and any number of voided ones.
-- Voiding an invoice therefore frees the period to be billed again, which is
-- exactly the correction path an issued invoice has.
--
-- `already_invoiced` is a state of its own on the run's per-company row, not a
-- `skipped` with a note: "we did not bill them because they were already
-- billed" and "we did not bill them because they had nothing billable" are
-- different facts and a summary must not merge them.

-- migrate:up

ALTER TABLE invoice
  ADD COLUMN billable TINYINT GENERATED ALWAYS AS
    (CASE WHEN status <> 'void' THEN 1 ELSE NULL END) STORED
    COMMENT '1 while this invoice counts, NULL once it is void. Carries the one-per-period rule',
  ADD UNIQUE KEY uq_invoice_company_period (company_uuid, period_start, period_end, billable);

ALTER TABLE invoice_run_company
  MODIFY COLUMN state
    ENUM('pending','building','built','skipped','already_invoiced','failed')
    NOT NULL DEFAULT 'pending';

-- migrate:down

ALTER TABLE invoice_run_company
  MODIFY COLUMN state
    ENUM('pending','building','built','skipped','failed')
    NOT NULL DEFAULT 'pending';

ALTER TABLE invoice
  DROP INDEX uq_invoice_company_period,
  DROP COLUMN billable;
