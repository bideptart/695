-- plan-sms-allowance: the company's remaining free texts this cycle.
-- Guarded so it can run twice. Single quotes only (this server runs ANSI_QUOTES).

SET @have := (SELECT COUNT(*) FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'free_sms');
SET @ddl := IF(@have = 0,
  'ALTER TABLE companies ADD COLUMN free_sms INT NULL DEFAULT NULL AFTER ai_call_free_minutes, ADD COLUMN free_mms INT NULL DEFAULT NULL AFTER free_sms',
  'SELECT ''free_sms already present'' AS note');
PREPARE ddl FROM @ddl; EXECUTE ddl; DEALLOCATE PREPARE ddl;

-- One-time grant. Every company that has never been given an allowance gets this
-- cycle's from its plan (yearly plans get twelve months' worth, as the AI allowance
-- does). Companies already granted (free_sms NOT NULL) are left exactly as they are.
UPDATE companies c
JOIN plans p ON p.uuid = c.plan_uuid
SET c.free_sms = COALESCE(p.free_sms, 0) * IF(c.plan_duration = 12, 12, 1),
    c.free_mms = COALESCE(p.free_outbound_mms, 0) * IF(c.plan_duration = 12, 12, 1)
WHERE c.free_sms IS NULL AND c.deleted_at IS NULL;

SELECT COUNT(*) AS companies_with_allowance,
       SUM(free_sms) AS free_texts_granted,
       SUM(free_mms) AS free_mms_granted
FROM companies WHERE free_sms IS NOT NULL AND deleted_at IS NULL;
