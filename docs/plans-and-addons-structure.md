# Plans, Add-ons and Entitlements — the structure

Written 19 September 2026. **Status: OPEN — a proposal, not an agreed design.**
Nothing here has been built, merged or deployed. It is written to be argued
with.

---

## In plain English, before any of the detail

Today a super-admin has two separate screens: one for **plans** (what a customer
buys) and one for **add-ons** (extra things a customer buys on top). What they do
not have is the screen the owner actually asked for: one place to say, feature by
feature, **what each plan gets**.

There are four sensible answers for any one feature on any one plan, and the
system can only express three of them:

1. **Included** — it comes with the plan, at no extra cost.
2. **Sold as an add-on** — not in the plan, but the customer can buy it.
3. **Present but locked** — the customer can see it and is told which plan has
   it, but cannot use it yet.
4. **Hidden** — the customer never sees it at all.

The missing one is number 3, and it is the one that sells upgrades. Everything
below is about adding it without disturbing anything that is already running.

Two answers that sound contradictory but are not:

- **For us, authoring stays two screens** (plus a new third one).
- **For the customer, it becomes one screen.**

A customer does not care that "call recording" is a plan feature and "extra
numbers" is a separate product. They see one list. We need them apart because
they have different lifecycles; they need them together because it is one
question: *what can I do, and what would it cost to do more?*

---

## 1. What we have today, verified

Read from `/root/UCAAS/mcm-repos/admin-portal` and the live API, 19 Sep 2026.

| Thing | Where | State |
|---|---|---|
| Plans module | `src/components/Plans/` — `route.ts`, `schema.ts`, `action.ts`, `index.tsx`, `AddPlanDrawer.tsx` | Live |
| Add-ons module | `src/components/AddOns/` — a **sibling** module with its own `route.ts`, `schema.ts`, `action.ts`, `index.tsx`, `UpsertAddOn.tsx` | Live |
| Add-on endpoints | `admin/addon/list`, `/upsert`, `/delete/{uuid}`, `/change-status/{uuid}/{status}` | 404 until the `addon-catalogue` patch reached production 19 Sep; now answer 401 unauthenticated |
| `addon_catalogue` | Database | 10 seeded rows |
| `addon_plan_overrides` | Database | Exists. Tier-conditional pricing |
| `CompanyAddonController.quote` / `.buy` | API | **Do not consult `addon_plan_overrides`.** Agreed as Phase 2 |
| Feature flags on a plan | `plans.features` JSON → `features.plan_features.*.access.*` | Nested JSON blob, read by `AddPlanDrawer` and `Features.tsx` |
| Quote-only plans | `plans.billing_model = 'QUOTE'` | Live. No price is published; the card says "Talk to sales" |

Three things the existing code already gets right and that this proposal keeps:

- `AddOns/constant.ts` already has an **`OverrideStateOptions`** enum with three
  states — `ADD_ON`, `INCLUDED`, `NOT_AVAILABLE` — and `UpsertAddOn.tsx` already
  draws a per-plan override table. The join object exists. It is three states
  short of one, not absent.
- `addon_catalogue` rows already carry **`entitlement_key`** and **`grants`**.
  That is the right shape (see §3.2) and it is already there, unused.
- `billing_model = QUOTE` is our equivalent of Dialpad's plan-level `hidePrice`
  flag. "Contact sales" is already a catalogue property here, not a code branch.

And one thing our own spec already says, which this proposal has to answer to:

> `docs/billing-plan-spec.md`, line 261: *"**Modules and Add-ons.** Thin, and
> probably one screen rather than two."*

---

## 2. What the reference products actually do

All quotes are verbatim. URLs are given so each can be checked.

### 2.1 Dialpad — their pricing page *is* a four-state feature matrix

`https://www.dialpad.com/pricing/` ships its comparison table as structured JSON.
It contains **114 feature rows**, each `{name, tierOne, tierTwo, tierThree}`. The
distinct cell values across the whole table:

| Cell value | Count | What it means |
|---|---|---|
| `"+"` | 262 | Included in that tier |
| `"Optional Add-on"` | 33 | Not included, **purchasable** |
| `""` (empty) | 15 | Row is rendered, cell is blank — **visible, not available** |
| `"Add-on"` | 9 | Purchasable, separately-licensed SKU |
| `"150"`, `"5 hours"`, `"3 max"`, `"25 max"`, `"1 local number"`, `"Unlimited"` | 18 | A **quantity**, not a boolean |

Real rows:

```
AI Live Coach     | Optional Add-on | Optional Add-on | +
Custom Moments    | Optional Add-on | +               | +
Dialpad WFM       | Optional Add-on | Optional Add-on | Optional Add-on
Internet fax      | Add-on          | Add-on          | Add-on
SFDC Power Dialer | Optional Add-on | +               | +
```

Three conclusions, and they are the backbone of this proposal:

1. **Their cell value is not a boolean.** It is one of *included* /
   *add-on-purchasable* / *blank-but-listed* / *a quantity*. That is the owner's
   four-state question, already answered by the reference product.
2. **`Dialpad WFM` is an add-on on all three tiers.** "Add-on" is therefore
   orthogonal to tier — it is not merely "the thing one rung above you". An
   add-on catalogue cannot be derived from the plan ladder.
3. **Nothing is hidden.** 98 distinct feature keys appear with an empty cell —
   rendered in the same table, cell blank. That includes `SSO (Okta, Azure &
   OneLogin)`, `IVR`, `Call recording`, `Message data export`, `ServiceNow`,
   `High-definition (HD) voice`. A Standard customer is shown, by name, every
   thing Enterprise has that they do not.

Verbatim footnotes from the same payload:

> "Forecast, schedule and track adherence with workforce management, included as
> an add-on"

> "Premium plans include Admin and Reporting APIs. Additional analytics are
> available with respective AI feature add-ons."

Each plan record also carries an explicit **`hidePrice`** boolean; Dialpad
Connect Enterprise has it set, the other eight plans do not. Contact-sales is a
catalogue flag, not a special case in code.

**Honestly stated limit:** `help.dialpad.com` is behind a Cloudflare challenge
and could not be read directly. The admin-console path below is from
search-engine snippets of `help.dialpad.com/docs/add-on-licenses` and
`.../manage-dialpad-license-billing`, not from the rendered article:

> "To purchase an add-on license, head to your Dialpad Admin Settings. Navigate
> to Office, then select Licenses. Navigate to Preferred Add-ons. Beside the
> license you want to add, select Purchase licenses."

> "For companies who are not on a contracted (invoiced) plan, Office Admins can
> schedule license removals from their Admin Settings."

At snippet confidence only: add-ons live on a named shelf — **"Preferred
Add-ons"** — *inside* Office → Licences, i.e. one screen with the plan's seats,
not a separate area. Purchase is self-serve; **removal requires contacting
support**, and contracted accounts are excluded from self-serve change
altogether. Both are policy flags on the account, not conditional UI.

**We have no evidence either way about upgrade teasers inside the Dialpad
product.** Searches for "Available on Pro" / "Upgrade to unlock" strings returned
only third-party pricing blogs. Do not let anyone cite this document as proof
Dialpad shows in-app upgrade prompts. What is solid is the catalogue-level state
model above, which is the part we need.

### 2.2 Stripe — separate the price from the thing; gate on a key, never a plan

`https://docs.stripe.com/products-prices/how-products-and-prices-work`

> "Products define what your business offers, whether that's goods or services.
> Prices define how much and how often to charge for products."

> "If two options appear as different rows on your pricing page, they must be
> different products. If they're the same row billed at a different interval
> (monthly versus annual), they're different prices on one product."

> "Don't attach prices for different tiers to a single product."

`https://docs.stripe.com/billing/entitlements`

> "Entitlements enable you to map the features of your internal service to Stripe
> products. After you map your features, Stripe notifies you about when to
> provision or de-provision access."

> "Provide a name and a unique `lookup_key` for each feature you create. Because
> the `lookup_key` is unique to each feature, you can't reuse it across different
> features."

> "Each object includes the `lookup_key` you defined when creating the feature,
> which you can use to gate access in your application."

Attaching a feature to a product creates a distinct join object:

```
POST /v1/products/{PRODUCT_ID}/features  -d entitlement_feature={FEATURE_ID}
→ { "object": "product_feature",
    "entitlement_feature": { "object": "entitlements.feature",
                             "name": "My feature",
                             "lookup_key": "myinternalfeaturecode" } }
```

> "We recommend you persist these entitlements internally for faster resolution."

Add-ons are not an object at Stripe at all — they are extra subscription items:
`https://docs.stripe.com/billing/subscriptions/multiple-products`

> "If you offer multiple products or want to charge different amounts for the
> same product, you can create a subscription for multiple products. This
> generates a single invoice each billing period."

> "You can only specify a quantity when creating a subscription with a
> `recurring[usage_type]` of `licensed`."

**The one place Stripe is the weaker model:** an active entitlement carries only
`id`, `object`, `feature`, `lookup_key`, `livemode`. **There is no quantity
field.** Stripe cannot express Dialpad's `"150"` or `"3 max"`. We must not copy
that limitation — minutes, numbers, concurrent calls and recording retention are
all quantities.

### 2.3 Chargebee — sibling screens under one catalogue, and a precedence chain

`https://www.chargebee.com/docs/billing/2.0/product-catalog/product-catalog`

> "A product family corresponds to a product or service offering that can have
> multiple plans, addons, and charges."

> "Addons are services or items you offer in addition to a plan, usually on a
> recurring basis."

**Where add-ons are authored**, verbatim UI path from
`https://www.chargebee.com/docs/billing/2.0/product-catalog/addons`:

> **Product Catalog > Addons > + Create Addon**

A sibling tab under one Product Catalog section. Not the same screen as plans —
and not a different part of the app either.

`https://www.chargebee.com/docs/billing/2.0/entitlements/feature-management`

> "Plans, addons, and charges can unlock features. Subscriptions unlock features
> by virtue of the included plans, addons, and charges."

Four feature types: **Switch** (binary), **Quantity** (numeric), **Range**
(min/max), **Custom** (named levels).

`https://www.chargebee.com/docs/billing/2.0/entitlements/managing-item-price-entitlements`

> "When you make changes to entitlement values at the item price point level,
> those modifications are applied, taking precedence over entitlement values at
> the item level."

`https://www.chargebee.com/docs/billing/2.0/entitlements/subscription-entitlements`

> "Entitlements assigned at the subscription level take precedence over
> entitlements assigned at the product catalog level."

So Chargebee's chain is **item → item price → subscription**, each layer beating
the one before.

**A gap we could not close.** `apidocs.chargebee.com` has a section "How
subscription entitlements are determined", but the actual precedence text would
not render. We therefore **do not know** Chargebee's rule for when a plan and an
add-on both grant the same feature inside one subscription. Nobody should cite
"Chargebee does max-wins" from this document. §3.4 decides our own rule
explicitly, for exactly that reason.

### 2.4 Schematic — the only vendor that writes its conflict rule down

`https://docs.schematichq.com/feature-management/overrides`

> "Grant one company more or less of a feature than its plan allows, from the UI
> or the company-overrides endpoint."

> "In the case that an override provides *less* quota than a plan entitlement,
> users will receive the more generous amount."

> "The company stays on the tier, so later changes to that tier still reach
> them."

That third sentence is the one worth stealing outright: an override must never
detach a tenant from its plan, or every later plan change silently skips them.

### 2.5 Show it locked, or hide it? — and the caveat that matters to us

There is **no controlled research** in any source we could reach. What exists is
vendor guidance plus the behaviour of serious products.

`https://www.appcues.com/blog/upselling-prompts-saas` — Harvest "Disables its
premium features — in this case, the 'import' feature, which is grayed out — but
keeps the CTA prominently positioned between 2 free-to-use buttons"; Zapier
"introduce upgrade prompts exactly when users try to access a feature that's just
a tier above their current plan"; Spotify frames a skip limit as "discovering a
Premium feature" rather than a restriction.

`https://thegood.com/insights/saas-upgrades/`

> "When users encounter locked features, the messaging should match what they'll
> see on upgrade pages."

That is a hard requirement on us: **one label per feature, rendered identically
in the super-admin catalogue, on the pricing page, and at the in-app lock.** A
feature named three ways is three features to a customer.

**The caveat, and it is the reason HIDDEN has to exist.** Every one of those
sources describes product-led self-serve, where the person seeing the lock is
also the person who can pay. Our tenant admin frequently is not. A locked row
that a viewer cannot act on is noise, not an invitation — and some features
(compliance, carrier-level, white-label) should never be advertised to a tenant
that will never be sold them. So the defensible position is
**visible-by-default, with a deliberate per-feature hidden setting** — which is
four states, not three, and not "always show".

---

## 3. The recommendation

### 3.1 Authoring stays apart; consumption comes together

**Super-admin authoring: three screens under one section.**

```
Catalogue
 ├── Plans           (exists — src/components/Plans/)
 ├── Add-ons         (exists — src/components/AddOns/)
 └── Features & access   (NEW — the feature × plan grid)
```

One nav entry, three tabs. This is Chargebee's shape (`Product Catalog >
Addons`), and it is the honest reading of our own spec's *"probably one screen
rather than two"*: **one place to go**, not one form doing two jobs.

Why add-ons must not be folded into the plan drawer:

- An add-on outlives any plan. Dialpad WFM is an add-on on all three Connect
  tiers; International SMS is sold against every product line. Authoring it
  inside a plan means authoring it *n* times and keeping *n* copies in step.
- The `AddPlanDrawer` is already 1,241 lines across nine sections and has a live
  measurable cost to being longer (see the UI audit). Adding a variable-length
  add-on editor to it makes the worst screen in the console worse.
- Stripe's rule settles it: *"Create a separate product for each distinct option
  a customer chooses between."* An add-on is a distinct option. It is its own
  item.

Why a **third** screen and not a tab inside either:

The thing the owner asked for — per feature, per plan, which of four states — is
a **join**, not a property of a plan or of an add-on. It is a grid with features
down the side and plans across the top, exactly like Dialpad's public comparison
table, and it belongs to neither parent. Editing it one plan at a time is how the
ladder ends up inconsistent; the value of a grid is seeing the whole row at once.

**Customer consumption: one screen.** `Plan & features` lists every feature the
resolver says is visible, each rendered by its state (§3.6). There is no
"add-ons" tab on the customer side. The customer's question is singular.

### 3.2 The four states

| State | Meaning | Customer sees | Dialpad equivalent |
|---|---|---|---|
| `INCLUDED` | In the plan, no extra charge | Normal, usable, no badge | `"+"` |
| `ADD_ON` | Not in the plan, purchasable now | Row + price + "Add to plan" | `"Optional Add-on"` / `"Add-on"` |
| `LOCKED` | Not available on this plan; visible and upgrade-gated | Row, greyed, "Available on Growth" + upgrade link | `""` (rendered, blank) |
| `HIDDEN` | Not offered; never rendered | Nothing. Not in the API response either | Row absent from the table |

**`limit` is a separate column, not a fifth state.** Dialpad's `"150"`,
`"5 hours"`, `"3 max"` are quantities attached to an *included* feature, and
Chargebee formalises the same split (Switch vs Quantity vs Range). Encoding a
number inside the state is the mistake that makes every consumer parse strings.

```
state ∈ {INCLUDED, ADD_ON, LOCKED, HIDDEN}     -- visibility and purchasability
limit ∈ integer | NULL                          -- NULL = not a quantity feature
                                                --    0 = unlimited (house convention,
                                                --        matches plans.licenses)
```

The `0 = unlimited` convention is already how `plans.licenses` works and is
already handled by the Plans list. Keeping it avoids a second convention for the
same idea.

### 3.3 Where it is stored

```
feature_catalogue                          NEW
  uuid, feature_key (unique), name, description,
  category, value_type ('BOOLEAN'|'QUANTITY'), unit,
  default_state, default_limit, sort_order, status, timestamps

addon_catalogue                            EXISTS, 10 rows
  ... + feature_key  →  feature_catalogue.feature_key
  (the existing entitlement_key / grants columns are this, already half-built)

plan_feature_entitlements                  NEW — the (feature × plan) join
  uuid, plan_uuid, feature_key, state, limit,
  addon_uuid NULL, override_price NULL, timestamps
  UNIQUE (plan_uuid, feature_key)

addon_plan_overrides                       EXISTS
  ... state enum gains LOCKED and HIDDEN; NOT_AVAILABLE deprecated

company_feature_overrides                  NEW — Phase 5, per tenant
  uuid, company_uuid, feature_key, state, limit,
  reason, expires_at NULL, set_by, timestamps
```

`feature_key` is the **Stripe `lookup_key`**: a stable lowercase string, unique,
never reused, and **the only thing application code is ever allowed to gate on**.
Not a plan name, not a plan uuid, not a tier rank. Stripe makes this structurally
impossible to get wrong; we have to make it a rule instead.

`addon_catalogue.addon_key` already uses exactly this discipline — its schema
enforces `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`. `feature_key` should reuse that
rule verbatim.

**The existing `plans.features` JSON blob is not deleted.** Phase 1 backfills
`plan_feature_entitlements` *from* it and the resolver reads the new table; the
JSON keeps being written until nothing reads it. Deleting a live column is not a
migration, it is an outage.

### 3.4 How a plan and an override interact — the resolver

This is the part that is easiest to leave vague and most expensive to get wrong.
State it once, in one function, and let nothing else decide.

```
resolve(feature_key, company) ->  { state, limit, source }

  1. company_feature_overrides   (this tenant)        -- most specific
  2. addon_plan_overrides        (this addon × plan)
  3. plan_feature_entitlements   (this plan)
  4. feature_catalogue.default_state                  -- least specific
```

**Two different rules, because two different things are being resolved:**

- **For `state` (visibility): the most specific layer wins outright.**
  A super-admin must be able to hide a feature from one company even though its
  plan includes it — a compliance hold, an unpaid account, a carrier restriction.
  A "most generous wins" rule would make that impossible.

- **For `limit` (quantity): the more generous value wins.**
  Straight from Schematic: *"In the case that an override provides less quota
  than a plan entitlement, users will receive the more generous amount."* This
  solves the case that otherwise generates support tickets forever: we grant Acme
  50 extra numbers, then raise Growth's allowance to 100 — Acme gets 100, not 50,
  and Acme is still on Growth.

  The exception is an override that says `state = HIDDEN` or `LOCKED`: a
  withdrawn feature has no quantity, and the limit is not consulted.

- **Where two rows at the *same* layer disagree** — a company on a plan that both
  includes a feature and carries an add-on granting it — the **more generous
  state wins**, ordered:

  ```
  HIDDEN  <  LOCKED  <  ADD_ON  <  INCLUDED
  ```

  So a customer who has bought the add-on and then upgrades to a plan that
  includes it is not billed twice and does not lose access at the seam.

**Every override keeps the tenant on its plan.** Schematic again: *"The company
stays on the tier, so later changes to that tier still reach them."* An override
is a delta, never a detachment.

`company_feature_overrides.expires_at` exists because Chargebee found the same
need (*"Scheduling entitlement overrides"* — start/end dates) and because the
commonest real request is "give them this for 30 days".

### 3.5 The API

Authoring — mirrors the existing `admin/addon/*` shape exactly, because that is
the house pattern and `AddOns/route.ts` already proves it works:

```
POST   admin/feature/list
POST   admin/feature/upsert
DELETE admin/feature/delete/{uuid}
PUT    admin/feature/change-status/{uuid}/{status}

POST   admin/entitlement/grid      -> { features[], plans[], cells[] }  one call
POST   admin/entitlement/set       -> one cell
POST   admin/entitlement/set-bulk  -> many cells, one transaction
```

`set-bulk` is not a convenience. The grid's most-used action is "make this
feature INCLUDED on every plan from Growth up", and doing that as *n* requests is
how half a row ends up applied.

Consumption — one call, one shape:

```
GET company/entitlements
→ [ { feature_key, name, description, category,
      state, limit, used,
      addon_uuid, price, currency,          // when state = ADD_ON
      upgrade_to_plan, upgrade_to_plan_name // when state = LOCKED
    }, … ]
```

Two deliberate differences from Stripe's `GET /v1/entitlements/active_entitlements`:

- **It returns all four states, not only what is granted.** Stripe's endpoint
  answers "what may this customer do"; ours also has to render the lock and the
  add-on, so it answers "what is on this customer's screen".
- **`HIDDEN` rows are not in the response at all.** Not greyed, not flagged —
  absent. If it is in the payload it is discoverable, and "hidden" that leaks in
  the network tab is not hidden.

Enforcement is a server-side `can(company, feature_key)` reading the same
resolver, called by every guarded route. Stripe: *"We recommend you persist these
entitlements internally for faster resolution."* Cache the resolved set per
company, invalidate on plan change, add-on purchase, or override write.

### 3.6 How the customer UI renders each state

| State | Control | Copy | Action |
|---|---|---|---|
| `INCLUDED` | Normal | Name, and the limit if it has one ("5,000 minutes a month · 1,240 used") | Use it |
| `ADD_ON` | Normal row, price on the right | "$12 / month, per seat" | **Add to plan** → `quote` → `buy` |
| `LOCKED` | Greyed, lock icon | "Available on **Growth**" — *the same sentence the pricing page uses* | **See Growth** → pricing page, feature anchored |
| `HIDDEN` | — | — | — |

Three rules that come straight from the research and are easy to lose:

1. **One label per feature everywhere.** The Good: *"the messaging should match
   what they'll see on upgrade pages."* The grid's feature name is the *only*
   name; the pricing page and the in-app lock both read it from
   `feature_catalogue.name`.
2. **Name the destination plan, not the abstraction.** "Available on Growth", not
   "Upgrade required". The customer cannot act on the second one.
3. **Show usage on a quantity feature, always** — including when it is nowhere
   near the limit. A progress bar that only appears when you are in trouble is a
   warning; one that is always there is information, and it is what makes the
   limit legible before it bites.

---

## 4. Migration order — nothing live moves until the last possible moment

Each phase is safe to stop after.

**Phase 0 — resolver, dark.**
Build `resolve()` and `can()`. Wire them to nothing. Add a comparison job that,
for every live company, computes the resolved answer and logs where it disagrees
with what the running code does today. Ship nothing to a customer. *This is the
phase that makes every later phase boring, and it is the one that gets skipped.*

**Phase 1 — the feature registry, backfilled.**
Create `feature_catalogue` and `plan_feature_entitlements`. Backfill from the two
sources that already exist: the keys inside `plans.features.plan_features.*` and
the 10 `addon_catalogue` rows (which already carry `entitlement_key`). Everything
that is on today becomes `INCLUDED`; everything that is off becomes **`HIDDEN`**.
No customer-visible change: `HIDDEN` renders exactly what "off" renders today.

**Phase 2 — split the enum, keeping today's behaviour.**
`addon_plan_overrides.state` gains `LOCKED` and `HIDDEN`. Existing
`NOT_AVAILABLE` rows migrate to **`HIDDEN`**, not `LOCKED`.

> Why `HIDDEN` and not `LOCKED`: `NOT_AVAILABLE` currently produces *nothing* on
> the customer's screen, and `HIDDEN` is the state that reproduces that exactly.
> Mapping to `LOCKED` would make rows appear that no one chose to show. Promoting
> a row to `LOCKED` must be a decision a super-admin makes, one feature at a
> time, with the upgrade copy in front of them.

`NOT_AVAILABLE` stays accepted as a deprecated alias that the resolver reads as
`HIDDEN`, so an in-flight write cannot fail.

**Phase 3 — the grid screen, super-admin only.**
Build `Catalogue > Features & access`. It reads and writes the new tables. **No
customer-facing code reads them yet.** A super-admin can set all four states, see
the whole ladder at once, and get it wrong safely.

**Phase 4 — connect purchase (the agreed Phase 2 work).**
Point `CompanyAddonController.quote` and `.buy` at the resolver, so
`addon_plan_overrides` finally does something. This is a **tightening**: a buy
the resolver calls `HIDDEN` or `LOCKED` will be refused where today it succeeds.
Therefore: ship it first in **report-only** mode — log what it *would* have
refused, for a full billing cycle, and read the log before enforcing. If the log
is not empty, the catalogue is wrong, not the customers.

**Phase 5 — the customer screen.**
`GET company/entitlements` and the one `Plan & features` page rendering all four
states. This is the first phase a customer notices, and by now every number
behind it has been observed for a cycle.

**Phase 6 — per-company overrides.**
`company_feature_overrides`, with `reason` and `expires_at` mandatory on anything
that restricts. Last, because it is the layer sales will reach for daily and it
must not be the layer that is least understood.

---

## 5. What is not decided, and what we do not know

Written down so nobody has to guess later.

- **Chargebee's plan-vs-addon aggregation rule is unverified.** Their docs would
  not render the section. §3.4 picks our own rule from first principles and from
  Schematic's published one. If someone has a Chargebee tenant, check it.
- **Dialpad's in-app upgrade UX is unverified.** `help.dialpad.com` is behind a
  Cloudflare challenge. Everything in §2.1 about the *admin console* is
  search-snippet confidence and is labelled as such. The pricing-page matrix is
  first-hand and solid.
- **Who may set a `HIDDEN` state** is not decided. It is the one state that can
  silently remove a paying customer's access, and it probably wants a second
  pair of eyes or an audit row. Not designed here.
- **Proration on an add-on purchased mid-cycle** is out of scope of this document
  and `plan/get-prorated-cost` already exists unused
  (`docs/billing-plan-spec.md`).
- **Per-currency pricing** is not modelled. Dialpad keys price by currency
  (`price{currency}{annual,monthly}`); we do not. Worth knowing before the first
  non-USD customer, not before.
- **This document has not been reviewed by anyone.** It is OPEN. Per
  `docs/WORKING-AGREEMENT.md`, the author does not mark their own work
  CONFIRMED.

---

## Sources

| # | URL | Used for |
|---|---|---|
| 1 | `https://www.dialpad.com/pricing/` | The 114-row feature matrix, its four cell values, plan prices, `hidePrice` |
| 2 | `https://www.dialpad.com/features/web-portal/` | Admin portal scope |
| 3 | `https://help.dialpad.com/docs/add-on-licenses` | "Preferred Add-ons" shelf — **snippet only, page unreachable** |
| 4 | `https://help.dialpad.com/docs/manage-dialpad-license-billing` | Licence purchase/removal asymmetry — **snippet only** |
| 5 | `https://docs.stripe.com/products-prices/how-products-and-prices-work` | Product vs Price, when to make a new product |
| 6 | `https://docs.stripe.com/billing/entitlements` | Features, product_feature, active entitlements, `lookup_key` |
| 7 | `https://docs.stripe.com/billing/subscriptions/multiple-products` | Add-ons as subscription items, licensed vs metered |
| 8 | `https://www.chargebee.com/docs/billing/2.0/product-catalog/product-catalog` | Product Family → Plan → Addon → Charge |
| 9 | `https://www.chargebee.com/docs/billing/2.0/product-catalog/addons` | "Product Catalog > Addons > + Create Addon" |
| 10 | `https://www.chargebee.com/docs/billing/2.0/entitlements/feature-management` | Switch / Quantity / Range / Custom |
| 11 | `https://www.chargebee.com/docs/billing/2.0/entitlements/managing-item-price-entitlements` | Item-price beats item |
| 12 | `https://www.chargebee.com/docs/billing/2.0/entitlements/subscription-entitlements` | Subscription beats catalogue |
| 13 | `https://docs.schematichq.com/feature-management/overrides` | More-generous-wins; the tenant stays on the tier |
| 14 | `https://developer.zuora.com/v1-api-reference/api/product-rate-plan-charges` | A plan is a bundle of charges, not one price |
| 15 | `https://www.appcues.com/blog/upselling-prompts-saas` | Grey-out-and-keep-the-CTA; contextual prompts |
| 16 | `https://thegood.com/insights/saas-upgrades/` | Lock copy must match upgrade-page copy |
