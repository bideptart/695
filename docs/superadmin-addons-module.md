# The super-admin Add-ons module — design to production standard

Written 19 September 2026. **Status: OPEN.** A proposal. Nothing here has been
built, merged or deployed. Per `docs/WORKING-AGREEMENT.md` §3 the author does not
mark their own work CONFIRMED; this document has had no independent review.

**Companion, not replacement.** `docs/plans-and-addons-structure.md` (19 Sep,
also OPEN) already settles the four-state entitlement vocabulary, the storage
sketch, the resolver precedence and a seven-phase entitlement migration. This
document does not restate it. It does four things that document explicitly
leaves open or does not cover:

| | This document adds |
|---|---|
| §2–§6 | The **add-on object model, lifecycle, authoring screens, validation, audit trail** and the list of things a super-admin must not be able to do — the last of which that document names as "not decided" |
| §7 | The **entitlement state machine** restated as a machine (transitions, not just states), with the storage and resolver it implies, and the one place I disagree with the companion document |
| §8 | **Rate limiting and abuse** — absent there entirely |
| §9 | **Responsiveness**, including a numbers-based answer to the `@config` question |
| §10 | A **migration** ordered around the `CATALOGUE_ADD_ONS` divergence, which is the ordering constraint that document does not have |

It also **disagrees with the companion document in one place** — §7.7 argues
LOCKED should be a stored *authoring* state but a *derived* consumption state,
because no billing vendor stores it and the staleness failure modes are bad.

### Change Card (`docs/WORKING-AGREEMENT.md` §4)

> **What:** a written design for the super-admin add-ons module. No code.
> **Why:** the module makes a promise (per-plan availability) that the purchase
> path does not keep, and four further defects were found while measuring it.
> **Where:** branch `docs/superadmin-addons-module` on `origin`
> (`github.com/bideptart/Unified`). One new file, `docs/` only.
> **Customer effect:** none. Nothing was changed, built or deployed.
> **Risk:** low — a document.
> **Testing:** n/a. Every claim about our own code carries a file and line;
> §11 lists what could not be verified.
> **Saving:** pushed to GitHub as a backup, per §2. Not merged.
> **Release:** saved only.

---

## In plain English, before the detail

A super-admin today has a screen for add-ons. It lets them set a price, say
which plans get the add-on free, and say which plans cannot have it at all.

**The last of those three does nothing.** The screen saves the setting. The code
that actually sells the add-on never looks at it. So a super-admin can mark an
add-on "not available on the Starter plan", see it saved, and a Starter customer
can still buy it five minutes later at the full price.

That is the headline, and it is not the only one. Measuring the code turned up
four more things nobody has written down:

1. **Nobody can see who changed a price.** The save writes over the old value.
   There is no history, anywhere, of any kind.
2. **The price a customer is charged and the price we record can differ.** We
   charge what the quote said; we record what the catalogue says at the moment
   the card clears. If a price changes in between, the customer is charged one
   number and billed that other number every month afterwards.
3. **Saving an add-on can silently delete every per-plan setting on it**, if the
   thing doing the saving leaves that part out.
4. **There is no such thing as a "super"-admin.** Any row in the admin table with
   a valid login can create, re-price or retire any add-on. There is no role
   check on these routes at all.

This document says what the module should be instead, and in what order to get
there without breaking anyone who is currently paying us.

---

## 1. What is actually there, measured

Read 19 September 2026. Admin portal: `/root/UCAAS/mcm-repos/admin-portal`
(Bitbucket remote we do not own; read-only for this work). API source:
`/root/UCAAS/mcm-repos/default-api`.

### 1.1 The screens

| File | Size | What it is |
|---|---|---|
| `src/components/AddOns/index.tsx` | 7.2 KB | The list. 8 columns, search, row actions, delete confirmation |
| `src/components/AddOns/UpsertAddOn.tsx` | 13.7 KB | The drawer. 4 sections: Basics, Availability, "Included on these plans", Advanced |
| `src/components/AddOns/schema.ts` | 2.0 KB | yup, mirroring the server validator |
| `src/components/AddOns/{route,action,constant}.ts` | 2.4 KB | 4 endpoints, 4 action fns, option lists |
| `src/components/Plans/AddPlanDrawer.tsx` | **70.0 KB** | For contrast. The plan drawer, 1,241 lines, 9 sections |

`AddOns/` is a sibling module to `Plans/`, not a tab inside it. That is the right
shape and §4 argues for keeping it.

### 1.2 The API

`src/routers/Admin/addonRoute.ts` is 15 lines:

```
POST   admin/addon/list                          validate(addonListValidation)
POST   admin/addon/upsert                        validate(addonUpsertValidation)
PUT    admin/addon/change-status/:uuid/:status    no validator
DELETE admin/addon/delete/:uuid                   no validator
```

Mounted `adminRoute.use("/addon", adminAuth, addonRoute)`
(`src/routers/Admin/index.ts:35`).

### 1.3 The tables

`addon_catalogue` (`migrations/20260918100000-addon-catalogue.js`) — `uuid` PK,
`addon_key` UNIQUE VARCHAR(40), `name`, `price` DECIMAL(10,4), `setup_fee`
DECIMAL(10,2), `per` ENUM(seat|number|brand|device|account|GB), `max_qty`,
`purchasable` TINYINT, `reason`, `entitlement_key` VARCHAR(160), `grants` JSON,
`status` ENUM('A','D') default 'A', `sort_order`, timestamps.

`addon_plan_overrides` (`…100100-addon-plan-overrides.js`) — `uuid` PK,
`addon_uuid`, `plan_uuid`, `state` ENUM('INCLUDED','ADD_ON','NOT_AVAILABLE')
default 'ADD_ON', `override_price` DECIMAL(10,4) NULL, timestamps.
UNIQUE(`addon_uuid`,`plan_uuid`). **No foreign keys.**

`company_addons` (`…20260915180000-company-addons.js`) — `uuid` PK,
`company_uuid`, `user_uuid`, **`addon_id` VARCHAR(40) — the catalogue's
`addon_key`, not its uuid**, `name`, `qty`, `unit_price` DECIMAL(10,4),
`setup_fee`, `per`, `entitlement_key`, `status`
ENUM('ACTIVE','CANCELLED','ENDED'), `starts_at`, `ends_at`, `charge_token`.

Seed: **10 rows in the migration, 11 live.** The 11th (`fax`) exists only as a
deployed SQL patch, `backend-patches/addon-catalogue/02-add-fax-addon.sql`,
because the migration's seed block is guarded on the table being empty and
no-ops on any already-seeded system. Source and production therefore disagree
about the catalogue, and a fresh environment built from migrations alone is
missing `fax`. That is a migration defect in its own right (§10, Phase 0).

### 1.4 The eight defects this design has to answer to

Each measured, each with the file that shows it. These are not hypotheticals;
they are the reason the module needs a design rather than a tidy-up.

**D1 — The override promise is not kept.**
`CompanyAddonController.quote` (:103) and `.buy` (:124) both call
`quoteFor(addon, …)` in `src/helpers/AddonCatalogue.ts:158`, which prices from
`addon.price` alone. The company's plan is never an input. Exhaustive grep: the
strings `AddonPlanOverride` / `addon_plan_overrides` / `override_price` appear in
exactly three files — the admin controller, the model, and the validator.
Nothing in the pricing, purchase, webhook or renewal path reads them. The
migration says so itself (`…100100:8-10`): *"Foundation only: nothing reads this
table yet."*

**D2 — Charged price and recorded price can diverge.**
`buy` creates a Stripe intent from the quote. The webhook
(`PaymentController.ts:4134`) writes `company_addons` through
`recordShape` (`AddonCatalogue.ts:212`), which does
`unit_price: addon.price` — **re-reading the live catalogue at webhook time**,
not taking `meta.unit_price` that `buy` put into the intent metadata at :184.
If a super-admin edits the price between intent creation and webhook delivery,
the customer is charged the old price once and billed the new one **every
month thereafter**, because renewal prices off the stored row
(`AddonCatalogue.ts:247`: `const unit = Number(r.unit_price || 0)`).
This is a live billing defect, independent of everything else in this document.

**D3 — Prices are locked at purchase, and that is written down nowhere.**
Renewal reads `company_addons.unit_price`, never the catalogue. So a catalogue
price change applies only to new purchases. That is a defensible policy — it is
roughly what Stripe does with subscription items — but it is an *unstated* one,
and every super-admin who edits a price is entitled to believe they have just
changed what everyone pays. They have not. §5 makes it visible; §6 makes it
auditable.

**D4 — Upsert silently destroys every override.**
`AdminAddonController.upsert:108` runs
`AddonPlanOverride.destroy({ where: { addon_uuid: entry.uuid }, transaction })`
**unconditionally**, before conditionally re-creating from the payload. The
drawer always sends the full array, so the screen is safe. Any other caller —
a script, an integration, a future partial-update endpoint, a retried request
whose body was trimmed — wipes the lot. Replace-all is a defensible strategy;
replace-all that cannot be distinguished from "field omitted" is not.

**D5 — There is no audit trail of any kind on admin routes.**
No audit write exists in `AdminAddonController`. Structurally there could not
be: `src/middlewares/AuditTrail.ts:110` bails on
`if (!auth || !auth.company_uuid) return;` and an admin token carries an `Admin`
row, not a company. Zero admin routers mount `AuditTrail`. §6.

**D6 — The role exists and is never checked.**
`src/models/Admin/Admin.ts:83` declares `role ENUM('AD','SA')` **defaulting to
`'SA'`**, alongside a free-form `access_permissions` JSON column (:88). Grep
finds **zero** code comparing `role === "SA"` anywhere in the API.
`src/middlewares/AdminMiddleware.ts` is 50 lines and its entire check is:
Bearer token present → `jwt.verify` → an `Admin` row with that uuid exists →
attach it to `req.auth`. No role, no scope, no permission, no token-type claim.
So any admin row can re-price or retire anything, and every new admin is a
super-admin by default. The vocabulary exists; the enforcement does not. §6.4
treats this as the module's first prerequisite.

Two related facts about the admin token, from the same middleware:
- It is signed with **the same `JWT_SECRET` as customer tokens** and its payload
  is `{uuid}` only. Nothing in the token says it is an admin token; the only
  separation is which table the middleware looks the uuid up in.
- Default expiry is `JWT_VALIDITY` = **30 days**, and "remember me"
  (`authHelper.ts:15`) sets **72 hours** — so ticking *remember me* makes the
  session shorter. That is almost certainly a bug, and a 30-day unrevocable
  admin token with no device binding is the single largest piece of blast
  radius behind everything in §6.4.

**D7 — `sort_col` is unvalidated and reaches the ORDER BY.**
`addonListValidation` types `sort_col` as an unconstrained string
(`AddonValidator.ts:52`); `AdminAddonController.ts:63` places it in
`order: [[sort_col, sort_dir]]`. Sequelize will quote a plain identifier, so
this is most likely an error oracle and a column-existence probe rather than
direct injection — but it is an attacker-controlled string reaching the query
builder on an endpoint with no role check behind it. Whitelist it. See §8.5,
and note this is a finding to hand to whoever owns security, not something this
design can fix by itself.

**D8 — `grants` is stored, validated, and read by nothing.**
`AddonValidator.ts:43` accepts it, the model parses it, `AddonCatalogue.ts:55`
maps it onto the definition — and no code ever reads `.grants` off an
`AddonDefinition`. One row populates it (`international` →
`{intl_pool_minutes: 2000}`). It is metered by nothing. A column that looks like
a feature and is not is worse than an absent one, because the next person builds
on it.

**One more that is a timing trap rather than a defect.** `findAddon` reads an
in-memory array refreshed from the table every 60s
(`AddonCatalogue.ts:78`, `CACHE_MS = 60_000`), and `refreshFromDb` swallows
errors and keeps serving the last good cache — or, on a cold process with a
broken DB, the hard-coded `LEGACY_SEED_ADDON_CATALOGUE`. So (a) a price edit
takes up to a minute to reach a quote, and a super-admin who saves and
immediately tests sees the old price and concludes the save failed; and (b) a
database problem degrades silently into serving seed prices. The UI must say
"live within a minute", and the refresh must surface its failures. Neither is
hard; both are invisible today.

---

## 2. The object model

### 2.1 The problem with one row

`addon_catalogue` is one row doing three jobs with three different lifetimes:

| Job | Columns | Changes how often |
|---|---|---|
| **Identity** — what the thing *is* | `addon_key`, `per`, `entitlement_key`, `grants` | Never, after creation |
| **Money** — what it costs | `price`, `setup_fee` | Occasionally, and every change is a business event |
| **Availability** — whether it can be had | `status`, `purchasable`, `reason`, `max_qty` | Often |

Conflating them is why D2, D3 and D5 all exist. You cannot have price history
when price is a mutable column; you cannot state a price-lock policy when the
locked value is a copy with no link home; you cannot audit a change cheaply when
identity, money and availability all arrive in one `upsert`.

Stripe's rule, already cited in the companion document
(`docs/stripe.com/products-prices/how-products-and-prices-work`): *"Products
define what your business offers… Prices define how much and how often to charge
for products."* That split is the single highest-value structural change
available here, and it is worth more than any screen in this document.

### 2.2 Proposed shape

```
addon                     -- identity + availability. The thing.
  uuid PK
  addon_key         VARCHAR(40) UNIQUE   -- immutable after create
  name, description
  per               ENUM(seat|number|brand|device|account|GB)  -- immutable once held
  feature_key       → feature_catalogue.feature_key   -- FK, not free text
  grants            JSON                 -- see §2.5
  lifecycle         ENUM('DRAFT','ACTIVE','RETIRED')  -- replaces status A/D
  sale_channel      ENUM('SELF_SERVE','ELSEWHERE','SALES_ONLY')  -- replaces purchasable+reason
  sale_channel_note VARCHAR(255)         -- the sentence shown to the customer
  max_qty           INT                  -- 0 = no limit (house convention)
  sort_order        INT
  created_at, created_by, updated_at, updated_by,
  activated_at, retired_at, retire_reason

addon_price               -- money. APPEND-ONLY. Never UPDATEd, never DELETEd.
  uuid PK
  addon_uuid        → addon
  currency          CHAR(3)              -- 'USD' today; the column is the point
  unit_price        DECIMAL(12,4)
  setup_fee         DECIMAL(12,4)
  billing_period    ENUM('MONTHLY','ANNUAL','ONE_OFF')
  effective_from    DATETIME
  effective_to      DATETIME NULL        -- set when superseded; never edited otherwise
  superseded_by     uuid NULL → addon_price
  created_at, created_by, note
  UNIQUE (addon_uuid, currency, billing_period, effective_from)

addon_plan_state          -- the (add-on × plan) join. Renames addon_plan_overrides.
  uuid PK
  addon_uuid, plan_uuid
  state             ENUM('INCLUDED','ADD_ON','LOCKED','HIDDEN')
  override_price_uuid → addon_price NULL   -- not a loose decimal
  created_at, created_by, updated_at, updated_by
  UNIQUE (addon_uuid, plan_uuid)
  FOREIGN KEY on both columns, ON DELETE CASCADE

company_addons            -- unchanged columns, one added
  … all existing columns stay …
  + addon_price_uuid → addon_price NULL   -- provenance for the snapshot
```

### 2.3 Why price is append-only rather than an audit log

Because a price is a **billing fact**, and a billing fact must not live only in
a log. Audit logs get rotated, truncated, moved to cold storage and eventually
dropped; that is what they are for. "What was `ai-copilot` priced at on
3 March" has to be answerable from data the finance side can join to, years
later, without an archaeologist.

Three things this buys immediately, none of which is available today:

- **"Who is still on the old price" becomes a `GROUP BY`**, not a guess. Today
  `company_addons.unit_price` is a bare decimal with no link home; you can see
  that Acme pays $9 and the catalogue says $12, but not which price row $9 was,
  when it applied, or who set it.
- **D2 becomes detectable.** With `company_addons.addon_price_uuid` populated,
  a nightly assertion `company_addons.unit_price == addon_price.unit_price` for
  its own FK catches every charge/record divergence. Today the divergence leaves
  no trace at all.
- **Currency is a row, not a schema change.** Dialpad partitions licence pools by
  currency and requires that *"all plans sharing a pool must have identical
  pricing configurations"*. We are single-currency today and should stay so, but
  the shape that makes multi-currency additive costs nothing now and a migration
  later.

**Keep `company_addons.unit_price`.** The snapshot stays authoritative for what
is charged; the FK is provenance. Belt and braces, and it means Phase B of the
migration changes no reader.

### 2.4 Why `sale_channel` replaces `purchasable` + `reason`

Today `purchasable = false` plus a free-text reason means "shown but not sold
here". Looking at the eleven live rows, that single flag is covering at least
three different situations:

- `toll-free`, `extra-number` — **bought somewhere else in the product** (the
  Numbers page). The right UI is a link to that page.
- `fax` — **priced at 0 as a placeholder**, not a price. The right UI is
  "contact us", or nothing at all until it has a price.
- `storage` — sold per GB, metered; not a thing you click Buy on.

A free-text reason cannot be branched on, so all three render identically. An
enum can, and the reason text becomes the *label* on the enum rather than the
enum itself. This is the same lesson as the four-state vocabulary: the thing
that varies is a state, and the sentence is its presentation.

It also gives us Dialpad's `hidePrice` — which the companion document correctly
identifies as our `billing_model = QUOTE` — as a catalogue property rather than
a branch in code.

### 2.5 `grants`, and being honest about it

`grants` is currently a validated, stored, never-read column (D8). Two options:

1. **Delete it.** It is one row's worth of data and nothing consumes it.
2. **Make it mean something** by binding it to the feature's declared unit —
   `grants` is only valid when the linked `feature_key` has
   `value_type = 'QUANTITY'`, and the key inside must be the feature's `unit`.

Recommend (2), *conditional on the feature registry existing* (companion doc
§3.3). Until then, recommend a header comment saying it is not read, because the
worst of the three outcomes is leaving it looking functional. Do not build a
meter for it as part of this module — metering is its own subsystem and pretending
otherwise is how add-ons ends up owning usage accounting.

---

## 3. Lifecycle

### 3.1 The states, and what each means to a running subscription

This is the question that matters. A lifecycle that does not say what happens to
people who are already paying is decoration.

| | DRAFT | ACTIVE | RETIRED |
|---|---|---|---|
| Visible in super-admin | Yes, badged | Yes | Yes, badged, read-only but for notes |
| In `GET company/entitlements` | **No** | Yes, subject to plan state | **No** |
| New purchase | Refused, 404 | Allowed | Refused, 409 `addon_retired` |
| Existing holders | Cannot exist | Keep it | **Keep it** |
| Renewal charged | n/a | Yes, at their locked price | **Yes, at their locked price** |
| Entitlement still granted | n/a | Yes | Yes |
| Can be hard-deleted | **Yes** — the only hard delete in the module | No | No |

**RETIRED is not DELETE, and today three different words describe one action.**
The button says *Delete*. The modal says *"Deactivate … companies who already
hold it keep it."* The endpoint is `admin/addon/delete/{uuid}`. The controller
sets `status = 'D'`. The behaviour is correct; the vocabulary is not, and a
super-admin who reads "Delete" and believes it is being told something false
about a live billing relationship. Pick one word — **Retire** — and use it on
the button, the endpoint, the enum and the confirmation.

**Three states is also what the vendors converged on**, which is mild evidence
it is the right number. Chargebee's feature lifecycle is **Draft → Active →
Archived**, Draft being the default on creation
(`chargebee.com/docs/billing/2.0/entitlements/feature-management`). Stripe has
no third state and no DELETE on a Feature at all — archival is `active: false`,
and *"Inactive features cannot be attached to new products and will not be
returned from the features list endpoint"*
(`docs.stripe.com/api/entitlements/feature/object.md`). Zuora's Feature has
`Status: Active | Inactive`. **Every one of them models retirement as a flag
that stops new attachment and leaves existing ones alone** — which is exactly
§3.1's RETIRED row, and is a useful answer to anyone who thinks Delete should
mean delete.

**Transitions are one-way.** `DRAFT → ACTIVE → RETIRED`. Never backwards.
Un-retiring produces a row whose price history has a hole in it and whose
customers were told it was gone; if the business wants it back, that is a new
add-on with a new key. The one exception is the hard delete of a DRAFT, which is
safe precisely because a DRAFT can have no holders, no price history and no
billing rows.

**`lifecycle` and `sale_channel` are two axes, deliberately.** The current model
already has two (`status` and `purchasable`) but they overlap and neither is
named for what it does. Where the add-on is in its life, and how it is sold, are
independent questions.

### 3.2 Mandatory conditions on each transition

Chargebee states the same sequencing rule as a hard constraint, and it is worth
quoting because it is the one people skip: *"Ensure that you assign the feature
to applicable product catalog items using the Managing Product Entitlements
option **before** activating a feature."* Our version is the list below.

**DRAFT → ACTIVE** requires all of:
- At least one `addon_price` row for the default currency with
  `effective_from <= now`.
- Either a resolved `feature_key`, or an explicit tick saying *"grants nothing —
  billing only"*. You may not activate a row whose entitlement is a typo.
- A customer-facing `description`. A row with no description ships a blank line
  to the customer's screen.
- If `sale_channel != SELF_SERVE`, a `sale_channel_note`.

**ACTIVE → RETIRED** requires all of:
- A typed `retire_reason`.
- An acknowledgement that names the blast radius: *"12 companies hold this and
  will keep being billed $12.00/month until they cancel."* Computed live, not a
  generic warning.
- If holders > 0, §6.4's second-pair-of-eyes rule.

**Any lifecycle change** writes an audit row in the same transaction (§6).

### 3.3 A gap this design does not close

When a company cancels an add-on, `CompanyAddonController.cancel` sets
`status = 'CANCELLED'` and `ends_at = plan_expiration_date`. Nothing switches the
entitlement off at that moment. The entitlement appears to drop at the next plan
renewal, because renewal resets `companies.plan_features` and only ACTIVE
add-ons are re-applied (`PaymentController.ts:4089`). That reading is from the
code, not from an observed cancellation, so **treat it as unverified**. If it is
right, a cancelled add-on keeps working until the next renewal — which may be
intended (they paid for the period) or may be a leak. Somebody should cancel one
on a test company and watch. It changes nothing in this design either way, but
it should not stay unknown.

---

## 4. The authoring screens, and why they are shaped that way

### 4.1 Three screens, one section

```
Catalogue
 ├── Plans          (exists)
 ├── Add-ons        (exists — reshaped by §4.2–4.4)
 └── Features       (new — the companion document's grid, not re-specified here)
```

This is Chargebee's shape (*Product Catalog > Addons > + Create Addon*) and the
companion document argues it well. Two points to add.

**Why the per-plan editor must not go in `AddPlanDrawer`.** Beyond the
"an add-on outlives any one plan" argument, there is a measured cost:
`AddPlanDrawer.tsx` is 70 KB / 1,241 lines across nine sections, and
`docs/plans-module-ui-audit.md` found ten defects in it — several of them caused
precisely by two fields in different sections contradicting each other
(licences below minimum seats; "show on pricing page" with the plan inactive).
Length is the mechanism. Adding a variable-length editor makes the worst screen
in the console worse.

**But the plan drawer should get a read-only summary.** One line:
*"Includes 4 add-ons free · sells 5 · hides 2. Edit in Add-ons →"*. Authoring in
one place, visibility in both. Without it, a super-admin builds a plan, saves
it, and discovers its add-on picture only when a customer complains. This is a
small disagreement with the companion document's cleaner separation, and it is
deliberate: separation of *authoring* is a correctness rule; separation of
*visibility* is just a wall.

### 4.2 Screen A — the list

The existing eight columns are close to right. Three changes:

**Replace the "Included on" count with a ladder strip.** Today it renders
*"3 plans free · 2 plans blocked"* — a count you cannot act on and cannot check
without opening the drawer. Replace with one chip per plan, in ladder order,
coloured by state, showing the plan's short name. The whole row's state, at a
glance, in about 120px. Scanning a list is the only thing a list is for, and a
count defeats it.

**Add the price-spread column.** `$12.00 · 4 on $9.00`. That second number —
how many companies are still paying an older price — is the single most useful
fact about an add-on and is currently unobtainable without a hand-written query.
It is what makes a price change safe to think about, and it is free once
§2.2 exists.

**Show staleness.** A small "live within 60s" note after a save, because of the
cache (§1.4). A super-admin who saves and immediately tests currently has no way
to distinguish "cached" from "did not save".

### 4.3 Screen B — the drawer

Four sections today. Proposed:

| Section | Today | Proposed |
|---|---|---|
| Basics | key, name, price, setup fee, unit, max qty | key, name, **description**, unit, max qty. **Price leaves.** |
| **Price** | — | **New.** Current price; "Schedule a new price" with `effective_from`; a history table of every superseded price with who and when |
| Availability | active checkbox, purchasable, reason | lifecycle (with its transition conditions enforced), `sale_channel`, note |
| Included on these plans | a dynamic list of plan rows | **Leaves the drawer entirely** → §4.4 |
| Advanced | entitlement_key free text, grants free text | `feature_key` **picker**, grants bound to the feature's unit |

**Price leaves Basics because it is no longer a field.** You cannot type over
money. Editing becomes scheduling, and the history is right there, which is the
cheapest possible way to make §6's audit trail visible where it is needed.

**`entitlement_key` must stop being a text box.** It is currently
`yup.string().notRequired()` with a placeholder showing
`advance_call_management.access.TRANSCRIPTION` — a dotted path into a tree with
168 boolean leaves across 18 categories (counted from
`admin-portal/src/constants/index.ts` `INITIAL_FEATURES`). A typo produces an
add-on a customer can buy that grants nothing, and nothing anywhere catches it.
**This is the highest-severity validation gap in the module.** A picker over the
real tree costs a day and removes the class.

**The `grants` JSON textarea has a defect, not a design.** `UpsertAddOn.tsx`
`onSubmit` does `try { JSON.parse } catch { return; }` — malformed JSON makes
the Save button do *nothing*, with no error shown. The file's own comment
acknowledges this. Whatever happens to `grants` (§2.5), that silent return must
go.

### 4.4 Screen C — the ladder strip, which is the answer to "not an N×M matrix"

This is the crux of the brief, so state the reasoning plainly.

**A features×plans grid is right for features and wrong for add-ons.** There are
44 `access.*` keys in the feature tree; across N plans that is genuinely a matrix,
and a matrix is the only way to see a ladder that wide. There are **11**
add-ons. One add-on's per-plan state is a short row, and a short row is a strip,
not a matrix.

So: **one add-on at a time, one horizontal strip of plan cards in ladder order
(product line, then tier), one four-way segmented control per card.**

Above it, a row of **bulk verbs**, and these are the actual interaction:

| Verb | Writes |
|---|---|
| "Included from **[Growth]** up" | INCLUDED on that tier and every tier above it in the same product line; ADD_ON below |
| "Add-on on every plan" | ADD_ON everywhere — the `Dialpad WFM` shape, and today's default |
| "Hidden below **[Growth]**" | HIDDEN below, leaves the rest |
| "Reset to default" | Deletes every row; the add-on falls back to catalogue ADD_ON everywhere |

Each verb writes N cells in **one transaction** (the companion document's
`set-bulk`; I agree with it and this is its main caller). The strip then renders
the result, and any single cell can be hand-corrected afterwards.

**That is what stops it being a matrix.** You are editing a *policy* — "from
Growth up" — and the cells are its rendering, not its interface. Hand-editing a
cell is the exception, not the mechanism. A grid where every cell is an
independent click is a grid where half a row gets applied.

**The matrix still has one job: read-only comparison.** From the list, a
"Compare across plans" view — 11 add-ons down, plans across, read-only.
Seeing the whole ladder at once is how you spot the plan that accidentally
includes everything. Read-only keeps the benefit and removes the failure mode.
Do not offer it below 1024px (§9).

### 4.5 One more screen that does not exist and should

**"Who holds this."** From an add-on, a list of the companies holding it, their
quantity, their locked unit price and when they bought it. It is a read; it is
three joins; and it is the screen every one of §6.4's confirmations needs in
order to say anything true about blast radius. Building the confirmations
without it means writing "this will affect some customers", which is not a
confirmation.

---

## 5. Validation and mandatory conditions

Today's rules are field-level on both sides (`AddonValidator.ts` server,
`schema.ts` client, deliberately mirrored — a good pattern, keep it). Production
standard needs cross-field and cross-row rules, which by definition cannot live
in yup and must live in the controller.

### 5.1 Field-level — exists, keep

Key format `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`; name 3–120; price ≥ 0; setup fee
≥ 0; unit required from the enum; `max_qty` integer 0–100000; `reason` required
when not purchasable; `plan_overrides` array capped at 500. All present and all
sensible.

### 5.2 Cross-field — new

| # | Rule | Why |
|---|---|---|
| V1 | `feature_key` must resolve to a real feature leaf | §4.3. The highest-severity gap |
| V2 | `grants` keys must match the linked feature's declared unit | Otherwise it is a JSON blob with a schema nobody enforces |
| V3 | `per = 'account'` ⇒ `max_qty ∈ {0,1}` | "Per account, maximum 5" is meaningless. `large-meeting` is already `per: account, max_qty: 1` — the rule codifies existing practice |
| V4 | `unit_price = 0` with `sale_channel = SELF_SERVE` requires an explicit tick | A free purchasable add-on is legitimate and rare; it is also exactly what a mistyped price looks like. `fax` is priced 0 today *as a placeholder* and is only safe because `purchasable = 0` |
| V5 | `setup_fee > 0` ⇒ `billing_period != ONE_OFF` | A one-off charge with a set-up fee is two names for one thing |
| V6 | `sale_channel != SELF_SERVE` ⇒ `sale_channel_note` required | Inherits today's `reason` rule, which is correct |

### 5.3 Cross-row — new, and these are the ones that matter

| # | Rule | Severity |
|---|---|---|
| V7 | Changing `per` on an add-on with holders: **refuse** | `per` is the unit of the quantity already stored in `company_addons`. Changing seat→number silently reinterprets every existing row |
| V8 | Changing `addon_key` on any saved row: **refuse server-side** | The UI already disables the input on edit. A disabled input is not a validation, and `company_addons.addon_id` joins on the *key*, so a changed key detaches every holder |
| V9 | Lowering `max_qty` below the highest held quantity: **refuse** | Otherwise the next renewal fails validation on data we sold them |
| V10 | Setting a plan's state to INCLUDED where companies on that plan currently *pay* for the add-on: **refuse, and offer the explicit action** | See below |
| V11 | Setting a plan's state to HIDDEN where companies on that plan currently hold the add-on: **refuse, second-pair-of-eyes, or both** | §6.4 |
| V12 | An ACTIVE add-on with no plan on which it is buyable: **warn, do not refuse** | Legal (included everywhere is fine) but it should be said out loud |
| V13 | Retiring with holders > 0: allowed, but requires the §3.2 acknowledgement naming the count | |

**V10 deserves its own paragraph.** Making an add-on free on a plan where
existing customers are already paying for it is the module's worst possible
silent outcome: new customers get it free, existing ones keep being charged, and
nothing tells anyone. Renewal prices off `company_addons.unit_price`
(`AddonCatalogue.ts:247`), so the charge continues regardless of the plan state.
There is nothing preventing this today. The fix is not to forbid the setting —
it is a legitimate pricing move — but to make the credit an explicit, named part
of the same action: *"7 companies on Growth pay $12/month for this. Make it free
for new customers only / Also stop charging the existing 7."* Two buttons, both
logged, neither default.

### 5.4 Idempotency is a validation problem, not only a rate-limiting one

`upsert` has no idempotency key. A double-submitted retire, or a bulk-set
retried after a gateway timeout, is the realistic failure — and D4 means a
retried upsert with a trimmed body destroys overrides. See §8.4; it belongs in
both sections because it is the cheapest single safety improvement in the module.

---

## 6. The audit trail

### 6.1 Follow the house pattern, do not invent one

The platform already has this, on the company side:

- `company_audit_logs` — `migrations/20260908180000-…`, mirrored as idempotent
  DDL in `src/services/AuditLogService.ts:44` (`ensureTable()`, because tenant
  migrations are not re-applied).
- `AuditLogService.record()` :117 — **never throws** (:133), logs and continues.
  Right call: an audit write must not be able to fail a business write, and the
  place to catch a broken audit table is a monitor, not a 500 to the admin.
- `AuditLogService.diff` / `src/helpers/auditDiff.ts` — real before/after.
- `src/middlewares/AuditTrail.ts:104` — declarative, per-router, fires on
  `res.on("finish")` for 2xx only, redacts
  `pass|secret|token|otp|pin|cvv|card|stripe|authorization|cookie|signature`,
  clips values at 200 chars / 40 fields.

Shapes:
`AuditActor { company_uuid, actor_uuid, actor_role, acting_for_uuid, client_ip }`
and
`AuditEvent { action (dotted), entity_type, entity_uuid, summary, changes: {field:{from,to}} }`.

**The blocker, and it is the whole reason nothing exists on admin routes:**
`company_audit_logs.company_uuid` is NOT NULL, and both `record()` and the
middleware assume a company-scoped actor
(`AuditTrail.ts:110` bails without one). A super-admin catalogue edit has no
company.

### 6.2 What to build

**A sibling table, `admin_audit_logs`**, not a nullable `company_uuid` on the
existing one. Reason: the two have different retention, different readers
(a tenant may legitimately read their own audit log; nobody outside us reads
this one) and different access rules. Making `company_uuid` nullable on a table
a tenant can query is how a super-admin's actions end up in a customer's export.

```
admin_audit_logs
  uuid PK
  actor_admin_uuid, actor_ip, actor_user_agent
  request_id                       -- ties every row from one request together
  entity_type, entity_uuid, entity_key
  action        VARCHAR(64)        -- dotted: addon.create, addon.price.set,
                                   --   addon.retire, addon.plan_state.set
  summary       VARCHAR(255)
  changes       JSON               -- {field: {from, to}} — changed fields ONLY
  reason        TEXT NULL          -- mandatory for restrictive actions
  affected_company_count INT NULL  -- the blast radius as computed at the time
  created_at
  INDEX (entity_type, entity_uuid, created_at)
  INDEX (actor_admin_uuid, created_at)
  INDEX (action, created_at)
```

Reuse `auditDiff.ts` verbatim. Reuse the redaction list verbatim. The only new
code is the table and a thin `AdminAuditLogService` mirroring the existing one.

### 6.3 Four rules that make it trustworthy rather than decorative

1. **Written inside the same transaction as the change.** The existing
   `AuditTrail` middleware fires on `res.on("finish")`, after the commit. That is
   fine for "who touched this endpoint" and wrong for "what did this write do",
   because the rows you most need are the ones from a request that half-failed.
   Follow `RetentionPolicyController` (:112, :145, :167), which records in-line
   with a real diff, not the declarative middleware.
2. **`changes` holds only the fields that changed.** The middleware records
   `req.body` as the "after" with `from: null` — it cannot know the before. For
   a 168-leaf feature blob or a 500-element override array, that is a log nobody
   can read. Diff it.
3. **Append-only enforced by grant, not by intention.** No UPDATE or DELETE
   privilege on this table for the application's database user.
4. **Readable in the product.** A "History" tab in the add-on drawer; a
   "changed 2 days ago by …" line in the list. An audit trail that only exists
   in MySQL gets read at 2am by whoever has shell access, which is exactly when
   nobody does.

### 6.4 What a super-admin must NOT be able to do

The companion document names this as undecided (*"Who may set a HIDDEN state is
not decided… probably wants a second pair of eyes or an audit row. Not designed
here."*). Here is the decision.

**Prerequisite, before any of it means anything: there has to be a role.**
D6 — `AdminMiddleware` checks only that a valid JWT maps to an existing `Admin`
row. There is no role, no scope, no permission. Every prohibition below is
unenforceable until `admin.role` exists and the route checks it. **That is the
first thing to build in this module, ahead of every screen.**

**Hard prohibitions — no UI, no endpoint, refused server-side:**

| # | Prohibition | Why |
|---|---|---|
| P1 | Edit `company_addons.unit_price` — the price a company is already paying | D3. A super-admin may schedule a new price and may *explicitly migrate named companies* onto it as a separate logged action. They may never edit the charged figure |
| P2 | Hard-delete any add-on referenced by `company_addons` | It destroys the provenance of live invoices. Only a DRAFT can be deleted (§3.1) |
| P3 | Change an override's effect on an already-issued invoice | Overrides take effect forward. A write today must not change what last month says |
| P4 | Change `addon_key` or `per` on a row with holders | V7, V8 |
| P5 | Act on their own company | If a super-admin login is also a company admin somewhere, grants to that company need a second admin. Classic self-dealing path, and free to close now while there is no workflow to disturb |
| P6 | Write directly to `addon_price` rows that already have `effective_to` set | Rewriting history is the one thing append-only exists to prevent |

**Requires a second person — not merely a confirmation dialog:**

| # | Action | Why it is different |
|---|---|---|
| Q1 | HIDDEN on a plan where companies hold the add-on | The one action in the module that can silently break a live service |
| Q2 | Retire an add-on with holders > 0 | Ends a sellable product; bills continue; nobody outside the console finds out |
| Q3 | A price change over a threshold (±25%, or any change where holders > N) | The blast radius is proportional to the holder count, which nobody can see today (§4.5) |

**Honest caveat on four-eyes.** It needs an approvals table, a notification path
and a second super-admin who actually exists and is available. That may be more
than this platform wants in 2026, and a four-eyes rule that gets bypassed
because nobody is around is worse than none. **The fallback, which costs almost
nothing and gets most of the protection:** each of Q1–Q3 requires a typed
confirmation that names the computed blast radius (*"12 companies hold this.
Type RETIRE FAX to continue"*) and fires a notification to every other
super-admin. Typing the name defeats muscle memory; the notification defeats
doing it quietly. Build the fallback first, and treat real four-eyes as a
later upgrade rather than a blocker.

**Not forbidden, but limited:** bulk override writes — §8.


---

## 7. The entitlement state machine

The companion document settles the **vocabulary** — four states, `limit` as a
separate column, a four-layer resolver. This section does not repeat that. It
adds three things: the discovery that we already have four states and have
collapsed them to two; the **transitions** (a state list is not a machine); and
what each state has to do to a customer who is mid-subscription.

### 7.1 We already have four states. We compute them down to two.

`companies.plan_features` is a nested JSON tree. Measured from
`admin-portal/src/constants/index.ts:353` (`INITIAL_FEATURES`, the canonical
default): **18 top-level categories, 168 boolean leaves, 44 `access.*` keys, and
13 of the 18 categories carry an `IS_SHOW` flag.**

So each module already has two independent booleans:

| | `IS_SHOW` | `access.X` |
|---|---|---|
| `true` | rendered | usable |
| `false` | not rendered | not usable |

Two bits is four states, and they map exactly onto the four-state vocabulary:

| `IS_SHOW` | `access` | = | Dialpad cell |
|---|---|---|---|
| true | true | **INCLUDED** | `"+"` |
| true | false, purchasable | **ADD_ON** | `"Optional Add-on"` |
| true | false | **LOCKED** | `""` — rendered, blank |
| false | — | **HIDDEN** | row absent |

**The four-state model is not a new invention. It is a formalisation of two
booleans that already exist.** That matters for the migration: the storage is
already expressive enough, and Phase 1 of the companion document's plan is a
backfill, not a redesign.

**And here is why LOCKED is unreachable today.** `Plans/Features.tsx:179`
derives the flag rather than storing it:

```
IS_SHOW = hasAtLeastOneTrue(access)
```

A module with every access flag off is therefore *automatically* `IS_SHOW:
false`. The two bits are collapsed into one at the authoring layer, so
"visible but not usable" — the exact combination LOCKED needs — **cannot be
expressed by the super-admin screen that writes the tree.** The consumer side
honours both bits independently (`protected-route.tsx:76`: a module needs
`IS_SHOW` *and* `action.view`), so the reader is already capable of rendering
LOCKED. It is the writer that cannot say it.

That reduces the whole "add a locked state" problem to one concrete change:
**stop deriving `IS_SHOW`, store it.** Everything else in this section is what
you do once that is true.

### 7.2 The machine

States as in the companion document. What it does not specify is what a
*transition* does, which is the part that reaches customers.

```
                       ┌──────────── (super-admin sets) ───────────┐
                       ▼                                           │
   HIDDEN  ◀──────▶  LOCKED  ◀──────▶  ADD_ON  ◀──────▶  INCLUDED
      │                 │                 │                  │
   invisible        visible,          visible,           visible,
   absent from      greyed,           priced,            usable
   the payload      "Available        "Add to plan"
                     on Growth"
```

Generosity order, used only to break ties at the same resolver layer
(companion doc §3.4, which I adopt unchanged):
`HIDDEN < LOCKED < ADD_ON < INCLUDED`.

**Transitions, and what each does to a company already on that plan:**

| From → To | Effect on a company that already holds it (bought as an add-on) | Effect on one that does not |
|---|---|---|
| ADD_ON → **INCLUDED** | **Nothing automatic. They keep paying.** Renewal prices off `company_addons.unit_price`, which the plan state does not touch. This is V10 and it must be surfaced, not silently allowed | Gains it free at next resolve |
| INCLUDED → ADD_ON | Nothing — they never had a `company_addons` row | **Loses access unless they buy.** This is a takeaway and needs the same treatment as HIDDEN |
| ADD_ON → **LOCKED** | Keeps it (they own it). The catalogue stops offering it | Sees the row, greyed, with the upgrade destination |
| any → **HIDDEN** | **Keeps billing, loses the row from the UI.** Worst combination in the machine: paying for something they can no longer see | Row disappears |
| LOCKED → ADD_ON | — | Gains a Buy button |
| DRAFT/RETIRED add-on, any state | Retired: keeps it, keeps paying (§3.1) | Never offered |

Three rules fall straight out of that table and they are the whole point of
writing it:

1. **A state change never changes an existing charge.** Price is locked at
   purchase (D3). Every transition above is about *offer*, not about *bill*.
   Any transition that ought to change a bill must be an explicit second action
   with its own confirmation (V10). Stripe documents the same non-retroactivity
   for entitlements: *"Existing subscriptions will create active entitlements
   for any product feature changes at the start of the next billing period"* —
   a catalogue edit does not reach an in-flight period. Our unstated price-lock
   policy is the same principle applied to money, and it should be stated in
   exactly those terms in the super-admin UI.
2. **Every transition that removes something requires the removal to be
   deliberate.** `→ HIDDEN` with holders, and `INCLUDED → ADD_ON`, are the two.
   Both go through §6.4's Q1.
3. **`→ HIDDEN` while still billing is forbidden outright**, not merely
   confirmed. Either stop the billing or do not hide the row. There is no
   defensible product in which a customer pays monthly for a thing the UI denies
   exists.

### 7.3 Storage

Adopt the companion document's `feature_catalogue` / `plan_feature_entitlements`
/ `company_feature_overrides` sketch unchanged, plus §2.2's
`addon_plan_state` in place of `addon_plan_overrides`. Two additions:

- **`plan_feature_entitlements.upgrade_to_plan_uuid`** — nullable, and the
  destination named by a LOCKED cell. Do not compute it from tier rank at render
  time: the cheapest plan that has the feature is not always the one you want to
  sell, and a computed answer cannot be overridden when marketing disagrees.
- **`feature_catalogue.locked_copy`** — the one sentence shown at the lock.
  Nullable, falling back to *"Available on {plan}"*. It exists because of the
  one hard requirement the research produces: **one label per feature,
  everywhere** (The Good: *"the messaging should match what they'll see on
  upgrade pages"*). Two places writing that sentence is two sentences.

### 7.4 Resolver precedence — and why our split rule is a deliberate divergence

Adopt the companion document's four layers and its split rule: most-specific-
wins for `state`, more-generous-wins for `limit`. Further research since that
document was written makes the case for the split much stronger, and it is worth
recording why, because the obvious simplification would be wrong.

**There is no industry-standard precedence ladder.** There are two documented
philosophies and they disagree:

| Philosophy | Who documents it | The rule |
|---|---|---|
| **Ordered first-match** | LaunchDarkly — a five-step evaluation order, short-circuiting; within a step, rules are ordered and first match wins | Specificity beats generosity |
| **Max of all sources** | Schematic: *"combines the company's plan entitlements with any company overrides and **takes the most generous of those values**"*. Stigg: *"Stigg follows a generous approach, and will therefore grant the customer the maximum value between (1)-(4)"* | Generosity beats specificity |

Chargebee is the only one of the four billing vendors documenting true
*precedence* rather than a max: *"Entitlements assigned at the subscription
level take precedence over entitlements assigned at the product catalog level."*
Stripe, Zuora and Recurly document none, because they have no overrides to
resolve.

**Most-generous-wins is the wrong rule for a UCaaS platform, and Schematic says
so about itself without meaning to.** Their published example: plan grants 1000
API calls, an override sets 500, the company gets **1000**. *"An override cannot
be used to reduce a plan grant."* That is a defensible rule for a product-led
SaaS where every override is a sales concession. It is unworkable for us,
because a telco platform's restrictive overrides are not concessions — they are
**suspension for non-payment, dunning-driven downgrade, carrier withdrawal, and
jurisdictional restriction on recording or emergency calling.** Every one of
those must beat a plan grant, and under a blanket most-generous rule none of
them can.

Hence the split, restated as a decision rather than a preference:

- **`state` — most specific wins outright.** Because we must be able to take
  something away from one company that its plan includes.
- **`limit` — most generous wins.** Because the support-ticket generator is the
  opposite case: we grant Acme 50 extra numbers, later raise the plan allowance
  to 100, and Acme must get 100. Schematic's rule is right *for quantities*.
- **A `state` of HIDDEN or LOCKED short-circuits the limit.** A withdrawn
  feature has no quantity.

**Return provenance, not just an answer.** Every vendor that has a resolver
returns where the answer came from, and we should copy it exactly:

- Chargebee's `subscription_entitlement` carries `is_overridden` and
  `components` — *"the component entitlements that constitute this
  subscription_entitlement"*.
- Schematic's Go rules engine types the *source* as a first-class enum:
  `company_override`, `company_override_usage_exceeded`, `global_override`,
  `plan_entitlement`, `plan_entitlement_usage_exceeded`, `default`, `standard`.
  Its `CheckFlagResult` returns `Value`, `Reason`, `RuleType`, `RuleID`,
  `FeatureAllocation`, `FeatureUsage`.
- Recurly's entitlement carries `granted_by` — *"subscription or item that
  granted the customer permission"*.

So `resolve()` returns `{ state, limit, source, reason }`, not `{ state,
limit }`. **This is the difference between a debuggable entitlement system and
an unfalsifiable one**, and it is what makes §10 Phase E's disagreement log
readable rather than a wall of numbers.

**One thing to add, which is an implementation rule rather than a policy:**
`resolve()` must be the only function that answers the question, and
`quote`/`buy`/the entitlement endpoint/the guard middleware must all call it.
Today `quote` (:103) and `buy` (:124) are two code paths that happen to compute
the same thing. Two paths mean two chances to diverge, and a quote that
disagrees with its own buy is worse than either being wrong on its own. This is
a precondition of §10 Phase F, not a nicety.

### 7.5 The API

Adopt the companion document's shapes. Three notes from what is actually built:

**`GET /api/company-addon/catalogue` already returns the price and the client
throws it away.** `add-ons/index.tsx:222` destructures only `purchasable`,
`reason` and `max_qty` off the response; `price`, `setup_fee` and `per` arrive
on the wire and are discarded in favour of the hard-coded constant. That makes
§10 Phase D a small change rather than a large one — the transport already
exists.

**`GET company/entitlements` must omit HIDDEN rows from the payload, not flag
them.** The companion document says this and it is right. Worth restating
because the existing `Billing ▸ Modules & access` screen
(`modules/index.tsx:32`) does the opposite: it unions a 12-entry hard-coded
`KNOWN` list with whatever the API returns, so a feature absent from the API
still renders. That screen will need the same rule or it becomes the leak.

**Idempotency on `set-bulk` is mandatory, not optional.** See §8.4.

### 7.6 How each state renders — and the honest state of the frontend

| State | Control | Copy | Action |
|---|---|---|---|
| INCLUDED | Normal | Name, plus the limit and usage if it has one | Use it |
| ADD_ON | Normal row, price right-aligned | "$12.00 / month, per seat" | **Add to plan** → `quote` → `buy` |
| LOCKED | Greyed in place, lock icon | **"Available on Growth"** — the same sentence the pricing page uses | **See Growth** → pricing, anchored on the feature |
| HIDDEN | — | — | — |

**What exists today, measured, because the gap is bigger than it looks:**

- The only upgrade gate is `src/components/plan-upgrade-required/index.tsx` —
  a **full-page** card reading *"Upgrade to unlock this feature. This feature is
  currently unavailable. Upgrade your plan to access it."* Its only caller is
  `router/protected-route.tsx`. It is **route-level and wholesale**: a feature is
  either reachable, or the entire page is replaced.
- It accepts a `featureKey` prop (`:7,11`) and **ignores it**. Every gate in the
  product says the same generic sentence. Rule 2 of the research — *name the
  destination plan, not the abstraction* — is violated by construction.
- `SettingStatus` (`components/mcm/setting-card.tsx:54`) has
  `'active' | 'app-only' | 'coming-soon' | 'off'`. **There is no `'locked'`.**
  21 places use `coming-soon`, including the Add-ons page header — which is now
  wrong, since the buy dialog shipped.
- The nearest existing visual vocabulary for "you could have this, for money" is
  the `pp-addon` pill on the public `/pricing` compare table
  (`pages/pricing/pricing.css:597`).

So **LOCKED is new UI**, not a variant of something. The honest scope is: wire
`featureKey` through the existing component, add `'locked'` to `SettingStatus`,
extend the `pp-addon` pill into an in-place badge, and accept that an in-place
per-control greyed affordance has no precedent here and has to be designed.
Anyone costing this from "we already have an upgrade page" will be wrong by
roughly an order of magnitude.

**Two id namespaces, and this is a live trap.** `CATALOGUE_ADD_ONS`
(`src/lib/product-plans.ts:465`) uses hyphenated ids — `extra-number`,
`toll-free`, `spam-watch`, `large-meeting`. `plan-parity.ts` uses underscored
prose ids — `extra_number`, `toll_free`, `spam_watch`, `large_meeting` — and
carries the **wrong** namespace unnoticed, because nothing resolves those values
against the catalogue today; only their truthiness is tested. The same two
namespaces already caused a documented five-add-on outage
(`src/lib/addons.ts:146-154`: *"for seven of twelve cards the two differ … five
add-ons the server sells could not be bought from this screen at all"*). The
moment the parity table starts resolving `row.addon` against the catalogue —
which is exactly what a four-state renderer does — six rows silently become
`{kind:'none'}`. **Reconcile the namespaces before, not during.**

### 7.7 Should LOCKED be *stored* at all? — the one place the research pushed back

Honesty requires recording this, because it cuts against both this document and
its companion. **No vendor in the set models "visible but locked" as a stored
state.** Checked specifically across Stripe, Chargebee, Zuora, Recurly,
LaunchDarkly, Schematic and Stigg: it is universally a **frontend concern
derived from two independent facts**.

- Stripe: a customer appears in `active_entitlements` or does not. Five fields,
  no status.
- Chargebee: richest value model of the set (switch / quantity / range / custom,
  levels, `unlimited` as a sentinel *inside* the number field) — and still no
  locked state. "Not Available" is a **derived display string** for a switch
  value.
- LaunchDarkly: flags are *"always boolean"* by design.
- Schematic: `Flag` is documented as *"always boolean."* The React hook returns
  `value`, `featureAllocation`, `featureUsage`, `featureUsageExceeded` — so a
  client can render three distinguishable conditions, but **the third state is
  composed in the component**, not returned by the API.
- Stigg gets closest: `hasAccess` is boolean, `AccessDeniedReason` is a *reason
  for* that boolean, and `getPaywall` is a separate **catalog read**. "You don't
  have this, here's what would get it" is a **join the client performs** between
  two calls.

The consistent shape underneath all seven is:

```
LOCKED    =  catalog says a higher plan has it   AND  this customer does not
EXHAUSTED =  this customer has it                AND  usage ≥ allocation
ABSENT    =  nobody sells it                     →  render nothing, never an upsell
```

**Why nobody stores it:** it is a function of two things that change
independently. A stored `LOCKED` goes stale against the catalogue, and the
failure modes are showing a customer an upsell for something their plan already
includes, or hiding something they have paid for.

**What I recommend, and it is a modification of §7.3.** Keep LOCKED as an
**authoring** state — the super-admin genuinely needs to choose between "show
this and sell the upgrade" and "hide it", and that choice is a stored business
decision, not a derivation. But **do not store LOCKED as a per-customer
entitlement**. Store the two facts (what the plan grants; what the catalogue
offers and at which plan), and **derive the customer-facing state at the
resolver boundary**, returning it as a computed field so no client ever performs
the join. That gets the ergonomics of a first-class state without the staleness,
and it is what Schematic and Stigg both do in effect.

Concretely: `addon_plan_state.state` and `plan_feature_entitlements.state` hold
all four values (authoring). `GET company/entitlements` returns a computed
`state` per row (consumption). They are the same vocabulary and not the same
field, and the resolver is the only thing allowed to turn one into the other.

**One rule from Stigg that is easy to skip and expensive to skip.** Their
`AccessDeniedReason` enum has fourteen values, and they fall into four groups:
not sold to them (`NoFeatureEntitlementInSubscription`, `NoActiveSubscription`);
sold but exhausted (`RequestedUsageExceedingLimit`, `BudgetExceeded`,
`InsufficientCredits`); sold then taken away (`Revoked`); and **misconfiguration**
(`FeatureNotFound`, `FeatureTypeMismatch`, `CustomerNotFound`, `Unknown`).

**The fourth group must never render as a paywall.** We are unusually exposed
here: `entitlement_key` is a free-text box today (§4.3), two of eleven rows
populate it, and a typo is indistinguishable at the resolver from "this plan
does not include it". Without an explicit misconfiguration bucket, our first
typo shows a paying customer "Upgrade to unlock" for something they already
bought. `resolve()` must return `reason = 'MISCONFIGURED'` for an unresolvable
key, the UI must render that as an error state, and it must alert us — not the
customer.

---

## 8. Rate limiting and abuse

### 8.1 The threat here is not the threat on a sign-up form

A public sign-up route faces **volume from many identities**: enumeration,
credential stuffing, free-tier abuse. Per-IP, low, fixed, and a false positive
costs one retry. That is what the existing 10/min middleware is for and it is
the right instrument for that job.

An authenticated admin route faces something different:

| Risk | Why a per-IP request limit does not address it |
|---|---|
| **A stolen or leaked admin token** | The attacker makes *few* requests. One `retire` is enough. A rate limit set to catch that would stop a working admin |
| **An automation bug** — retry loop, double-submit, a script | Volume, yes — but from a *legitimate* identity and IP. Per-IP either throttles the whole office or is set so high it never fires |
| **Accidental mass mutation** — a bulk verb on the wrong product line | **One request.** No rate limit of any kind can see it |
| **Catalogue exfiltration** | Bounded by page size, not request count |

Admins also sit behind a small number of office IPs. A per-IP limit therefore
throttles the team collectively or does nothing. **Bucket on `admin_uuid`.**

### 8.2 What is actually deployed, and three things wrong with it

`src/middlewares/RateLimit.ts` is 34 lines: `express-rate-limit@8.7.0`,
`windowMs: 60_000`, `max: 10`, `standardHeaders: true` (draft-6, so
`RateLimit-Limit/Remaining/Reset` plus `Retry-After` are returned — good), a
custom 429 handler. `AppRateLimit` is the same shape at 140/min and is the
global `/api` gate (`app.ts:165`), excluding `/api/payment/*`.

**W1 — Fixed window, in-process memory, and the API runs clustered.**
`MemoryStore` keeps plain `Map`s in the process. Production runs **pm2 cluster
mode with 2 instances** (`docs/people-roles-audit-2026-09-09/appendix-a-delta.md:20`;
the code knows it — `app.ts:366` gates crons on `NODE_APP_INSTANCE`), and
`docs/mcm-gap-audit-2026-09-08/P1-BUILD-BRIEFS.md:235` records a possible third
writer on another box against the same database. So the effective limit is
`10 × N` per window with `N ≥ 2`, and it resets to zero on every `pm2 reload`.
An in-memory limiter across a cluster is not a limit; it is a suggestion.

**W2 — The key resolves to Cloudflare, not to the caller.**
`app.ts:163` sets `trust proxy = 1`. The chain is Cloudflare → nginx → node, and
nginx sets `X-Forwarded-For $proxy_add_x_forwarded_for`
(`ucaas-lb.conf:213,244,308`), so node sees `XFF: <visitor>, <cf-edge>` with
`remoteAddress = 127.0.0.1`. Trusting exactly one hop yields **the Cloudflare
edge IP**. The 10/min bucket is therefore shared by every visitor behind the
same Cloudflare PoP. The rest of the codebase gets this right —
`CommonHelper.getClientIp:2285` reads `cf-connecting-ip` first — so the fix is
known and local. **This is an inference from code plus config, not a probe;
somebody should confirm it with a request before acting on it**, but if it holds
it makes the current limiter simultaneously too loose per attacker and too tight
per region.

**W3 — One shared counter across eight unrelated routers.**
`RateLimit` is a single module-level instance imported by `authRoute`,
`validatorRoute`, `Admin/index`, `didRoute`, `inviteRoute`, `paymentRoute`,
`videoRoute`, `logRoute`. One 10/min budget spans `/api/login`,
`/api/forgot-password`, `/api/validator/account` and `/api/admin/login`
together. A user who mistypes a password twice and then tries a password reset
is competing with themselves.

Two conventions in the existing code are worth copying rather than reinventing:
`logRoute.ts:25` puts `auth` **before** `RateLimit` so a stranger cannot burn a
legitimate user's quota; `authRoute.ts:181` puts the captcha guard before it so
a captcha failure does not consume quota. Neither is applied consistently; both
should be, on admin routes, always.

### 8.3 Proposal — the limits

**Reads: cap the page, not the rate.**

| Endpoint | Control |
|---|---|
| `admin/addon/list`, feature list, grid read | **No per-request rate limit.** `length` capped at 200 (currently unvalidated beyond "string or number"), and a concurrency cap of ~4 in-flight per admin |

The abuse here is data volume, not request count, and capping the page bounds
the damage without touching normal use. A read limit is how you make an admin
console feel broken — and a console that feels broken during an incident is
itself an incident.

**Writes: per admin, generous, and shaped by what a human can actually do.**

| Endpoint class | Limit (per `admin_uuid`) | Reasoning |
|---|---|---|
| `addon/create`, `addon/update`, `price/set` | 60 / min | A person cannot author faster than one a second. Invisible in use; a retry loop stops inside a minute |
| `plan-state/set` (one cell) | 120 / min | Clicking cells is the fastest legitimate action in the module |
| `plan-state/set-bulk` | **10 / min, and ≤ 500 cells per call** | The one call that writes thousands of rows. **The cell cap matters more than the rate** |
| `addon/retire`, any Q1–Q3 action | 5 / min | Destructive. Nobody legitimately does six in a minute |
| Failed auth on any admin route | 10 / 5 min per **true** IP, and lock the admin after 5 | The one genuinely public-shaped surface here |

### 8.4 Three things an admin API needs that a public one does not

**1 — Idempotency keys on every write. This is worth more than every limit above.**
There is **no inbound idempotency anywhere in the API** — no `Idempotency-Key`
handling, no dedupe table. The only idempotency keys in the codebase are
*outbound* to Stripe (`AddonRenewal.ts:104`, `CronController.ts:379`). Meanwhile
D4 means a retried `upsert` whose body lost `plan_overrides` **destroys every
override on that add-on**. A rate limit does not prevent a double submit; it
just slows it down. `Idempotency-Key` header, response stored 24 h, same key
returns the same result. It is also the only thing that makes a bulk write safe
to retry after a gateway timeout, and the API's 120-second nginx read timeout
(`ucaas-lb.conf`) makes that a real scenario.

**2 — A write budget, not only a rate.** A daily cap on *rows mutated* per
admin (start at 5,000) with an alert at 50%. A rate bounds speed; a budget
bounds damage. An attacker who knows the rate limit simply waits.

**3 — Alert rather than block, by default.** For an admin API the correct
reaction to "this looks unusual" is *tell someone*, not *refuse* — because
refusing a legitimate super-admin mid-incident is its own outage. Alert on:
first write from a new IP or ASN for that admin; any `set-bulk` over 100 cells;
any retire; any price change over threshold; any write outside that admin's
usual hours. Block only on the hard limits in §8.3.

### 8.5 What it does NOT need

- **No captcha on an authenticated admin route, ever.** Captcha establishes that
  a human is behind an anonymous request. Behind an authenticated session it
  establishes nothing and costs a working admin time exactly when they can least
  afford it. (Note `AdminController.login:129` already calls
  `CaptchaService.validateRequest` on the *login*, which is correct and is a
  different thing.)
- **No per-IP limit as the primary control** (§8.1, W2).
- **No aggressive read limits** (§8.3).
- **No global limit shared across admins.** One busy admin must not throttle
  another — which is precisely what W3 does today.

### 8.6 Which layer, and what to build on

**Three layers, three jobs.**

1. **nginx** — connection and body limits. `client_max_body_size` is already
   50 M; a `limit_conn` zone is cheap. There is **no `limit_req_zone` or
   `limit_conn_zone` anywhere in the API's nginx config**, and the edge already
   knows the true visitor IP (`$http_cf_connecting_ip` is used by two existing
   maps, for the api-docs gate and the admin-portal allowlist). So nginx is the
   cheapest place to get a **correctly-keyed** per-IP floor, and it is immune to
   W1 and W2 by construction. Put the failed-auth limit here.
2. **Application** — the per-admin rate and budget. Only this layer knows the
   actor.
3. **Domain / database** — the §5.3 invariants. A rate limit is a speed bump; a
   constraint is a wall. "You may not lower `max_qty` below a held quantity" must
   be enforced where the write happens, because a limit only slows an attacker
   to the *permitted rate of doing the wrong thing*.

**Do not build a new limiter. Extend `SecurityActionGuard`.**
`src/middlewares/SecurityActionGuard.ts:85` already builds a typed context
(`scopeType: "user"|"company"|"ip"|"device"|"card"|"phone"|"system"`,
`scopeValue`, `userUuid`, `companyUuid`, `payload`) and calls a **separate
security-api microservice** (`SECURITY_ALERT_API_URL`, default
`http://127.0.0.1:3022/api/v1`) to evaluate it. Rules, blocks, recipients and
block-releases are already admin-manageable via
`/api/admin/alerts/{rules,recipients,:uuid/release-block}`
(`Admin/alertRoute.ts:11`). Exactly one guard uses it today —
`signup_attempt_velocity` (`authRoute.ts:80`) — and admin-login failure counting
already routes through the same service.

A new rule key `admin_action_velocity`, scoped `"user"` on the admin uuid, plus
`createSecurityActionGuard` on the admin routers, gets: **cross-process state**
(fixes W1), **the right key** (sidesteps W2 entirely — an admin uuid is not an
IP), operator-tunable thresholds without a deploy, temporary blocks with
`retry_after_seconds`, and the alerting pipeline §8.4's rule 3 needs. None of
that is available from `express-rate-limit`'s MemoryStore.

Caveat: it **fails closed with 503** when the engine is unreachable
(`SecurityActionGuard.ts:122`). On a sign-up route that is the right call. On an
admin console during an incident it may not be — this needs a deliberate
decision, and an admin-specific guard that fails *open* and alerts is defensible
where a customer-facing one is not.

**If `SecurityActionGuard` is judged too heavy**, the fallback is
`rate-limit-redis` against the Redis that is already there — `ioredis` is a
production dependency, `REDIS_HOST/PORT` are configured, and the captcha memo
(`authRoute.ts:126-146`) is the connection pattern to copy (`lazyConnect`,
`enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, silent local fallback).
`rate-limit-redis` is not currently installed, so that is a new dependency
rather than a config change.

**And a deployment caution that outranks all of the above.** The live API tree
is **dist-only** — 490 compiled `.js` files, no `src/` on 104
(`docs/RECOVERY-PLAN-181.md:193`). `backend-patches/signup-v2/README.md:56`
documents that a rebuild from source **silently reverts dist patches**, and
`app.ts:169` carries a comment about a webhook-exclusion fix that exists only in
the running dist. Any limiter added to `src/` alone will not reach production,
and a rebuild to deploy it may remove protections currently running. Ship it the
way the existing patches ship, or port the outstanding dist patches first.

### 8.7 Response shape

Return `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` and
`Retry-After` (the existing middleware already does; keep it). **And surface
remaining budget in the console before the limit, not as a raw 429 after it.**
A limit the UI cannot see is a limit the UI retries into.

### 8.8 One finding to hand to whoever owns security

D7 — `sort_col` is an unconstrained string reaching
`order: [[sort_col, sort_dir]]`. Whitelist it against the column list. It is not
this design's to fix, but it is on this module's endpoint, behind a guard that
does not check a role, on a 30-day unrevocable token.

---

## 9. Responsiveness and the UI

### 9.1 The `@config` question, with numbers

`admin-portal/src/index.css` starts `@import "tailwindcss";` (v4, via
`@tailwindcss/vite`) and contains **no `@config` directive**, so
`tailwind.config.ts` is never loaded. `docs/plans-module-ui-audit.md` verified
this against the production bundle rather than inferring it: the built CSS
contains `@media(min-width:40rem/48/64/80/96rem)` — Tailwind's own defaults —
and **zero** `.xs\:` or `.xxl\:` rules.

I counted the usages in `admin-portal/src`:

| Variant | Usages | Today | With `@config` | Effect of enabling |
|---|---|---|---|---|
| `xs:` | **146** | dead | 280px | starts firing |
| `xxl:` | **65** | dead | 1600px | starts firing |
| `sm:` | **253** | 640px | 768px | **stops firing on 640–767** |
| `md:` | **96** | 768px | 1024px | **stops firing on 768–1023** |
| `lg:` | **116** | 1024px | 1280px | **stops firing on 1024–1279** |
| `xl:` | **91** | 1280px | 1500px | **stops firing on 1280–1499** |

**211 classes switch on; 556 working classes change timing.** In one commit. In
a repo with, per `docs/WORKING-AGREEMENT.md` §9, **no GitHub Actions, no
Playwright, no Cypress** — no way to detect the regressions.

**The previous agent was right and I am not overruling them.** *"Switching 225
dormant classes on and moving every breakpoint in the console at once is a
separate, deliberate change that needs its own regression pass."* That is
correct, and the 556 number is the part that makes it correct — the dead classes
are the visible half of the problem and the smaller half.

**But "do not enable it" is not a plan**, because 211 dead classes that look
like working code keep attracting more: every future file will use `xs:` because
it is in the config and in the surrounding code. The debt compounds silently.

### 9.2 What to do instead

`tailwind.config.ts` extends exactly two keys: `screens` and `colors`. The
colours are **already duplicated** into `@theme` in `index.css` (`--color-primary:
#009fc9` matches `primary.DEFAULT`). So enabling `@config` would add *nothing
but the screens map* — which is precisely the dangerous half. That asymmetry is
what makes a targeted fix possible.

**Move 1 — add only the two missing breakpoints, additively, in CSS.** In the
existing `@theme` block:

```css
--breakpoint-xs: 280px;
--breakpoint-xxl: 1600px;
```

280 and 1600 do not collide with 640/768/1024/1280/1536, so this is purely
additive: 211 dead classes come alive, **556 live ones keep their current
timing**. It is the only part of the config change with no moving parts.

**The catch, stated plainly.** Those 211 classes have never run. The risk is
*bounded* — a class that has never applied can only add behaviour at widths
where nothing applied before, and every one sits in a ladder with a working rung
above it — but it is not zero, and they were authored for a `sm:`=768 world. A
ladder `xs:p-1 sm:p-2` was meant to give p-1 on 280–767; it will now give p-1 on
280–639 and p-2 from 640. That is *closer* to the intent than today (where
280–639 gets nothing at all) but it is not the intent. So: make this move with a
screenshot comparison at 360 / 768 / 1024 / 1440 across the ~20 files that hold
those classes. Not blind.

**If even that is too much**, the proven alternative is the previous agent's:
keep `min-[1600px]:` as the `xxl:` replacement, and add a base rung per screen
as each is touched. Slower, zero blast radius, already shipped once.

**Move 2 — never write a ladder without a base rung.** This is the actual root
cause, and it is not the config. A ladder `xxl: xl: lg: md: sm: xs:` with no
unprefixed class has *nothing* below its lowest live breakpoint. The measured
19px input at 360px was a missing base rung: had `xs:` worked, the same ladder
would still have been broken below 280px. Make it a review rule; make it a lint
rule if one can be found.

**Move 3 — stop the config lying.** Either delete `tailwind.config.ts` or put a
header comment on it saying it is not loaded. A plausible-looking config with no
effect is how the next agent loses a day.

### 9.3 What the add-ons screens must do at each width

**The table does not currently scroll — it crushes.** `CommonTable/index.tsx:242`
renders `<table class="border-collapse table-auto w-full">` inside an
`overflow-auto` div with a **fixed pixel height and no `min-width` on the
table**. `w-full` + `table-auto` makes the table shrink to its container, so at
360px eight columns compress to roughly 45px each; `overflow-auto` engages only
when cell content refuses to wrap. Either outcome is unusable, and "add
`overflow-x`" is not the fix, because —

**Rule: a table of money must never scroll horizontally on a phone.** Scrolling a
price table is how a reader loses track of which row a number belongs to.

| Width | List | Drawer | Plan strip | Price / override table |
|---|---|---|---|---|
| **360** | **Cards, not a table.** Name + key; price; state chips; action menu top-right. Three facts, not eight | Full width (see below) | Vertical stack, one plan per row, full-width segmented control under the plan name | **One card per row.** Label and value adjacent, currency always rendered (`$12.00 USD`), numbers right-aligned within the card. No scroll, no squeeze |
| **768** | Table returns, reduced: Name, Price, Status, Action. Key / Per / Sale channel / Ladder collapse into an expandable row. **Hiding a column beats shrinking it** — a 60px "Purchasable" showing `No - not so…` is worse than no column | Full width or near it | 2–3 plan cards per row, wrapping | Same table, fewer columns, expandable rows |
| **1024** | Full table | 60% ≈ 614px. The `sm:grid-cols-2` form grids work here | Horizontal, scrolling past ~6 plans, plan names sticky, ladder order preserved | Full table |
| **1440** | Full table, content capped at `max-w-[1400px]` — already present in `AddOns/index.tsx:39`, keep it | 60% ≈ 864px | Horizontal, all plans visible | Full table. **The read-only comparison matrix (§4.4) becomes viable here and only here — do not offer it below 1024** |

### 9.4 Three specific fixes the add-ons screens need today

1. **The drawer passes `width: "60%"`** (`AddOns/index.tsx:60`). 60% of 360px is
   216px. `docs/plans-module-ui-audit.md` defects #3 and #5 fixed exactly this
   class of bug in `SideDrawer` with `min(100%, max(<width>, 22rem))` and
   `max-sm:w-full!`. **Confirm the add-on drawer inherits that fix**, because it
   passes a percentage the same way the plan drawer did.
2. **`UpsertAddOn.tsx` still uses `h-[calc(100vh-8rem)]` on its form.** That was
   the *workaround* for UI-audit defect #7 (a content box measured against the
   viewport inside a parent that is the viewport minus a margin, leaving a dead
   white strip under every drawer footer). The parent was fixed to measure
   against itself; the workaround should become `h-full`, as `AddPlanDrawer`'s
   did.
3. **The bulk-verb row in §4.4 must wrap, not scroll,** and must never be the
   only way to reach a state. At 360px the verbs stack; each plan card still
   carries its own control.

---

## 10. Migration

Each phase is independently stoppable and each says what "stop here" leaves you
with. The order is driven by one constraint, which §10.4 states.

### 10.1 The phases

**Phase 0 — reconcile source and production. Nothing behavioural.**
The `fax` row exists only as a deployed SQL patch
(`backend-patches/addon-catalogue/02-add-fax-addon.sql`); the migration's seed
block is guarded on the table being empty and no-ops on every already-seeded
system, so a fresh environment built from migrations has **10 rows and
production has 11**. Add an idempotent migration for the 11th. Also reconcile
the two id namespaces (§7.6) — hyphenated vs underscored — before anything
starts resolving them. *Stop here and you have a repo that describes production.*

**Phase A — audit log, dark.** `admin_audit_logs` (§6.2), written from the
existing `upsert` / `delete` / `change-status` handlers. Nothing reads it.
Zero behavioural risk, and every later phase is safer for it.
*Stop here and you have the single most missing thing today: a record of who
changed what.*

**Phase B — split price from add-on, read-compatible.** Create `addon_price`;
backfill one row per add-on from the current `price`/`setup_fee` with
`effective_from` = `created_at` (or epoch, **labelled as unknown** — a guessed
date in a billing table is worse than a null). **Keep `addon_catalogue.price` and
write both.** Add `company_addons.addon_price_uuid`, nullable, backfilled only
where a single price row makes it unambiguous and left NULL where it does not.
Every existing reader keeps reading the old column. *Stop here and you have
price history going forward, with no reader changed.*

**Phase C — the consistency job, dark. This is the gate on everything after it.**
A read-only nightly report, three questions:
- **(i)** every company whose `company_addons.unit_price` differs from the
  current catalogue price, grouped — *the "who is on an old price" answer nobody
  has today*;
- **(ii)** every company holding an add-on their plan marks `NOT_AVAILABLE` —
  *the exact size of the promise the purchase path is not keeping (D1)*;
- **(iii)** every `entitlement_key` in `addon_catalogue` that does not resolve
  to a real feature leaf, and every `company_addons` row whose `unit_price`
  disagrees with its own `addon_price_uuid` (**that is D2, made visible for the
  first time**).

Output is a report. Nothing is enforced. **If (ii) is non-empty, overrides
cannot be enforced without taking something away from a live customer**, and
(ii) *is* the list of people to deal with first. *Stop here and you know the
blast radius of every later phase.*

**Phase D — the portal stops hard-coding prices. This phase must precede F.**
See §10.4. The change itself is small: `add-ons/index.tsx:222` already receives
`price`, `setup_fee` and `per` from `GET /api/company-addon/catalogue` and
discards them. Stop discarding them; render what the API returns. Also fix the
other three surfaces that print `CATALOGUE_ADD_ONS` directly
(`plans-pricing/index.tsx:358`, `plan-comparison.tsx:365`, `statement.ts:316`)
and the stale copy on two of them that still says add-ons cannot be bought and
to *"speak to your account manager"*.

No override logic yet — the API returns the flat catalogue price, which is what
the array says, **so nothing visibly changes**. That is the point: move the
source of truth *while the two sources still agree*. It is the only moment this
change is free. Keep the array as a failed-fetch fallback for one release, then
delete it. *Stop here and the customer's screen and the customer's bill finally
come from the same place.*

**Phase E — `quote` learns overrides, in report-only.** `quote` computes both
the old (flat) and the new (override-aware) answer, **returns the old one**, and
logs every disagreement with company, plan, add-on and both prices. `buy` is
untouched. Run for a full billing cycle and read the log. Per the companion
document's Phase 4 reasoning, which I adopt: *if the log is not empty, the
catalogue is wrong, not the customers.* *Stop here and you have a measured,
unenforced answer.*

**Phase F — `quote` and `buy` honour overrides.** Only after E's log is empty or
every entry explicitly decided. Because the portal now renders from `quote`
(Phase D), **the screen and the charge move together by construction** — there is
no window in which they can disagree. This is the phase where a
`NOT_AVAILABLE`/`HIDDEN` add-on actually becomes unbuyable: a **tightening**,
and the only phase that can refuse something that previously worked.

**Phase G — lifecycle and the new authoring screens.** `DRAFT/ACTIVE/RETIRED`
replaces `A`/`D`; `sale_channel` replaces `purchasable`+`reason`; the drawer
loses its per-plan section to the ladder strip; `entitlement_key` becomes a
picker; the cross-row validations (§5.3) land. Super-admin-facing only.
Mapping: `A → ACTIVE`, **`D → RETIRED`, not DRAFT** — a deactivated add-on may
have holders, and DRAFT must never have holders.

**Phase H — role enforcement and blast-radius confirmations.** Enforce
`Admin.role` (D6), then §6.4's Q1–Q3 typed confirmations and notifications.

**Two things that are not phases and should be scheduled independently**, because
they are defects rather than steps on this path:
- **D2** — `recordShape` re-reading the price at webhook time. Take
  `unit_price`/`setup_fee` from the intent metadata that `buy` already writes
  (`CompanyAddonController:184`). One line, and it stops charged and recorded
  prices diverging. Do it as soon as Phase C can measure whether it has already
  happened.
- **D4** — `upsert`'s unconditional `AddonPlanOverride.destroy`. Make the
  destroy conditional on `plan_overrides` being *present* in the body, not
  merely non-empty, and add the idempotency key (§8.4).

### 10.2 Ordering, at a glance

```
0 ─ reconcile          (repo == production)
A ─ audit log, dark    (who did what)
B ─ price rows         (history; both columns written)
C ─ consistency job    (blast radius)  ◀── GATE
D ─ portal reads API   (one source of truth)  ◀── MUST precede F
E ─ quote, report-only (measured disagreement)
F ─ quote+buy enforce  (the tightening)
G ─ lifecycle + screens
H ─ roles + four-eyes
```

A, B and 0 are independent of each other and can run in parallel. C needs B.
D is independent of B/C and should start immediately — it is the longest lead
time and the hardest ordering constraint.

### 10.3 What must be true before `quote`/`buy` honour overrides

The explicit question. Seven conditions:

1. **Phase D is done** — the portal renders prices from the API, not from
   `CATALOGUE_ADD_ONS`. **Non-negotiable; §10.4.**
2. **Phase C report (ii) is empty, or every company on it has been individually
   decided** — grandfathered, migrated, or contacted. Enforcement must not be
   the mechanism that *discovers* who is affected.
3. **Every `addon_plan_overrides` row has been reviewed by a human since it was
   written.** They were authored against a UI that promised they did something;
   they have never once had an effect. Treat them as unverified input, not as
   configuration.
4. **`quote` and `buy` resolve through one function** (§7.4). Two paths, two
   chances to diverge, and a quote that disagrees with its own buy is worse than
   either being wrong.
5. **The refusal has a defined customer-facing response** — an error code and a
   sentence — agreed *before* it can fire. "It just fails" is what happens when
   you enforce first and write the copy afterwards.
6. **Phase A's audit log is running**, so the first enforced refusal traces back
   to the override row and the admin who wrote it.
7. **Rollback is a config flag, not a deploy.** Given that the live tree is
   dist-only and a source rebuild silently reverts dist patches (§8.6), a
   rollback that requires a build is not a rollback. Enforcement must be
   switchable off in seconds.

### 10.4 Why D must precede F — and what is already true

The brief's warning is right and the situation is one step worse than stated.

Today: the add-ons card shows `$12` from `product-plans.ts:465`. The buy dialog
shows whatever `POST /api/company-addon/quote` returns
(`addon-purchase.ts:94`). **Those already have different origins, and nothing
reconciles them.** An admin editing the price in the super-admin portal today
changes what is *charged* and does not change what the Add-ons card, the
plans-pricing page, the plan-comparison table or the example statement
*display*. The divergence is live; it is simply constant, so it looks like
consistency.

Now add overrides to `quote` without doing Phase D. The card still says `$12` to
everybody. The dialog says `$12`, or `$0`, or refuses — **depending on the
viewer's plan.** The mismatch stops being a constant and becomes a function of
who is looking.

That is the whole argument. A constant mismatch is a bug someone reports once
and you fix once. A plan-dependent one is a support case that cannot be
reproduced, because the person reproducing it is on a different plan.

And Phase D is *cheap right now*: the API already sends the price and the client
already throws it away (`add-ons/index.tsx:222`). It will never be cheaper than
while the two numbers still agree.

---

## 11. What I could not verify, and what would change if it is wrong

Written down so nobody has to guess later, and so nobody cites this document for
something it does not know.

**Dialpad's internal super-admin / back-office is not publicly documented.** I
did not look for it and nobody should infer it. Everything here about Dialpad is
their *customer-facing* admin (Office → Licences → Preferred Add-ons) and their
public pricing matrix. Their back-office may be nothing like this. Where this
document reaches beyond that — lifecycle, audit, four-eyes — it is reasoning
from first principles and from the other vendors, **not** from Dialpad.

**The Cloudflare-edge keying (§8.2, W2) is inferred, not probed.** It follows
from `trust proxy = 1` plus nginx's `X-Forwarded-For $proxy_add_x_forwarded_for`
plus a Cloudflare front. One authenticated request logging `req.ip` settles it.
**If it is wrong**, the existing 10/min per-IP limit is roughly correct for its
routes and §8.6's "nginx is the cheapest correctly-keyed layer" argument
weakens — but nothing about the *per-admin* proposal changes, because that never
depended on the IP.

**The third pm2 writer is unidentified.** `P1-BUILD-BRIEFS.md:235` records
`mcm-ucaas3` also running an instance against the same database and says the
third writer was never found. **If there are three rather than two**, the
in-memory limiter is looser still and any counter-in-MySQL fallback needs to
handle three writers. It does not change the recommendation, only its urgency.

**Whether a cancelled add-on keeps working until the next renewal** (§3.3) is
read from code, not observed. Cancel one on a test company and watch. Changes
nothing here either way; it should simply not stay unknown.

**Whether `addon_plan_overrides` currently holds any rows at all, and how many
companies are on old prices**, I did not measure — that needs a production
database read and this task is analysis-only. **Phase C exists to answer exactly
this**, and Phase F cannot be scheduled until it has. If report (ii) turns out
large, Phase F stops being a tightening and becomes a commercial decision.

**The exact plan count and ladder shape.** §4.4's claim that 11 add-ons × N
plans is a strip rather than a matrix depends on N. It holds comfortably for
N ≤ ~12. **If the platform has 30+ plans across many product lines**, the strip
needs to group and collapse by product line, and the bulk verbs become more
important, not less — but the argument that a *policy* is the interface and the
cells are its rendering survives at any N.

**The 60-second catalogue cache and its silent failure mode** (`CACHE_MS`,
`refreshFromDb` swallowing errors and falling back to
`LEGACY_SEED_ADDON_CATALOGUE`) — I have read the code but have not observed a
refresh failure. **If the fallback can serve the hard-coded seed to live
quotes**, that is a second, independent price-divergence path and belongs in
Phase C's report.

**Chargebee's full multi-level resolution algorithm could not be read.** The
`apidocs.chargebee.com` page for `subscription_entitlements` carries the
headings *"Without entitlement overrides"*, *"With subscription-level
entitlement override"* and *"With other entity-level entitlement overrides"* —
plainly the complete precedence algorithm — but the bodies are
JavaScript-rendered and survived neither a plain fetch, the reader proxy, nor
the EU mirror. **This is the single most relevant external gap for §7.4.** We
have their top-level rule (subscription beats catalogue) from their non-API
docs site, but not the tie-break *among* entity-level overrides. Anyone with a
browser should read those three sections. **If Chargebee's tie-break turns out
to contradict §7.4's most-specific-wins for `state`**, it is worth knowing, but
it would not change the recommendation: §7.4's divergence is argued from our own
suspension and jurisdictional requirements, not from their authority.

**"Stripe does not enforce access" has no quotable Stripe sentence.** The claim
is sound — the API is read-only, there is no callback, no proxy, no SDK gate,
and the docs consistently say *"your application should activate the features…"*
— but no explicit disclaimer exists. Do not cite it as a direct Stripe
statement. (Also: `docs.stripe.com/billing/entitlements` repeatedly served
French to automated fetches; the API-reference pages served English. Re-check
any verbatim quote from the billing page before it goes in front of the owner.)

**Zuora's `SubscriptionProductFeature` / `ProductFeature` field lists** — the
detail that a per-rate-plan feature association only materialises at
*subscription* time via `RatePlanId`, rather than in the catalogue — comes from
search snippets, not a direct read (`docs.zuora.com` serves a
browser-compatibility interstitial; `knowledgecenter.zuora.com` object URLs
301 to a landing page). The shape was consistent across independent snippets.
**If it is wrong**, Zuora becomes a closer analogue than §7 assumes; as read, it
is the outlier and the least applicable of the four.

**Schematic's `Rule.Priority` semantics.** The field exists and is typed
`int64`; how it orders evaluation is not documented in the package. Our
resolver does not depend on it.

**`Admin.access_permissions`** — a free-form JSON column that no code reads.
Whether it was intended to be the permission model, and whether anything
populates it, I could not determine. It should be checked before §6.4's role
work designs a parallel one.

**Nothing in this document has been reviewed.** It is OPEN. Per
`docs/WORKING-AGREEMENT.md` §3, the author does not mark their own work
CONFIRMED.

---

## Sources

The vendor citations this design rests on are collected in
`docs/plans-and-addons-structure.md` §Sources (16 URLs, each with the claim it
supports) and are not duplicated here. The ones this document leans on directly:

| Claim | Source |
|---|---|
| Separate the thing from its price (§2.1, §2.3) | `https://docs.stripe.com/products-prices/how-products-and-prices-work` |
| Gate on a stable `lookup_key`, never a plan (§7.3); catalogue edits are not retroactive (§7.2) | `https://docs.stripe.com/billing/entitlements` |
| `active: false` stops new attachment, leaves existing alone; no DELETE on a Feature (§3.1) | `https://docs.stripe.com/api/entitlements/feature/object.md` |
| An active entitlement carries five fields and no state (§7.7) | `https://docs.stripe.com/api/entitlements/active-entitlement/object.md` |
| Add-ons are a sibling catalogue, not a plan field (§4.1) | `https://www.chargebee.com/docs/billing/2.0/product-catalog/addons` |
| Feature value types Switch/Quantity/Range/Custom; Draft→Active→Archived; assign before activating (§2.5, §3.1, §3.2) | `https://www.chargebee.com/docs/billing/2.0/entitlements/feature-management`, `.../features-overview` |
| Subscription beats catalogue; `is_overridden` + `components` as provenance (§7.4) | `https://www.chargebee.com/docs/billing/2.0/entitlements/subscription-entitlements`, `https://apidocs.chargebee.com/docs/api/subscription_entitlements` |
| Overrides are time-boxed: `effective_from` + `expires_at` (§7.3) | `https://apidocs.chargebee.com/docs/api/entitlement_overrides` |
| Most-generous-wins; an override cannot reduce a plan grant (§7.4) | `https://docs.schematichq.com/feature-management/overrides` |
| Flags are always boolean; the `RuleType` source enum; `CheckFlagResult` (§7.4, §7.7) | `https://docs.schematichq.com/developer_resources/concepts`, `https://pkg.go.dev/github.com/schematichq/schematic-go/rulesengine` |
| Maximum value across all four entitlement sources (§7.4) | `https://docs.stigg.io/faq/entitlements-and-usage/entitlement-calculation-in-stigg` |
| `AccessDeniedReason` — the fourteen values, and the misconfiguration group (§7.7) | `https://node-sdk-docs.stigg.io/enums/accessdeniedreason` |
| Ordered first-match evaluation, five steps (§7.4) | `https://launchdarkly.com/docs/sdk/concepts/flag-evaluation-rules` |
| `granted_by` as provenance; entitlements linked to recurring products (§7.4) | `https://docs.recurly.com/docs/entitlements` |
| Rate plans price, features describe; Feature `Status: Active/Inactive` (§3.1) | `https://docs.zuora.com/en/zuora-billing/set-up-zuora-billing/build-product-and-prices/basic-concepts-and-terms/product-catalog-concepts` |
| Lock copy must match upgrade-page copy (§7.3, §7.6) | `https://thegood.com/insights/saas-upgrades/` |
| The four-state cell vocabulary, 114 rows (§7.1, §7.2) | `https://www.dialpad.com/pricing/` |

Everything about **our own system** in this document was read from
`/root/UCAAS/mcm-repos/default-api`, `/root/UCAAS/mcm-repos/admin-portal`
(read-only; never checked out, stashed or staged) and `/home/ucaas/mcm-adnan`,
on 19 September 2026, with file and line references given inline.
