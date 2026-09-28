-- 004 down: remove charging.
--
-- READ THIS BEFORE RUNNING IT. Unlike the other three, this migration is not
-- free to reverse: wallet_transaction is a financial record. Dropping it
-- destroys the evidence of every debit made, while the money those debits
-- moved stays gone from companies.credits.
--
-- Reverse the money FIRST, with the script, which writes compensating rows:
--     ./charge-ledger.py --reverse <usage_meter_id> --reason "..." --apply
-- and only then, once
--     SELECT COUNT(*) FROM wallet_transaction WHERE kind = 'usage_debit';
-- is matched by an equal number of reversals, drop the tables.
--
-- Rolling back to report mode WITHOUT destroying anything is one statement,
-- and is almost always what is actually wanted:
--     UPDATE company_billing_mode SET mode = 'report';

DROP TABLE IF EXISTS wallet_transaction;
DROP TABLE IF EXISTS company_billing_mode;
