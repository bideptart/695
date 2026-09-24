-- support-line-sales-led: a Support (CX) product line, and a sales-led flag.
-- Additive only. Guarded, so running it twice changes nothing the second time.
-- Touches no existing row: every current plan keeps its product_line, and
-- sales_led defaults to 0, which is exactly how every plan is sold today.

SET @has_sales_led := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans' AND COLUMN_NAME = 'sales_led');
SET @sql := IF(@has_sales_led = 0,
  'ALTER TABLE plans ADD COLUMN sales_led TINYINT(1) NOT NULL DEFAULT 0 AFTER billing_model',
  'SELECT ''sales_led already present'' AS note');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has_cx := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans' AND COLUMN_NAME = 'product_line'
  AND COLUMN_TYPE LIKE '%''CX''%');
-- Appending a value to the end of an ENUM keeps every stored value's index,
-- so no existing row is rewritten or reinterpreted.
SET @sql := IF(@has_cx = 0,
  'ALTER TABLE plans MODIFY COLUMN product_line ENUM(''BUSINESS'',''SUPPORT'',''SELL'',''AI'',''CX'') NOT NULL DEFAULT ''BUSINESS''',
  'SELECT ''CX already present'' AS note');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
