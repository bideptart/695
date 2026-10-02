# The back office: plans, pricing, add-ons and a company's plan

Written 2 Oct 2026. Two people build this at the same time: the back-office
screens (`admin-portal/` in this repository) and the admin API they need
(default-api patch in `server/services-104/`). What one needs from the other is
written here. If something here cannot be done as written, say so in your
report - do not quietly pick a different name.

## Why

The provider's administrator cannot see, on the screens that exist:

* which plans are active, which are deactivated, and which of them the public
  pricing page shows - and in what order;
* which plans an add-on is included on, sold on at its own price, or not sold
  on - nor choose them from a list that says what each plan is;
* what plan a company is on, what it holds and will be billed next, and change
  that plan from a view that shows the plans to choose from.

And several things the screens do are wrong (found while tracing the wiring):

* saving a Support plan rewrites it as a Business phone plan (the product line
  `CX` is missing from the plan form's options);
* a plan's included minutes, texts and MMS, and "sold by sales only", have no
  field, although the pricing page prints them;
* saving an add-on before the plan list has loaded deletes every per-plan
  setting it had;
* an add-on's grants are raw JSON, and malformed JSON silently saves nothing;
  the two fax figures (included pages, pages per fax) are only reachable there;
* an add-on's place in the list (`sort_order`) cannot be set;
* nothing shows what a company holds (its add-ons).

Standing rules: every price, allowance and limit is the provider's, stored in
the database and edited here; nothing is typed into code. A setting that is not
set is shown as "not set", never as 0. What the administrator sees must be what
the tenant portal and the pricing page will show - where a change takes effect
later (at a company's next renewal), the screen says so.

## What the screens must do

### A. Plans
* The list says, for every plan, at a glance: **Active / Deactivated**;
  **On the pricing page / Not shown** (and why not: deactivated, hidden, a line
  the public page does not carry, no price); product line; monthly and annual
  price; seats; how many companies are on it; whether it has a fax rate card;
  and its add-ons in one line ("2 included, 1 own price, 1 not sold").
* Filters for those states, and a second view, **Pricing page**, that lays the
  shown plans out as the public page orders them, per product line, with the
  hidden and deactivated ones listed underneath as such.
* Activate / deactivate says what it will do to companies already on the plan
  (nothing until renewal) and to the pricing page (at once) before it does it.
* The plan form: `CX` is offered and a plan keeps the line it has; fields for
  included minutes, texts, MMS and "sold by sales only"; a section showing this
  plan's add-ons (state and price per add-on) with a link to change them.

### B. Add-ons
* The list says for each add-on on how many plans it is included, sold at its
  own price and not sold; whether it is on sale; and warns when it can be
  bought and does nothing (no switch, no reader - the server says which).
* The form's per-plan settings are a table of ALL plans, grouped by product
  line, each row carrying the plan's own badges (active/deactivated, on the
  pricing page or not, has a fax rate card - for the fax add-on a plan without
  one is marked "cannot send fax"), a three-way choice (Add-on / Included / Not
  sold) and, for "Add-on", an optional own price. Whole-group and whole-table
  choices. Saving is impossible until the plans and the add-on's existing
  settings have both loaded; an unchanged table saves unchanged.
* Grants: named fields for the figures the server reads (fax: pages included
  per line per month, most pages in one fax; "not set" is a real choice), and
  the raw JSON kept under "Advanced" with validation that says what is wrong.
* Order in the list (`sort_order`).

### C. A company's plan (Companies -> a company -> Plan Details, and Manage)
* What the company is on: plan, line, cycle, price it bought at, renews on,
  status, trial or not, seats; what it holds (each add-on: quantity, price,
  status, ends on); what it will be billed next (plan, each add-on, total,
  before tax); a plan change or cancellation that is waiting; the last actions
  administrators took on it.
* Change plan: a picker that shows every plan with the same badges as the
  Plans list (a deactivated plan can be chosen only deliberately), the cycle,
  when it takes effect and what it does to what the company holds, and the
  reason, which the server requires. It uses the existing
  `POST admin/company-ops/plan`.

One shared plan picker serves B and C.

### D. Number stock
The Number stock screen (`admin-portal/src/components/DIDInventory`) is hard to
use: it does not fit a narrow window and it stutters. It must work from a
phone-width window to a wide one (the table scrolls inside its own container,
never the page; filters and totals wrap), keep its header and filters in place
while rows scroll, show loading and empty states that do not jump, and not
refetch or re-render the whole table on every keystroke or tab change. A stock
number says what it is: on the shelf, held, sold (and to which company),
released (never back on sale - the owner's rule), and whether a fax line.

### E. Fax lines
The back office shows no fax number at all today. A new screen, **Fax lines**
(under Numbers), lists every fax line on the platform: the number, the company
that holds it, the person it belongs to (or "nobody"), when it was added, the
licence behind it (price, status, ends on), pages used of pages included this
month, whether it is live, released and waiting (with the days left), or gone;
and what the carrier says about it when asked. Filters by company and state;
a company's own fax lines also appear on that company's Plan Details. It is a
view: assigning and releasing stay in the tenant's own portal.

## What the admin API adds (default-api)

All behind `AdminMiddleware`. Nothing existing is renamed or removed.

    POST /api/admin/plan/list          (existing) each row gains
      companies_count, companies_active_count
      on_pricing_page: { shown: boolean, reason: string | null }
      addons: [{ id, name, per, state, price, setup_fee, purchasable, reason,
                 override: "ADD_ON" | "INCLUDED" | "NOT_AVAILABLE" | null,
                 override_price: number | null }]

`addons` is the same cell the public plan list carries (as that plan is sold
the add-on), plus the stored override so the screen can tell "no setting" from
"set to Add-on". `on_pricing_page.shown` is exactly whether the signed-out plan
list returns the plan; `reason` is one of "deactivated", "hidden", "no price",
or null. (The public PORTAL additionally never shows the Contact centre line
and never prices the AI line - that is the portal's decision and the screen
says so in words; it is not this field.)

    POST /api/admin/addon/list         (existing) each row gains
      does_something: boolean          a switch some code reads, or a reader of
                                       what companies hold; false = it can be
                                       bought and changes nothing

    POST /api/admin/company-ops/overview   { company_uuid }
      -> { company: { uuid, name, status, is_trial, plan_status,
                      plan_expiration_date, plan_duration, seats },
           plan: { uuid, name, product_line, status, cost_bought_at },
           next_bill: { plan_amount, addons: [...], addons_amount, total },
           addons: [{ uuid, addon_id, name, qty, unit_price, per, status,
                      starts_at, ends_at, included }],
           pending_request: { type, plan_uuid, plan_name, effective_on } | null,
           history: [{ at, admin, action, detail }] }

`next_bill` is the same object the tenant's current-plan answer carries. A part
that cannot be worked out is `null`, never 0.

    POST /api/admin/fax/lines   { company_uuid?, state?, search?, page?, limit? }
      -> { total, page, limit, included_pages, rows: [{
             uuid, did_number, company_uuid, company_name,
             user_uuid, user_name,
             state: "live" | "released" | "gone",
             added_on, released_at, release_on, days_left,
             licence: { status, unit_price, ends_at } | null,
             used, remaining, faxes, charged_pages, cost,
             carrier_id_known: boolean }] }

`state` filter takes the same three words. `used` and the figures beside it are
this month's, from the SMS service's usage answer, and `null` when it could not
be asked. A line's licence is the company's fax licence row made for or covering
it; `null` when the company holds none. No document, file name or fax content is
ever in this answer: it is the same metadata the tenant's own Billing shows.

    POST /api/admin/fax/lines/carrier   { uuid }
      -> { listed: boolean, status: string | null, application: string | null }

asks the carrier, read-only, about one line - on demand, never for the whole
list.

The stock list (`admin/did/inventory/list`) rows gain `is_fax_line`,
`sold_to: { company_uuid, company_name } | null`, and `state` spelt out
("free", "held", "sold", "released", "failed") if they do not carry them already.

The screens must work, saying less, against a server that does not have these
additions yet (the two are installed in separate steps).

## How it goes live

The back office is built from `admin-portal/` and installed by
`server/services-104/install-admin-portal.sh`: report-only unless `--apply`; it
first proves the repository's baseline rebuilds to the bundle that is being
served (so nothing somebody else deployed is silently overwritten), then
builds, tests, backs up `/var/www/admin-695/dist`, installs, checks the site and
puts the old build back if it does not come up.
