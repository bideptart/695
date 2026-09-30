-- F-8: the Ultimate plan's cost rows in `plans.cost` (a JSON string column) are
-- MONTHLY 2 / QUARTERLY 6 / SIX_MONTH 12 / YEARLY original 24, discount 378.
-- The website's single source of truth (src/lib/plan-catalogue.ts) sells Ultimate
-- at $42 a seat monthly and $378 a seat yearly (25% off 12 x 42 = 504), the same
-- shape as Professional (30 / 90 / 180 / 360 -> 270). Every other plan is sane.
--
-- Run on the shared MySQL (the one api2 / mcm-api-new reads). Idempotent: the
-- WHERE only matches the broken row. Keep the SELECT output as the backup.
--
-- Before:
SELECT uuid, cost FROM plans WHERE uuid = 'a7b0c1d2-e3f4-5678-g9h0-123456789xyz';

UPDATE plans
SET cost = '[{"type":"MONTHLY","discount":0,"discount_price":0,"original_price":42,"discount_enabled":false},{"type":"QUARTERLY","discount":0,"discount_price":0,"original_price":126,"discount_enabled":false},{"type":"SIX_MONTH","discount":0,"discount_price":0,"original_price":252,"discount_enabled":false},{"type":"YEARLY","discount":25,"discount_price":378,"original_price":504,"discount_enabled":true}]',
    updated_at = NOW()
WHERE uuid = 'a7b0c1d2-e3f4-5678-g9h0-123456789xyz'
  AND JSON_VALID(cost)
  AND JSON_EXTRACT(cost, '$[0].original_price') = 2
  AND cost NOT LIKE '%504%';

-- After (expect 42 / 126 / 252 / 504-378):
SELECT uuid, cost FROM plans WHERE uuid = 'a7b0c1d2-e3f4-5678-g9h0-123456789xyz';
-- Then: curl -s -A "Mozilla/5.0" -H "X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991" https://api2.mycountrymobile.com/api/plan/list
-- (the plan list is not cached in the API; the pricing page reads it live).
