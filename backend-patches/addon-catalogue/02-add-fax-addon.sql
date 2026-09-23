-- Add the fax add-on to the catalogue.                          19 Sep 2026
--
-- WHY A SEPARATE FILE. The seed block in addon-catalogue.sql is guarded by
--   WHERE NOT EXISTS (SELECT 1 FROM addon_catalogue LIMIT 1)
-- so it runs ONLY against an empty table. On any system where the catalogue
-- has already been seeded - which is every live one - editing that seed does
-- nothing at all, silently. New rows need their own idempotent insert.
--
-- WHAT THIS IS FOR. Fax was approved as a per-number add-on sold on every plan
-- (docs/FAX-BILLING-MODEL.md). The add-ons screen reads `sellable?.[addOn.id]`
-- from this table, so until a row exists the card renders with no purchase
-- block and fax cannot be bought however the client is configured.
--
-- Safe to run twice: the insert is guarded on addon_key.

-- ---------------------------------------------------------------------------
-- 1. The row.
--
-- `per = 'number'` because a fax licence attaches to one number, not to a seat.
--
-- `purchasable = 0` with a reason, matching 'toll-free' and 'extra-number'
-- exactly. Those two are catalogue entries that are NOT bought from the add-ons
-- screen, because you cannot buy them without also choosing which number - and
-- that choice belongs on the Numbers page, which is where the fax purchase flow
-- already lives. The catalogue row still earns its place: it is what makes the
-- add-on visible, priceable and retirable in super-admin without a code deploy.
--
-- `price = 0` is NOT a price. It is the column's NOT NULL default standing in
-- for a figure the product owner has not set yet, which is why `purchasable` is
-- 0 and the reason says so in plain words. Deliberately not invented here: a
-- number typed into a migration by a developer is the one customers end up
-- anchored to, and rates are far harder to raise than to set.
--
-- `entitlement_key` is the plan feature that actually gates the product. The
-- Fax tab in the Inbox renders on `plan_features.messages.action.send_fax`
-- (sidebar.tsx, inbox/index.tsx), so without this the add-on could be sold and
-- the customer would still find no Fax tab.

INSERT INTO `addon_catalogue`
  (`uuid`, `addon_key`, `name`, `price`, `setup_fee`, `per`, `max_qty`,
   `purchasable`, `reason`, `entitlement_key`, `grants`, `status`, `sort_order`)
SELECT
  UUID(), 'fax', 'Internet fax', 0, 0, 'number', 0,
  0,
  'Bought on the Numbers page, where the number itself is chosen. Price not set yet.',
  'messages.action.send_fax', NULL, 'A', 10
WHERE NOT EXISTS (
  SELECT 1 FROM `addon_catalogue` WHERE `addon_key` = 'fax'
);

-- ---------------------------------------------------------------------------
-- 2. Verify.
SELECT `addon_key`, `name`, `price`, `per`, `purchasable`, `entitlement_key`, `status`
FROM `addon_catalogue`
WHERE `addon_key` = 'fax';

-- Expect exactly one row, purchasable = 0.
--
-- TO PUT FAX ON SALE, once the price is agreed - in super-admin, not here:
--   set the price, and set purchasable = 1 and clear the reason.
-- Equivalent SQL, for reference only:
--   UPDATE addon_catalogue
--      SET price = <agreed>, purchasable = 1, reason = NULL
--    WHERE addon_key = 'fax';
--
-- The client half is lib/product-plans.ts: set the fax entry's `price`,
-- `available: true`, and drop `soldElsewhere`.

-- ---------------------------------------------------------------------------
-- ROLLBACK
--   DELETE FROM addon_catalogue WHERE addon_key = 'fax' AND purchasable = 0;
-- Guarded on purchasable = 0 on purpose: if somebody has since priced it and
-- turned it on, this must not quietly remove a live product.
