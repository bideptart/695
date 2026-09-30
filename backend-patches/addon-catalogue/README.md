# Add-on catalogue: super-admin control, foundation phase (18 Sep 2026)

Closes the gap behind "add-ons are not in sync with the super-admin plans
module": a full add-on purchase system already existed and worked (catalogue,
quote, buy, Stripe, cancel - `backend-patches/plans-billing/addons/`), but
the catalogue itself - name, price, who can buy it - was a hard-coded
TypeScript array. No admin-portal screen referenced "addon" anywhere; a
super-admin could not see, create, edit or retire an add-on without a code
deploy. This is the plan-status-default bug's sibling, for add-ons.

Built and rehearsed here; applied by the owner with one command, same
pattern as `backend-patches/plan-status-default/`.

## Scope: Phase 1 only

Agreed with the product owner before building this: deliver the data model
and the super-admin screen now, with the tier-conditional capability
(`addon_plan_overrides`) built in from the start so the schema is not
redesigned later - but the *behavioural* half is a deliberate later phase:

- `CompanyAddonController.quote`/`.buy` do **not** consult
  `addon_plan_overrides` yet. Every purchase still charges the catalogue's
  flat price regardless of the company's plan.
- The public pricing page renders nothing new.

Both are out of scope here on purpose, not by oversight. See the plan this
was built from (`/home/ucaas/.claude/plans/stateless-growing-cocoa.md` at
build time) for the full reasoning and the Phase 2 design already agreed
(add-on rows inside the existing per-product comparison table, not a
separate marketplace section).

## What this does not put in sync

Written down because the complaint this work answers was "add-ons are not in
sync with the super-admin plans module", and after this patch that is true
of the *catalogue* but still not true of every *screen*.

**Plans are genuinely in sync, and were before this patch.**
`GET /api/plan/list` is public, takes no token, and filters `status = 'A'
AND show_on_pricing = 1` server-side (`PlanController.list`, the
`plan-list-visibility` block). So deactivating a plan in the super-admin
Plans drawer removes it from `/pricing`, and unticking "Show on the pricing
page" hides it while leaving it reachable by link. A signed-in customer
still gets their own plan row even when it is hidden, and
`plan-comparison.tsx` gives that grandfathered plan a table of its own
rather than dropping it. The public page never reads `status` itself - it
does not need to, and `pricing-cards.ts` has no `status` field at all.

**Add-ons are now in sync at the catalogue and the purchase path**, which is
what this patch is for: the super-admin screen writes `addon_catalogue`,
`AddonCatalogue.js` reads it within 60 seconds, and
`CompanyAddonController.quote`/`.buy` charge from that.

**Add-ons are still not in sync on the portal's own billing screens.**
`src/lib/product-plans.ts` carries `CATALOGUE_ADD_ONS`, a hard-coded array
of twelve add-ons with prices typed into the file. It is read by
`src/lib/addons.ts` (`fromCatalogue()`), `src/lib/statement.ts`,
`billing/plans-pricing/index.tsx` and `billing/plan/plan-comparison.tsx`.
The billing Add-ons screen takes only `purchasable`, `reason` and `max_qty`
from the server and renders the name and price from that array. Today the
ten shared ids carry the same prices in both places - 12, 3, 20, 0.5, 10, 6,
15, 10, 8, 25 - because both lists were written together, not because
anything keeps them together. **The first time a super-admin changes a price
on the new screen, the portal will show the old one and checkout will charge
the new one.** Seven of the ten also already carry different *names* in the
two lists ("Extra international minutes" / "International calling pool",
"Spam monitoring" / "Spam and robocall watch", and five more); the two extra
frontend rows, `fax` and `porting`, have no catalogue row at all.

That is a Phase 2 job and a real one: either point `fromCatalogue()` at
`GET /api/company-addon/catalogue` and keep the file for prose only - the
same "facts from the database, prose from the file" split
`product-plans-live.ts` already uses for plans - or accept the divergence
deliberately and say so. Until one of those happens, treat a price edit on
the new admin screen as changing what is charged but not what the portal
displays, and prefer editing nothing in production until Phase 2 lands.

**The public pricing page renders no add-ons at all**, which is correct for
Phase 1 and confirmed: no file under `src/pages/pricing/` mentions add-ons.
There is also no public add-on endpoint - `admin/addon/*` is `adminAuth`,
`/api/company-addon/*` is tenant `auth` - so Phase 2's pricing-page rows
will need one, or will need to render from prose alone.

## Before you apply this or any other patch on 104

**Never rebuild default-api's `dist/` wholesale from `src/` and redeploy it
on 104.** At least one other live patch is applied directly to compiled
files there outside this repo's normal build - as of 18 Sep 2026,
`backend-patches/signup-v2/apply-lead-gate.sh`'s `signup-lead-gate` patch,
in `middlewares/SignupIdentityValidationGuard.js`, `routers/validatorRoute.js`,
`controllers/ValidatorController.js` and `controllers/AuthController.js`
(marker string `signup-lead-gate`, backups alongside as
`*.bak-signup-lead-gate-*`). A wholesale rebuild-and-deploy silently reverts
it, and carries unreviewed uncommitted work of unknown provenance (12-15 Sep,
sitting in that same checkout's auth/validator files) into production
alongside it.

This patch ships specific compiled files (new ones, plus one small anchored
edit to `routers/Admin/index.js`), never a full rebuild, and touches none of
the four files above - that is what makes it safe to apply independently.
Keep any future patch on this host to the same discipline.

## Which host is which

Recorded here because a previous session on this work lost time to it.
`api2.mycountrymobile.com` sits behind Cloudflare, so DNS for it returns
only Cloudflare addresses and never the origin. The origin is the ssh alias
`mcm-api-new` = **104.194.8.181**, and "104" throughout this document means
that box and nothing else.

- **104.194.8.181** (`mcm-api-new`) - default-api at `/var/www/prod/default-api`.
  Everything in the "default-api" section below lands here.
- **The admin portal is also on 104**, at `/var/www/admin-portal`, served as
  `admin-unified.mycountrymobile.com`. An earlier revision of this README stated
  the opposite - that it lived on `mcm-new` (142.93.121.121) and that
  `ADMIN_HOST=mcm-new` "must not be corrected to 104". **That was wrong**, and
  it is corrected here rather than quietly deleted, because `apply.sh` step 8
  does `rsync -az --delete` into `$ADMIN_DIR/dist`: following it would have
  deleted and replaced the web root of a different product.

  It was wrong because of how it was established - inferred from admin-portal's
  `env.example`, whose values are actually **empty**; that file names no host.
  Measured instead, pinning the origin past Cloudflare (`admin-unified` resolves
  only to Cloudflare addresses, so DNS cannot answer it):

  | Origin | `Host: admin-unified.mycountrymobile.com` |
  |---|---|
  | `104.194.8.181` (`mcm-api-new`) | `<title>MyCountry Admin</title>` - 200, 529 b |
  | `142.93.121.121` (`mcm-new`) | `<title>Acepeak</title>` - 200, 1379 b |

  142.93.121.121 answers `Acepeak` for *any* Host: it is the PBX box, exactly as
  `backend-patches/HOSTS.md` says, with no admin-portal exception. HOSTS.md does
  not mention the admin portal at all - worth adding there, on 104.
- **134.119.214.215** - the box this repo and the `default-api` / `admin-portal`
  *source checkouts* live on. It runs no default-api. A previous session ran
  deployment steps expecting `default-api` in `pm2` here, found none, and
  concluded its script had corrupted something. It had not: it was simply on
  the wrong box. Nothing was damaged, and no conclusion from that episode
  should be carried forward.

## Apply

```bash
bash backend-patches/addon-catalogue/apply.sh --check   # nothing remote is touched
bash backend-patches/addon-catalogue/apply.sh           # install
```

`--check` is the same discipline `plans-billing/addons/apply_addons.sh`
uses: it parses every compiled file, runs both test files, and confirms the
admin-portal checkout carries the Add-ons screen, then exits before the
first `ssh`. Run it first; a malformed file found here costs nothing, the
same file found at step 6 has already been copied over a working one.

Prerequisite: this builds on `backend-patches/plans-billing/addons/` (the
add-on purchase system - `CompanyAddonController`, the `CompanyAddon` model,
`AddonCatalogue.ts`'s pure arithmetic). If that has not been applied to the
target yet, apply it first. **Step 1 now checks this rather than assuming
it**: it requires `dist/helpers/AddonCatalogue.js`,
`dist/controllers/CompanyAddonController.js`, `dist/models/CompanyAddon.js`
and `dist/routers/companyAddonRoute.js` to exist and `dist/app.js` to mount
`companyAddonRoute`, and stops if any is missing. Installing this patch
without them leaves a catalogue nothing can buy from, and step 4's rollback
backup would be a backup of a file that was never there.

Eleven steps, mostly ssh, stops at the first failure: local pre-flight →
prerequisite check on the target → stage everything on 104 → guarded schema
change (two new tables, seeded once) → ship six new/rewritten compiled files
→ one anchored patch (mounts the new route) → `node --check` on every touched
file → `pm2 reload default-api --update-env` → build admin-portal fresh and
ship it to the admin host → verify both halves landed → confirm the new admin
route answers, and answers an unauthenticated caller with 401/403 rather than
200 or 404.

## What changed

**New tables** (`addon-catalogue.sql`, and the equivalent sequelize-cli
migrations `default-api/migrations/20260918100000-addon-catalogue.js` /
`20260918100100-addon-plan-overrides.js` for a fresh install):

- `addon_catalogue` - the price list, one row per add-on. `status` defaults
  to `'A'` - the same active-by-default lesson
  `20260917090000-plan-status-default-active.js` already taught this
  codebase; repeating the `'D'` default here would repeat that bug for a new
  kind of row instead of fixing it once. Seeded from the 10 rows the old
  static array carried, so nothing already sold disappears.
- `addon_plan_overrides` - lets an admin mark a specific add-on `INCLUDED`
  free, or `NOT_AVAILABLE`, on a specific plan. No row for a pair means the
  default: `ADD_ON` at the catalogue's own price. Nothing reads this table
  yet (see "Scope" above) - it exists so the super-admin screen can start
  building these relationships before Phase 2 makes them count.

**`default-api`** (new files, plus one rewritten one and one small mount):

- `src/models/AddonCatalogueEntry.ts`, `src/models/AddonPlanOverride.ts` -
  new Sequelize models.
- `src/helpers/AddonCatalogue.ts` - rewritten so `ADDON_CATALOGUE` /
  `findAddon()` / `purchasableAddons()` read the database through a 60-
  second background-refreshed cache, instead of a hard-coded array, with
  **every existing export's signature and behaviour unchanged** -
  `CompanyAddonController.ts` needed zero edits. The old array is kept as
  `LEGACY_SEED_ADDON_CATALOGUE`, read only by the migration's seed step, not
  at runtime.
- `src/controllers/Admin/AdminAddonController.ts`,
  `src/validators/AddonValidator.ts`, `src/routers/Admin/addonRoute.ts` -
  the new super-admin CRUD: `list`, `upsert` (create/update, with the
  submitted `plan_overrides` array replacing the full set of exceptions for
  that add-on in one transaction), `remove` (soft - flips `status` to `'D'`,
  never a hard delete, so a company's already-purchased `company_addons` row
  keeps a real catalogue record to read back), `change-status` (a one-click
  activate/deactivate from the list, mirroring `PlansController.changeStatus`
  exactly, so the row action does not have to resubmit the whole record
  through `upsert`'s required fields just to flip a status).
- `src/routers/Admin/index.ts` - one new line, `adminRoute.use("/addon",
  adminAuth, addonRoute)`, same `adminAuth`-at-mount convention as `/plan`
  and `/rate`.

**`admin-portal`**: a new `src/components/AddOns/` screen - list, create/
edit drawer, activate/deactivate/delete row actions - mirroring the
`Carrier` module (the flattest existing CRUD example in this codebase, not
the more complex `Plans`/`Rates` ones), with one addition: a per-plan
override picker in the drawer ("Included on these plans"), searchable, one
row per exception, each togglable between the three override states.
Registered as `/add-ons` in `router/index.tsx` and the sidebar in
`navigation.tsx`, next to the existing Plans entry.

**Naming**: per the study-the-reference-product discipline this was
designed against, no competitor name appears anywhere in code, comments, or
this document.

## Security and regression testing

`test_addon_validator.cjs` - no database, no running server, same
discipline as `plan-status-default/test_plan_status_default.cjs`:

```bash
node backend-patches/addon-catalogue/test_addon_validator.cjs
# or: DEFAULT_API_DIR=/path/to/default-api node test_addon_validator.cjs
```

24 assertions, all passing:

- **Source-sync guard** (4): reads `AddonValidator.ts` off disk and fails if
  its enums/pattern have drifted from what the rest of the test assumes.
- **Accepted** (4): a well-formed add-on, `purchasable:false` with a reason,
  a valid plan override, a numeric `grants` map.
- **Rejected** (14), against the real `Joi` library: `purchasable:false`
  with no reason, a negative price, an out-of-enum `per`, a SQL-flavoured
  `addon_key` (`"x'; DROP TABLE addon_catalogue;--"`), a key with spaces, a
  key starting with a hyphen, a one-character key, an out-of-enum `status`,
  an override with a bad `state`, an override with a non-UUID `plan_uuid`,
  an override sent as a bare string instead of an object, a non-numeric
  `grants` value, and two missing-required-field cases.
- **Negative control**: the same SQL-flavoured `addon_key` that the real
  schema rejects is checked against a deliberately weakened schema with the
  pattern rule removed - that weakened schema **accepts** it, proving the
  real schema's rejection comes from the specific rule being tested, not
  from rejecting everything indiscriminately.

**Authorization** (reviewed, not executed - no admin credentials were
available to this session): every `admin/addon/*` route sits behind
`adminAuth` at the router-mount level in `routers/Admin/index.ts`, the same
place `/plan` and `/rate` do. `apply.sh` step 11 now turns that review into
a check that runs on the target: an unauthenticated `POST
admin/addon/list` must come back 401 or 403. A 404 means the mount did not
take; a 200 would mean the catalogue is readable by anyone.

`test_addon_shipped.cjs` - what this patch actually **ships**, checked
against itself. `test_addon_validator.cjs` reads
`src/validators/AddonValidator.ts`, but `apply.sh` does not ship TypeScript;
it ships `dist-files/`, and on this host compiled files are edited by hand
as a matter of routine. A source-only guard can pass while the thing that
lands on 104 says something else.

```bash
node backend-patches/addon-catalogue/test_addon_shipped.cjs
```

240 assertions, all passing:

- **Shipped files parse** (12): every file in `dist-files/` exists and
  passes `node --check`.
- **Shipped validator** (4): the compiled `AddonValidator.js` still carries
  the same `addon_key` pattern and three enums the source-sync guard pins,
  so source and shipped cannot drift apart unnoticed.
- **Seed fidelity** (115): the SQL seed is compared field-for-field against
  `plans-billing/addons/AddonCatalogue.js` - the compiled catalogue that is
  live on 104 today, which is the real "before" the seed has to reproduce,
  rather than a `.ts` in a checkout that may have moved on. Key, name,
  price, setup fee, unit, max quantity, purchasable, reason, entitlement key
  and grants, on all ten rows, plus `status = 'A'` on every one. This is the
  patch's central safety claim - "nothing already sold disappears" - and
  until now nothing tested it.
- **Migration parity** (103): the sequelize-cli migration's seed says the
  same thing as the SQL seed, so a fresh install and a direct deploy cannot
  produce two different catalogues. The migration's own comment asks for the
  two to be kept in step; this is what notices when they are not.
- **Anchors** (6): the anchors in `patch_addon_route_mount.py` appear
  exactly once each in a real compiled `routers/Admin/index.js`, the
  idempotence marker is still declared, and the reference build is a clean
  "before".

Negative-controlled, not just asserted: mutating the seeded price of
`international` from 20 to 21, deleting the `storage` row, seeding
`ai-copilot` as `'D'`, and stripping the `addon_key` pattern out of the
shipped compiled validator were each run against a copy of this directory,
and each one failed the test with the message naming that specific problem.
A test that passes on a broken input is worse than no test.

## Load / performance

Unlike `plan-status-default`, this patch touches no unauthenticated public
endpoint - every route it adds sits behind `adminAuth`
(`admin/addon/list`/`.../upsert`/`.../change-status`/`.../delete`), and the
one existing endpoint whose *data source* changes,
`GET /api/company-addon/catalogue`, sits behind ordinary user auth. So the
honest claim is narrower than "load tested" here too: no anonymous request
this session could make reaches any of this patch's code paths at all.

**What is prepared, not executed:** `loadtest/addon-catalogue-load.js` (k6),
same bounded-rate convention as `plan-status-default`'s (single-digit
req/s, 15-20s per scenario):

- `admin_addon_list`: paginated reads against the screen a super-admin
  actually sits on.
- `admin_addon_upsert`: creates a throwaway, non-purchasable add-on,
  asserts it comes back `status: 'A'` (the active-by-default guarantee this
  patch depends on), deactivates it as cleanup.
- `company_addon_catalogue`: the one path this patch changes the behaviour
  of for a real customer - same endpoint, same response shape, now reading
  the database. Also asserts every returned row still carries `id`, `price`,
  `per` and `purchasable`, so a shape drift fails the load test loudly
  rather than showing up as a quiet blank card in the app.

  **Correction (18 Sep, on review):** an earlier draft of this section said
  those four fields are what `src/lib/addons.ts`'s `fromCatalogue()` merge
  expects. That is not what the portal does. `fromCatalogue()` reads the
  hard-coded `CATALOGUE_ADD_ONS` array in `src/lib/product-plans.ts`; the
  only things the portal takes from this endpoint are `id`, `purchasable`,
  `reason` and `max_qty` (`src/pages/admin-settings/billing/add-ons/
  index.tsx`, the `sellable` query). Asserting the shape is still worth
  doing - `id` and `purchasable` really are read, and `price`/`per` are what
  Phase 2 will need - but the stated reason was wrong. See "What this does
  not put in sync" below.

Each scenario needs its own token (`ADMIN_TOKEN` for the first two,
`USER_TOKEN` for the third) and is skipped, not faked, without one - this
session has neither. `docker` is also unavailable here
(`docker ps` → permission denied), so even with tokens this session could
not have run k6 itself. Run with:

```bash
ADMIN_TOKEN=... USER_TOKEN=... docker run --rm -i -e ADMIN_TOKEN -e USER_TOKEN grafana/k6 run - < backend-patches/addon-catalogue/loadtest/addon-catalogue-load.js
```

Every response-shape assumption the script makes (`data.result.status`,
`data.result.uuid`, `data.result.addons`) was checked against the actual
controller code (`sendSuccess`'s wrapping in `BaseController.ts`,
`AdminAddonController.upsert`/`.list`, `CompanyAddonController.catalogue`)
before being written, not assumed from memory.

## Build verification

`npx tsc --noEmit` on `default-api`: the same 8 pre-existing, unrelated
errors as the plan-status-default fix (diffed line-for-line, none new) at
every stage - after adding the new files, after adding `changeStatus`, and
after the final router-mount restore (see "A note on this session's own
process" below).

`admin-portal`: a full `vite build` to a scratch output directory (never the
committed `dist/`) succeeds; the built bundle was grepped to confirm
`"Included on these plans"`, `"Add-ons"` and `"admin/addon/list"` are
actually present in the shipped JS, not just in source.

## Anchors

`patch_addon_route_mount.py`'s anchors are the byte-exact `diff` between
this repo's own `tsc && tsc-alias` build run twice - once with the router
mount reverted, once with it applied - the same technique
`plan-status-default`'s anchors were produced with. Rehearsed against a
real "before" build: functionally identical output to the real "after"
build (the only difference is which existing `require` line the new one is
anchored after - cosmetic, both pass `node --check`), confirmed idempotent
on a second run.

Every other file this patch ships (`helpers/AddonCatalogue.js`, both new
models, the new controller/validator/route) is deployed as a **full file
copy with a timestamped backup**, not an anchored patch - because
`AddonCatalogue.ts` already exists in production (from the
`plans-billing/addons` deploy) in a state this session could not `scp` a
copy of to verify byte-for-byte, and every other file is brand new, so
there is no existing content an anchor could even apply against. A full
copy is the safer choice when the "before" state on the actual target
cannot be confirmed - anchoring against a guess would either silently do
nothing (if the guessed anchor is not found) or, worse, partially match
something it should not.

## A note on this session's own process

While building the anchor for `routers/Admin/index.ts`, this session
temporarily reverted that file's two-line mount (import + `adminRoute.use`)
on the live `default-api` checkout to produce a clean "before" build for the
diff, and initially left it reverted while writing the SQL and `apply.sh`.
That was caught and fixed before committing - `git status`, then a direct
diff against the backed-up "after" version, confirmed the mount was back in
place and `tsc --noEmit` still showed the same 8 pre-existing errors - but
it is recorded here because the checkout is shared with other active work
(not an isolated worktree), and a silently-reverted shared file is exactly
the kind of mistake that should be caught, not just avoided by luck.

## After apply - what to look at

1. `apply.sh` step 7 queries `information_schema` and the row count
   directly; expect 10 rows and a status default of `A`.
2. In the admin portal, open **Add-ons** in the sidebar, edit the
   "International calling pool" row, change its price, save. Then check that
   `GET /api/company-addon/catalogue` reflects the new price within 60
   seconds - proving the super-admin edit reached the live purchase path,
   not just the admin screen.

   **Check it against the endpoint itself** (an authenticated `curl`, or a
   direct query against `addon_catalogue`), **not against the portal's
   billing Add-ons screen.** An earlier draft of this step offered that
   screen as an equivalent way to look, and it is not: it renders the name
   and price from the hard-coded `CATALOGUE_ADD_ONS` array and takes only
   `purchasable`, `reason` and `max_qty` from the server, so it will keep
   showing the old price however well this patch worked. That divergence is
   real and is described under "What this does not put in sync".
3. Create a brand-new add-on, leave "Add-on is active" checked (the
   default), save. Confirm it shows **Active** immediately and appears in
   the billing add-ons screen without a separate activation step - the same
   thing the plan-status-default fix proved for plans, now proven for
   add-ons too.
4. Mark one add-on `NOT_AVAILABLE` on one specific plan in the override
   picker, save, re-open the drawer, confirm the override round-trips.
   (This override has no visible effect on a real purchase yet - Phase 2 -
   this step only confirms the data survives a save/reload.)

## Rollback

- **default-api**: on 104,
  `dist/helpers/AddonCatalogue.js.bak-addon-catalogue-<stamp>` restores the
  old data source; `dist/routers/Admin/index.js.bak-addon-route-mount-
  <stamp>` un-mounts the route; then `pm2 reload default-api
  --update-env`. The new model/controller/validator/route files can simply
  be deleted afterwards - nothing else requires them once the mount is
  rolled back.
- **admin-portal**: on the admin host,
  `/var/www/admin-portal/dist.bak-addon-catalogue-<stamp>` swaps back in
  for `dist/`.
- **Schema**: the two new tables can be dropped outright - nothing else in
  this deploy reads `addon_plan_overrides`, and `addon_catalogue` reverting
  just means `AddonCatalogue.ts` falls back to its seed array (the same one
  the table was seeded from) the next time its cache tries to refresh and
  fails.

## Apply runbook

The short version, in order. Nothing below has been run against 104 by the
session that wrote it - see "What could not be verified from here".

### Preconditions

1. **`plans-billing/addons` is already applied to 104.** `apply.sh` step 1
   now checks this and stops if not. It has not been confirmed from here;
   `--check` cannot confirm it either, because the evidence is on the target.
   Either run step 1 on its own first, or just let `apply.sh` fail there -
   it fails before changing anything.
2. **Do not rebuild `dist/` from `src/` on 104.** See the section above.
   `signup-lead-gate` exists there only as compiled files and a wholesale
   rebuild silently reverts it. This patch ships specific files and one
   anchored edit, and touches none of `signup-lead-gate`'s four files.
3. **`backend-patches/signup-v2/` and `backend-patches/plan-status-default/`
   have other work in flight.** `plan-status-default` should land before or
   independently of this; they share no files.
4. **Two migrations that the committed `Plan.ts` model depends on are
   untracked** in the default-api checkout
   (`20260912060000-plan-pricing-page-fields.js`,
   `20260915103000-plan-product-lines.js`). They create `show_on_pricing`,
   `sort_order`, `product_line`, `tier_rank` and the rest. This patch does
   not need them, but a fresh install built from committed source would come
   up with a model expecting columns nothing creates. Commit them.
5. A window where a `pm2 reload` is acceptable. The reload is a rolling
   cluster reload, not a restart, but it is still a production event.

### Order of operations

```bash
bash backend-patches/addon-catalogue/apply.sh --check   # local only, run this first
bash backend-patches/addon-catalogue/apply.sh
```

`--check` proves: every compiled file parses; both test suites pass (24 + 240
assertions); the admin-portal checkout carries the Add-ons screen. It exits
before the first `ssh`.

Then `apply.sh` runs eleven steps and stops at the first failure:

| Step | What it does | How you know it landed |
|---|---|---|
| 1 | Prerequisite check on 104 | prints `prerequisite present` |
| 2 | Stage files under `/root/patches-staged/addon-catalogue-18sep` | `scp` is silent; a failure is fatal |
| 3 | Schema: two tables, seeded once | step 9 proves it |
| 4 | Copy six compiled files, backing up `AddonCatalogue.js` | a `.bak-addon-catalogue-<stamp>` appears |
| 5 | Anchored mount of `/api/admin/addon` | prints `patched:` (or `already patched:`) |
| 6 | `node --check` on all seven touched files | prints `ok <file>` seven times |
| 7 | `pm2 reload default-api --update-env` | `pm2 list` row is `online`, restart count +1 |
| 8 | Build admin-portal, back up and rsync `dist/` | a `dist.bak-addon-catalogue-<stamp>` appears |
| 9 | Query the table and the column default | `addon_catalogue rows: 10 \| status default: A` |
| 10 | Grep the deployed bundle | `confirmed: Add-ons screen is in the deployed bundle` |
| 11 | Unauthenticated `POST admin/addon/list` | `-> 401` or `403`, then `pass: mounted and guarded` |

Step 9 printing anything other than `10` means the seed did not run as
expected - most likely the table already existed with rows. That is not
automatically wrong, but stop and look before going on.

### Then, by hand

The four checks under "After apply - what to look at", in that order. Check
number 2 against `GET /api/company-addon/catalogue` itself, not against the
portal's billing Add-ons screen - see "What this does not put in sync".

### Rollback

In reverse order, and each step is independent of the others:

```bash
# 1. admin-portal (on mcm-api-new / 104 - same box as default-api)
mv /var/www/admin-portal/dist /var/www/admin-portal/dist.failed
mv /var/www/admin-portal/dist.bak-addon-catalogue-<stamp> /var/www/admin-portal/dist

# 2. default-api route mount + data source (on mcm-api-new)
cd /var/www/prod/default-api
cp dist/routers/Admin/index.js.bak-addon-route-mount-<stamp> dist/routers/Admin/index.js
cp dist/helpers/AddonCatalogue.js.bak-addon-catalogue-<stamp> dist/helpers/AddonCatalogue.js
node --check dist/routers/Admin/index.js && node --check dist/helpers/AddonCatalogue.js
pm2 reload default-api --update-env

# 3. optional: the now-unreferenced new files
rm -f dist/models/AddonCatalogueEntry.js dist/models/AddonPlanOverride.js \
      dist/controllers/Admin/AdminAddonController.js dist/validators/AddonValidator.js \
      dist/routers/Admin/addonRoute.js

# 4. schema, only if you want it gone
# DROP TABLE addon_plan_overrides; DROP TABLE addon_catalogue;
```

Rolling back step 2 alone is enough to return the system to its previous
behaviour: the restored `AddonCatalogue.js` reads its own array again and the
admin route stops existing. The tables can be left in place indefinitely -
nothing reads them once the mount is gone, and leaving them means a re-apply
does not have to re-seed.

Note the asymmetry: **rolling back the code does not roll back a price a
super-admin already changed.** If anyone edited the catalogue between apply
and rollback, the restored array reverts them to the ten seeded values, and
any add-on created in between disappears from the purchase path while its
`company_addons` rows remain. Check `addon_catalogue` for `updated_at` newer
than the deploy before dropping anything.

## What could not be verified from here

Stated plainly rather than left implied. This session had a shell on
134.119.214.215 and read access to the `default-api` and `admin-portal`
checkouts, and nothing else.

- **Nothing was run against 104.** The prerequisite check, all eleven apply
  steps, the schema change, the reload and the three post-apply checks are
  unexecuted. `dist/routers/Admin/index.js` on 104 was never read, so the
  anchors are proved against a checkout's compiled router, not the live one.
  If 104's copy has drifted, `patch_addon_route_mount.py` will abort on its
  `assert` rather than mis-apply - which is the right failure, but it is a
  failure that would happen at apply time, not now.
- **No database was touched.** The 10-row seed is proved against
  `plans-billing/addons/AddonCatalogue.js`, not against `addon_catalogue` on
  104, which does not exist yet.
- **The k6 load test is still unexecuted.** `docker` is unavailable to this
  session and there is no `ADMIN_TOKEN` or `USER_TOKEN`. The script parses;
  nothing more is claimed for it.
- **The admin-portal build was not re-run.** The `vite build` and bundle-grep
  claims under "Build verification" are inherited from the session that
  wrote them and were not independently repeated.
- **`tsc --noEmit` was not re-run** on default-api. The "same 8 pre-existing
  errors" claim is likewise inherited.
