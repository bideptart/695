-- Rollback of 001_licensing.sql. NOT run by rollback.sh unless --drop-tables is
-- given: it deletes the licensing records (orders, payments, invoices, ledger).
-- Take a dump first:  mysqldump <DB> licensing_subscriptions licensing_settings
--   license_plan_changes wallet_entries licensing_orders licensing_payments
--   licensing_invoices licensing_sales_requests licensing_addon_assignments > lic-backup.sql
--
-- The columns added to company_licenses and sites are LEFT IN PLACE: they are
-- nullable / defaulted, the existing code never reads them, and dropping a
-- column on a live table is the kind of destructive change this kit avoids.
-- Money already moved through companies.amount is NOT reversed by this file;
-- wallet_entries is the record of it - export it before dropping.

DROP TABLE IF EXISTS licensing_notices;
DROP TABLE IF EXISTS licensing_lifecycle_touches;
DROP TABLE IF EXISTS licensing_lifecycle_moves;
DROP TABLE IF EXISTS licensing_lifecycle;
DROP TABLE IF EXISTS licensing_addon_assignments;
DROP TABLE IF EXISTS licensing_sales_requests;
DROP TABLE IF EXISTS licensing_invoices;
DROP TABLE IF EXISTS licensing_payments;
DROP TABLE IF EXISTS licensing_orders;
DROP TABLE IF EXISTS wallet_entries;
DROP TABLE IF EXISTS license_plan_changes;
DROP TABLE IF EXISTS licensing_settings;
DROP TABLE IF EXISTS licensing_subscriptions;
