# A customer's own plan is always visible to them

**Status: TESTED. Not merged, not deployed.** Built 19 Sep 2026 on branch
`fix/own-plan-bypasses-status`. Nothing in this directory has been run against
production.

---

## What this is, in plain English

The owner wants to retire four old plans, so that the super-admin Plans screen
lists only what the company still sells. That is the right thing to want.

Today it cannot be done safely. 79 paying customers are still on those four
plans. If the plans are switched off right now, those 79 customers lose the
screens that show them what they are paying for — their Plan screen, their
Storage screen, and the Change plan screen they would use to move to a newer
plan. They would still be charged, and they would still be able to make calls,
but the part of the portal that explains their subscription would go blank.

This patch fixes that first. After it, a customer always sees their own plan,
even after it is switched off — and nobody else sees it. Then the four plans
can be retired without anybody noticing.

**The patch must be live and proven before any plan is switched off.** Doing it
the other way round breaks 79 customers for as long as it takes to deploy.

---

## The bug, precisely

`GET /api/plan/list` is served by `dist/controllers/PlanController.js` on
`mcm-api-new` (104.194.8.181), at `/var/www/prod/default-api`. That box is
**dist-only — there is no `src/` on it**, so this is an anchored patch against
compiled JavaScript.

An earlier patch (`backend-patches/plans-billing/patch_plan_list_visibility.py`)
already built a grandfathering exception, and its own comment says why:

> the Plan, Storage and Change plan screens look their own plan up in this list

But it built that exception over `show_on_pricing` only:

```js
const visibility = ownPlanUuid
    ? { [Op.or]: [{ show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
    : { show_on_pricing: 1 };
where: Object.assign(Object.assign(Object.assign({}, (search && {...})),
                     { status: 'A' }), visibility),
```

`status: 'A'` is a top-level **string** key; `visibility` keys on the `Op.or`
**symbol**. `Object.assign` can never let one clobber the other, so `status` is
ANDed with everything:

```sql
-- before
WHERE deleted_at IS NULL AND (show_on_pricing = 1 OR uuid = <own>) AND status = 'A'
```

The exception therefore works on `show_on_pricing` but **not** on `status`.

The fix moves `status` inside the OR, so one branch is "what is still for sale"
and the other is "the plan you are on":

```sql
-- after
WHERE deleted_at IS NULL AND ((status = 'A' AND show_on_pricing = 1) OR uuid = <own>)
```

For anybody not signed in, the SQL is unchanged.

### Where the anchor came from

Cut from the real deployed file, not from a guess at what the compiler emits.
`/var/www/prod/default-api/dist/controllers/PlanController.js` was copied down
read-only from `mcm-api-new` on 19 Sep 2026:

| | |
|---|---|
| size | 35704 bytes |
| md5 | `edd7f842d68ff14bffa6137f5309d9ff` |
| mtime | 15 Sep 2026 13:35 |
| anchor | lines 76–83 of that file, verbatim |

`--check` against the live dist re-verifies this before anything is written. If
it ever reports NOT FOUND, re-cut the anchor from the live file. **Never loosen
an anchor to make it match.**

### Sequelize semantics — verified, not assumed

Checked by generating the SQL with sequelize **6.37.8**, the copy in
`/var/www/prod/default-api/node_modules`, against a model declared exactly like
the real one (`paranoid: true, underscored: true`):

- An `Op.or` array ANDs the keys **within** each element and ORs the elements,
  correctly parenthesised. `[{status:'A',show_on_pricing:1},{uuid:X}]` becomes
  `((status = 'A' AND show_on_pricing = 1) OR uuid = X)`. It is **not** flattened.
- `Model._paranoidClause` adds `deleted_at IS NULL` at the **outermost** level,
  outside the OR. So a soft-**deleted** plan stays hidden even from its own
  customer. That is intended: deleting a plan and deactivating one are different
  acts, and only the second is grandfathered here.
- `Object.assign` copies symbol keys — which is why the existing code works at
  all — but a **second** `Object.assign` of an `Op.or` **overwrites** the first
  rather than merging. The patch therefore keeps exactly one `Op.or` in the
  object, and a test asserts it. Do not add another.
- The `Plan` model has **no** `defaultScope` and no named scopes, so nothing
  re-adds a status filter behind this clause.

---

## What else reads `status` — and what would break at the flip

The plan list is **not** the only consumer. A full sweep of the dist tree found
19 `status: "A"` literals; only 6 are on the `Plan` model. Two of those six are
real breakages and one is an open question.

| Where | What it controls | Verdict at the flip |
|---|---|---|
| `controllers/PlanController.js:83` | `GET /api/plan/list` | **BREAKS** — this patch |
| `controllers/CronController.js:573` | hourly storage-limit cron | **BREAKS** — second patch here |
| `services/PermissionTreeService.js:124` | default permission-tree fallback | **OPEN QUESTION** — see below |
| `controllers/GlobalController.js:258` | global search | degrades (cosmetic) |
| `controllers/Admin/CompanyController.js:123` | admin summary tiles | degrades (admin-only) |
| `controllers/Admin/PlansController.js:213` | tier-rank clash guard on upsert | safe |

### The storage cron — `patch_default_api_storage_cron_own_plan.py`

`notifyStorageLimitSocketCron` loads the plans its companies sit on with
`uuid IN (...) AND status = 'A'`, then treats any company whose plan is missing
from that map as a failure:

```js
if (!planStorageByUuid.has(planUuid)) {
    failedCompanies += 1;
    failures.push({ uuid: companyUuid, error: "Plan not found for company." });
    continue;
}
```

At the flip, all 79 companies would be logged hourly as `"Plan not found for
company."` — which is not true, the plan is right there — and would silently
stop receiving storage-limit notifications. The log would carry 79 false
failures every hour, which is how a real failure later gets missed.

The `status: "A"` is doing no work there: `planUuids` is built from the
`plan_uuid` of real active companies, so it can only name plans somebody is on.
The patch removes it.

**This is a separate patch and `apply.sh` does not run it.** Same root cause,
different file, different blast radius — so it is reviewed and deployed on its
own. It is inert before the flip, because today every plan is `'A'`.

### The open question — `is_default`

`services/PermissionTreeService.js:124` is the **only** `is_default` lookup
against the `Plan` model in the tree:

```js
const plan = await Plan.findOne({ where: { is_default: 1, status: "A" }, ... });
if (!plan?.uuid) return null;
```

If one of the four legacy plans is the `is_default` plan, deactivating it makes
this return `null` **platform-wide** — not just for the 79 — and every caller
falling back to the default permission tree loses its permissions.

**This is unverified and must be checked before the flip.** It is a data
question, not a code question. `documents/plans.json` cannot answer it: that
file holds only 12 plans and **none of the four legacy plans is in it** (checked
twice — by field and by case-insensitive substring). The `afterUpdate` hook in
`models/Plan.js` only maps over rows already present and never adds a missing
one, so plans created before the hook existed are permanently absent. Read the
`plans` table directly:

```sql
SELECT uuid, plan_name, status, is_default, show_on_pricing
FROM plans WHERE is_default = 1;
```

If any of the four comes back, move `is_default` to a plan that is staying
active **before** flipping.

### What is confirmed safe

All of these look the plan up by `uuid` alone, with no status filter, so they
keep working for a customer on a deactivated plan:

- `GET /api/plan/info/:plan_uuid` — `PlanController.js:98`
- entitlements and limits — `helpers/PlanEntitlementGuard.js:74` (60s cache, so
  a flip is picked up within a minute)
- **renewal charging** — `CronController.js:1790`, `:2125`
- **Stripe and invoices** — `Stripe/PaymentController.js:1395, 1698, 2158, 2683,
  2869, 2908, 3008, 3548, 3620, 3721`
- pricing and cost maths — `helpers/CommonHelper.js:2323`, `:2343`
- login token minting — `AuthController.js:747, 969, 1275, 1497, 1880, 3200`
- the admin plan list itself has no status filter, so deactivated plans stay
  visible and editable to admins

There are 9 places that `include` the `Plan` model. **None has a `where` on the
Plan side**, so there is no inner-join row-dropping risk. `Admin/CompanyController.js:213`
is `required: true` but joins on `plan_uuid` only, and a `'D'` row still matches.

No raw SQL touches `plans.status` (checked two different ways).

### Never use the delete button

The `Plan` model is `paranoid: true`. `Admin/PlansController.js:772` `remove()`
calls `plan.destroy()`, which sets `deleted_at` — and then **every** plan lookup
returns null for those 79 companies, renewals and invoices included. Deactivate
via the change-status endpoint (`PUT /admin/plans/change-status/:uuid/:status`),
never delete.

---

## Tests

```
node backend-patches/own-plan-visibility/tests/own-plan-visibility-test.cjs <dist dir>
```

Runs against a dist tree. No database, no live API, no network. The `Plan` model
is replaced with an in-memory stub that captures the where-clause the controller
built and filters fixture rows through it; the only real dependency is sequelize,
resolved the same way the controller resolves it, because the `Op` symbols have
to be the same symbols.

It asserts behaviour (which plans come back for which caller) **and** SQL shape
(generated by the real sequelize from the clause the controller actually built).

### Negative control

Run against an unpatched tree it must fail, or it is not testing the patch:

| tree | result |
|---|---|
| patched | **16 passed, 0 failed** (exit 0) |
| unpatched — the live production bytes | **12 passed, 4 failed** (exit 1) |

The four that fail unpatched are the discriminating ones:

- `signed-in caller SEES their own deactivated plan`
- `signed-in caller on a deactivated plan sees exactly for-sale + their own`
- `SQL puts status INSIDE the OR, beside show_on_pricing`
- `SQL does NOT leave status ANDed outside the OR`

The 12 that pass on both trees are deliberate: they encode behaviour that is
**supposed** to be unchanged (anonymous callers, invalid tokens, users with no
company, active plans, soft-delete still hiding). A test that passes before and
after is a regression guard, not a fraud — but it is not evidence the patch
works, which is why the four above exist.

---

## Rollout order

**The patch goes first. The flip goes last. They are not the same change window.**

1. **Deploy this patch.** Nothing changes for anyone — every plan is `'A'` today,
   so the new clause and the old one select the same rows. That is precisely what
   makes it safe to go first. `apply.sh` proves it by comparing the anonymous plan
   list before and after and failing if it moved.
2. **Prove it** with a real signed-in token against one deactivated test plan —
   ideally one with zero companies on it. The owning customer must see it; a
   different customer must not; an anonymous caller must not. Reactivate it.
   Only now is this CONFIRMED rather than DEPLOYED. `apply.sh` step 7 spells out
   the exact calls; it cannot do them itself, because no plan is deactivated yet.
3. **Deploy the storage-cron patch** and confirm the hourly cron logs no new
   `"Plan not found for company."` failures.
4. **Answer the `is_default` question** above, in the database. If one of the four
   is the default plan, move the default first.
5. **Only then deactivate the four legacy plans** — via change-status, never
   delete. Deactivate them one at a time, smallest first (Basic 6, Starter 7,
   Professional 17, Ultimate 49), checking the Plan screen of a real company on
   each one before moving to the next. Ultimate is 49 of the 79; it should be
   last, when the mechanism has already been proven on 30 other customers.

Rolling back is one file copy: restore
`dist/controllers/PlanController.js` from its `.bak-own-plan-bypasses-status-*`
backup and `pm2 reload default-api --update-env`. No schema changes.

---

## What is NOT verified

Stated plainly, because a patch that oversells itself is worse than one that
does not exist.

- **Nothing here has been run against production.** `--check`, apply, syntax
  check and both test runs were done against a read-only copy of the live dist
  staged locally. The live dist has not been written to.
- **`is_default` for the four legacy plans is unknown** (see above). Reading the
  DB credentials was blocked in this session, and `documents/plans.json` is a
  partial mirror that does not contain those four plans.
- **The 79/49/17/7/6 company counts were given to me, not measured by me.** The
  live anonymous `/api/plan/list` was probed and returns 7 plans, all
  `status='A'`, all `show_on_pricing=1`, which is consistent with those four
  legacy plans being hidden — but it cannot confirm the counts.
- **The signed-in path has not been exercised against production**, because that
  needs a real customer token. The signed-in behaviour is proven only by the
  offline test.
- **The front-end has not been checked** for its own `status === 'A'` filter on
  the `/plan/list` response. This is a backend tree; a client-side filter would
  be an independent break invisible from here. Worth one grep of the SPA before
  the flip.
- **`documents/plans.json` being stale is a pre-existing defect** that this patch
  does not touch. Two readers (`CRMController.js:588`, `UserController.js:1993`)
  look plans up in it by uuid, so for the 79 companies that lookup already
  returns nothing **today**. Neither reader filters on status, so the flip does
  not make it worse — but somebody should look at it separately.
