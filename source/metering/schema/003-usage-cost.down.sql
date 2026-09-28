-- 003 down: remove cost rows.
--
-- Safe. Nothing charges from this table - it is an estimate for margin
-- reporting. Dropping it loses the estimates, which cost-meter.py rebuilds
-- from the buy cards and the attributions on its next run.

DROP TABLE IF EXISTS usage_cost;
