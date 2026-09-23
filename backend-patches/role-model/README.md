# Role model migration — for a developer who was not in this conversation

Read this section on its own. It does not depend on anything else.

**Nothing here has been applied, reloaded or deployed. Nothing was written to
104.194.8.181.** The deploy step needs the owner's explicit approval, per item
and per occasion.

---

## In plain English, first

Every person on this platform has a job title — owner, manager, group admin,
agent — and behind each title there is meant to be a list of what that kind of
person is allowed to do.

We checked those lists. **Three of the four are the same list.** An agent, a
location manager and a group admin all carry a tick-box list that is identical
down to the last byte, and that list has nearly every box ticked — including
"delete a colleague" and "delete one of the company's offices".

The only reason an agent cannot actually do those things is that somewhere else
in the software there is a short hard-coded list of who counts as an
administrator, and it catches them. That is one lock where the design calls for
two. Remove or miss that one lock anywhere, and the permission list behind it
says yes.

This migration fixes the lists. It also creates the one missing job title,
Supervisor, which the software has been fully written to understand for eleven
days but which nobody can be given, because it has no entry in the list of
titles.

**It only ever takes permissions away.** It never grants anything, never adds a
tick box that was not already there, and never removes one. If you run it twice
the second run says ALREADY APPLIED and changes nothing.

---

## Before you start

| | |
|---|---|
| Host | **`104.194.8.181`**, hostname must read `reliablesite` |
| Database | `mycountrymobile_db` (override with `MCM_DB_NAME`) |
| Tables touched | `roles`, `role_features`. **Nothing else.** No `users`, no `custom_roles`, no tenant database |
| Branch | `security/lane-g-role-model-20260920` |
| Approval | **The owner must approve this explicitly.** Nothing here is pre-approved |
| Not this host | `142.93.121.121` is retired. Evidence from it proves nothing |

Confirm you are on the right box and nobody else is mid-deploy:

```bash
ssh root@104.194.8.181 'hostname; ps -o pid,lstart,cmd -p $(pgrep -f "default-api/dist/app.js")'
```

Build the model the migration reads. It is deliberately not committed, so it
can never be stale relative to the source:

```bash
node_modules/.bin/esbuild src/lib/role-model.ts --bundle --platform=node \
  --format=cjs --outfile=backend-patches/role-model/role-model.build.cjs
```

---

## Step 1 — check, and change nothing

`--check` is the default (board P0-21). You have to pass `--apply` to write.

```bash
node backend-patches/role-model/migrate-role-model.cjs
```

It prints the row counts, then every action it would take, then
`nothing was written`. Read the action list before going further. Expect,
against the state measured on 20 September:

- 1 new `roles` row (SUPERVISOR) and a permission tree for it
- 1 SUPERVISOR `role_features` row per plan
- every non-NULL `role_features` row for AGENT / MANAGER / SUB-ADMIN corrected
- the AGENT, MANAGER and SUB-ADMIN `roles.permission` rows corrected

**If the action list is empty and it says ALREADY APPLIED**, somebody has run
it. Stop and find out who.

**If it REFUSES** with "this does not look like the database this migration was
written for", stop. It checks that `roles` holds exactly the four PREDEFINED
rows (or those plus SUPERVISOR). It is refusing because it might be pointed at
the wrong database, which is the mistake this project has made before.

---

## Step 2 — apply

```bash
node backend-patches/role-model/migrate-role-model.cjs --apply
```

It writes a timestamped backup of every row it is about to touch, as runnable
SQL, **before** it writes anything, in the same operation. **Note that filename
down.** Then it applies everything in one transaction and prints the row counts
again.

---

## Step 3 — prove the second run is a no-op

```bash
node backend-patches/role-model/migrate-role-model.cjs
```

Must print **ALREADY APPLIED** and `nothing was written`. If it wants to do
work again, the apply did not fully land — roll back and come back to the
author.

---

## Step 4 — restart, and prove the process is newer than the change

The permission trees are cached **per company for 30 seconds**
(`TREE_CACHE_MS` in `services/PermissionTreeService.js`). So a role change takes
up to half a minute to reach the server's decision even without a restart. A
restart makes it immediate and removes the doubt:

```bash
pm2 restart default-api
ssh root@104.194.8.181 'ps -o lstart= -p $(pgrep -f "dist/app.js")'
```

---

## Step 5 — prove it behaviourally, with a control

**This is the step that decides whether it worked.** A 403 on its own proves
nothing — it might mean the endpoint is broken. You need both halves.

The attack and its control are written out in
`tests/verify-role-model.sh`. They are **not fired** by this lane, because this
lane is read-only on 181 and both halves need real tokens.

Use **disposable test accounts on a named staging tenant** and delete them
afterwards. Never use a real customer's credentials, PIN or role.

| | Request | Before | After |
|---|---|---|---|
| **Attack** | `POST /api/user/update/<a colleague's uuid>` as an **AGENT** | reaches the handler | **403** from the permission tree |
| **Control** | the same request as an **ADMIN** of the same company | 200 | **200 — must not change** |
| **Attack** | `DELETE /api/site/delete/<a site uuid>` as an **AGENT** | see the warning below | **403** |
| **Control** | the same as that company's **ADMIN** | 200 | **200** |

Without the control rows, a 403 might just mean you broke the route.

---

## ⚠ READ THIS BEFORE THE SITE HALF OF STEP 5

`DELETE /api/site/delete/:uuid` is **not safe to test casually and is a separate
open finding.** Found while deriving this model, on 181, 20 Sep:

```
siteRoute.delete("/delete/:uuid",
  AuthMiddleware,
  RequirePermission("account_setting.access.SITE.action.delete", { mode: "report" }),
  rDelete);
```

- `mode: "report"` — that guard **refuses nobody**.
- There is **no `RequireAdminRole`** on the route, unlike its neighbours.
- The handler is three lines and carries no company check at all:

```js
rDelete(req, res) {
    const { uuid } = req.params;
    yield Site_1.default.destroy({ where: { uuid } });
    return sendSuccess(res, SUCCESS);
}
```

`sites` is **one central table**: 111 rows across **83** distinct companies
(positive control: 83 companies exist; negative control on an impossible
company_uuid: 0). So the `WHERE` clause has no tenant boundary in it.

`POST /api/site/upsert/:uuid?` has the same shape — `update(..., { where: { uuid } })`,
report-mode guard, no role guard.

**What is and is not proven.** The primitive is real and was read from the
running dist. It is a *soft* delete (`paranoid: true` on the model), so a DBA
can restore a row by clearing `deleted_at` — this is denial, not destruction.
Cross-tenant exploitation needs a site uuid from another tenant, and
`POST /api/site/list` **is** scoped to `req.auth.company_uuid`, so uuids do not
leak that way. Within a single tenant it needs nothing: any signed-in agent can
list their own company's sites and then delete them.

**No destructive proof was fired.** Fixing this is a route patch and belongs in
its own change with its own proof — it is not in this migration.

---

## If it goes wrong

```bash
node backend-patches/role-model/migrate-role-model.cjs --rollback <the backup file>
pm2 restart default-api
```

The rollback restores every row byte for byte, removes the SUPERVISOR row and
the per-plan rows the migration created, then **proves its own undo**: it
re-counts SUPERVISOR rows against a positive control (`AGENT` must read 1) and
refuses to claim success if the control does not discriminate.

---

## What is NOT in this change

- **No route patch.** `ADMIN_SCOPE_ENFORCE` stays `report`. No guard is flipped.
- **No `users` row is read, modified or written.** Nobody's role changes.
- **No custom role is changed.** All 16 still exceed their parent; the ceiling
  module (`src/lib/custom-role-ceiling.ts`) is built and the server-side cap is
  still unwritten. That is lane C's row C-5 and it is still OPEN.
- **The site-delete hole above.** Separate patch, separate proof.
- **Backfilling anybody into SUPERVISOR.** There is nobody to backfill: users
  whose role label mentions "supervis" = 0, custom roles named "*supervis*" = 0
  (positive control: 102 users carry an admin label, 16 custom roles exist).

## What is UNPROVEN in this change, stated plainly

**The SQL has never been run against a MySQL server.** 215 has the mysql client
but no server (`systemctl is-active mysql` → inactive; no `/var/run/mysqld`),
and `ucaas` is not in the `docker` group, so no throwaway container was
available. Writing a scratch database onto 181 to rehearse would have broken
this lane's read-only rule.

What **is** proven, by `tests/rehearse-role-model.cjs` (94 assertions) against
the captured live rows: which actions it decides on, that the second run is a
no-op, that the backup restores byte for byte, that it removes administrative
leaves from non-admin roles and switches nothing on. That is the half where a
migration gets a role model wrong. The half that remains is whether MySQL
accepts the statements — **run Step 1 and read the output before Step 2.**
