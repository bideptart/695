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
| 14-day trial (`licensing_settings.trial_days`) only on plans with `plans.is_trial = 1`; first bill on the trial end | `rules.startTrial`, `signUp` |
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
| `createLocation(i)` | `POST /api/licensing/locations` | `LocationInput`; `newAdmin` is invited as location admin on the main plan (key `location-admin:<siteId>`) | O | may buy a seat |
| `updateLocation(id, i)` | `PATCH /api/licensing/locations/:id` | `Partial<LocationInput>` | O | — |
| `setLocationActive(id, active)` | `POST /api/licensing/locations/:id/active` | `{ active }` (refused while people are there) | O | — |
| `simulateRenewal()` | `POST /api/licensing/renewal/simulate` | — | O, **only on the simulated gateway** | runs §5 now |
| `cancelSubscription(cancel)` | `POST /api/licensing/subscription/cancel` | `{ cancel }` | O | — |
| `signUp(i)` | `POST /api/licensing/sign-up` | `SignUpInput` | O of an org with no subscription | first full period ×seats, kind `renewal`; trial: 0 |
| (quotes for dialogs) | `POST /api/licensing/quote` | `{ kind: 'seats', planUuid, qty }` \| `{ kind: 'plan_change', seatId, toPlanUuid, when }` \| `{ kind: 'bill' }` | O | read only |
| `SuperAdminApi.organizations()` | `GET /api/admin/licensing/organizations?offset=&limit=` | — | super admin | read only → `{ ok, total, offset, limit, organizations: LicensingSnapshot[] }` |
| (one org) | `GET /api/admin/licensing/organizations/:orgId` | — | super admin | read only |

`signUp` note: the account itself (user, company, tenant DB, e-mail verification) is still created by the
existing sign-up flow (`/api/signup…`). `/api/licensing/sign-up` is called **with the new owner's session**
and starts the licensing subscription: plan, cycle, seats, trial. `name/email/company/country/size` are
accepted and ignored. `promoCode` is recorded on the order, **not applied** (no promo rule exists yet).

Every write (including setSeatStatus and setPersonRole) honours the account-state blocks
(suspended: only top-up/settings/cancel; hold: no purchases or plan changes) and writes the activity log.

During a trial every purchase is recorded at $0 (nothing is charged before the first bill).

### 2.4 What each role's snapshot contains

| Field | Owner / Super Admin | Location Admin | Group Admin | Agent |
|---|---|---|---|---|
| `showPrices` | true | **false** | **false** | **false** |
| `plans[].cost` | rows | `[]` | `[]` | `[]`, own plan(s) only |
| `addonCatalogue[].priceCents / setupFeeCents / overrides[].overridePriceCents` | values | null / 0 / null | null / 0 / null | own add-ons only, nulled |
| `wallet` | balance, auto top-up, steps | zeros | zeros | zeros |
| `cards, payments, invoices, walletEntries` | all | `[]` | `[]` | `[]` |
| `orders` | all | all, `amountCents: null` | `[]` | `[]` |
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
| Wallet balance | `companies.amount` (DECIMAL 15,3 dollars; what `add_fund` tops up and usage billing draws) | none. Moved only by atomic `UPDATE … amount = amount ± x` (debit guarded by `amount >= x`) |
| Activity log | `company_audit_logs` | none. `entity_type = 'licensing'`, `action = 'licensing.<Action>'`, `entity_uuid` = location |
| Cards | `cards` (`payment_method_id`, `last4`, `is_primary`) | none (read only) |
| Billing history | `billings` | none. One **mirror** row per paid licensing payment (`charge_token` = payment uuid, type `License Purchase`/`Plan Payment`/`Plan Renew`/`Add-on Purchase`/`Account Refill`, mode `Wallet`/`Credit Card`) so existing screens and the back office see it |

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

## 4. Store interface (the DB layer)

`lib/store.memory.js` (tests) and `lib/store.sequelize.js` (MySQL) implement the same methods; a test checks
they match. See the header of `store.memory.js` for the list. All methods are async and take the org id first.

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
   change plans, buy add-ons and sign-up are refused; top-up, settings and Simulate renewal (retry) work.

Running it twice on one day bills once (the date has moved). **Not scheduled by default**: automatic
renewal was switched off on the owner's instruction on 6 Oct 2026, so `app.js` registers it (00:15 UTC)
only when `LICENSING_RENEWAL_CRON=on`. The old `renewPlanCron` (also off) is patched to skip every
company with a licensing subscription, so the two can never both bill one company.

## 6. Card gateway

`lib/gateway.simulated.js` documents the interface (`charge`, `refund`, required idempotency key, `simulated`
flag). `LICENSING_GATEWAY` picks the driver (default `simulated`; unknown name → no charge). A real Stripe
driver is a drop-in `gateway.stripe.js` (Idempotency-Key header, customer/payment method from `cards`,
org live/test mode from `stripeModeStore`). Simulate renewal is refused on a non-simulated gateway.

## 7. Install

```
bash server/services-104/licensing/apply-licensing.sh            # dry run: patch a copy, run all tests on it
bash server/services-104/licensing/apply-licensing.sh --apply    # dump → migrate → patch dist → pm2 restart → probe
cd /var/www/prod/default-api && node dist/helpers/licensing/backfill.js           # report only
cd /var/www/prod/default-api && node dist/helpers/licensing/backfill.js --apply
bash server/services-104/licensing/rollback.sh <STAMP> [--apply] [--drop-tables]
```

Backfill: every `company_licenses` row without a plan gets `companies.plan_uuid`; one subscription per
company with `renewal_date = companies.plan_expiration_date`, cycle from `plan_duration` (1 → MONTHLY,
12 → YEARLY; 3/6 reported, not written), state from `is_trial`/`plan_status`. Mismatches between
`companies.licenses` and licence rows, and owners without a licence row, are reported, not fixed.

## 8. Not done by this kit (open)

* **Entitlements** still follow `companies.plan_uuid` / `plan_features` (company-wide). A seat's plan
  changes its price here, not yet the features that person gets. Needs an owner decision and a separate change.
* **Invitation e-mail**: `invite` reserves the seat; the e-mail and the `users` row are still the People
  module's (`/api/invite`, add member). `acceptInvite` links the seat to the user with that e-mail.
* **Tax**: `licensing_settings.tax_rate` (default 0); not wired to the Stripe tax calculation the old flow uses.
* **Suspended seat access**: `seat_status = 'suspended'` is recorded; sign-in/call access is not yet
  enforced from it (the People module's `users.status SUSPENDED` is separate and untouched).
* **Real Stripe driver**, **promo codes**, quarterly / half-yearly cycles.
