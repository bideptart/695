-- migrate:up
-- PA-7. The service refuses to change an issued invoice. This is the second,
-- independent refusal, in the database, for the case where something reaches
-- the table without going through the service. Same idea as the audit chain.
--
-- What stays changeable after issue: status, amount_due, paid, credited, and
-- the void columns. Everything that makes the invoice the document it is, does
-- not. A void invoice keeps its number; corrections are credit notes.

DELIMITER $$

CREATE TRIGGER trg_invoice_immutable_after_issue BEFORE UPDATE ON invoice FOR EACH ROW
BEGIN
  IF OLD.status <> 'draft' AND NOT (
       NEW.invoice_number <=> OLD.invoice_number
   AND NEW.company_uuid <=> OLD.company_uuid
   AND NEW.organisation_uuid <=> OLD.organisation_uuid
   AND NEW.period_start <=> OLD.period_start
   AND NEW.period_end <=> OLD.period_end
   AND NEW.currency <=> OLD.currency
   AND NEW.subtotal_micros <=> OLD.subtotal_micros
   AND NEW.tax_micros <=> OLD.tax_micros
   AND NEW.total_micros <=> OLD.total_micros
   AND NEW.tax_mode <=> OLD.tax_mode
   AND NEW.issued_at <=> OLD.issued_at
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An issued invoice is immutable. Correct it with a credit note.';
  END IF;
END$$

CREATE TRIGGER trg_invoice_no_delete_after_issue BEFORE DELETE ON invoice FOR EACH ROW
BEGIN
  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An issued invoice is never deleted. Void it; it keeps its number.';
  END IF;
END$$

CREATE TRIGGER trg_invoice_line_no_insert_after_issue BEFORE INSERT ON invoice_line FOR EACH ROW
BEGIN
  IF (SELECT status FROM invoice WHERE uuid = NEW.invoice_uuid) <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'No line may be added to an issued invoice.';
  END IF;
END$$

CREATE TRIGGER trg_invoice_line_immutable BEFORE UPDATE ON invoice_line FOR EACH ROW
BEGIN
  IF (SELECT status FROM invoice WHERE uuid = OLD.invoice_uuid) <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A line on an issued invoice is immutable.';
  END IF;
END$$

CREATE TRIGGER trg_invoice_line_no_delete BEFORE DELETE ON invoice_line FOR EACH ROW
BEGIN
  IF (SELECT status FROM invoice WHERE uuid = OLD.invoice_uuid) <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A line on an issued invoice is never deleted.';
  END IF;
END$$

CREATE TRIGGER trg_ledger_entry_no_update BEFORE UPDATE ON ledger_entry FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'The ledger is append-only. Correct it with a compensating journal.';
END$$

CREATE TRIGGER trg_ledger_entry_no_delete BEFORE DELETE ON ledger_entry FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'The ledger is append-only. Correct it with a compensating journal.';
END$$

DELIMITER ;

-- migrate:down
DROP TRIGGER IF EXISTS trg_ledger_entry_no_delete;
DROP TRIGGER IF EXISTS trg_ledger_entry_no_update;
DROP TRIGGER IF EXISTS trg_invoice_line_no_delete;
DROP TRIGGER IF EXISTS trg_invoice_line_immutable;
DROP TRIGGER IF EXISTS trg_invoice_line_no_insert_after_issue;
DROP TRIGGER IF EXISTS trg_invoice_no_delete_after_issue;
DROP TRIGGER IF EXISTS trg_invoice_immutable_after_issue;
