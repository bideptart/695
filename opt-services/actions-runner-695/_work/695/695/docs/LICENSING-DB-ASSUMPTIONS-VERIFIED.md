# Licensing kit — the 10 database assumptions, checked against live code

Read-only static check, 27 Oct 2026. Sources: `/var/www/prod/default-api/dist` (models, controllers,
helpers), `/var/www/prod/default-api/migrations` (every `sync-*` migration calls `syncModelByTable`, so
the **models are the schema**), `/opt/fs-xml-api-1.2.5/dialplan_service.py`, and the kit in
`server/services-104/licensing/`. No database was queried, so anything that depends on the values in
live rows is marked as such. Nothing was edited.

Paths below are relative to `/var/www/prod/default-api/dist/` unless they start with `kit/`
(= `server/services-104/licensing/`).

## Verdicts

| # | Assumption | Verdict |
|---|---|---|
| 1 | `companies.amount` = wallet; `companies.credits` = plan credits, unused | **amount CONFIRMED; credits WRONG** (credits are in use, see below). No code fix is needed because the kit never touches `credits`, but the wallet has three drift paths (see "Wallet drift") |
| 2 | Contact-Sales add-on = `addon_catalogue.price = 0` because the column is NOT NULL | **CONFIRMED**, with one gap: an override price of 0 is sold free |
| 3 | `addon_catalogue.price` is monthly | **CONFIRMED** |
| 4 | Owner = earliest `users.role='ADMIN'` row | **PARTLY WRONG**: `users.role` is free text and is not trusted for authorisation |
| 5 | `plans.is_trial = 1` means a trial may start | **WRONG**: live sign-up uses `plans.trial_period > 0`, and uses that number of days |
| 6 | `plans.status='A'` + `deleted_at`; `sites`/`users` have `deleted_at` | **CONFIRMED**, but the kit's `sites` INSERT leaves out NOT NULL columns |
| 7 | `plan_expiration_date` = renewal day; `plan_duration` is 1 or 12 (3/6 only reported) | **CONFIRMED** for reading. **But the kit never writes `plan_expiration_date` back, so a paid licensing org is expired, logged out and later loses its numbers** (critical, see below) |
| 8 | The primary `cards.payment_method_id` is the card to charge | **CONFIRMED**. The kit falls back to a non-primary card and to `card_id` (ciphertext) |
| 9 | `billings` ENUMs accept the mirrored rows | **CONFIRMED** |
| 10 | Tax rate defaults to 0 | **CONFIRMED as the kit's default**, but today's flows add Stripe Tax, so the kit undercharges tax compared with them |

## Evidence and fixes, one by one

### 1. `companies.amount` / `companies.credits`

* `models/Company.js:61-65` `amount DECIMAL(15,3)`. This is the wallet: `add_fund` tops it up
  (`controllers/Stripe/PaymentController.js:1615-1631`, `2779-2786`), auto-recharge adds to it (`:2831-2834`),
  a lost dispute takes it back (`:1145`), and usage draws on it (`helpers/CompanyUsageBillingHelper.js:44-67`).
* `models/Company.js:134-138` `credits DECIMAL(10,4)`. **It is used.** It is copied from `plans.credits` at
  sign-up, upgrade and renewal (`controllers/AuthController.js:1330`, `:1724`;
  `PaymentController.js:2885`, `:2945`, `:3052`; `controllers/Admin/CompanyController.js:1063`), and
  **SMS and fax spend credits before the wallet** (`CompanyUsageBillingHelper.js:55-67`, called from
  `controllers/SmsController.js:1690` and `controllers/FaxController.js:1110`).
* Kit: it only moves `amount` (`kit/lib/store.sequelize.js:275-280`, `382-395`) and never `credits`, so
  credits are not double-counted. Change the wording in the header comment and in `docs/LICENSING-CONTRACT.md`
  §3.1 from "credits unused" to "plan credits: usage draws them first, licensing never touches them".
  **The kit's renewal does not refill `credits`, `call_duration`, `free_sms/mms` or the AI free minutes the
  way the old renewal does** (`PaymentController.js:2945`, `CommonHelper.getPlanAiFreeMinutes`). That
  belongs in the gap list (§8) or needs a renewal hook.

**Wallet drift (the kit's ledger can disagree with `companies.amount`).** The kit's own moves are atomic
(`UPDATE … amount = amount ± :d`, the debit guarded by `amount >= :d`). Three existing writers are not:

| Writer | What it does | Effect on a licensing debit made in between |
|---|---|---|
| `PaymentController.js:1615-1631` then `:2779-2786` (Add Fund webhook) | at intent creation it computes `metadata.amount = balance + top-up`. When the webhook arrives it **sets** `company.amount = metadata.amount` | any licensing debit (or usage) between those two moments is **erased**. The org gets the seat and keeps the money |
| `PaymentController.js:2831-2834` (auto_recharge webhook) | `company.update({ amount: company.amount + amount })` on an instance read earlier | lost update |
| `controllers/DID/DidwwController.js:387-389`, `DidwwControllerOwn.js:811-813`, `:984-986` | read `amount`, then write `amount + addCost` | lost update |

`CompanyUsageBillingHelper` takes a row lock (`lock: UPDATE`) and is safe against the kit's atomic UPDATE.
The kit reads the balance only from `companies.amount` and never sums `wallet_entries`, so nothing is
double-counted. `wallet_entries` is a log of licensing moves only, and `balance_after_cents` will not chain
because usage moves the balance too. Say so in the contract.
**Fix (backend, needs owner approval):** change the three writers to `Company.increment({ amount: x })`.
For Add Fund, credit `metadata` top-up `amount` rather than setting the absolute `metadata.amount`. Until
then, add to the kit's install notes that a top-up in flight can overwrite a licensing debit.
There is also a second auto top-up: `CronController.autoRechargeLowBalanceHandler` runs every 2 min from
`users.auto_recharge_setting` (`CronController.js:261-385`). With the kit's `auto_topup_*` also on, both can
fire. The kit should either read and write the existing `users.auto_recharge_setting` or document that only
one may be on.

### 2. Contact Sales = price 0

* `models/AddonCatalogueEntry.js:22` `price DECIMAL(10,4) allowNull:false defaultValue 0`; validator
  `validators/AddonValidator.js:37` `price: number().min(0).required()`. So NULL cannot be stored.
* Existing code already reads 0 as "no price yet / not on sale", never as free:
  `helpers/faxLicence.js:177`, `:185`; `helpers/planWiring.js:309`; `helpers/AddonCatalogue.js:124-125`
  (prorate returns 0, and `quoteFor` refuses with "Nothing left to charge"). Free is said with an
  `INCLUDED` override (`faxLicence.js:176-177`).
* Kit `kit/lib/store.sequelize.js:131` maps 0 → `priceCents: null` (contact_sales), which is consistent.
* **Gap:** `addon_plan_overrides.override_price` may be 0 (`AddonValidator.js:22` `min(0).allow(null)`).
  `kit/lib/store.sequelize.js:135` keeps 0 as 0, and `kit/lib/rules.js:272-273` then says `"ok"`, so the
  add-on is **sold at $0**. Fix: in `store.sequelize.js:135` map `Number(r.override_price) > 0 ?
  toCents(...) : null`, or in `rules.js:273` treat `price <= 0` as `contact_sales`. Mirror the change in
  `src/lib/licensing/rules.ts` so `rules-parity.test.cjs` stays green.

### 3. `addon_catalogue.price` is monthly

`helpers/AddonCatalogue.js:120-160` (`prorate(monthly, …)`, `monthly_price: addon.price`) and
`:221-240` (`renewalLines`: qty × unit_price × months of the plan period). Kit: `licensingService.js:566`,
`:825`, `:1017` (`unit × cycleMonths`). **CONFIRMED.**

### 4. Owner = earliest `users.role='ADMIN'`

* `helpers/roleGuard.js:19`, `:57`: "ADMIN = account owner, one per company, created at signup", decided
  on the **resolved** system role. `services/RoleResolverService.js:1-13`: `users.role` is free text. Custom
  roles used to copy their **name** into it, and "a custom role named ADMIN made its holder the account
  owner". Resolution order: `custom_role_uuid` → parent, then `role_uuid` → roles.name, then
  `users.role` only as a logged fallback.
* Kit `kit/lib/store.sequelize.js:77` selects `role = 'ADMIN'` on the raw column. A custom-role holder
  whose `users.role` text is "ADMIN" could be picked as owner if that row is older. No code makes "earliest"
  meaningful, but with one owner per company it is harmless.
* **Fix** (`store.sequelize.js:77`): pick the owner by the predefined ADMIN role, not by the text:
  `… AND u.custom_role_uuid IS NULL AND (u.role_uuid = :adminRoleUuid OR (u.role_uuid IS NULL AND u.role = 'ADMIN')) …`,
  with `:adminRoleUuid` from `RoleResolverService.systemRoles().byKey.get('ADMIN').uuid`. `listPeople`
  (`:139-140`) passes raw `users.role` into `roleFromSystem` (`licensingService.js:153`). Resolve it the
  same way, or a custom "Sub-Admin" shows as an agent. Whether any live company has two matching rows
  cannot be told from code.

### 5. Trials

* `controllers/AuthController.js:1676-1688`: "A trial is only for a plan that offers one … a trial link is
  shown only when `trial_period > 0` – and the expiry uses that number". `is_trial` is not read.
  `:1694-1698`: `trial_requires_card` (Y/N) decides whether a card is needed.
  `controllers/Admin/CompanyController.js:1032` uses `trial_period ?? 14`.
* The portal agrees: `src/lib/get-started-flow.ts:427-428` (`planHasTrial = trial_period > 0`; "the
  is_trial flag is not consulted"), `src/lib/licensing/memory-api.ts:1016`, `seed.ts:309`. The kit's own
  browser twin is right. The server kit is the odd one out.
* `models/Plan.js:47-51`: `is_trial` "1 – Trial | 0 – Normal Plan" is an older "this plan IS a trial plan"
  flag.
* **Fix:** `kit/lib/licensingService.js:148` → `trialPlanUuids: st.plans.filter((p) => Number(p.trial_period) > 0)`.
  `:965` → `const trialOk = !!i.trial && Number(plan.trial_period) > 0;`.
  `:971` → `R.startTrial(today, Number(plan.trial_period) || Number(st.settings.trialDays) || 14)` (the
  plan's days win, as at sign-up). Add `trial_requires_card` to `listPlans` (`store.sequelize.js:121`) and
  refuse a trial with no card when it is not `'N'`. Update `types.ts:133`, which says "from plans.is_trial".

### 6. `status`/`deleted_at`

* `models/Plan.js:276-291` `status ENUM('A','D')`, `deleted_at`, `paranoid: true`;
  `models/Site.js:112`, `121` (`paranoid`); `models/User.js:209`, `215`; `models/Company.js` `deleted_at`,
  `paranoid`. **CONFIRMED.** `addon_catalogue` has `status` but no `deleted_at` (`AddonCatalogueEntry.js:45`),
  and the kit filters only on status, which is correct.
* **Gap:** `models/Site.js:42-61` has `address`, `city`, `state`, `country`, `postal_code` all
  `allowNull:false`. `kit/lib/store.sequelize.js:151-153` inserts a site without `city`, `country` and
  `postal_code`. On a strict-mode MySQL that INSERT fails ("doesn't have a default value"). The kit's test
  fixture `kit/test/fixtures/existing-schema.sql` (sites line) declares them nullable, which is why the
  tests pass. Fix: send `city`, `country`, `postal_code` (empty string or the values from `LocationInput`)
  in the INSERT, and make the fixture NOT NULL like the model.

### 7. `plan_expiration_date` / `plan_duration`

* Reading: `controllers/BaseController.js:156-175` (`calculateExpirationDate`: only 1 → +1 month and
  12 → +1 year; any other value returns **today**). `validators/UserValidator.js:11`, `:43`
  `valid(1, 12)`. But `controllers/Admin/CompanyController.js:937` lets a super admin create
  `plan_duration` 1–12, and `helpers/CommonHelper.js:85-86` knows QUARTERLY (3) and HALF-YEARLY (6). The
  backfill reports any value other than 1 or 12 (`kit/scripts/backfill.js:44-46`). CONFIRMED.
* **CRITICAL – the kit never writes back to `companies`.** `grep` of `kit/lib` finds no write to
  `plan_expiration_date`, `plan_status`, `plan_uuid`, `plan_duration`, `licenses` or `is_trial`. Live code
  keys these off `companies`:
  * `CronController.checkPlanExpiry` (every 2 min, `app.js:334-336`; `CronController.js:146-175`) sets
    `plan_status='EXPIRED'` once `plan_expiration_date < today`.
  * `middlewares/AuthMiddleware.js:273-279`: when `plan_status !== 'ACTIVE'` it **destroys every session
    and returns 401**. `socket-api/dist/src/mcm-call-control-guard.js:449-450` also treats the person as
    inactive.
  * `CronController.planInactive` (hourly, `:1340-1360`): 7 days after expiry, **every user goes INACTIVE**.
  * `CronController.releaseInactiveDID` (`:865-880`): 30 days after expiry, **numbers are released**.
  * `dialplan_service.py:2042-2071`, `:5649`: **concurrent calls are capped by `companies.licenses`**.
    Seats bought through the kit add no channels.

  So when a licensing renewal is paid (or a seat bought), companies must be updated in the same transaction.
  **Fix** (in `kit/lib/store.sequelize.js`, called from `licensingService.js` renewal / `signUp` /
  `changeOwnPlan` / `buySeats` / `cancel`):
  * renewal paid: `plan_expiration_date = new renewal_date`, `plan_status = 'ACTIVE'`, `is_trial = 'N'`
  * main-plan change applied: `plan_uuid = main_plan_uuid` (and the plan copy columns, see
    LICENSING-SEAT-FEATURES.md)
  * cycle: `plan_duration = 1 | 12`
  * seats: `licenses = COUNT(company_licenses not revoked)`
  * hold: leave `plan_status` (the old cron already expires it); suspended: `plan_status = 'INACTIVE'`

  Without this, do not run the backfill or enable `/api/licensing` for a real org.
* **Double billing.** The kit patches `renewPlanCron` (off) to skip licensing orgs
  (`kit/patch_dist.py:92-99`). That also skips the add-on renewal inside it (`CronController.js:2133`,
  `AddonRenewal.chargeHeldAddons`), and nothing else calls it. Good. But these **customer routes remain
  live** and bill or change the same company outside the kit: `POST /api/payment/plan-renew`
  (`routers/paymentRoute.js:42`), `/api/payment/upgrade-trial-plan` (`:51`), `/api/user/buy-license` and
  `/revoke-license` (`routers/userRoute.js:75-76`), `/api/company-addon` buy (Stripe), and the plan-purchase
  webhook branches (`PaymentController.js:2885`, `:2928-2950`, `:3040-3056`), which rewrite
  `plan_uuid`/`licenses`. A licensing org can renew twice: once by the kit, once by "Renew now". Fix: in
  `patch_dist.py`, add a guard on those routes (409 "This account is billed per seat; use Plans &
  seats") when `licensing_subscriptions` has the company. Or hide them in the portal and accept the server
  risk. `renewExtraStorageCron` (`app.js:376`) is storage only, which the kit does not own.

### 8. Primary card

`CronController.js:2049` (renewal), `:2224` (DID renewal): `Card.findOne({ company_uuid, is_primary: 1 })`
→ `payment_method_id`; Stripe customer = `companies.stripe_token` (`PaymentController.js:1430`).
**CONFIRMED.** Differences in the kit:
* `kit/lib/licensingService.js:96` falls back to `st.cards[0]` when there is no primary card. Today's
  renewal stops at "has no card" (`CronController.js:2144`). Remove the `|| st.cards[0]`.
* `kit/lib/store.sequelize.js:287` `id: c.payment_method_id || c.card_id`. `card_id` is the encrypted card
  reference (`PaymentController.js` add-card code), not a payment method. Use `payment_method_id` only, and
  skip rows without it.
* `models/Card.js:41-43` `last4` is **SMALLINT**, so "0123" reads back as 123. Pad it:
  `String(c.last4 ?? "").padStart(4, "0")` at `store.sequelize.js:287`.
* A real Stripe driver also needs `companies.stripe_token` and the org's key from `stripeModeStore`
  (already noted in contract §6).

### 9. `billings` ENUMs

`models/Billing.js:51` type includes `License Purchase`, `Plan Payment`, `Plan Renew`, `Add-on Purchase`,
`Account Refill`. `:55` mode includes `Credit Card`, `Wallet`. `:146` status includes `Completed`. Also
`bill_no` STRING(16) (the kit makes 12 chars), `charge_token` STRING(55) (uuid 36), `plan_uuid` NOT NULL
default '0'. **CONFIRMED** (`kit/lib/store.sequelize.js:373-379`). Notes: a `credits_and_card` payment is
mirrored with mode `Wallet` for the whole amount. `UserController.info` shows the latest `type='Plan
Payment'` as `last_billing` (`UserController.js:118-125`), so a kit plan-change mirror becomes the "last
plan payment" shown there. Both are cosmetic.

### 10. Tax

`kit/migrations/001_licensing.sql:93` `tax_rate DECIMAL(7,5) NOT NULL DEFAULT 0`; `rules.js:78`
`taxRate: 0`. **CONFIRMED.** Today's renewal and add-on renewal price tax through Stripe Tax
(`CommonHelper.calculatePlanTax`, `CommonHelper.js:2513`; `helpers/AddonRenewal.js:42-65`), using the
company address. Under the kit, a US org that pays tax today would pay none. This is already listed as
open in contract §8. Keep it there and make it an install blocker for a real gateway.

## Install blockers, in order

1. Keep `companies.plan_expiration_date / plan_status / plan_uuid / plan_duration / licenses / is_trial` in
   step (7). Otherwise orgs are logged out, deactivated and lose their numbers, and call concurrency stays
   frozen.
2. Guard the old renew / upgrade / buy-license / add-on routes for licensing orgs (7).
3. Trial rule = `trial_period > 0` (5).
4. Sites INSERT columns (6).
5. Override price 0 = not sold (2); primary card only, `payment_method_id`, last4 pad (8); owner by role
   uuid (4).
6. Owner decision: atomic wallet writers in PaymentController / Didww (1), and one auto top-up, not two.
