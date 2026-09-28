-- 002 up: let the ledger carry a second source (pack W3.4, contract 3.7)
--
-- usage_meter was built for one source: a row in a tenant's call_history,
-- identified by UNIQUE uq_call (db_name, call_history_id). Messages do not have
-- a call_history id - SMS and MMS live in MongoDB (did_message_lists) and fax in
-- a per-tenant MongoDB (fax_histories), both keyed by a 24-character ObjectId.
-- So the ledger needs a source identity that is not a bigint.
--
-- Everything here is ADDITIVE. No existing column is dropped or retyped except
-- call_history_id, which becomes nullable so a message row can leave it empty.
-- uq_call is deliberately KEPT: MySQL allows many NULLs in a unique index, so
-- message rows do not collide with it, and call idempotency keeps working
-- exactly as it does today even before anything reads the new key.
--
-- Run order: this migration, then the meter. usage-meter.py tests for the
-- `service` column and REFUSES TO RUN the inbound and message meters until it
-- is present. The original outbound meter does not test for it and is
-- unaffected either way.

ALTER TABLE usage_meter
  ADD COLUMN service VARCHAR(8) NULL DEFAULT 'CALL' COMMENT 'CALL | SMS | MMS | FAX' AFTER db_name,
  ADD COLUMN source_id VARCHAR(64) NULL COMMENT 'call_history.id, or the message ObjectId' AFTER call_history_id,
  ADD COLUMN units DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT 'minutes for calls, segments for SMS/MMS, pages for fax' AFTER minutes,
  ADD COLUMN unit_kind VARCHAR(8) NULL DEFAULT 'MINUTE' COMMENT 'MINUTE | SEGMENT | PAGE' AFTER units,
  ADD COLUMN covered_units DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT 'units absorbed by a plan allowance' AFTER covered_min;

-- Existing rows are all outbound calls. Give them the identity they always had.
UPDATE usage_meter
   SET service = 'CALL',
       source_id = CAST(call_history_id AS CHAR),
       unit_kind = 'MINUTE',
       units = minutes,
       covered_units = covered_min
 WHERE source_id IS NULL;

ALTER TABLE usage_meter MODIFY COLUMN call_history_id BIGINT NULL;

ALTER TABLE usage_meter ADD UNIQUE KEY uq_source (db_name, service, source_id);

-- The evidence table is keyed the same way and needs the same treatment,
-- or a message row could be written with no snapshot behind it.
ALTER TABLE usage_meter_rating_snapshots
  ADD COLUMN service VARCHAR(8) NULL DEFAULT 'CALL' AFTER db_name,
  ADD COLUMN source_id VARCHAR(64) NULL AFTER call_history_id;

UPDATE usage_meter_rating_snapshots
   SET service = 'CALL', source_id = CAST(call_history_id AS CHAR)
 WHERE source_id IS NULL;

ALTER TABLE usage_meter_rating_snapshots MODIFY COLUMN call_history_id BIGINT NULL;

ALTER TABLE usage_meter_rating_snapshots ADD UNIQUE KEY uq_evidence_source (db_name, service, source_id);
