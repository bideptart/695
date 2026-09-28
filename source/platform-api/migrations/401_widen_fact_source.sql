-- 401: room for the source list now that every lane's ledger is there.
--
-- fact_daily_platform_summary.source records every source that went into a
-- day's figures, comma separated, so a reader can see what a number is made of.
-- Lane PA-8 sized it at 64 characters when there were two or three sources. The
-- integration merge added lane PA-7's invoice books and lane PA-6's recomputed
-- AI cost, and a full list is now longer than that:
--
--   usage_meter,tenant_call_history,wallet_transaction,invoice,ai_cost_recompute
--
-- which is 76 characters. MySQL refused the write and the whole collection run
-- was recorded as failed, so this is a truncation bug that stopped the job
-- rather than quietly cutting a string.
--
-- 190 characters, which is the widest a utf8mb4 column can be and still be
-- indexed if anybody ever wants to. Widening is reversible only while nothing
-- longer than 64 has been written, so the down migration truncates first and
-- says so.

-- migrate:up

ALTER TABLE fact_daily_platform_summary MODIFY COLUMN source VARCHAR(190) NOT NULL;

ALTER TABLE fact_daily_carrier_quality MODIFY COLUMN source VARCHAR(190) NOT NULL;

-- migrate:down

UPDATE fact_daily_platform_summary SET source = LEFT(source, 64);

UPDATE fact_daily_carrier_quality SET source = LEFT(source, 64);

ALTER TABLE fact_daily_platform_summary MODIFY COLUMN source VARCHAR(64) NOT NULL;

ALTER TABLE fact_daily_carrier_quality MODIFY COLUMN source VARCHAR(64) NOT NULL;
