-- Undo of 002_seat_features.sql. NOT run by rollback.sh unless --drop-column.
-- The column and index are harmless when the code is off; prefer leaving them.
ALTER TABLE licensing_settings DROP COLUMN seat_features;
ALTER TABLE company_licenses DROP INDEX idx_cl_company_user;
