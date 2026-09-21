# C1 · C2 · C3 · PE-5 · PE-6 · MA-4 — the role model and the scope guards

**NOT DEPLOYED. NOT MERGED. NOT APPLIED ANYWHERE.** Nothing in this directory has
been installed, restarted, migrated or backfilled on any live host. The migration
has run in a throwaway container and nowhere else. Status: **TESTED** for
everything with a harness behind it, **CLAIMED** for anything that has only met a
sandbox. Nobody here writes CONFIRMED.

Branch: `security/c1-c2-c3-role-scope-20260921`, based on
`security/correction-s3-queue-authz-20260920` (which carries lanes L and R and the
S-3 queue-scope correction), with lanes G and C already ancestors and
`origin/main` merged in.

---

## 1 · What was measured on the live host before anything was written

All read-only on **104.194.8.181** (`ssh mcm-api-new`), 21 September 2026. No
write of any kind was made. Every zero below has a positive control beside it.

### C3 — does office scope refuse today? **No. It is deployed and switched off.**

This is the answer C3 asked for, and reading the code would not have given it.

| What | Measured | Control |
|---|---|---|
| `dist/helpers/adminScope.js` carries the scope rules | `no_location` 2, `empty_scope` 3, `group_identity` 3, `supervisor_configure` 2 | negative control `zzqqnothing` **0** |
| `dist/middlewares/PermissionGuard.js` calls the scope service | `AdminScopeService` **4** | `PermissionTreeService` 3 |
| `.env` | `PERMISSION_ENFORCE=enforce` | — |
| `.env` | **`ADMIN_SCOPE_ENFORCE=report`** | — |
| the scope check has actually FIRED in anger | **exactly 1 time** in the pm2 logs | `"reason":"not_on_plan"` 10,781 · `"refused"` 801 · `"missing"` 95 |

The single event, verbatim from `/root/.pm2/logs/default-api-error-23.log`:

```
permissionGuard: report mode, would have refused {"user":"544e2522-…","role":"AGENT",
 "key":"account_setting.access.USER.action.edit","reason":"scope",
 "scope_reason":"empty_scope","scope_level":"location","scope_source":"role-default",
 "scope_mode":"report","target":"96104007-…","target_site":"d44489cb-…",
 "route":"POST /api/user/update/96104007-…"}
```

**So: the guard is installed, it is reached, it decided to refuse — and it let the
request through, because `ADMIN_SCOPE_ENFORCE=report` is a separate switch from
`PERMISSION_ENFORCE`.** Turning office scope on is one environment variable and a
restart. It is not a build. That is the single most useful thing in this document.

Process check: default-api is pm2 id 23, pid 3205044, started **Sun 20 Sep
07:46:18**; `dist/middlewares/PermissionGuard.js` is dated 19 Sep 10:59 and
`dist/helpers/adminScope.js` 15 Sep 17:34 — both older than the process, so both
are in the running image.

### PE-5 — supervisor duty powers. **Open, confirmed live.**

| What | Measured | Control |
|---|---|---|
| `dist/middlewares/WorkdayPermissionGuard.js` refs to `AdminScopeService` | **0** | `PermissionTreeService` **3** in the same file |
| ... refs to `DUTY_SCOPE_REFUSAL` | **0** | negative control `zzzInvented` 0 |
| ... refs to `supervisorMayChangeDuty` | **0** | file is 109 lines, so the greps had something to read |

The deployed duty guard has **no scope check of any kind**. The source in
`mcm-repos` does — so this is a source/dist gap, not a missing design.

### MA-4 — sign-out. **A gate exists live that is NOT in the source.**

`dist/controllers/AuthController.js` carries a block marked
`MCM_LOGOUT_PRIVILEGE_GATE_V1` that refuses a non-self target unless the caller
resolves to ADMIN or GLOBAL and the target is in the same company. **The canonical
source at `mcm-repos/default-api` has none of it.** A rebuild from source would
silently remove a live security control. That is why MA-4's fix is written in the
source here, and made stricter.

### C1 — the role data, remeasured

| What | Measured | Control / negative control |
|---|---|---|
| `roles` rows | **4**, every one `company_uuid='PREDEFINED'` | — |
| AGENT / MANAGER / SUB-ADMIN `permission` | **byte-identical**, md5 `58d14521…` | ADMIN differs, `cba7d75b…` |
| users | **4,189** | — |
| users with any `admin_scope` | **0** | non-empty `settings` **4,170**; `%zzqqnothing%` **0** |
| users with no `site_uuid` | **3** | with one: 4,186 |

**A correction to the brief.** The call-control leaves are not at
`$.call_control.access.ALL_CALLS`. Asking for that path returned ABSENT for all
four roles — and so did the invented control `zzqqnothing`, so the zero proved
nothing. The real path is **`$.plan_features.monitoring`**, where the AGENT tree
carries `access.ALL_CALLS: true` and `action.{barge,hangup,listen,wishper}: true`.

> **Worth the owner's attention.** That grant is in the ONE shared role definition
> every company uses, so on today's data **every agent's role tree says they may
> listen to, whisper into, barge and hang up any call in their company.** Whether
> the live monitoring path consults that tree is NOT proven here — the S-3
> correction recorded live monitoring as identical for every role, which points
> the same way. This is a candidate live exposure and should be checked before
> anything else in this package.

---

### A-2 — the two role tables disagree about the key shape, live, today

This is the finding behind the new `003`/`004` step, and it is probably the root
of the API-guard problem. Measured read-only on **104.194.8.181**
(`ssh mcm-api-new`, `hostname` = `reliablesite`), 21 September 2026.

Note the paths are **one level deeper** than the guard audit stated: everything
lives under `$.plan_features.*`, not at the top level. `roles.permission` has
exactly one top-level key, `plan_features`.

```sql
-- single quotes throughout: 181 runs ANSI_QUOTES, so "one" parses as a column name
SELECT COUNT(*) AS total,
 SUM(JSON_CONTAINS_PATH(permission,'one','$.plan_features.virtual_numbers.action.buy'))                       AS new_shape,
 SUM(JSON_CONTAINS_PATH(permission,'one','$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action.buy')) AS old_shape,
 SUM(JSON_CONTAINS_PATH(permission,'one','$.plan_features.monitoring'))                                       AS ctrl_pos,
 SUM(JSON_CONTAINS_PATH(permission,'one','$.plan_features.zzqq_control'))                                     AS ctrl_neg
FROM <roles | custom_roles>;
```

| Table | rows | new shape | old shape | positive control | negative control |
|---|---|---|---|---|---|
| `roles` | 4 | **0** | **4** | 4 | 0 |
| `custom_roles` | 16 | **14** | **0** | 14 | 0 |

The two tables are the exact reverse of each other. The four shared predefined
rows carry only the OLD nested shape; fourteen of sixteen per-company custom
roles carry only the NEW flat shape. Every seeded plan tree and the website use
the new shape. Neither zero is bare: `plan_features.monitoring` is present on
the same rows (positive control) and the invented `plan_features.zzqq_control`
is absent everywhere (negative control), so the queries were looking at real
data in the right place.

**What `003` does about it.** It only touches rows that do **not** already carry
the flat shape (`NOT JSON_CONTAINS_PATH(..., '$.plan_features.<section>.action')`),
so the fourteen `custom_roles` rows that are already correct are left alone. It
adds the new keys with the **same truth value** as the old ones and never
removes the old shape. Proven in the sandbox on a `custom_roles` fixture named
`Already New Shape`: md5 `02e6c455f589d49013d99f8cfd89b217` **before, after the
forward, and after the reverse** — identical all three times. A second fixture,
`Copy Of Agent`, carries `buy=false` and `delete=false` and the step copies
**false** across, so it is not writing a hard-coded `true`. Effective
permissions moved for **0 of 8** people in the fingerprint.

---

## 2 · What is in here

```
migrations/     000-snapshot-table.sql   <- the per-row before-values D-6 restores from
                001-role-model-up.sql    002-role-model-down.sql
                003-permission-key-shape-up.sql  004-permission-key-shape-down.sql
                fingerprint.sql          migrate.cjs      <- DRY RUN by default
sandbox/        live-schema.sql          fixtures.sql     run-sandbox-proof.sh
default-api/    c1-c2-c3.bundle          c1-c2-c3-guards.patch
tests/          verify-guard-keys.sh     drive-duty-guard.cjs
```

That tree is **this package only**. The `tests/` line above is
`backend-patches/c1-role-model/tests/`, and the model suite is **not** in it.

The website half lives **in the repository proper**:
`/home/ucaas/mycountrymobile-web/src/lib/account-role-model.ts` and
`/home/ucaas/mycountrymobile-web/tests/account-role-model-test.cjs`, both wired
into `npm run test:core`.

**The model suite will not run as `node tests/account-role-model-test.cjs`.** It
needs a compiled fixture first: `scripts/test-core-regressions.mjs` esbuilds
`src/lib/account-role-model.ts` into `account-role-model.build.cjs` in a
throwaway directory, copies the test file beside it, and runs it there. Use
`npm run test:core`, or reproduce that one suite by doing those two steps by hand.

**Where the contact-centre ObjectIds came from.** The live **esl-manager**
journal on `104.194.8.181`. On that host `esl-manager` is a **systemd** service —
unit `esl-manager.service` in `/etc/systemd/system`, with
`ExecStart=/usr/bin/node /opt/esl-manager/lib/index.js`. It is **not** under pm2:
`pm2 list | grep esl` returns nothing there, and that nothing means nothing. Use
`systemctl status esl-manager` and `journalctl -u esl-manager`.

### Every test command and its real exit code

Exit codes were redirected to a file and echoed, never read through a pipe.

```
the account-role-model suite, via its fixture           -> 0    214 checks
  the same suite against a MUTANT build                 -> 1    it can fail
bash sandbox/run-sandbox-proof.sh                       -> 0    109 checks (was 34 claimed / 38 actual before D-2,4,6,7,9 and A-2)
bash tests/verify-guard-keys.sh                         -> 0    15 checks
bash tests/verify-guard-keys.sh --live                  -> 0    19 checks
node tests/drive-duty-guard.cjs                         -> 0    32 checks
tsc --noEmit (default-api, before my edits)             -> 2    8 errors
tsc --noEmit (default-api, after my edits)              -> 2    the SAME 8, diffed
```

**What moved, and why.** Re-measured on **215** (`/home/ucaas/mycountrymobile-web`),
21 September 2026:

- The model suite is **214** checks. This file previously said 153; that was wrong.
  The mutant row was re-proved too: changing one refusal reason in the compiled
  build makes it fail at check 9.3 with exit 1.
- `verify-guard-keys.sh` was rewritten to scan the **whole `src` tree**, not
  `src/routers` alone, because guards are also registered in controllers and
  middlewares. It also now names the one call site that passes a **runtime
  variable** as the key, which no static check can prove safe. Source-only used
  to refuse at 7 checks; it is now 15, and 19 with `--live`.
- `drive-duty-guard.cjs` was rewritten to rebuild its source from the patch that
  ships in this package, byte-verified by git blob hash, instead of reaching into
  a builder's scratchpad. It used to exit 2 with zero checks; it now runs 32.
- The **sandbox proof is 109 checks**, not the 34 the README claimed or the 38
  the auditor counted. It grew because D-2/D-4/D-6/D-7/D-9 and the new A-2 step
  all added assertions. Re-measured on 215 after those landed: exit **0**.
  The container is `mysql:8.4` with 181's exact `sql_mode`, asserted as a check.
- The two `tsc --noEmit` rows are the **original builder's** measurement and were
  **not** re-run here.

---

## 3 · Deploy ORDER

**Nothing below is approved. This is the procedure, not permission.**

The order is not a preference. Step 2 replaces files step 1's constants must
already carry, and step 4 must not run before step 3 has been watched.

| # | What | Why it is here and not elsewhere |
|---|---|---|
| **0** | Land `build/audit-outcome-20260920` first: the `outcome` and `status_code` columns, then its dist patch. | The audit changes in this package set `record_rejections` on rules that write to `company_audit_logs`. Without the two columns those writes have nowhere to go. |
| **1** | Back up, then ship the compiled `constants/workdayPermissions.js`. | `RequireWorkdayPermission` **throws at module load** on a key it does not know. Constants before routers, always. Run `tests/verify-guard-keys.sh --live` first; it exits non-zero if any call site anywhere in `src` — router, controller or middleware — would name a key the box lacks. It cannot check the one call site that builds its key at runtime, and it says so out loud. |
| **2** | Ship `services/QueueDutyScopeService.js`, then `middlewares/WorkdayPermissionGuard.js`, then `routers/callQueueRoute.js`. | The guard requires the service; the router requires the guard. |
| **3** | Ship `helpers/adminScope.js`, `middlewares/AuditTrail.js`, `controllers/AuthController.js`. | Independent of 1–2. `AuthController.js` must keep the existing `MCM_LOGOUT_PRIVILEGE_GATE_V1` behaviour or be replaced by the stricter source version — never reverted to a build that has neither. |
| **4** | `pm2 restart default-api`. Watch `pm2 logs default-api` for the first 60 seconds. | A module-load throw shows here and nowhere else. If the API does not come up, go straight to rollback. |
| **5** | Leave `ADMIN_SCOPE_ENFORCE=report`. Watch `grep '"reason":"scope"'` under real traffic for a full working day. | Today that line has fired **once, ever**. A jump means the role-derived reach is narrower than somebody's real job, and that must be seen before it refuses anybody. |
| **6** | Only then: `ADMIN_SCOPE_ENFORCE=enforce`, restart, re-run the live pair in §4. | This is the step that actually closes C3. |
| **7** | The migration. **Sandbox only. The owner's standing decision is that no role migration runs on 181.** | If that decision ever changes it needs its own approval, its own backup and its own change card. |

### Rollback

Each step is reversible on its own and in this order:

1. `ADMIN_SCOPE_ENFORCE=report`, restart. **Touches no file** and undoes step 6 completely.
2. Restore the `.bak-*` copies of the files from steps 1–3, restart.
3. The migration: `node migrations/migrate.cjs --apply --reverse --i-am-a-sandbox`.
   The token is now REQUIRED on argv for any write (D-9), and no environment
   variable can stand in for it. The reverse restores the exact per-row
   before-value from `c1_migration_snapshot` (D-6) and **refuses**, naming each
   row, if a row has moved since the forward ran. Proven in the sandbox to
   restore the exact before-fingerprint and proven idempotent.
4. Nothing in this package drops a column, deletes a row or rewrites history, so
   there is no database restore to plan for.

---

## 4 · The live proof an auditor should run — NOT run here

Two handsets and a disposable company were **not approved**, so no live pair was
fired. Nothing in this package claims a live result. This is the exact procedure.

Use **disposable test accounts in a disposable company** and delete them
afterwards. Never change a real customer's role, PIN or credentials to run a proof.

### C3 · office scope

Set up: one company, two offices D and M. Person **A** = admin,
`admin_scope.admin_office_ids = [D]`. Person **B** in D. Person **C** in M.
Person **N** with `site_uuid` NULL.

| # | Call, as A | Expect |
|---|---|---|
| 1 | `POST /api/user/update/<C>` | **403**, "That person is at a location you do not manage." |
| 2 | **CONTROL** `POST /api/user/update/<B>`, same body shape | **200** |
| 3 | `POST /api/user/update/<N>` | **403**, "That person has no location set…" |
| 4 | set A's list to `[]`, then call 2 again | **403**, "…covers nobody." |
| 5 | **CONTROL** set A's list to `ALL`, then call 1 again | **200** |

Without #2 and #5 a 403 only means the endpoint is broken. Then:
`SELECT outcome, status_code, action FROM company_audit_logs ORDER BY id DESC LIMIT 10`
must show `outcome='failure'` rows for 1, 3 and 4 — and `outcome='succeeded'` for 2.

### PE-5 · supervisor duty

Two contact centres SALES and SUPPORT (ids are **24-hex ObjectIds**, not uuids).
**S** supervises SALES only. **G** is an agent in SALES, **H** an agent in SUPPORT.

| # | Call, as S | Expect |
|---|---|---|
| 1 | `POST /api/call-queue/agent/duty` `{user_uuid:G, queue_uuid:SALES}` — switch OFF | **403**, "Supervisors cannot change duty in this contact centre." |
| 2 | **CONTROL** switch SALES ON, repeat | **200** |
| 3 | `{user_uuid:H, queue_uuid:SUPPORT}` with SUPPORT's switch ON | **403** — S is not in SUPPORT |
| 4 | `{user_uuid:H, queue_uuid:SALES}`, SALES ON | **403** — H is not in SALES |
| 5 | with no `queue_uuid` at all | **422**, "Say which contact centre this is about." |
| 6 | **CONTROL** as a contact-centre ADMIN, switch OFF, call 1 | **200** — admins are not held by the switch |

### MA-4 · sign-out

| # | Call | Expect |
|---|---|---|
| 1 | as B: `POST /api/auth/logout` `{type:"all", user_uuid:C}` | **403**, "You can only sign out your own sessions." |
| 2 | **CONTROL** as B: the same with `user_uuid:B` | **200**, and B's other sessions really are gone |
| 3 | as A (admin over B): `POST /api/person/sign-out/<B>` | **200**, and an audit row appears |
| 4 | **CONTROL** as A: `POST /api/person/sign-out/<C>` (other office) | **403** |

### The negative control for the whole exercise

Run #2 of each pair **before** deploying. Each must already return 200. If a
control fails before the change, the change is not what produced the 403.
