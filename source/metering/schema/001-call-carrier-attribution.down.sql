-- 001 down: remove carrier attribution.
--
-- Safe at any time. Nothing else reads this table except cost-meter.py, which
-- writes no cost row when it cannot find an attribution. Dropping this stops
-- new cost rows appearing; it does not affect mediation, rating or charging.

DROP TABLE IF EXISTS call_carrier_attribution;
