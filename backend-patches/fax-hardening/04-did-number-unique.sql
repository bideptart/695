-- The fax DID purchase race.
--
-- FaxController.buyFaxDidNumber checks the number is free and then, several
-- awaits later, authorizes a card:
--
--     const existingDid = await DIDNumber.findOne({ where: { did_number } });
--     if (existingDid) throw "DID already in use";
--     ... package lookup, company lookup, proration, saveCard ...
--     await createPaymentIntent(...)
--
-- Two requests for the same number - two people, or one person who
-- double-clicked, or a client retry - both pass the check and both get an
-- authorization. Telnyx sells the number once. The loser is charged for a
-- number they will never receive, and because the intent is created with
-- manualCapture the charge is still sitting there to be captured.
--
-- The application cannot close this on its own; the guarantee has to come from
-- the database. `did_number` is not declared unique in models/DIDNumber.ts and
-- the model declares no indexes at all.
--
-- ⚠ NOT YET VERIFIED AGAINST THE LIVE SCHEMA. The model not declaring an index
--   does not prove the table lacks one - Sequelize models routinely omit
--   indexes that exist. SSH to 104.194.8.181 was unavailable when this was
--   written, so run step 1 and read the answer before running step 2.

-- Step 1. Does the constraint already exist?
SHOW INDEX FROM did_numbers WHERE Column_name = 'did_number';

-- Step 2. Are there duplicates that would make the constraint fail?
-- Expect zero rows. If any come back, they are pre-existing double-sells and
-- have to be reconciled by hand BEFORE the constraint can be added - adding it
-- is not the moment to discover them.
SELECT did_number, COUNT(*) AS copies, GROUP_CONCAT(uuid) AS rows_involved
FROM did_numbers
WHERE deleted_at IS NULL
GROUP BY did_number
HAVING copies > 1;

-- Step 3. Only when step 1 shows no unique index and step 2 returns nothing.
--
-- Scoped to live rows is not possible in MySQL (no partial indexes), so this is
-- a plain unique index and it therefore also forbids re-selling a number that
-- was released and soft-deleted. That is a real behaviour change: if numbers
-- are ever re-sold after release, DO NOT run this - use the application-level
-- lock described in the README instead.
ALTER TABLE did_numbers ADD CONSTRAINT uq_did_numbers_did_number UNIQUE (did_number);

-- Rollback
-- ALTER TABLE did_numbers DROP INDEX uq_did_numbers_did_number;
