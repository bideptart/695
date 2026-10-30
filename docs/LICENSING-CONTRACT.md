# Licensing — server contract (MCM_LICENSING_V1)

Status: **kit built and tested locally, not installed** (27 Oct 2026).
Kit: `server/services-104/licensing/`. Data contract: `src/lib/licensing/types.ts`.
Money/date rules: `src/lib/licensing/rules.ts`, ported line for line to `licensing/lib/rules.js`
(`test/rules-parity.test.cjs` runs the same cases on both).

All money is **integer cents**. All dates are **UTC days, `YYYY-MM-DD`**. No price is stored in code:
seat prices come from `plans.cost` (same discount rule as `pricing-cards.ts priceView` and
`CommonHelper.getPlanCost`), add-on prices from `addon_catalogue` after `addon_plan_overrides`.

---

## 1. The model and the owner decisions it enforces

| Rule | Where |
|---|---|
| One subscription per organization; every seat has its own plan; bill = Σ seats at their plan price + add-ons + tax | `rules.buildBill` |
| **One renewal day per organization** (co-termed). Seats and add-ons bought mid-cycle are prorated to it | `rules.quoteSeats`, `buyAddon` |
| **Downgrades only at the next billing**, own plan and anyone's, whatever `when` was sent; nothing charged | `rules.quotePlanChange` → `license_plan_changes` |
| Immediate upgrade charged per `licensing_settings.upgrade_charge`: `full_price` (default) or `prorated_difference` | `rules.quotePlanChange` |
| Who pays, per kind (`renewal`, `seat`, `plan_change`, `addon`): `card` \| `credits` \| `credits_then_card`. Defaults renewal=card, others=credits | `rules.resolvePayment`, `licensing_settings.pay_*` |
| Wallet auto top-up: when a credits charge is not covered, top up by whole steps of `auto_topup_add_cents` (card), then pay | `rules.topUpNeeded` |
| Trial only on plans with **`plans.trial_period > 0`, for that many days** (as live sign-up, AuthController); `licensing_settings.trial_days` is only a fallback. A card is required unless `plans.trial_requires_card = 'N'`. First bill on the trial end. (`plans.is_trial` is NOT read.) | `rules.startTrial`, `signUp` |
| Every subscription change writes `companies` back in the same transaction (§3.3) | `deriveCompany`, `store.syncCompany` |
| The old billing routes refuse a licensing company (§3.4) | `billingGuard.js` |
| Sales-led plans (`plans.sales_led = 1` or `billing_model = 'QUOTE'`) cannot be bought or moved to; Talk to sales request instead | `rules.isSalesLed` |
| Super Admin is view only | `act()` refuses role `super_admin` for every write |
| Every charge has an idempotency key; repeating a key never charges or acts twice | §2.2 |

**Guide conflict, resolved for the owner decision:** the guide's §6.3 table and §7.4 say a downgrade
"applies today". The owner decision (and `rules.ts`) say a downgrade applies **only at the next billing**.
The server implements the owner decision. The guide text should be corrected.

---

## 2. HTTP API

### 2.1 Common

* Mounted by `app.js`: `/api/licensing/*` behind `AuthMiddleware`, `/api/admin/licensing/*` behind `AdminMiddleware`.
* **Who is asking comes only from the session.** Organization = `req.auth.company_uuid`. Role from
  `RoleResolverService.resolveCaller` (system role, custom roles resolve to their parent):

  | users role | licensing role |
  |---|---|
  | `ADMIN` | `owner` |
  | `MANAGER` | `location_admin` — reach = `AdminScopeService.callerContext().effective_scope` (`location` → those sites; `company` → all) |
  | `SUB-ADMIN` | `group_admin` — reach = scope `group_uuids` (tenant `ring_groups`) |
  | `SUPERVISOR`, `AGENT` | `agent` |
  | (admin panel session) | `super_admin` |

  An admin whose scope cannot be read reaches nobody (fail closed). A body field can never name another
  organization.
* Response on success: `200 { ok: true, message, snapshot }` (`ActionResult` of types.ts; `snapshot` is the
  caller's role-scoped `LicensingSnapshot`).
* Response on failure: `{ ok: false, code, message }` with

  | code | HTTP | meaning |
  |---|---|---|
  | `invalid` | 422 | bad input / nothing to do |
  | `blocked` | 403 | role, scope, account state, sales-led, not offered |
  | `conflict` | 409 | already holds a seat, change already pending, duplicate name |
  | `short_credits` | 402 | wallet does not cover a credits charge and auto top-up is off. Message: "The wallet has $X; this change needs $Y. …" |
  | `declined` | 402 | card declined / no card |
  | `error` | 500 | unexpected; safe to retry with the same key |

### 2.2 Idempotency

* Every money action needs `idempotencyKey` in the body **or** an `Idempotency-Key` header
  (8–100 chars `[A-Za-z0-9._:-]`). Missing → 422 before anything happens.
* The key is unique per organization in `licensing_orders` and `licensing_payments`. A repeated key returns
  `200 "Already done. Nothing was charged again."` with a fresh snapshot.
* Derived keys: wallet debit `<key>:wallet`, card part `<key>:card` (passed to the gateway as its
  idempotency key), auto top-up `<key>:autotopup`, refund of credits after a card decline `<key>:wallet-back`.
  `wallet_entries (company_uuid, idempotency_key)` is unique, so a wallet movement cannot repeat.
* A declined payment is stored under its key (Stripe semantics): the same key stays declined; the client
  retries with a **new** key.
* Writes for one organization run serially: one DB transaction that locks the
  `licensing_subscriptions` row (or `companies` row) `FOR UPDATE`.

### 2.3 Endpoints — one per `LicensingApi` method

Roles: **O** owner, **L** location admin, **G** group admin, **A** agent. Super Admin is refused on all of these.

| LicensingApi | Method + path | Body | Roles | Money |
|---|---|---|---|---|
| `load()` | `GET /api/licensing/snapshot` | — | O L G A | — |
| `invite(i)` | `POST /api/licensing/invite` | `InviteInput` (`people[]`, `role`, `locationId`, `groupId`, `planUuid`, `idempotencyKey`) | O; L into own location; G only role `agent` into own group | buys missing seats (owner only), kind `seat`, prorated |
| `resendInvite(seatId)` | `POST /api/licensing/invite/:seatId/resend` | — | O L(scope) | — |
| `revokeInvite(seatId)` | `POST /api/licensing/invite/:seatId/revoke` | — | O L(scope) | — (seat back to free, still billed) |
| `acceptInvite(seatId)` | `POST /api/licensing/invite/:seatId/accept` | — | O L(scope) | — links the user with the invited e-mail |
| `buySeats(i)` | `POST /api/licensing/seats/buy` | `{ planUuid, qty, idempotencyKey }` | O | kind `seat`, prorated to renewal |
| `assignSeat(seatId, personId)` | `POST /api/licensing/seats/:seatId/assign` | `{ personId }` | O L(scope) | — |
| `revokeSeat(seatId)` | `POST /api/licensing/seats/:seatId/revoke` | — | O L(scope) | — (seat stays bought; owner's own seat refused) |
| `reassignSeat(seatId, to)` | `POST /api/licensing/seats/:seatId/reassign` | `{ toPersonId }` | O L(scope) | — |
| `setSeatStatus(seatId, status)` | `POST /api/licensing/seats/:seatId/status` | `{ status: 'assigned'\|'suspended' }` | O L(scope) | — seat, plan and cost kept; suspended = no access. Owner's own seat refused (403); same state 422 |
| `setPersonRole(personId, role)` | `POST /api/licensing/people/:personId/role` | `{ role: 'agent'\|'group_admin'\|'location_admin' }` | O L(scope) | — only O grants `location_admin`; L cannot change a Location Admin; owner's role and your own refused (403); same role 422. Writes `users.role` + `role_uuid` of that predefined role and clears `custom_role_uuid` |
| `changePersonPlan(i)` | `POST /api/licensing/seats/:seatId/change-plan` | `{ toPlanUuid, when: 'now'\|'renewal', idempotencyKey }` | O | upgrade+now: kind `plan_change`; else scheduled, 0 |
| `cancelScheduledChange(seatId)` | `POST /api/licensing/seats/:seatId/cancel-scheduled` | — | O | — |
| `changeOwnPlan(i)` | `POST /api/licensing/own-plan` | `{ toPlanUuid, when, cycle, idempotencyKey }` | O | as change-plan; a different `cycle` is switched **at the renewal**; 409 if a change is pending |
| `talkToSales(planUuid, note)` | `POST /api/licensing/sales-requests` | `{ planUuid, note }` | O L | — |
| `buyAddon(i)` | `POST /api/licensing/addons/buy` | `{ addonId (= addon_key), qty, idempotencyKey }` — **`qty` is the NEW TOTAL held**, not "add N" | O | delta = qty − held. delta > 0: kind `addon`, only the delta, prorated to the renewal, + setup fee per added unit. delta < 0: allowed down to the number assigned, **nothing charged or refunded, takes effect at once**, the next renewal bills the lower total (there is no pending add-on removal). delta = 0: 422 |
| `assignAddon(i)` | `POST /api/licensing/addons/assign` | `{ addonId, personIds[] }` (the full list) | O; L for people in scope (others' assignments kept) | — |
| `topUp(i)` | `POST /api/licensing/wallet/top-up` | `{ amountCents, idempotencyKey }` | O | card |
| `setAutoTopUp(on, below, add)` | `POST /api/licensing/wallet/auto-top-up` | `{ on, belowCents, addCents }` | O | — |
| `setPaySettings(pay)` | `POST /api/licensing/settings/pay` | `{ pay: { renewal?, seat?, plan_change?, addon? } }` | O | — |
| `createLocation(i)` | `POST /api/licensing/locations` | `LocationInput` (+ optional `city`, `country`, `postalCode`; defaults `'Unknown'`, the company's country, `''` - these are NOT NULL on `sites`); `newAdmin` is invited as location admin on the main plan (key `location-admin:<siteId>`) | O | may buy a seat |
| `updateLocation(id, i)` | `PATCH /api/licensing/locations/:id` | `Partial<LocationInput>` | O | — |
| `setLocationActive(id, active)` | `POST /api/licensing/locations/:id/active` | `{ active }` (refused while people are there) | O | — |
| `simulateRenewal()` | `POST /api/licensing/renewal/simulate` | — | O | simulated gateway: runs the next renewal now. **Real gateway: "Renew now"** - pays a renewal that is DUE (today or earlier, e.g. after a hold); refused (403) before the date |
| `cancelSubscription(cancel)` | `POST /api/licensing/subscription/cancel` | `{ cancel }` | O | — |
| `signUp(i)` | `POST /api/licensing/sign-up` | `SignUpInput` (`number?` = the first phone number chosen in the last step, optional; a repeat call with the same `idempotencyKey` may add it) | O of an org with no subscription | first full period ×seats, kind `renewal`; trial: 0 |
| (quotes for dialogs) | `POST /api/licensing/quote` | `{ kind: 'seats', planUuid, qty }` \| `{ kind: 'plan_change', seatId, toPlanUuid, when }` \| `{ kind: 'bill' }` | O | read only |
| `SuperAdminApi.organizations()` | `GET /api/admin/licensing/organizations?offset=&limit=` | — | super admin | read only → `{ ok, total, offset, limit, organizations: LicensingSnapshot[] }` |
| (one org) | `GET /api/admin/licensing/organizations/:orgId` | — | super admin | read only |

`signUp` note: the account itself (user, company, tenant DB, e-mail verification) is still created by the
existing sign-up flow (`/api/signup…`). `/api/licensing/sign-up` is called **with the new owner's session**
and starts the licensing subscription: plan, cycle, seats, trial. `name/email/company/country/size` are
accepted and ignored. `promoCode` is sent as typed and recorded on the order, **not applied** by the server yet (no promo rule exists); the preview driver accepts one demo code only. `number` is sent with the final step; the server may reserve it or ignore it.

Every write (including setSeatStatus and setPersonRole) honours the account-state blocks
(suspended: only top-up/settings/cancel; hold: no purchases or plan changes) and writes the activity log.

During a trial every purchase is recorded at $0 (nothing is charged before the first bill).

### 2.4 What each role's snapshot contains

| Field | Owner / Super Admin | Location Admin | Group Admin | Agent |
|---|---|---|---|---|
| `showPrices` | true | **false** | **false** | **false** |
| `plans[].cost` | rows | `[]` | `[]` | `[]`, own plan(s) + the main plan only |
| `plans[]` capability columns (`pricing_bullets`, `description`, `features`, `free_calls`, `free_sms`, `did_count`, `free_storage`, `call_countries`, `did_number_type`, `pool_size`, …) | all | all | all | all (own + main plan) |
| `plans[].credits / per_gb_price / tollfree_rates / ai_*_rate` | values | removed | removed | removed |
| `plans[].price_free` | - | true when the plan has no monthly fee | same | same |
| `addonCatalogue[].priceCents / setupFeeCents / overrides[].overridePriceCents` | values | null / 0 / null | null / 0 / null | own add-ons only, nulled |
| `wallet` | balance, auto top-up, steps | zeros | zeros | zeros |
| `cards, payments, invoices, walletEntries` | all | `[]` | `[]` | `[]` |
| `orders` | all (licensing + billings history, §3.1b) | all, `amountCents: null` | `[]` | `[]` |
| `people / seats` | all | own location(s) + free seats + invitations there | own group(s) + invitations there | self |
| `locations` | all | own | own | `[]` |
| `activity` | all | entries tagged with own location | `[]` | `[]` |
| `salesRequests` | all | own requests | `[]` | `[]` |
| `org.taxRate` | value | 0 | 0 | 0 |

The money is removed **on the server** (`scopeSnapshot`), not hidden on the screen.

---

## 3. Tables and columns (migrations/001_licensing.sql — additive, idempotent)

### 3.1 Existing tables reused (found first, then reused)

| Need | Existing | Change |
|---|---|---|
| Seats | `company_licenses` | **+ columns** `plan_uuid`, `seat_status` (`assigned/invited/unassigned/revoked/suspended`; NULL = old row, derived from `is_license_revoked`/`user_uuid`), `bought_on`, `assigned_at`, `invited_email`, `invited_name`, `invited_role`, `invited_location_uuid`, `invited_group_uuid`, `invited_at`, `order_uuid`, `history JSON`; index `(company_uuid, plan_uuid)` |
| Locations | `sites` (`users.site_uuid`) | **+ columns** `is_active TINYINT DEFAULT 1`, `admin_user_uuid`. `region` ↔ `sites.state` |
| Groups | tenant `ring_groups` via `AdminScopeService.groups` (tenant-api) | none (read only). `Group.locationId` is `""` — ring groups have no site |
| Add-ons held | `company_addons` | none. Licensing writes `ACTIVE` rows (`unit_price` = monthly price at purchase) and sets `ENDED` |
| Wallet balance | `companies.amount` (DECIMAL 15,3 dollars; what `add_fund` tops up and usage billing draws) | none. Moved only by atomic `UPDATE … amount = amount ± x` (debit guarded by `amount >= x`, checked by affected rows) with the `wallet_entries` row in the same transaction. `wallet_entries` logs licensing moves only: `balance_after_cents` does not chain, because usage moves the balance too. Balance is always read from `companies.amount`. **`companies.credits` (plan credits) is in use - SMS and fax spend it before the wallet; licensing never touches it.** |
| Plan columns of the company | `companies.plan_expiration_date, plan_status, plan_uuid, plan_duration, licenses, is_trial` | written back on every change, §3.3 |
| Activity log | `company_audit_logs` | none. `entity_type = 'licensing'`, `action = 'licensing.<Action>'`, `entity_uuid` = location |
| Cards | `cards` (`payment_method_id`, `last4`, `is_primary`) | none (read only). **Only the primary card is charged** (no fallback, as today's renewal). Rows without `payment_method_id` are ignored (`card_id` is encrypted, not a payment method). `last4` is SMALLINT and is zero-padded on read |
| Roles / owner | `users.role` (free text), `role_uuid` → `roles`, `custom_role_uuid` → `custom_roles.role_uuid` | read only. Resolved like `RoleResolverService`: custom role's parent, then `role_uuid`, then the text **only** when no custom role is set and it already is a key. Owner = earliest person whose resolved role is ADMIN. `setPersonRole` writes `role`, the predefined `role_uuid` (`roles.company_uuid = 'PREDEFINED'`) and clears `custom_role_uuid` |
| Billing history | `billings` | none. One **mirror** row per paid licensing payment (`charge_token` = payment uuid, type `License Purchase`/`Plan Payment`/`Plan Renew`/`Add-on Purchase`/`Account Refill`, mode `Wallet`/`Credit Card`) so existing screens and the back office see it |

### 3.1b Billing history from `billings` (30 Oct 2026)

The 73 backfilled companies have no `licensing_orders/_invoices/_payments` rows, so Billing & Orders showed
empty Orders and Billing history although `billings` holds their real history. The snapshot now reads it:
`store.listBillingRows(orgId)` (newest 500, **read only**, `LEFT JOIN licensing_payments … WHERE lp.uuid IS
NULL` so the rows `mirrorBilling` wrote for licensing payments are left out) → `lib/billingHistory.js`
`mapBillings` (pure) → `mergeHistory` with the licensing rows (newest first, no duplicate ids). Per row:

| `billings.type` | Snapshot records | `Order.kind` / `typeLabel` |
|---|---|---|
| Plan Renew | Order + Invoice + Payment | `renewal` / Plan renewal |
| Plan Payment, Trial Plan | Order + Invoice + Payment | `subscription` / Plan purchase, Trial plan |
| License Purchase | Order + Invoice + Payment | `seats` / Licences |
| Add-on Purchase, Storage Payment | Order + Invoice + Payment | `addon` / Add-on, Storage |
| DID Purchase / Renew / Charges / Monthly Charges | Order + Invoice + Payment | `addon` / Phone number… |
| Account Refill, TOPUP | Payment only | - (wallet top-up) |
| Refund | Payment, status `refunded` | - |
| Balance Deduct, Monthly Charge, Credit Expire, Free Credit, Referral Amount | not shown (wallet usage, not bills) | - |

Status: Completed → order `completed` / invoice `paid` / payment `paid`; Pending, Processing → `requested` / `due`
/ `pending`; Failed → `cancelled` / `failed` / `failed`; Cancel → `cancelled` / `void` / `failed`; Refunded (or
`refund_amount` ≥ total) → `cancelled` / `void` / `refunded`. Money: `total_amount` (else `amount`) in cents,
`tax_amount` as tax. Ids `ORD-/INV-/PAY-<bill_no>`, linked by `orderId`/`invoiceId`; `at` = `created_at` (ISO),
`paidAt` = `paid_date` when Completed, `period` = `start_date to renewal_date` when both are set. Every such record
has `source: 'billings'`, `billNo`; licensing ones `source: 'licensing'`. Non-owners: as §2.4 (Location Admin sees
the orders without amounts; nobody else sees any). The client normalises the lists again (`scope.normaliseRecords`).

**Why `billings` is not the ledger of record:** one dollar amount per row, a fixed `type`/`mode` ENUM,
no line items, no credits/card split, no unique idempotency key, and it is written by the Stripe webhook
with its own semantics. Changing it would be destructive; the mirror keeps it complete without that.
**Why not `plan_requests` for Talk to sales:** it is the public pricing contact form (website, name, contact)
with no company, plan or status.

### 3.2 New tables

| Table | Purpose | Key constraints |
|---|---|---|
| `licensing_subscriptions` | one per org: `cycle`, **`renewal_date`** (the one renewal day), `state` (`active/trial/hold/suspended`), `main_plan_uuid`, `trial_start/end`, `cancel_at_renewal`, `pending_cycle`, `renewal_attempts`, `last_renewed_on` | PK `company_uuid`; index `(renewal_date, state)` |
| `licensing_settings` | `upgrade_charge`, `pay_renewal/seat/plan_change/addon`, `trial_days`, `tax_rate`, `auto_topup_on/below_cents/add_cents`, `topup_steps` — **defaults = owner decisions** | PK `company_uuid` |
| `license_plan_changes` | scheduled changes: seat, from, to, `effective_date`, `status` (`scheduled/applied/cancelled/replaced`), `kind` (`person/own`), who/when | generated `active_license` UNIQUE → **one live change per seat** |
| `wallet_entries` | credits ledger: kind, signed `amount_cents`, `balance_after_cents`, note | UNIQUE `(company_uuid, idempotency_key)` |
| `licensing_orders` | what was bought (`subscription/seats/plan_change/addon/renewal`), amount, status (`completed/scheduled/requested`) | UNIQUE `(company_uuid, idempotency_key)` |
| `licensing_payments` | money taken: method `card/credits/credits_and_card`, `credits_cents`, `card_cents`, status, gateway ref | UNIQUE `(company_uuid, idempotency_key)` |
| `licensing_invoices` | number, period, `lines JSON`, subtotal/tax/total, status `paid/due/failed/void` | UNIQUE `number` |
| `licensing_sales_requests` | Talk to sales | — |
| `licensing_addon_assignments` | which person holds which add-on | PK `(company_uuid, addon_key, user_uuid)` |

Rollback: `migrations/001_licensing.down.sql` drops only the nine new tables (after a dump); the added
columns stay (nullable/defaulted, unread by existing code).

---

### 3.3 `companies` kept in step (CRITICAL)

Live code still reads the company row: `CronController.checkPlanExpiry` (every 2 min) sets `EXPIRED`
when `plan_status='ACTIVE' AND plan_expiration_date < today`; `AuthMiddleware` signs everyone out when
`plan_status <> 'ACTIVE'`; `planInactive` deactivates users 7 days later; `releaseInactiveDID` releases
numbers after 30; the dialplan caps concurrent calls at `companies.licenses`. So after **every successful
licensing write and every renewal**, inside the same org-lock transaction, `syncCompany` writes:

| Lifecycle state (§5b) | plan_status | plan_expiration_date | is_trial |
|---|---|---|---|
| active | ACTIVE | renewal day (co-termed) | N |
| trial | ACTIVE | trial end (= first bill) | Y |
| trial_ended | ACTIVE (sign in to buy a plan) | trial end + trial_data_day | Y |
| hold (past due) / restricted | ACTIVE (everyone keeps signing in) | renewal + suspend_day - 1 (+ extension) | N |
| suspended / closed / released / cancelled | EXPIRED (AuthMiddleware signs users out; an admin gets the plan-renewal session, which may now open Licensing and pay) | renewal | N |

The live expiry cron therefore expires a past-due company on the same day the lifecycle suspends it.

Backfill: one subscription per company from its expiry; seats = max(`companies.licenses`, licence rows) -
missing paid seats are added as free seats of the company plan - and `licenses` set to that count.

### 3.4 The old billing routes (guards)

`patch_dist.py` puts `billingGuard.refuseIfLicensing` right after `AuthMiddleware` on
`POST /api/payment/plan-renew`, `/api/payment/charge` (plan change), `/api/payment/upgrade-trial-plan`,
`/api/user/buy-license`, `/api/user/revoke-license`, **`/api/user/add-member`** (it charges for seats
beyond `companies.licenses`; a licensing company adds people through Licensing › Invite),
`/api/company-addon/buy`, `/api/company-addon/cancel`.
A company with a `licensing_subscriptions` row gets `409 { success:false, code:'BILLED_IN_LICENSING',
message:'Billing for this company is managed in Licensing.' }`; every other company is untouched. Before
the migration (no table) every request passes; any other DB error answers 503 (no money taken).
The old `renewPlanCron` (off) skips licensing companies.

### 3.5 Atomic wallet writers (`patch_wallet_atomic.py`, `--apply --also-wallet-atomic`)

Approved for the production window (28 Oct 2026): `apply-licensing.sh --apply --also-wallet-atomic`
installs it with licensing in one window, one stamp, one set of `.bak-licensing-<STAMP>` backups, one
`rollback.sh <STAMP>`. The dry run prints each change as a diff. Proven on a patched scratch copy against
MySQL: after a kit debit, the live Add Fund / auto-recharge code erases it, the patched code keeps it. Add Fund webhook set an
absolute balance computed at intent time (erasing anything spent since) → `company.increment(top-up)`
(the webhook already drops repeated Stripe event ids); auto-recharge webhook and three Didww paths did
read-then-write → `increment`. Until it is installed, a top-up in flight can overwrite a licensing debit.
Also: `users.auto_recharge_setting` (existing threshold recharge, cron every 2 min) and the licensing
auto top-up are separate - only one should be switched on per company.

### 3.6 Add-on prices

`addon_catalogue.price` is monthly; 0 = no price (Contact Sales), never free. An `ADD_ON` override with
`override_price` 0 or NULL falls back to the catalogue price; **free only through state `INCLUDED`**
(`rules.addonAvailability` in both rules.js and rules.ts).

### 3.7 New lifecycle tables and settings

`licensing_lifecycle` (per company: `exempt` invoice-billed, `grace_extension_days`), `licensing_lifecycle_moves`
(every move: from, to, reason, actor, `undone_at`), `licensing_lifecycle_touches` (every user / number / mark a
lifecycle job touched, with `prev_value`, reason, stamp, `restorable`, `restored_at`), `licensing_notices`
(kind, for_date; unique per day). New `licensing_settings` columns: `suspend_day` 30, `close_day` 60,
`release_day` 90, `final_notice_days` 7, `trial_numbers_day` 14, `trial_data_day` 30, `notice_days` JSON
(default [7,3,1]), `past_due_notice_days` JSON (default [0,3,7]); **`hold_grace_days` is the past-due grace =
the day a company is restricted, default now 7**.

## 4. Store interface (the DB layer)

`lib/store.memory.js` (tests) and `lib/store.sequelize.js` (MySQL) implement the same methods; a test checks
they match. See the header of `store.memory.js` for the list. All methods are async and take the org id first.
`listBillingRows(orgId)` (30 Oct 2026) returns the company's existing `billings` rows minus the licensing
mirrors; it is optional for the service (a store without it gives an empty history).

## 5. Renewal (lib/renewalJob.js → service.runRenewals)

For every org whose `renewal_date` (= trial end during a trial) is today or earlier, under the org lock:

1. `cancel_at_renewal` → state `suspended`, nothing billed.
2. **Due scheduled changes are applied first** (seat plan changed, add-ons the new plan does not offer
   are taken off the person, owner's seat updates `main_plan_uuid`).
3. A pending cycle switch is applied.
4. Held add-ons no longer offered on the main plan are ended; included ones are not billed.
5. Bill built at the prices **now** in `plans` / `addon_catalogue`, invoice written, paid by
   `pay_renewal` with key `renewal:<org>:<date>:<attempt>`.
6. Paid → `renewal_date` + one cycle, state `active`, trial cleared.
   **Not paid → invoice `failed`, state `hold`**, `renewal_attempts + 1`; the next run retries with a new
   attempt key (the old one is never charged again). While on hold: invite-with-purchase, buy seats,
   change plans, buy add-ons and sign-up are refused; top-up, settings and Renew now work. A trial that is not
   paid becomes `trial_ended`. Automatic retries happen only while past due (`hold`); from `restricted` on
   only the owner's Renew now pays; from `closed` it is refused. Then the lifecycle (§5b) takes over.

Running it twice on one day bills once (the date has moved). **Not scheduled by default**: automatic
renewal was switched off on the owner's instruction on 6 Oct 2026, so `app.js` registers it (00:15 UTC)
only when `LICENSING_RENEWAL_CRON=on`. The old `renewPlanCron` (also off) is patched to skip every
company with a licensing subscription, so the two can never both bill one company.

## 5b. Plan-expiry lifecycle (owner decision 28 Oct 2026)

Source: `/home/695-web/plan-expiry-recommendation-1016.md`. Code: `lib/lifecycle.js` (pure) and
`licensingService.runLifecycle` (job, `renewalJob.js --lifecycle`). Day N = days after the unpaid renewal (or
trial end), minus the super-admin grace extension. All days are per-company settings (§3.7).

| Day | State (snapshot `org.state`) | Customer | What the job does |
|---|---|---|---|
| −7, −3, −1 | active | notice "renewal due" | records/sends notice |
| 0 | `hold` (hold) - PAST DUE | everything keeps working; banner; Renew now | renewal retried on every renewal run; notices days 0, 3 |
| 7 (`hold_grace_days`) | `restricted` (restricted) | incoming + voicemail work; admins sign in to pay; Licensing blocks new users, purchases, plan changes | no automatic charge any more; daily notice |
| 30 | `suspended` (suspended) | users signed out (companies EXPIRED); admins sign in only to pay | **no user switched off individually; numbers stay** |
| 60 | `closed` (closed) | export offered; Renew now refused (support) | numbers **quarantined**: a touch row each, still owned |
| 90 | `released` (closed) | - | numbers released (`releaseDidForwarding`, never resold) **only** with `LICENSING_RELEASE_NUMBERS=on`, after a final notice ≥ 1 day old (sent from day 83), never with a pending payment, a port-out or exempt; otherwise stays closed with the blockers listed |
| trial 0 | `trial_ended` (restricted) | calling stops, "buy a plan" (Renew now) | - |
| trial 14 / 30 | trial_ended | - | `trial_numbers_pool` / `trial_data_marked` touch rows: **marked and reported only** |

Rules: the job moves only forward; **before each move it reads the payment record** (`licensing_payments`, a
paid payment under that renewal's own key) and a paid company is restored, not moved; every move is a
`licensing_lifecycle_moves` row; **paying before day 60 restores everything in one step** - state, companies
columns, and every open restorable touch (users a job deactivated go back to their recorded status, quarantined
numbers out of quarantine); only what a job touched is touched. Exempt companies are never moved or charged by
the jobs. Super admin: `POST /api/admin/licensing/organizations/:orgId/lifecycle {extendGraceDays 0-365, exempt,
undo}` (undo = last move back, its touches restored). Snapshot: `lifecycle {state, dueDate, day, next {state,
on}, exempt, graceExtensionDays, exportOffered, settings}` (non-owners: state only).

Switches (all in default-api `.env`): `LICENSING_LIFECYCLE_CRON=on` schedules the job at 00:20 UTC (off by
default; it can be run by hand); `LICENSING_RELEASE_NUMBERS=on` allows the day-90 release (off).

### Notices by e-mail (`LICENSING_NOTICES_EMAIL`, default OFF)

`lib/notices.js`. The lifecycle job records each notice once (`licensing_notices`, unique company + kind +
day); after the moves are saved it e-mails the unsent ones through the platform's existing mail call
(`SmsController.sendNotification({email_notification:{subject, body, template:false}}, email, null, null,
company_uuid)` - the company's own organisation sender and branding). Recipients: the Account Owner and the
Location Admins (resolved ADMIN / MANAGER, ACTIVE, with an e-mail). Kinds: renewal due (−7/−3/−1), past due
(days 0/3), restricted (daily), suspended, closed + export offered, final notice before release, trial
ended. `sent_at` is set when every recipient was accepted; otherwise `attempts + 1` and it is retried next run
(up to 10). A mail failure never blocks or undoes a move. Nothing about recipients or bodies is logged.

### Schedules and switch-on scripts

| Script | What it does |
|---|---|
| `scripts/go-schedules.sh [--go] [--with-renewals]` | prints the read-only expiry report; with `--go`: gate (live calls 0 twice), `LICENSING_LIFECYCLE_CRON=on` + `LICENSING_NOTICES_EMAIL=on` (leading newline), plain restart, smoke. `LICENSING_RENEWAL_CRON=on` only with `--with-renewals` (it charges; card payers need `LICENSING_GATEWAY=stripe`). Refuses when `LICENSING_SAFE_EXPIRY=off`. |
| `scripts/go-stripe-test.sh [--go]` | reports the Stripe mode of every licensing company (`stripeModeReport.js` → `stripeModeStore.paymentFor`, modes only); refuses unless all are TEST; then `LICENSING_GATEWAY=stripe`, plain restart, smoke. |

### What a lifecycle state means for CALLS (not enforced in default-api)

The dialplan is served by fs-xml-api (`/opt/fs-xml-api-1.2.5/dialplan_service.py`), so call restrictions are
NOT implemented in this kit. Today the only effect on calls is indirect: suspended/closed set
`companies.plan_status = EXPIRED`, which signs users out of the portal and apps. A later fs-xml-api patch should
read, per call, `licensing_subscriptions.state` for the caller's/callee's company (`company_uuid` via the
domain → `companies.db_name`), cache it ~60 s, and apply:

| `licensing_subscriptions.state` | Outbound (user → PSTN / external) | Inbound to a company number | Internal ext → ext | Voicemail | Campaign / dialer legs |
|---|---|---|---|---|---|
| active, trial, hold (past due) | allowed | ring as configured | allowed | yes | allowed |
| restricted, trial_ended | **refused** (play "outgoing calls are paused; contact your administrator"); emergency numbers always allowed | ring as configured | allowed | yes | **refused** |
| suspended | refused (emergency allowed) | answer, play "this service is suspended, please contact the account owner", hang up | refused | no new messages | refused |
| closed / released | refused (emergency allowed) | numbers quarantined: same announcement, no routing | refused | no | refused |
| no row (not on licensing) | unchanged (today's `companies.plan_status` rules) | unchanged | unchanged | unchanged | unchanged |

The check must fail OPEN for inbound and emergency calls if the database cannot be read, and must never
consult the old `companies.plan_status` for a company that has a licensing row.

### SAFE_EXPIRY (all companies)

`patch_dist.py` patches `CronController.planInactive` and `releaseInactiveDID` (hourly). With
`LICENSING_SAFE_EXPIRY` unset or `on` (the default) they switch **nobody** off and release **nothing**, for
every company, and log `SAFE_EXPIRY would deactivate N users in C companies` / `would release M numbers`.
`checkPlanExpiry` is untouched (still marks EXPIRED and notifies). `=off` restores the old behaviour exactly
(test: same calls, same order, same logs as the live code) for non-licensing companies; a licensing company is
never touched by the old jobs. The plan-renewal session allow-list (`AuthMiddleware`) gains
`GET /api/licensing/snapshot`, `POST /api/licensing/renewal/simulate`, `POST /api/licensing/wallet/top-up`.

### Expiry report (read only)

`node dist/helpers/licensing/expiryReport.js [--date D]`; `scripts/expiry-report-cron.sh` writes
`/root/backups/expiry-report-<date>.txt` (no cron installed). Per company, counts only: plan status, expiry,
last payment date, lifecycle move due today (licensing), what the OLD jobs would do (users / numbers) and
whether SAFE_EXPIRY stops them, INACTIVE users in expired companies ("possibly the old job").

## 6. Tax

* **Simulated gateway:** `licensing_settings.tax_rate` (default 0), applied by the rules.
* **Real gateway:** `lib/tax.stripe.js` - the same Stripe Tax calculation today's add-on renewal uses
  (`helpers/AddonRenewal.js` `taxFor`: the company's Stripe key via `CommonHelper.getStripeDetails`, the
  company address). `tax_rate` is ignored. If tax cannot be calculated the charge is refused
  (`code: 'error'`), never taxed at 0. Quotes use the same path.

## 6b. Card gateway (fails closed, 28 Oct 2026)

`lib/gateway.js` picks the driver from `LICENSING_GATEWAY` in default-api's `.env`:

| Value | Card payments |
|---|---|
| unset, `disabled`, `off`, or any unknown name | **OFF.** Every step that needs the card (top-up, card-paid or credits-then-card charge, auto top-up, card renewal) is refused with `{ok:false, code:'blocked', message:'Card payments are not switched on yet. Add funds under Billing > Credit & payment, then pay from credits.'}` before anything moves: no payment row, no wallet entry, no balance change. Credit-paid actions (guarded debit of `companies.amount`) work. A card renewal that cannot be taken is not a decline: no invoice, no state change. |
| `simulated` | the fake gateway - **takes no money**; dev and tests only. The smoke check fails if a server has it. |
| `stripe` | `gateway.stripe.js` (installed by patch_dist, never selected by default) |

Before 28 Oct 2026 an unset value meant `simulated`, so a card top-up credited the real wallet without taking
money. Installed code before this change: `LICENSING_GATEWAY=disabled` (already in the live `.env`) makes that
old gateway.js throw, so every `/api/licensing` call answers 500 and nothing moves - safe, but Licensing does
not work until the new gateway.js is installed.

**The Stripe driver** reuses `dist/helpers/stripeHelper.createPaymentIntent` (the same `getStripeClient` →
`CommonHelper.getStripeDetails` → `stripeModeStore` live/test keys per company), the off-session auto-debit
payload today's plan renewal uses, the customer `companies.stripe_token` and the PRIMARY card's
`cards.payment_method_id`. The licensing idempotency key is the Stripe Idempotency-Key; a failure is asked once
more with the same key (finds a charge hidden behind a network error, never makes a second one). Declines →
`{ok:false, status:'declined'}`; 3-D Secure needed → intent cancelled, declined. Metadata `purpose:'licensing'`:
the payment webhook ignores it (Licensing records it). No key is read or logged by the driver. Tax on a real or
disabled gateway comes from Stripe Tax (§6).

**Switch-on checklist (test mode first):**
1. Pick one company; in Super Admin › Stripe modes put it in **test** mode (test keys present).
2. Its owner has a primary card saved through the normal Billing screen in test mode (`cards.payment_method_id`,
   `companies.stripe_token` set).
3. Set `LICENSING_GATEWAY=stripe` (append to `.env` with a leading newline), plain `pm2 restart default-api`.
4. As that owner: top up $5 (expect a `pi_` in licensing_payments.gateway_ref, one Account Refill billings row,
   wallet +$5); repeat the same request (same key) - no second charge; a test decline card (4000 0000 0000 0002)
   → 402 declined, nothing moved; a 3-DS card (4000 0027 6000 3184) → declined, intent cancelled.
5. Check the Stripe test dashboard matches licensing_payments one for one; tax lines present.
6. Only then switch that company to live mode; keep `stripe` on. To stop card payments at any time:
   `LICENSING_GATEWAY=disabled` + plain restart.

## 7. Install

Owner seats (after the backfill): `node dist/helpers/licensing/backfillOwnerSeats.js` (report only), then
`--apply`. Gives the owner (resolved ADMIN) an existing FREE seat on the main plan; free seats only on another
plan, or none, are reported; nothing is bought or added; one transaction per company; idempotent.

Seat features in report mode: `scripts/go-seat-features.sh` (dry run) / `--go` (gate, apply-seat-features.sh
--apply, `LICENSING_SEAT_FEATURES=report` with a leading newline, plain restart, smoke).

```
bash server/services-104/licensing/apply-licensing.sh            # dry run: patch a copy, run all tests on it
bash server/services-104/licensing/apply-licensing.sh --apply --also-wallet-atomic   # dump → migrate → patch dist (+ wallet) → pm2 restart → smoke
bash server/services-104/licensing/apply-licensing.sh --smoke    # any time after: read-only 401 probes, pm2 status, error-log grep, roll-back triggers
cd /var/www/prod/default-api && node dist/helpers/licensing/backfill.js           # report only
cd /var/www/prod/default-api && node dist/helpers/licensing/backfill.js --apply
bash server/services-104/licensing/rollback.sh <STAMP> [--apply] [--drop-tables]
```

Backfill: every `company_licenses` row without a plan gets `companies.plan_uuid`; one subscription per
company with `renewal_date = companies.plan_expiration_date`, cycle from `plan_duration` (1 → MONTHLY,
12 → YEARLY; 3/6 reported, not written), state from `is_trial`/`plan_status`. Mismatches between
`companies.licenses` and licence rows, and owners without a licence row, are reported, not fixed.

## 7b. Changes of 30 Oct 2026 (owner's real-site findings)

* **Billing history (§3.1b)**: orders, invoices and payments now include the company's `billings` rows.
* **Change plan from a plan with no usable price**: the live Ultimate record (a $1 year against a $2 month)
  and any seat whose plan is no longer listed made every move refused (`"<new plan> has no price"`), and the
  dialog's button stayed off without a word. `rules.classifyChange` now answers **`from_unpriced`** when only the
  CURRENT plan is unpriced: the move is **scheduled for the next billing, nothing charged** (up or down cannot
  be told, so it is treated like a downgrade). `unpriced` now means the NEW plan has no price (refused with
  that reason). Same in rules.ts and rules.js (parity tested). A seat on an unlisted plan moves the same way.
* **Short wallet**: `short_credits` says "Add credits under Billing › Credit & payment, then try again."; the
  dialogs show an **Add credits** button to `/admin-settings/billing/purchase` (never a card top-up), and every
  reason the confirm button is off is written in the dialog (`view.planChangeState`).
* **What's included per role**: `listPlans` selects the capability columns (`pricing_bullets`, allowances,
  countries, number types) and parses the JSON ones; the non-owner scope keeps them, removes `cost`, `credits`
  and the rate columns, and adds `price_free`. An agent also gets the main plan. `view.featuresOf` builds the
  same lines for every role (price reduced to free/not free, the "$X calling credit" money line left out) and
  `view.myPlanOf` picks the plan: Group Admin / Agent their own seat's plan (else the main plan), owner and
  Location Admin the main plan.
* Install: kit files changed → `bash server/services-104/licensing/apply-licensing.sh --apply --also-wallet-atomic`.

## 8. Not done by this kit (open)

* **Entitlements** still follow `companies.plan_uuid` / `plan_features` (company-wide). A seat's plan
  changes its price here, not yet the features that person gets. Needs an owner decision and a separate change.
* **Invitation e-mail**: `invite` reserves the seat; the e-mail and the `users` row are still the People
  module's (`/api/invite`, add member). `acceptInvite` links the seat to the user with that e-mail.
* **Telephony enforcement of the lifecycle**: `restricted` (outgoing calls, campaigns, buying numbers blocked)
  and `suspended` ("service suspended" on the lines) are NOT enforced in the dialplan / socket-api / numbers
  and campaign routes - those live outside default-api. Today: Licensing blocks its own actions; suspended
  signs users out through `companies.plan_status`.
* **Notice delivery**: notices are recorded (`licensing_notices`) and passed to `notifier.lifecycleNotice`;
  no e-mail sender is wired in default-api yet (the in-app banner reads the snapshot).
* **Port-out**: 695 keeps no port-out record, so `portOutInProgress` is always false; the release stays
  behind `LICENSING_RELEASE_NUMBERS` (off).
* **Users switched off by the old planInactive before SAFE_EXPIRY**: not recorded as touches, so not
  restored automatically; the expiry report counts them for a decision.
* **Trial number return / trial data deletion**: marked only.
* **Plan allowances at renewal - NOT included (owner decision 28 Oct 2026, keep today's behaviour):** the
  licensing renewal does not refill `companies.credits`, `call_duration`, free SMS/MMS or AI free minutes.
* **Suspended seat access**: `seat_status = 'suspended'` is recorded; sign-in/call access is not yet
  enforced from it (the People module's `users.status SUSPENDED` is separate and untouched).
* **Real Stripe driver**, **promo codes**, quarterly / half-yearly cycles.
