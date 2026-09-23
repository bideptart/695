-- Reverse of 2026-09-21-voicemail-holds.sql. NOT RUN ANYWHERE.
--
-- Drops exactly the two tables that migration creates and nothing else.
-- Neither table is written by anything on 181 today, so at the moment this is
-- written a rollback loses nothing. Once a hold has been PLACED through the
-- Company retention screen, dropping these tables throws that hold away and the
-- sweep goes back to holding everything (UNKNOWN), which is safe but silent.
-- Read the rows before you run this:
--   SELECT COUNT(*) FROM retention_policies WHERE legal_hold = 1;
--   SELECT COUNT(*) FROM voicemail_legal_holds WHERE released_at IS NULL;

DROP TABLE IF EXISTS `voicemail_legal_holds`;
DROP TABLE IF EXISTS `retention_policies`;
