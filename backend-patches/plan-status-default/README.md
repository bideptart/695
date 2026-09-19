# Plan status: active by default (17 Sep 2026, re-verified 18 Sep 2026)

Closes the bug behind "the plans active/deactivate status is broken": a plan
built in the super-admin Plans module could have "Show on the pricing page"
checked and still never appear, because it was born Inactive and nothing told
the admin to go activate it separately.

**State as of 18 Sep 2026: half applied.** The admin-portal half is already
live on 104; the default-api half (column default + validator backstop) is
built, tested and staged here, and has not been applied. The runbook below
says exactly what is left to do. See "What is already live" for the evidence.

## Before you apply this or any other patch on 104

**Never rebuild default-api's `dist/` wholesale from `src/` and redeploy it
on 104.** At least one other live patch is applied directly to compiled
files there outside this repo's normal build - as of 18 Sep 2026,
`backend-patches/signup-v2/apply-lead-gate.sh`'s `signup-lead-gate` patch,
in `middlewares/SignupIdentityValidationGuard.js`, `routers/validatorRoute.js`,
`controllers/ValidatorController.js` and `controllers/AuthController.js`
(marker string `signup-lead-gate`, backups alongside as
`*.bak-signup-lead-gate-*`). A wholesale rebuild-and-deploy silently reverts
it - no error, no conflict, production just goes back to the bug it fixed -
and there is uncommitted work of unknown provenance (12-15 Sep, untouched by
either patch's author) sitting in that same checkout's auth/validator files
that a source build would carry into production unreviewed alongside it.

This patch does not do that: it ships one small anchored edit to each of two
compiled files, never a full rebuild, and touches none of the four files
above. `apply.sh` counts how many of those four still carry their marker
before it touches anything and again after the reload, and fails if the count
dropped - so a mistake here is caught rather than assumed away.

The same rule now applies to the **admin-portal** bundle, for the same reason
in a different shape: that checkout (`/home/ucaas/UCAAS/mcm-repos/admin-portal`)
carries a newer add-ons catalogue screen and a large pile of uncommitted work
(a `@canvasjs` → `recharts` dependency swap, deleted Dashboard components,
~20 modified files). A fresh `vite build` from it ships all of that. An
earlier draft of `apply.sh` did exactly that as a routine step; it no longer
does.

## Where this runs

**One host, not two.** `default-api` and the super-admin portal's static
bundle both live on `104.194.8.181`, ssh alias `mcm-api-new`. An earlier draft
of `apply.sh` sent the admin-portal half to `mcm-new` (142.93.121.121). That
is the PBX / Acepeak product, a different codebase with its own
`/var/www`, and the rsync would have landed on it - see
`backend-patches/HOSTS.md`.

Established 18 Sep 2026 by asking each origin directly, pinning the IP past
Cloudflare rather than trusting DNS:

```
$ curl -sk --resolve admin-unified.mycountrymobile.com:443:104.194.8.181 \
      https://admin-unified.mycountrymobile.com/ | grep title
    <title>MyCountry Admin</title>          # matches admin-portal's own index.html
$ curl -sk --resolve admin-unified.mycountrymobile.com:443:142.93.121.121 \
      https://admin-unified.mycountrymobile.com/ | grep title
    <title>Acepeak</title>                  # 142's default vhost - answers this for any Host
$ curl -s https://admin-unified.mycountrymobile.com/ -o /dev/null -w '%{http_code}\n'
403                                         # Cloudflare/origin refuses an unpinned request
```

Both `api2.mycountrymobile.com` and `admin-unified.mycountrymobile.com` sit
behind Cloudflare, so DNS returns Cloudflare addresses for both and tells you
nothing about the origin. **134.119.214.215 is this box** - the frontend
source and the deployed SPA, no `default-api`, nothing for this patch to do
there. An earlier session mistook it for the API host; nothing in this
directory targets it, and nothing concluded from that episode about patch
scripts "corrupting" a dist survives: the scripts were simply pointed at a
machine that has no dist.

## Apply

```bash
bash backend-patches/plan-status-default/apply.sh --check   # read-only preflight
bash backend-patches/plan-status-default/apply.sh           # preflight, then apply
```

See the runbook below for order, preconditions and rollback.

## The bug

`plans.status` is `ENUM('A','D') DEFAULT 'D'`. The admin-portal Plans drawer
(`AddPlanDrawer.tsx`) never sent `status` on create - it only ever *displayed*
it, read-only, when editing a plan that already had one. So every new plan
fell straight into the column default, `'D'` (Inactive), and
`GET /api/plan/list` requires `status = 'A'`. The drawer's own header even
carried a line documenting this as expected: *"A new plan starts inactive on
the pricing page until it is saved and activated."* That is backwards from
how every enterprise billing console does it - Stripe's Products, Chargebee's
Plans - both default a new price to active and require an explicit action to
archive one, never the reverse.

Two independent layers were fixed, either sufficient on its own:

1. **admin-portal** (`Plans/AddPlanDrawer.tsx`, `constant.ts`, `schema.ts`):
   a new "Plan is active" checkbox in the Basics section, defaulting to
   checked (`is_active: true` in `constant.ts`), and the save payload now
   always names `status` explicitly. This is a static-asset deploy, not a
   Node process. **Already live** - `apply.sh` verifies it rather than
   rebuilding it.
2. **default-api** (this patch, not yet applied): the column's own default
   moves `'D' → 'A'` (`models/Plan.ts`, migration
   `20260917090000-plan-status-default-active.js` for a fresh install;
   `plan-status-default.sql` for the live database), and the `upsert` Joi
   validator now names `status` explicitly rather than leaving it to the
   `.unknown(true)` escape hatch. This is the backstop for any OTHER caller
   of `admin/plan/create` that does not send a status - a script, a future
   integration, a different frontend.

Nothing here touches an existing row. A plan an admin has genuinely
deactivated stays deactivated; a plan flagged hidden (`show_on_pricing = 0`)
stays hidden. Only what a *future, status-less* insert becomes changes.

## What is already live (checked 18 Sep 2026, not assumed)

The deployed admin bundle on 104 carries the fix and no longer carries the
old copy:

```
$ idx=$(curl -sk --resolve admin-unified.mycountrymobile.com:443:104.194.8.181 \
        https://admin-unified.mycountrymobile.com/ | grep -oE '/assets/index-[A-Za-z0-9_-]+\.js')
/assets/index-BXc09kOr.js
$ curl -sk --resolve ... "$idx" > bundle.js
$ grep -o 'Plan is active' bundle.js | wc -l              -> 2
$ grep -o 'A new plan starts inactive' bundle.js | wc -l  -> 0
$ grep -o 'A new plan is Active as soon' bundle.js        -> present
```

That bundle is *newer* than the plan-status commit: it also contains
`Included on these plans`, a string that exists only in the add-ons catalogue
screen (admin-portal commit `81a413a`, 18 Sep). So someone has already shipped
an admin-portal build past this fix. Two consequences:

* This patch's admin half needs no deploy. Rebuilding would be a regression
  risk, not a no-op.
* The **add-ons screen is live in the super-admin portal**. Whether its
  backend counterpart is deployed is `backend-patches/addon-catalogue/`'s
  question, not this one - but if it is not, that screen is live against
  missing endpoints. Worth confirming before this patch's reload, because a
  `pm2 reload default-api` is when someone will notice.

## What was already correct on the read side (checked live, not assumed)

`GET https://api2.mycountrymobile.com/api/plan/list` returns only rows that
are both active and for sale - verified 18 Sep 2026, 7 rows, every one
`status: 'A'` and `show_on_pricing: 1`:

```
Contact centre Essentials   status=A  show_on_pricing=1  SUPPORT
Contact centre Advanced     status=A  show_on_pricing=1  SUPPORT
AI voice agent              status=A  show_on_pricing=1  AI
AI chat agent               status=A  show_on_pricing=1  AI
Business phone Standard     status=A  show_on_pricing=1  BUSINESS
Business phone Pro          status=A  show_on_pricing=1  BUSINESS
Contact centre Premium      status=A  show_on_pricing=1  SUPPORT
```

That filter is `plans-billing`'s `patch_plan_list_visibility.py`
(`status: 'A'` plus `show_on_pricing: 1`, widened to include the caller's own
plan when a valid login token is present). It is unchanged by this patch.

**One correction to an earlier claim here.** This repo's pricing page
(`src/lib/pricing-cards.ts`) does *not* consume both fields. It reads
`show_on_pricing` (line 121, permissively: absent or null counts as visible)
and never mentions `status` at all - `grep -n status src/lib/pricing-cards.ts`
returns nothing. `status` filtering happens **server-side only**. That does
not weaken the fix - the endpoint never emits a `'D'` row, so the page never
sees one - but it does mean the pricing page has no second line of defence:
if the server-side `status` filter were ever dropped, inactive plans would go
straight onto the page. Worth knowing; out of scope to change here.

## Anchors

`patch_plan_status_default.py`'s anchors are not hand-typed. They are the
byte-exact `diff` between this repo's own `tsc && tsc-alias` build of
`src/models/Plan.ts` / `src/controllers/Admin/PlansController.ts` run twice -
once with the fix reverted, once with it applied - so the patch is proven
against real compiler output, not a guess at what the compiler produces.

**Re-verified 18 Sep 2026** by rebuilding both sides from scratch:

* `tsc` on the current source: 8 pre-existing errors, **none** in
  `models/Plan.ts` or `controllers/Admin/PlansController.ts`.
* `tsc` on a copy with the fix reverted (comment block removed, `"D"`
  restored, the `status:` validator line deleted): each anchor appears
  **exactly once** in that build's output.
* Running the patch against that "before" build and comparing with the real
  "after" build, comments stripped by the TypeScript parser itself:
  `models/Plan.js` **IDENTICAL**, `controllers/Admin/PlansController.js`
  **IDENTICAL** (10,651 and 36,684 bytes respectively). The only raw
  difference is comment wording - the compiled patch uses shorter inline
  comments than the TS source's block comment. Both pass `node --check`.

The script asserts each anchor appears exactly once and aborts if the
deployed dist has drifted from this source tree. **It validates every file
before writing any of them**, so a drifted second file cannot leave the first
one half-patched. Re-cutting the anchors from a fresh `scp` of the live
compiled files, the way `plans-billing`'s patches were done, is the fallback
if that assert ever fires.

**The one thing that cannot be proven from this box:** whether these anchors
match the *deployed* dist on 104. The copy of `dist/` in this workstation's
`default-api` checkout is from 9 Sep and predates the pricing-page fields
entirely (`show_on_pricing` appears in it zero times), so it is no witness.
The live API clearly *does* serve `show_on_pricing` and `product_line`, so the
deployed build is newer than that local copy - but "newer" is not "byte-equal
to a build of this source". That is exactly what `apply.sh --check` answers,
in one read-only ssh, before anything is written. Run it first.

Note also that `dist/controllers/Admin/PlansController.js` on 104 carries a
second live dist patch, `backend-patches/default-api/patch_plan_activate_limit.py`
(`MAX_ACTIVE_PLANS`). It edits `changeStatus`, several hundred lines from this
patch's Joi anchor, so the two do not collide - but it is another reason the
deployed file is not a plain build of `src/`, and another reason never to
rebuild it wholesale.

## Security and regression testing

`test_plan_status_default.cjs` - no database, no running server, no network:

```bash
node backend-patches/plan-status-default/test_plan_status_default.cjs
# or: DEFAULT_API_DIR=/path/to/default-api node test_plan_status_default.cjs
```

**38 assertions, all passing** (run 18 Sep 2026 against
`/home/ucaas/UCAAS/mcm-repos/default-api`):

- **Source-sync guard** (3): reads `Plan.ts` and `PlansController.ts` off
  disk and fails if either has drifted from what the rest of this test
  assumes - so a later edit that quietly undoes the fix is caught here, not
  discovered on the pricing page.
- **Accepted** (3): `"A"`, `"D"`, and an absent `status` all validate.
- **Rejected** (12), using the real `Joi` library the controller depends on,
  not a reimplementation of it: a SQL-flavoured string
  (`"A'; DROP TABLE plans;--"`), an array, a NoSQL-operator-shaped object
  (`{"$ne": null}`), a bare number, wrong case, leading/trailing whitespace,
  an empty string, explicit `null`, a 5000-character string, a third status
  value, and a boolean. Every one is rejected outright by
  `Joi.string().valid("A", "D")`.
- **Escape-hatch check** (1): an invalid `status` is still rejected even
  travelling alongside a normal, otherwise-valid payload with extra unknown
  fields - `.unknown(true)` cannot be used to smuggle a bad status past
  validation by burying it among legitimate ones.
- **Migration and SQL guard** (5, new 18 Sep): the fresh-install migration
  exists, its `up()` sets `A` and its `down()` restores `D` (a rollback that
  silently does nothing is worse than no rollback), and
  `plan-status-default.sql` sets the default without containing any `UPDATE`
  against `plans` - the promise that no existing row is touched, enforced
  rather than stated.
- **Patch-script mechanics** (14, new 18 Sep): the script edits compiled
  JavaScript on a live host, so its behaviour is proven against throwaway
  fixtures built from its own anchors. `--check` reports both anchors and
  writes nothing; a real run patches both, leaves a backup beside each, and
  both outputs still pass `node --check`; a second run is a `SKIP`, not a
  double edit; a drifted anchor **aborts non-zero** and leaves the *first*
  file unpatched; and the compiled anchors are checked to say the same thing
  the TypeScript source says (`defaultValue: "A"`, and the compiled form of
  `Joi.string().valid("A", "D").optional()`).

## The schema change, rehearsed against a real MySQL 8 (18 Sep 2026)

`plan-status-default.sql` was not only reasoned about. This workstation has a
copy of the production `plans` table in a local MySQL 8.0.46
(`docker ps` → `ucaas-mysql`, database `mycountrymobile_db`, same 7 rows,
same `enum('A','D') NOT NULL DEFAULT 'D'`). The table's DDL was dumped
read-only, loaded into a throwaway schema, and the patch run against it. The
live copy was never touched (checked afterwards: still `DEFAULT 'D'`, 7 rows);
the throwaway schema was dropped.

| Rehearsed | Result |
|---|---|
| Column default | `D` → `A` |
| Column type and collation | `enum('A','D')`, `utf8mb4` / `utf8mb4_unicode_ci` - **unchanged**. `MODIFY COLUMN` restates the whole definition, so this was worth proving rather than assuming; the table's own default collation is the same one, so nothing drifts. (`mysqldump` afterwards writes `COLLATE utf8mb4_unicode_ci` without the redundant `CHARACTER SET utf8mb4` - a dump-formatting difference, not a schema one; `information_schema` reports `utf8mb4` both before and after.) |
| A row that was `'A'` | still `'A'` |
| A row an admin deliberately set to `'D'` | still `'D'` - this is the promise the patch makes, and it holds |
| A row inserted **before** the patch with no status | still `'D'` - the fix is not retroactive, by design |
| A row inserted **after** the patch with no status | born `'A'` - the bug, closed |
| Running the file twice | no error, no change the second time |
| Lock impact | the same `ALTER` is accepted with `ALGORITHM=INSTANT` on 8.0.46, i.e. metadata-only: no table rebuild, no blocking read or write. `apply.sh --check` prints the live server's version so you can confirm it is an 8.0 before relying on that. |

**Negative controls, so the suite is trusted rather than believed.** Four,
each restored afterwards and re-verified passing:

| What was broken | What failed |
|---|---|
| `Plan.ts` `defaultValue` back to `"D"` | `Plan.ts status column is no longer defaulted to A` |
| Patch script's replacement text set to `"D"` | `the model anchor's replacement must default status to A` |
| An `UPDATE plans SET status='A'` appended to the SQL | `plan-status-default.sql must not UPDATE any existing row` |
| Migration's `down()` changed to `"A"`, then deleted | `down() must put the plans.status default back to D`, then `the fresh-install migration ... is missing` |

**Authorization** - reviewed *and* probed live, 18 Sep 2026. An earlier draft
of this README said these routes "sit behind `adminAuth` in
`routers/Admin/plansRoute.ts`". That is the wrong file and reads alarmingly
if you check it: in `plansRoute.ts` only `/list` names `adminAuth`, and
`create`, `change-status` and `delete` name no middleware at all. The guard is
one level up, at the mount point in `routers/Admin/index.ts`:

```ts
adminRoute.use("/plan", adminAuth, plansRoute);
```

which covers every route in the file. Confirmed against the running API:

```
$ curl -s -X POST -d '{}' https://api2.mycountrymobile.com/api/admin/plan/list
{"message":"Authorization header missing"}    401
$ curl -s -X PUT  https://api2.mycountrymobile.com/api/admin/plan/change-status/000.../D
{"message":"Authorization header missing"}    401
```

Unchanged by this patch either way. The public `GET /api/plan/list` path is
not touched either - see "What was already correct" above.

**Out of scope, checked to confirm it stayed that way:** `plan_name`,
`description` and every other field's validation in the same Joi schema is
untouched - this patch's diff against the schema is exactly one new line.

## Build verification

`npx tsc` on `default-api`: 8 pre-existing errors, none of them in
`models/Plan.ts` or `controllers/Admin/PlansController.ts`. Re-confirmed
18 Sep by compiling twice - the fixed source and a fix-reverted copy - and
diffing the two full error lists: identical, line for line, apart from the
absolute path prefix of the scratch copy. The errors are in `app.ts`,
`PersonStateController.ts`, `UserController.ts`, `VoicemailProcess/index.ts`
and `AuthMiddleware.ts`, and they predate this work.

`admin-portal`: `node --test tests/plan-schema-test.cjs` - **71 assertions,
all passing**, re-run 18 Sep 2026. One correction: an earlier draft called
this "`npm run build`'s test step". It is not. `npm run build` is
`tsc --noEmit false --skipLibCheck && vite build` and runs no tests, at HEAD
and in the working tree alike. The test is real and passes; it just has to be
run on purpose.

## Load / performance

This patch changes what a *new* plan defaults to; it does not touch the
public read path's query, indexes, or response shape. So the honest claim is
narrower than "load tested the fix" - it is "confirmed the read path this
change sits next to is unaffected, and prepared (not executed) a check on the
path the fix actually touches."

**What was run** (18 Sep 2026), a light sequential latency sample - a spot
check, not concurrent load, the same footprint as the verification `curl`
calls used throughout this fix:

```
GET /api/plan/list        req 1: 200 in 0.524s
                          req 2: 200 in 0.529s
                          req 3: 200 in 0.265s
                          req 4: 200 in 0.543s
                          req 5: 200 in 0.539s
GET unified.../pricing            200 in 0.095s
```

Flat and unremarkable, as expected for an unchanged query.

**What is prepared, and how far it got:** `loadtest/plan-status-load.js` (k6),
extending the existing `backend-patches/signup-v2/loadtest/signup-load.js`
pattern:

- `pricing_page` / `plan_list`: 6 req/s for 30s each, staggered, against the
  same public surface signup-v2's load test already covers - re-run here as
  a before/after regression check that a plans-table default change did not
  slow down or break the read path. Thresholds: p95 < 1.5s, error rate < 2%.
  Also asserts every row the public endpoint returns is `status: 'A'` -
  keeping the plan-list-visibility guarantee (`plans-billing` fix 1) honest
  under load, not just at rest.
- `admin_mutate`: the scenario that actually exercises this fix - creates a
  plan with **no** `status` field (the exact shape the bug used to accept),
  asserts it comes back `status: 'A'`, then deactivates it again as cleanup.
  Needs `ADMIN_TOKEN`; skipped without one.

The script was **parsed and its options resolved by k6 itself** on 18 Sep
(`docker run --rm -i grafana/k6 inspect -`), which confirms the syntax,
scenario wiring and thresholds and confirms `admin_mutate` is correctly
absent without a token. It has **not been run**: the load scenarios generate
real traffic against production and the mutate scenario writes real plan
rows, and neither is this session's call to make. Run it with:

```bash
docker run --rm -i grafana/k6 run - < backend-patches/plan-status-default/loadtest/plan-status-load.js
ADMIN_TOKEN=... docker run --rm -i -e ADMIN_TOKEN grafana/k6 run - < backend-patches/plan-status-default/loadtest/plan-status-load.js
```

---

# Apply runbook

One host: `mcm-api-new` = 104.194.8.181. The admin-portal half is already
live and is verified, not redeployed. Nothing below rebuilds `dist/` from
`src/`.

## Before you start

- [ ] `pm2 list` on 104 shows `default-api` online. (If it does not, stop -
      this is not the patch to debug that with.)
- [ ] `node backend-patches/plan-status-default/test_plan_status_default.cjs`
      prints **38 assertions passed** on the machine you are applying from.
- [ ] You know who else is mid-apply on 104 today. `signup-v2` and
      `addon-catalogue` are both live work in this repo; step 6 guards the
      first, and the second shares no file with this patch, but a `pm2 reload`
      is felt by everything.
- [ ] You can roll back: you are not applying this at a moment when a
      four-minute reload window is unaffordable.

## Step A - preflight, read-only

```bash
bash backend-patches/plan-status-default/apply.sh --check
```

Writes nothing to the live service. It stages the two files under
`/root/patches-staged/plan-status-default/`, then reports:

- `OK models/Plan.js - anchor matched once`
- `OK controllers/Admin/PlansController.js - anchor matched once`
- the live MySQL server version (expect an 8.0; the schema change was
  rehearsed on 8.0.46 and is instant there)
- the current `plans.status` type, default and collation (expect
  `enum('A','D') DEFAULT D COLLATE utf8mb4_unicode_ci`; a default of `A`
  means the schema half is already applied and step 1 will be a harmless
  no-op)
- `signup-lead-gate markers present in N of 4 files before this apply` (expect 4)

**Must be true to continue:** both anchors `OK` (or `SKIP - already applied`),
and the signup-lead-gate marker count recorded (4 is the expected number; step 6 fails only if this apply *reduces* it).

**If an anchor reports `ABORT: ... matched 0 times`:** the deployed dist has
drifted from this source tree. Do not force it. `scp` the live file down,
diff it against `$SCRATCH` build output, re-cut the anchor from the live
bytes - `plans-billing`'s patches were all cut that way - and re-run the
tests before trying again.

**If the admin bundle check in step 8 would fail** (verify it early if you
like: `curl` the bundle as shown in "What is already live"), the drawer half
has been reverted by a later admin-portal deploy. Rebuild it from a **clean**
checkout of admin-portal commit `f9c5b81` - never from the working tree,
which carries unrelated uncommitted work - and ship only `dist/` to
`104:/var/www/admin-portal/dist`, backing up the existing `dist/` first. The
backstop this patch adds means the API is still correct without it; only the
super-admin's own UI is.

## Step B - apply

```bash
bash backend-patches/plan-status-default/apply.sh
```

It re-runs the whole preflight first, then, stopping at the first failure:

| Step | What it does | Must be true after |
|---|---|---|
| 1 | `plan-status-default.sql`: `ALTER TABLE plans MODIFY COLUMN status ENUM('A','D') NOT NULL DEFAULT 'A'` | mysql exits 0. No row is written; on MySQL 8.0 this is metadata-only (proven `ALGORITHM=INSTANT`-capable in rehearsal), so no rebuild and no blocking. |
| 2 | `patch_plan_status_default.py` on `dist/` | `PATCHED` (or `SKIP`) for both files, with a `.bak-plan-status-default-<stamp>` beside each. Never a partial: the script validates both before writing either. |
| 3 | `node --check` on both patched files | `ok dist/models/Plan.js`, `ok dist/controllers/Admin/PlansController.js`. A failure stops the script *before* the reload, so bad syntax never reaches a running process. |
| 4 | `pm2 reload default-api --update-env` | `default-api` shows `online` in `pm2 list`. Cluster reload: no dropped connections. |
| 5 | reads `information_schema` | `plans.status default is now: A`, and the script exits non-zero if it is anything else. |
| 6 | re-greps the four signup-lead-gate files and compares with the preflight count | `signup-lead-gate markers: 4 before, 4 after`. Fails if the count dropped. This is the guard against the wholesale-rebuild failure mode; a drop is an incident, not a retry. |
| 7 | `GET /api/plan/list` | `200`, `rows: 7`, `not status A: none`, `hidden leaked: none`. Row count may legitimately differ later; `none`/`none` may not. |
| 8 | fetches the live admin bundle past Cloudflare | `confirmed: the deployed bundle (/assets/index-...js) carries the fix`. |

## Step C - confirm by hand, in the product

The API-side checks above prove the mechanism. These prove the outcome:

1. In the super-admin portal, add a plan, leave **"Plan is active"** checked
   (the default) and **"Show on the pricing page"** checked, save, and do not
   touch the row menu. It should read **Active** in the list immediately, and
   appear on `/pricing` within one refresh - no separate activation step.
   Delete or deactivate it afterwards; note the four-active-plans limit
   (`patch_plan_activate_limit.py`) still applies and may refuse the save.
2. Uncheck **"Plan is active"** while creating a plan; confirm it saves as
   **Inactive** and does not appear in `GET /api/plan/list`.
3. The backstop, which is the half the portal cannot show you: create a plan
   through the API with **no** `status` field and confirm it comes back
   `status: 'A'`. This needs a super-admin token. The `admin_mutate` scenario
   in `loadtest/plan-status-load.js` does exactly this, or a single
   `curl -X POST .../api/admin/plan/create` will do.
4. Existing plans: unaffected. Spot-check two or three in the admin list and
   confirm their status did not change.

## Rollback

Each piece reverses on its own; none of them touches an existing row in
either direction, so there is no data to restore.

- **dist patch** (undoes the model default and the validator line):
  on 104, beside each patched file there is
  `*.bak-plan-status-default-<stamp>`. Restore both, then
  `pm2 reload default-api --update-env`, then re-run step 3's `node --check`.
- **Schema**:
  `ALTER TABLE plans MODIFY COLUMN status ENUM('A','D') NOT NULL DEFAULT 'D';`
  (or `npx sequelize-cli db:migrate:undo --name 20260917090000-plan-status-default-active.js`
  on an environment that tracks migrations).
- **admin-portal**: nothing to roll back - this runbook does not deploy it.
  If you did deploy it under step A's failure branch, the backup you took is
  `/var/www/admin-portal/dist.bak-plan-status-default-<stamp>`; swap it back
  in for `dist/`.
- **Order**: dist first, schema second, if you are undoing both. The schema
  default alone being `'A'` is harmless while the app still names `'D'`; the
  reverse is also harmless. There is no window either way.

## Live state, checked 19 Sep 2026 — this patch is now a backstop, and is NOT applied

Checked before applying, and the answer changed the recommendation. A new plan
already becomes Active on production through four independent mechanisms:

| Layer | State on 19 Sep 2026 |
|---|---|
| `plans.status` column default | `'A'` (17 rows `A`, 1 `D`) |
| Sequelize model `defaultValue` | `"A"` — **already applied**, marker `plan-status-active-default` |
| Admin UI | `Plan is active` live in the served bundle; sends `status` explicitly |
| `PlansController` insert path | already reads `(data.status \|\| 'A') === 'A'` |

A status-less insert therefore lands on `'A'` by two independent routes. The one
unapplied piece is the Joi validator naming `status` explicitly rather than letting
it through `.unknown(true)` — a declaration, not a behaviour change.

`--check` against the live dist:

    SKIP  models/Plan.js - already applied
    ABORT: controllers/Admin/PlansController.js anchor matched 0 times

The controller anchor no longer matches because the deployed file has drifted: it
carries `plan-pricing`, `plan-product-lines` (x2), `activate-limit` and
`plan-active-cap`. The script aborted and wrote nothing, which is correct.

**Recommendation: do not apply.** Re-cutting an anchor against a four-times-patched,
load-bearing controller to add a validator declaration that changes no behaviour is
risk without benefit. If it is ever wanted, re-cut from a fresh `scp` of the live
file and treat it as a new patch, not this one.

Note the marker mismatch that misled an earlier reading of this: the live model
carries `plan-status-active-default`, while an early note here grepped for
`plan-status-default` and concluded, wrongly, that nothing was applied.
