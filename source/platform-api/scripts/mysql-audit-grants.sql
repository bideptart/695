-- GENERATED FILE - do not hand-edit. Run: npm run grants
-- Source: scripts/gen-grants.ts reading the migrations in migrations/.
--
-- NOT RUN BY THE MIGRATION RUNNER. A database administrator runs this by hand,
-- and HANDOVER.md's deploy order says when.
--
-- Why: admin_action_audit is append-only (contract 3.4). The hash chain makes
-- an edit detectable; these grants make it impossible for the service's own
-- user. Replace the placeholders before running.
--
--   SET @svc_user = 'platform_api';
--   SET @svc_host = '10.0.0.%';
--   SET @svc_pass = '<put the real password here, do not commit it>';
--
-- Tables: 74 in mcm_control (71 read-write, 3 append-only).
-- A test fails if a migration adds a table this file does not name.

CREATE USER IF NOT EXISTS 'platform_api'@'%' IDENTIFIED BY 'REPLACE_ME';

-- ---------------------------------------------------------------- read-write
-- Everything this service owns, except the append-only tables below.
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_grant                         TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_ip_allowlist                  TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_login_attempt                 TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_permission                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_role                          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_role_permission               TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_session                       TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.admin_user                          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.ai_cost_recompute                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.approval_request                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.company_purge_job                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.company_service_hold                TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.company_spend_cap                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.credit_note                         TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.credit_note_line                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.did_cost                            TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.dsr_manifest_entry                  TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.dsr_request                         TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.dunning_event                       TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.dunning_policy                      TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.dunning_policy_step                 TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.dunning_state                       TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fact_daily_carrier_quality          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fact_daily_company_cost             TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fact_daily_company_revenue          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fact_daily_company_usage            TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fact_daily_platform_summary         TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fraud_alert                         TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fraud_alert_event                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fraud_company_destination_exception TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fraud_destination_list              TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fraud_rule                          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.fraud_run                           TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.impersonation_session               TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice                             TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice_line                        TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice_number_sequence             TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice_run                         TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice_run_company                 TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.invoice_write_off                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.ledger_account                      TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.ledger_journal                      TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.legal_hold                          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.notification_outbox                 TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.payment_attempt                     TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.payment_reconcile_run               TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.plan_entitlement                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.plan_rate_binding                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.plan_version                        TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.provisioning_job                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.provisioning_step                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rate_card_version                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rate_card_version_rate              TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rate_import_batch                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rate_import_row                     TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.refund_request                      TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.registry_record                     TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.report_outbox                       TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.report_saved_view                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.report_schedule                     TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.retention_policy                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rollup_control                      TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rollup_run                          TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rollup_tenant_step                  TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.rollup_watermark                    TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.schema_migrations                   TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.subscription                        TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.subscription_change                 TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.tenant_observation                  TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.tenant_observation_run              TO 'platform_api'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON mcm_control.vendor_price_book                   TO 'platform_api'@'%';

-- -------------------------------------------------------------- append-only
-- Read and append. No UPDATE, no DELETE, ever. The REVOKE is belt and braces:
-- it also strips the right from a user who was granted it before.
GRANT SELECT, INSERT ON mcm_control.admin_action_audit                  TO 'platform_api'@'%';
REVOKE UPDATE, DELETE ON mcm_control.admin_action_audit                  FROM 'platform_api'@'%';
GRANT SELECT, INSERT ON mcm_control.ledger_entry                        TO 'platform_api'@'%';
REVOKE UPDATE, DELETE ON mcm_control.ledger_entry                        FROM 'platform_api'@'%';
GRANT SELECT, INSERT ON mcm_control.recording_access_log                TO 'platform_api'@'%';
REVOKE UPDATE, DELETE ON mcm_control.recording_access_log                FROM 'platform_api'@'%';

-- ------------------------------------------------------- the existing database
-- Read, plus the three service_status columns from contract 3.5. This service
-- writes nothing else in mycountrymobile_db.
GRANT SELECT ON mycountrymobile_db.* TO 'platform_api'@'%';
GRANT UPDATE (service_status, service_status_reason, service_status_at)
  ON mycountrymobile_db.companies TO 'platform_api'@'%';

-- The tenant databases. The collector reads them one at a time and never writes.
-- Name each one, or grant on a pattern your DBA is comfortable with:
--   GRANT SELECT ON `mcm\_%`.* TO 'platform_api'@'%';

FLUSH PRIVILEGES;

-- Proving it worked, with a control:
--   SHOW GRANTS FOR 'platform_api'@'%';
--   -- attack:  UPDATE mcm_control.admin_action_audit SET reason='x' WHERE id=1;  -> must fail
--   -- control: INSERT INTO mcm_control.admin_action_audit (...) VALUES (...);    -> must succeed
--   -- attack:  DELETE FROM mcm_control.ledger_entry WHERE id=1;                  -> must fail
--   -- control: SELECT COUNT(*) FROM mcm_control.invoice;                         -> must succeed
