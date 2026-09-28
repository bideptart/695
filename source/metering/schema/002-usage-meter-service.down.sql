-- 002 down: put the ledger back to one source.
--
-- This DELETES metered message rows, because after the columns go there is
-- nowhere to keep their identity. Call rows are never touched: every one of
-- them keeps the call_history_id and the uq_call key it has today.
--
-- Read the count before running it:
--   SELECT service, COUNT(*) FROM usage_meter GROUP BY service;

DELETE s FROM usage_meter_rating_snapshots s
 WHERE s.service IS NOT NULL AND s.service <> 'CALL';

DELETE FROM usage_meter
 WHERE service IS NOT NULL AND service <> 'CALL';

ALTER TABLE usage_meter DROP INDEX uq_source;
ALTER TABLE usage_meter MODIFY COLUMN call_history_id BIGINT NOT NULL;
ALTER TABLE usage_meter
  DROP COLUMN service,
  DROP COLUMN source_id,
  DROP COLUMN units,
  DROP COLUMN unit_kind,
  DROP COLUMN covered_units;

ALTER TABLE usage_meter_rating_snapshots DROP INDEX uq_evidence_source;
ALTER TABLE usage_meter_rating_snapshots MODIFY COLUMN call_history_id BIGINT NOT NULL;
ALTER TABLE usage_meter_rating_snapshots
  DROP COLUMN service,
  DROP COLUMN source_id;
