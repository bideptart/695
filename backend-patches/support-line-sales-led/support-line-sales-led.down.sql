-- Rollback. Refuses to narrow the ENUM while any plan is on CX: those rows
-- would be silently rewritten to ''. Move or delete them first.
SET @cx_rows := (SELECT COUNT(*) FROM plans WHERE product_line = 'CX');
SET @sql := IF(@cx_rows = 0,
  'ALTER TABLE plans MODIFY COLUMN product_line ENUM(''BUSINESS'',''SUPPORT'',''SELL'',''AI'') NOT NULL DEFAULT ''BUSINESS''',
  'SELECT ''REFUSED: plans still on CX'' AS note');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans' AND COLUMN_NAME = 'sales_led');
SET @sql := IF(@has = 1, 'ALTER TABLE plans DROP COLUMN sales_led', 'SELECT ''no sales_led'' AS note');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
