# Lane G — make the role model real

**Builder:** Security Engineer. **Branch:** `security/lane-g-role-model-20260920`.
**Date:** 20 September 2026.
**Status: CLAIMED.** Nothing here is CONFIRMED — that is the Auditor's word.
**Nothing has been deployed. Nothing was written to 104.194.8.181.**

**Every host is named.** Runtime and database evidence is from
**`104.194.8.181`**, hostname confirmed `reliablesite`, running
`node /var/www/prod/default-api/dist/app.js` as **pid 3205044**, started
**Sun 20 Sep 2026 07:46:18 UTC**. Build and test evidence is from
**`134.119.214.215`**. **Nothing came from `142.93.121.121`**, which is retired.

---

## What is verified, what is assumed, what was not checked

Put first because the programme lead asked for it explicitly, and because an
assumption presented as a finding is the failure mode being watched for.

| | |
|---|---|
| **Verified** | Everything about **this platform**. Every count below was taken from 181 and carries a positive control that returned a non-zero answer and, where it made sense, a negative control that returned zero. Every code quotation was read from the running `dist`, with file mtime older than the process start time. |
| **Assumed** | Everything about **the reference product**. The Dialpad role list, the contact-centre split and the per-feature precedence rule reached this lane as the programme lead's relayed summary. **I did not open Dialpad's documentation.** That summary was corrected twice during this session — five tiers, then six, then seven — so it is treated as a specification to build against, not as a verified fact. Where it and the documentation disagree, the documentation wins and this document is wrong. |
| **Not checked** | Whether the Admin scope **screen** offers a multi-location picker (UI lane). Whether `POST /api/user/licenses` and the other list routes need `ScopeListFilter` (lane C's open question). Whether MySQL accepts the migration's SQL — see the gap section. The ~100 report-mode guards were counted, not individually re-derived; I used the service-hardening document's arithmetic. |

---

## In plain English, first

Every person here has a job title, and behind each title there should be a list
of what that kind of person may do.

**Three of the four lists are the same list.** An agent, a location manager and a
group admin carry a tick-box list that is identical down to the last byte. And
that list has nearly every box ticked — including *delete a colleague* and
*delete one of the company's offices*.

The only thing stopping an agent doing those things is a short hard-coded list,
somewhere else in the software, of who counts as an administrator. That is one
lock where the design calls for two. Miss that one lock on any route and the
permission list behind it says yes.

We also found that the permission checking was **switched on three weeks ago**,
and the note explaining why says it was safe because the trial run refused
nobody. It refused nobody because the lists say yes to everybody. The check is
running and it is protecting nothing.

We have written the fix for the lists, and the missing job title, Supervisor.
We have not run either against the live system, because this job was read-only.

And while working we found **one door that is genuinely unlocked**: any
signed-in person can delete their company's offices, and the code that does it
has no check that the office belongs to their company. That is written up below
and it is the owner's to decide on today.

---

## THE ANSWERS ASKED FOR

### 1. Is SUPERVISOR as small as lane C scoped it?

**The row is. The role is not.** Lane C said one `roles` row, a permission tree,
17 `role_features` rows and nobody to backfill. All four hold up:

- `roles` where `name LIKE '%SUPERV%'` → **0**. Positive control `%AGENT%` →
  **1**. Negative control `%ZZQQ%` → **0**. The zero discriminates.
- `SUPERVISOR` handled in **8** live non-`.bak` dist files. Negative control
  `SUPERVISORZZZ` → **0**.
- Backfill population: users whose role label mentions "supervis" → **0**, and
  **custom roles named `*supervis*` → 0** (positive control: 16 custom roles
  exist). That is lane C's "nobody" confirmed from a second direction.

**What lane C did not have, and it changes the size.** The owner has since
decided the reference product governs, and that Supervisor is a **contact-centre**
role. **There are no contact centres in this platform's data.** Measured on 181:

| Probe | Result | Control |
|---|---|---|
| tenant databases with `call_queues` / `queues` | **0** | `ring_groups` → **83**, `call_history` → **83** |
| an invented tenant table name | 0 | (negative control) |
| `ring_groups` discriminator column | **none** — `uuid, site, name, manager, members(json), extension, …` | queues are not ring groups wearing a flag |
| tenant-api **queue** routes | **3**, all reports: `report/call-queue/list`, `/series`, `/call-queue` | tenant-api **department** routes → **7**, full CRUD |
| FreeSWITCH `autoload_configs/callcenter.conf.xml` | **absent** | 33 config files present in that directory |

A call queue on this platform is a **reporting dimension over call history**,
not a stored team with members. There is nothing to be a member of, so there is
nothing to scope a role to.

`services/AdminScopeService.js` says in its own header what SUPERVISOR is
scoped to today: *"groups — the tenant's departments (`ring_groups` in the
tenant database, read through tenant-api `department/listing`)"*, and
`member_group_uuids` is filled from that listing. The one queue-side file,
`services/alerts/QueueAlertService.js`, does not use the role at all — it
matches `/supervisor/` against the **free-text name of a custom role**, a
stand-in that has never fired because no such custom role exists.

**So: the row is small and I have built it. Making it mean what the owner
decided it should mean is not small — it needs contact centres to exist first.**
The interim is honest and cheap to unpick: the row, the tree and every rule in
`src/lib/role-model.ts` are silent about which structure a "group" is. Only
`AdminScopeService.memberGroups` names `department/listing`. Re-pointing it later
is **one function, not a data migration**.

**And the same blocker takes a second role with it.** The corrected reference
list has **seven** concepts, and **Contact Center Admin** also hangs off the
contact-centre side. It is not a missing row; it is a missing structure. A role
row for it would reach nothing. Recorded as blocked, not dropped.

**Regional Admin, by contrast, needs no row and that is settled with evidence.**
From `helpers/adminScope.js` on 181:

- `normaliseAdminScope` → `location_uuids: cleanUuidList(locations)` — a list.
- `checkScopeValue` requires at least one, validates each against the company's
  own locations, and imposes **no upper bound**.
- `decideScopeAccess` → `scope.location_uuids.includes(target.site_uuid)` — a
  membership test across the whole list.
- `scopeFilter` → `{ kind: "sites", site_uuids: [...all of them] }`.

A MANAGER carrying three location uuids reaches exactly those three offices.
**Recommendation: do not add a sixth role.** What differs from the reference
product is naming, not reach.

The part that is *not* proven: **nobody has ever used it.** People carrying a
stored `admin_scope` at all: **0 of 149** (positive control: 132 carry a
non-null `settings` blob; negative control on an invented settings path: 0).
Every MANAGER is running on the role default — their own site, one office.

**Row count proposed: one.** SUPERVISOR. Five rows in total, against seven
reference concepts, with two of the gap explained above.

### 2. What does the permission migration actually require?

Four things, and the first is the one nobody had noticed.

**(a) It requires knowing that enforcement is already ON.** The brief described
~100 report-mode guards. That is true of the guards that carry an explicit
`{ mode: "report" }`. It is **not** true of the permission layer as a whole:

```
/var/www/prod/default-api/.env   line 104:  PERMISSION_ENFORCE=enforce
                                 line 113:  ADMIN_SCOPE_ENFORCE=report
```

`.env` mtime **2026-09-20 07:45:57**; process started **07:46:18** — the process
is **21 seconds newer**, so it loaded this file. `dotenv.config()` runs at import
of `config/database.js`, which `app.js` requires. (`/proc/<pid>/environ` does
**not** show these, because dotenv populates `process.env` at runtime — a trap
worth naming: reading `/proc` would have produced the opposite conclusion, and
the positive control there, `PATH` and `PWD`, looked perfectly healthy.)

And `mcmPermissionModeStrict` in `PermissionGuard.js` fails **closed**: only the
literal word `report` disables. So every `RequirePermission` without an explicit
per-route mode **is refusing people right now**.

The `.env` comment explains why it was turned on:

> *"Safe by design: … report mode logged zero would-have-refused events over the
> preceding 7 days."*

**That zero was read wrongly.** It was not evidence that nothing would be
refused. It was evidence that the trees grant everything. This is the project's
own documented trap — *a zero from a search proves nothing until the same search
finds a control you know is there* — and it was fallen into while turning on an
access control.

**(b) It requires fixing the data, because the data is what enforcement reads.**

| Measurement on 181 | Result |
|---|---|
| `roles.permission` ADMIN | md5 `cba7d75bcf685e57b8ee8344b9cdae6d`, 3,443 bytes |
| AGENT / MANAGER / SUB-ADMIN | md5 `58d14521348f1ce18c031d9bcfb22a83` — **byte-identical**, all three |
| ADMIN vs MANAGER, leaf by leaf | **2** of 140 leaves differ, both call-report scope. **0** keys present in one and not the other |
| `role_features` | 51 rows, 17 plans, **3 roles** — no ADMIN row, no SUPERVISOR row. **27 rows** carry a NULL tree |

Lane C's headline was "17 of 82 companies have no agent/manager distinction".
That is right and it **understates the problem**. Resolving the effective tree
per company through the live fallback chain:

| Tree source | Companies | Agent may edit people | delete people | delete sites | Negative control |
|---|---|---|---|---|---|
| `plan_role_feature` | 66 | 66 | 66 | 66 | 0 |
| `roles` row fallback | 6 | 6 | 6 | 6 | 0 |
| **total** | **72** | **72** | **72** | **72** | **0** |

**72 of 72 undeleted companies grant an agent people-edit, people-delete and
site-delete.** The 17 identical-tree companies are not the exposed ones; *all* of
them are. On the 65 companies whose agent and manager trees genuinely differ, the
difference is somewhere else entirely — campaigns, live-call monitoring, number
forwarding, greetings, video, calling rates. **Nobody ever drew the line across
`account_setting`.**

**(c) It requires a positive AND a negative control on every permission query.**
The trap named in the brief reproduces exactly:

| Probe | ADMIN | AGENT | MANAGER | SUB-ADMIN |
|---|---|---|---|---|
| `$.account_setting.access.SITE.action.edit` (no wrapper) | NULL | NULL | NULL | NULL |
| `$.plan_features.account_setting.access.SITE.action.edit` | **true** | **true** | **true** | **true** |
| `$.plan_features.chat.action.edit` (positive control) | true | true | true | true |
| `$.plan_features.zzqq_not_a_module.action.edit` (negative control) | NULL | NULL | NULL | NULL |

A clean-looking "nobody has it" inverts to "all four have it, AGENT included"
once the wrapper is right. `extractPlanFeatures` in `helpers/permissionTree.js`
unwraps up to three levels, so the code strips what a raw SQL query must supply.

**(d) It requires two things it must NOT do.**

- **No global precedence rule.** The settings cascade (company → office → user,
  with locking) and the permission tree are different mechanisms. The reference
  product's precedence differs **per feature**, so one rule written into a
  migration would be wrong for whichever features it did not match. **This
  migration encodes none and changes no setting values.** The one ordering it
  relies on is the tree *lookup* order in `PermissionTreeService.js` —
  `custom_roles` → `role_features` → `roles` → `users.permission` →
  default-plan `role_features`, most specific first — which was read, not
  changed.
- **No treating a lock as a value.** A default, a lock and a required value are
  three different instructions. `src/lib/role-model.ts` is a **ceiling** only: it
  says the widest set a kind of person may hold. Withholding a leaf refuses an
  action; it does not make a setting read-only and asserts no value.

### 3. Can the scope guards then be enforced?

**Not yet, and one more thing has to be true first than anyone had listed.**

The order is now:

1. **Migrate the trees** (this lane). Until then flipping `ADMIN_SCOPE_ENFORCE`
   narrows *which rows* an agent sees while the tree still says they may edit and
   delete those people. Half a control is not a control.
2. **Enumerate every list, search, report and export.** Lane C's open question,
   unchanged: `ScopeListFilter` is on three routes; `POST /api/user/licenses`
   returns the same staff data with no filter. A filter on the front door with a
   side door open is not the owner's decision delivered.
3. **Then, and only then, `ADMIN_SCOPE_ENFORCE=enforce`.** Sized, not re-derived:
   89,488 of 120,435 rows — **74%** — across 31 people in 13 companies.

**A caution about step 3 that the log makes concrete.** One line in
`/root/.pm2/logs/default-api-error-23.log` is the whole problem in miniature:

```
role: "AGENT", key: "account_setting.access.USER.action.edit",
reason: "scope", scope_reason: "empty_scope", scope_mode: "report",
route: "POST /api/user/update/96104007-e70a-4615-83fc-8718d482684b"
```

An agent called update on **somebody else's** record. The tree stage passed —
it grants them that leaf. The scope stage would have refused and was in report
mode. The request went through to the handler, where `decidePersonEdit` refused
it because `ADMIN_ROLES` does not contain AGENT.

**So the handler saved it, and only the handler.** I nearly reported this as a
live exposure before reading `decidePersonEdit`; it is not one, and it is
recorded that way deliberately. But it is a one-layer defence standing where the
design specifies two, and it is exactly why the data has to be fixed rather than
the guards flipped.

### 4. The three exit codes

Measured on **215**, each without a pipe and into a writable log, because both
traps have produced a false pass on this project.

| Gate | Command | Exit |
|---|---|---|
| 1 | `npm run test:core` | **0** — now carries 1,662 new assertions |
| 2 | `npx tsc -b` | **0** |
| 3 | `npx vite build --outDir <writable scratch>` | **0**, built in 48.83 s |

Gate 3 goes to a scratch directory on purpose: the repo's own `dist/` is
root-owned and `EACCES`es for `ucaas`. That is board **P0-8**, not a defect in
this change.

Also run, outside the three gates: `node backend-patches/role-model/tests/rehearse-role-model.cjs`
→ **0**, 94 assertions. `node --check` on all three scripts → **0**.
`bash -n` on the verification script → **0**.

---

## 🔴 FOUND WHILE WORKING — an unguarded destructive route

Reported the same session, per the security lane's standing rule that a live
exposure is not held for a weekly review. **Not fixed here, and no destructive
proof was fired.**

`/var/www/prod/default-api/dist/routers/siteRoute.js` line 20, read from the
running dist on 181:

```js
siteRoute.delete("/delete/:uuid",
  AuthMiddleware,
  RequirePermission("account_setting.access.SITE.action.delete", { mode: "report" }),
  rDelete);
```

- `mode: "report"` — **that guard refuses nobody.**
- **No `RequireAdminRole`**, unlike nine of its neighbours on the same router.
- The handler, in full:

```js
rDelete(req, res) {
    const { uuid } = req.params;
    yield Site_1.default.destroy({ where: { uuid } });
    return sendSuccess(res, SUCCESS);
}
```

**No `company_uuid` in the `WHERE`.** `sites` is one central table on the
shared connection: **111 rows across 83 distinct companies** (positive control:
83 companies exist; negative control on an impossible company_uuid: 0).
`POST /api/site/upsert/:uuid?` has the identical shape —
`update(..., { where: { uuid } })`, report-mode guard, no role guard.

Controls for the absence claim, because a zero proves nothing alone:
`roleGuard`/`decidePerson*`/`isAdminRole` in `SiteController.js` → **0**;
positive control `company_uuid` in the same file → **6** (`siteUserList` and
`list` both scope properly); negative control → 0. The absence is real, not a
grep artefact.

**Severity, stated honestly rather than at its worst:**

- **Within a tenant this is immediately exploitable.** `POST /api/site/list` is
  `AuthMiddleware` only but **is** scoped to `req.auth.company_uuid`, so any
  signed-in agent can list their own company's offices and then delete them. No
  role check exists anywhere on that path.
- **Cross-tenant the primitive is real but gated by uuid secrecy.** The `WHERE`
  has no tenant boundary, so a uuid from another tenant would work. `site/list`
  does not leak them. Secrecy of an identifier is not an access control, but it
  is not nothing either, and the difference is worth stating.
- **It is a soft delete.** The model is `paranoid: true`, so `destroy()` sets
  `deleted_at`. An operator can restore a row. This is denial of service against
  a company's configuration, not destruction of data.

**No attack and no control were fired**, because this lane was read-only on 181
and both halves need real tokens and a real write. The paired proof is written
and unfired in `backend-patches/role-model/tests/verify-role-model.sh`, with the
site half deliberately excluded and a warning saying why.

**Proposed board row:**

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| **G-1** | **`DELETE /api/site/delete/:uuid` has no role guard, a report-mode permission guard, and a handler that deletes by uuid with no `company_uuid`.** Any signed-in agent can remove their company's offices; the query has no tenant boundary. `site/upsert` is the same shape. | security | **OPEN** | 181, running dist, pid 3205044. Route read from `routers/siteRoute.js:20`; handler from `controllers/SiteController.js:97`. `roleGuard` in that controller → 0 against a control of 6 `company_uuid` uses. `sites`: 111 rows, 83 companies, one central table. Soft delete (`paranoid: true`). **No destructive proof fired.** |

---

## What was built

| File | What it is |
|---|---|
| `src/lib/role-model.ts` | The five-role model as code, every rule citing the line of `adminScope.js` or `roleGuard.js` it came from. Applied to a live tree by intersection: `result = template AND model`. Never grants, never adds a key, never drops one, idempotent. |
| `tests/role-model-test.cjs` | **1,662 assertions.** Mutation-checked three ways. |
| `tests/role-model-live-fixture.json` | The verbatim live trees for the four populated plans plus all four `roles` rows, read from 181 on 20 Sep. |
| `backend-patches/role-model/migrate-role-model.cjs` | The migration. `--check` is the default. |
| `backend-patches/role-model/tests/rehearse-role-model.cjs` | 94 assertions against the captured live rows. |
| `backend-patches/role-model/tests/verify-role-model.sh` | The paired attack/control proof. **Written, not fired.** |
| `backend-patches/role-model/README.md` | The deploy handover, standalone. |

**Why the migration is a Node script and not SQL.** The model is tested in
`role-model.ts` against the live trees. A second copy in SQL or Python could
drift, silently, in the direction of granting more. The migration loads the
compiled module and asks it, so there is exactly one model and it is the tested
one.

**Idempotency without a marker table.** No tenant tracks its migrations
(`SequelizeMeta` in 0 of 83 — board PS-4), and inventing a central one inside a
role migration would be smuggling schema into an unrelated change. "Already
applied" is derived from the data: the SUPERVISOR row exists **and** every tree
is settled under the model. That is stronger than a marker, which can be true
while the data is wrong.

**The mutation check**, because 1,662 first-time passes deserve suspicion:

| Mutation | Caught by |
|---|---|
| every role holds everything | *"SUPERVISOR_CONFIGURE_KEYS: a supervisor configures nothing"* |
| SUPERVISOR put back into `ADMIN_ROLES` | the containment chain assertion |
| the model allowed to switch leaves on | *"`campaign.action.delete` was switched ON, but the model only ever removes"* |

Six assertions deliberately **assert the defect** rather than describe it —
every populated plan hands an agent people-edit, people-delete and site-delete.
They will fail once the data is migrated. That is the point.

---

## The honest gap

**The migration's SQL has never met a MySQL server.** 215 has the mysql client
but no server (`systemctl is-active mysql` → inactive, no `/var/run/mysqld`), and
`ucaas` is not in the `docker` group, so no throwaway container was available.
Writing a scratch database onto 181 would have broken this lane's read-only rule.

What **is** rehearsed: which actions it decides against the real trees, that the
second run is a no-op, that the backup restores byte for byte, that it removes
administrative leaves and switches nothing on. That is the half where a
migration gets a role model wrong.

What is **not**: that MySQL parses and accepts the generated statements, and how
the transaction behaves on a real server. **Step 1 of the handover is `--check`,
which writes nothing — run it and read the output before Step 2.**

---

## Questions for the owner

Recommendation first, then the question, as this project requires.

1. **The unlocked office door (G-1).** *Recommendation: fix it this week, ahead
   of the tree migration.* The migration makes the permission list correct; this
   route does not consult the permission list at all, so the migration does not
   close it. **May we write that patch next?**

2. **Contact centres do not exist, and two of the seven roles need them.**
   *Recommendation: create the SUPERVISOR row now, scoped to departments, clearly
   labelled as interim, and treat "build contact centres as a real structure" as
   its own piece of work.* Re-pointing Supervisor afterwards is one function.
   **Is the interim acceptable, or would you rather no Supervisor at all until
   contact centres exist?**

3. **Permission enforcement is on and protecting nothing.** *Recommendation:
   leave `PERMISSION_ENFORCE=enforce` as it is and fix the data underneath it.*
   Turning it off would remove a check that is at least catching plan-level
   refusals today. **Agreed?**

4. **Nobody has ever been given an admin scope — 0 of 149.** *Recommendation:
   treat this as a UI gap, not a model gap; the server side works.* **Should the
   Admin scope screen go on the board?**
