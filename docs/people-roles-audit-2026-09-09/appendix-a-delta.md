# People, Roles and Admin scope — delta re-audit, 9 Sep 2026

Read-only. Nothing was changed on any box or in any tree. Paths: `web/` =
/root/mycountrymobile-web/src, `api/` = /root/UCAAS/mcm-repos/default-api/src,
`mcm-new:` = the production API box (read via ssh). "Not exercised" means I read the
code and the running dist but did not send a request to provoke the behaviour.

## 0. Liveness and the "zero needs a control" table

### 0.1 Is the role-escalation guard in the running process? YES

| Check on mcm-new | Result |
|---|---|
| `ls -l --time-style=full-iso dist/helpers/roleGuard.js` | exists, 8766 B, mtime **2026-09-03 11:51:21**, md5 `70f87820…` |
| `grep -rl roleGuard dist` | **12 files**: controllers/PersonStateController.js, controllers/Roles/index.js, controllers/UserController.js, helpers/permissionTree.js, middlewares/RoleGuard.js, routers/TenantRouter/tenantUserTemplate.js, routers/rolesRoute.js, routers/userRoute.js, services/AdminScopeService.js, services/PersonStateService.js, services/RoleResolverService.js (+ one `.bak`) |
| control: `grep -rl assign-role-bulk dist` | 3 files |
| `decideRoleChange` / `decideNewMemberRole` / `decidePersonDelete` / `decidePersonEdit` in dist | 2 files each (UserController.js + roleGuard.js) |
| `RequireAdminRole` / `RequirePermission` in dist | 13 / 7 files |
| control: the old 29 Aug name `callerMayAssignRoles` | **0** (it was never ported; the source-tree guard replaced it) |
| process | two pm2 cluster workers, PIDs 504354 / 504368, `node /var/www/prod/default-api/dist/app.js`, **lstart Wed Sep 9 16:16:32 2026** (pm_uptime 1788970592627) |
| newest dist files | app.js 15:09:19, middlewares/WorkdayPermissionGuard.js 14:34:23, controllers/UserController.js 5 Sep 10:36, helpers/roleGuard.js 3 Sep 11:51 — **all earlier than the process start** |
| `.env` | `PERMISSION_ENFORCE=enforce` (line 104), `COMPANY_POLICY_LOCK=enforce` (line 74); .env mtime 9 Sep 11:54 < process start; the flag was first set 8 Sep (backup `.env.bak-permenforce-20260908-091454`); `.env` is loaded by `dotenv.config()` in dist/config/database.js:9 |
| pm2 out.log (1467 lines) | 0 lines of `permissionGuard: report mode, would have refused` — consistent with enforce mode, but not proof (the guard writes nothing on a refusal in enforce mode and the log rotates) |

So P4's "patched dist rebuilt from source" failure cannot recur the same way: the guard is
in `api/helpers/roleGuard.ts` (source, 3 Sep 08:30). **But the default-api source is still
uncommitted**: `git status` in /root/UCAAS/mcm-repos/default-api shows 26 modified files
(UserController.ts, Roles/index.ts, AuthMiddleware.ts, userRoute.ts, rolesRoute.ts …) and
12 untracked files (roleGuard is inside a modified tree; `src/constants/workdayPermissions.ts`
and all the migrations are untracked). Nothing since 3 Sep in `git log` touches People/Roles
(the commits are queue reports, skills passthrough, AI recap). A checkout of HEAD and a
rebuild would wipe every guard below. That is the single biggest open risk on this screen.

### 0.2 Zero-with-control table for this audit

| Looked for | Found | Control in the same scope |
|---|---|---|
| `canActOn` in `web/` | **0** | `readRuleFlags` in `web/`: 26 |
| `canActOn` in mcm-new dist | **0** | `adminScope` in dist: 10 lines across 4 files (AdminScopeService.js, AdminScopeController.js, PermissionGuard.js, permissionTree.js) |
| importers of `web/lib/role-display-names.ts` (the old "Account admin / Call reviewer" map) | **0** | importers of `web/pages/admin-settings/roles/role-names.ts`: 7 |
| importers of the old `web/pages/admin-settings/people/index.tsx` and `…/roles/index.tsx` | **0 + 0** | importer of `pages/directory/roles`: 1 (router:242) |
| `capability` in `api/middlewares` | 0 | `Permission` in `api/middlewares`: PermissionGuard.ts, WorkdayPermissionGuard.ts |
| forwarding / DND read by the live directory service (`/opt/fs-directory-manager/directory_service.py`) | 0 | `user_call` in the same file: 2 |
| `roleDisplayName` in the Invite form (`add-user-info/index.tsx`) | 0 | the same helper in role-change-modal.tsx: 4 hits |
| `SUSPENDED` in `/opt/fs-xml-api-1.2.5/*.py` | 2 (dialplan_service.py:1889, :1915) | `extension` in the same tree: 184 |
| wire words in visible labels of `web/pages/directory/*.tsx` | 0 (only "Extension", which is allowed) | same grep over the dead `admin-settings/roles/index.tsx`: 2 |

---

## 1. Tracker rows P1–P10 and the 3 Sep People/Roles rows

### 1.1 Tracker P1–P10

| Row | 3 Sep finding | 9 Sep state | Evidence |
|---|---|---|---|
| **P1** permission tree never enforced | **PARTLY FIXED** (server now reads the tree on the People routes and a few others; the roles routes and tenant-api still do not) | `api/middlewares/PermissionGuard.ts` (`RequirePermission`, `RequireInScope`, modes report/enforce :25-37, :110-206). Wired in 10 route files: `api/routers/userRoute.ts:44` (`list` → `USER.action.view`), `:53` (delete), `:68` (add-member), `:78` (update, target = uuid or self), `:91` (assign-role-bulk, every uuid), `:63` (restore, scope only); `TenantRouter/tenantUserTemplate.ts:16-17` (`phone_system_action.action.edit`); mediaRoute, sipDeviceRoute, retentionRoute, auditRoute, tenantCompanySettings, tenantReportSchedules. Live: dist/routers/userRoute.js:34,39,43,45,48,54 carry the same calls; `.env` `PERMISSION_ENFORCE=enforce`. **Still not reading the tree:** `api/routers/rolesRoute.ts:17-24` (upsert/delete/custom upsert/remove carry `RequireAdminRole` only — no tree key); tenant-api still trusts the raw header (`api/services/TenantApiService.ts:148,199` sends `X-User-role: user?.role`; mcm-new `tenant-api/dist/middlewares/TenantAuthMiddleware.js:10` reads it), so the department narrowing is still a raw-string compare. **The honesty labels are now stale the other way:** `web/pages/directory/roles.tsx:148-153` still says "The server itself checks only whether someone is the Account owner", and `web/pages/directory/people.tsx:45-55, 118-119` still say "The server does not read this tree at all". Both under-state what the server now does. Not exercised live. |
| **P2** a person's own call rules never affect a call | **PARTLY FIXED** (the dialplan now reads the person's rules; the directory service still does not) | Live `/opt/fs-xml-api-1.2.5/dialplan_service.py` reads `users.call_forwarding` (`:1962` SELECT, `:2088` forwarding, `:2108 forward_calls`, `:2115 dnd`, `:2047 device_options`, `:2143 failure_action`; 6 `call_forwarding` hits). File mtime 16:17:46.09 vs process start 16:17:45 — **one second the wrong way**, so the timestamp alone does not prove the running copy has the 16:17 edit; the pre-edit backup `.bak-callbacks-20260909-161746` is from the same minute and I did not diff the person-rules block against it. Directory service: 0 forwarding/DND reads (control `user_call` 2). Outside this audit's scope to retest with a call. |
| **P3** "Bypassed by Do Not Disturb" precedence labels | **FIXED** (labels removed; honest rank label instead) | `web/pages/admin-settings/people/update-forwarding/call-rules/index.tsx:360-368`: the three "Bypassed by …" strings are gone, replaced by `<span className="mcm-rule-rank">Live for direct calls</span>` with a comment saying why. Landed in commit d1a47f5 (5 Sep, "mysql migration" — a catch-all commit). |
| **P4** 29 Aug role-escalation guard gone | **FIXED** (in source, in dist, in the running process; not exercised live) | Source: `api/helpers/roleGuard.ts` (rules :24-32; `decideRoleChange :112`, `decidePersonEdit :140`, `decidePersonDelete :155`, `decidePersonSuspend :170`, `decideAdminAction :183`, `decideNewMemberRole :193`), `api/services/RoleResolverService.ts` (resolves `custom_role_uuid → parent`, `role_uuid`, then a bare key in `users.role`, :9-11, :174 `resolveCaller`). Callers: `api/controllers/UserController.ts:929` (delete), `:1236,1319-1325` (add-member), `:1885-1930` (update: `obj["role"] = requestedRole.role.systemRole` :1919), `:2754-2790` (bulk). Routes: `userRoute.ts:52,58,62,68,88` `RequireAdminRole`; `rolesRoute.ts:17,18,22,23`; `tenantUserTemplate.ts:16-17`. Recipe 2 (`settings.role.label` → `obj.role`) is dead: the label now only goes to `settings.role.label` (:1925-1928). Recipe 4: `decideNewMemberRole` refuses a non-owner minting ADMIN (:1319). Recipe 3: a custom role may not be named ADMIN/MANAGER/SUB-ADMIN/AGENT (`api/controllers/Roles/index.ts:203-205`) and its parent must resolve to a built-in (:210-213). Live dist: section 0.1. |
| **P5** custom roles copy their NAME into `users.role` | **FIXED for new writes; existing rows unverified** | `users.role` now receives the resolved system key on every path: `UserController.ts:1323` (`value.role = requestedRole.role.systemRole`), `:1919`, `:2779` (`role: systemRoleKey`). The name is reserved (Roles/index.ts:199-205) and the parent enforced (:207-213). Frontend now sends a parent for every preset and for "Nothing" (uncommitted diff in `web/pages/admin-settings/roles/add-new-role/role-presets.ts` `parent:` per preset, `systemRoleUuid()`; `add-new-role/index.tsx` `parentRoleUuid()`). The rows counted on 3 Sep ("Custom Sub-Admin" 5, uuids 8) are addressed by an **untracked** migration `api/migrations/20260903120000-fix-users-role-system-key.js`; whether it has run on the live DB was not checked (no DB access used). `RoleResolverService` step 3 (:11) tolerates a bare key in `users.role` and fails closed on anything else, so the junk rows resolve to null → refused by every guard. |
| **P6** every drawer save nulls the avatar; toggles reopen OFF | **PARTLY FIXED** (avatar yes; toggles not rechecked) | Server still `obj["profile"] = profile ?? null` (`UserController.ts:1833`), but the drawer now sends it back: `web/pages/admin-settings/people/update-forwarding/index.tsx:431-434` (`profile: data?.profile ?? null`, comment names the server line). Transcription / AI-monitoring reopen-OFF: not re-read this pass — treat as OPEN until retested. |
| **P7** Preferences wipes `international_calling` | **FIXED** | `web/pages/settings/general/index.tsx:100-116`: `storedSettings = parseSettings(userInfoData?.settings)` and the form's keys are laid over it (`{...storedSettings, ...restSettings}`); comment names `international_calling`. (Count: 1, control `recording` 2.) |
| **P8** Profile Save hidden behind People-admin permission | **FIXED** | `web/pages/settings/basic-info/index.tsx:370-383`: Save is always rendered; the comment explains the old gate. `job_title` varchar(30) vs 80 not rechecked. |
| **P9** notifications saved in a shape nothing reads | **UNVERIFIED / likely still OPEN** | `web/pages/settings/notification/index.tsx:42-43` reads `stored?.notification_settings ?? stored` and :59 still saves under key `notification_settings`; the comment at :100 says only one key is read by any service. The consumer (`tenant-api CallListRepository.ts:3295` reading `user.settings.notification_settings`) was not re-read. No commit since 3 Sep names it. |
| **P10** Remove person nukes routing, repoints to the deleter, no list, no restore | **FIXED** (source + dist; not exercised) | `api/helpers/removalRouting.ts:1-36` — strips only the one target per slot and returns the colleague to their OWN voicemail; used at `UserController.ts:997,1028`. Removed list + restore: `userRoute.ts:56-65`; `api/services/DeletedUserService.ts` (`listDeleted :92`, `restore :120`, 410 after the window :131, licence reuse/create :139-162; `RESTORE_WINDOW_HOURS = 72` in removalRouting.ts:202). Email/phone freed after 72 h by `purgeExpired` at the next add (`UserController.ts:1238-1240`) and in validate (:2637). The live directory service now filters `deleted_at` (`/opt/fs-directory-manager/directory_service.py:142,157,246`). Web: `web/pages/directory/people-removed.tsx`. |

### 1.2 The 3 Sep audit's People rows (sections 3.x)

| 3 Sep item | State | Evidence |
|---|---|---|
| Hard cap of 500 rows; Export says "everybody" | **FIXED** | `web/pages/directory/people-rows.ts:24-35,148-160` (page/limit/search/site filter to the server, 50 per page), `people.tsx:85,102-107,254-257,308-323` (export label counts the rows and says "on this page"), pager :689-717 |
| Role column prints MANAGER while Roles prints "Account admin" | **FIXED on People / Roles / Removed / dialogs; Invite form still raw** | one map `web/pages/admin-settings/roles/role-names.ts` (7 importers); People `people-rows.ts:285`; Removed `people-removed.tsx:50`; Roles `roles.tsx:200`; role-change-modal :62-64; assign-users :213,297. Invite form `add-users/add-user-info/index.tsx:789-791` still `label: role?.name` (0 `roleDisplayName`) |
| Edit needs `isAdmin && edit` | **FIXED** | `people.tsx:122` `canEdit = Boolean(userAccess?.edit)`; :575 |
| Change role needs `isAdmin` | **FIXED** | `people.tsx:198-199` `canChangeRoleOf = canEdit && role != ADMIN` |
| Remove honours the permission without `isAdmin` (inconsistent) | **FIXED** (all three now the same tree gate; the server adds `RequireAdminRole`) | `people.tsx:130,644`; `userRoute.ts:49-55` |
| Activity button `isAdmin` only | **OPEN** | `people.tsx:586` `{isAdmin ? …}` — still the raw role string |
| Favourite is localStorage | unchanged (by design) | `people.tsx:521-538`, `use-directory-favourites.ts` |
| No invitation token / resend | **PARTLY FIXED** — token flow exists, no Resend on the live page | `api/routers/inviteRoute.ts` (inspect/accept public + RateLimit :15-16; resend/pending `RequireAdminRole` :19-20), `api/migrations/20260903150000-create-user-invites-table.js` (sha256 of the token, `expires_at`, `accepted_at`), `web/services/api/routes.tsx:26-41`. The only "Resend invite" button is in the **dead** `web/pages/admin-settings/people/index.tsx:205` (0 importers) — the live People page has none, and there is no pending-invites view |
| No deactivate / suspend | **FIXED** | see 2.1 |
| No deleted-people list / restore | **FIXED** | see 2.2 |
| No bulk select, import, move location, change licence | still none | (grep of people.tsx; the header offers Groups / Export / Invite only, :297-329) |
| 3.2 Invite e-mails the password in plain text | **FIXED** | `UserController.ts:1247-1256` ("Nothing below e-mails a password"; random unseen password + `status: PENDING` when none typed, :1335); `web/…/add-users/setup-options/index.tsx:14-38` ("Send them an invite link… works for 3 days"; a typed password still gets the link) |
| 3.2 `/api/user/validate` is a cross-tenant e-mail oracle | **not rechecked** | (`userRoute.ts:112-117` still `auth + validate`; the company filter inside was not re-read) |
| 3.3 Status: only ACTIVE ever written; INACTIVE would not stop the phone | **FIXED** | see 2.1 |
| 3.4 company lock not applied in the admin drawer | **PARTLY** (server-side lock now on the route; drawer UI unchanged) | `userRoute.ts:79` `CompanyPolicyLock` on `/update/:uuid?`, `.env COMPANY_POLICY_LOCK=enforce`; not exercised |
| 3.5 Remove side-effects | **FIXED** | P10 |

### 1.3 The 3 Sep audit's Roles rows (sections 4.x)

| 3 Sep item | State | Evidence |
|---|---|---|
| Admin scope stored on the Company Default, read by nothing, `canActOn` uncalled, sidebar hidden | **FIXED, by a different design** | Scope now lives on the person (`users.settings.admin_scope`, `api/helpers/adminScope.ts:9-22`), written by `POST /api/person/scope/:uuid` (`api/routers/adminScopeRoute.ts:15`, `RequireAdminRole` + `decideScopeChange` :244), listed by `POST /api/person/scope` (:16). Enforced server-side: `PermissionGuard.ts:75-108 checkScope` → `AdminScopeService.decide :225` → `decideScopeAccess adminScope.ts:157` on delete / update / assign-role / restore / suspend / reactivate. Web: `admin-scope/index.tsx:9,34,172` (`setPersonScope`), `canSetScope` in `web/lib/admin-scope.ts:217`; `canActOn` is gone (0, control 26); suffix on People `people-rows.ts:205-221,286`, `people.tsx:447-452`; sidebar entry `admin-settings/sidebar/index.tsx:155`; router guard `router/index.tsx:944-953` (people-edit permission) |
| The access-control tour dead-ends at step 2 | **FIXED** | `roles.tsx:160` renders `AreaNav` in the admin area |
| No server-side permission middleware | **PARTLY FIXED** | P1 |
| Escalation recipes 1–5 | **CLOSED in code** (not exercised) | P4 |
| AGENT shown as "Call reviewer" | **FIXED** | `role-names.ts:50-53` → "Agent — Answers calls from queues and groups" |
| ADMIN hidden from the Roles list | **FIXED client-side** | `roles.tsx:29-37,86-113` synthesises a read-only "Built in · owner" row with a head count from `/api/user/list` (`filter role=ADMIN`, :94-100) when the server list lacks it; the server still never returns it (`Roles/index.ts:57-61` excludes ADMIN on `list`; `getRoleList` builds from `role_features`, which is never seeded for ADMIN) |
| Four vocabularies for the same roles | **REDUCED to two and a half** | Live screens use role-names.ts. Still different: the Invite form (raw); the six tiers in `web/lib/role-permission-defaults.ts:170-228` ("Company Admin / Location Admin / Department Admin / Supervisor / Agent / User") on Default permissions, Capability matrix and access-control; and the **server's own comments/messages** in `api/helpers/roleGuard.ts:18-22` still call MANAGER "account admin" and SUB-ADMIN "people admin" where the UI now says "Location admin" and "Group admin". The preset "People admin" (role-presets.ts) has parent SUB-ADMIN, which the People list will label "Group admin". `web/lib/role-display-names.ts` (the old names) is dead but still in the tree |

---

## 2. What is NEW since 3 Sep

Most of it landed in one catch-all commit, **d1a47f5 "mysql migration" (5 Sep)**: +204 `people-removed.tsx`, +188/−? `people-rows.ts`, +400 `people.tsx`, +117 `roles.tsx`, +110 `role-names.ts`, 458-line rewrite of `admin-scope/index.tsx`, +133 routes, +309 api/index. Then **24043d0 / 719dfa9 (9 Sep, feat/workday-stage3-roles / stage2)** for the duty controls and workday permissions, and **0274094 (9 Sep)** for the presence select (disabled on a call, option descriptions).

### 2.1 Status column

* **Values**: `PENDING | ACTIVE | SUSPENDED` on the People list; `REMOVED` exists in the type and is what the Removed tab shows (`people-rows.ts:53-69`). Pill text and tooltip: `people.tsx:456-467`; drawer line :759-766.
* **Field**: not `/api/user/list` (which does not return `status`). One extra request `POST /api/person/state` (`people-rows.ts:190-204`, `api/routers/personStateRoute.ts:21`) → `PersonStateService.statesForCompany` (:152) → `stateOf(row)` (:81-90): `deleted_at` → REMOVED, `ACTIVE`, `PENDING`, and **everything else (SUSPENDED, INACTIVE, EXPIRED) → SUSPENDED**. A failed request leaves every pill blank (`—`), never assumed Active (:186-189).
* **Server writes**: PENDING at add-member when no password was typed (`UserController.ts:1335`); ACTIVE when the invite is accepted (`api/services/UserInviteService.ts:275`); SUSPENDED by `POST /api/person/suspend/:uuid` (`PersonStateService.suspend :187`, ends every session :205, kicks the SIP registration and flips queue membership best-effort :272-273); ACTIVE again by `/reactivate/:uuid` (:222). The ENUM is widened on first use (`ensureStatusColumn`) and by migration `20260903150000-users-status-suspended.js`. Whether the live ENUM already holds SUSPENDED was not checked (no DB access used).
* **Does the switch honour it? YES, in the running code.** Directory service `/opt/fs-directory-manager/directory_service.py` (pid 369781, started 9 Sep 11:05:50; file mtime 11:05:49.97, and the SUSPENDED handling is already in `.bak-deskphones-20260907-135310`, so it has survived several restarts): `:133-147` names REMOVED/SUSPENDED/PENDING/INACTIVE/EXPIRED as "may not register or be rung", `:157,:246` select `u.status, u.deleted_at`. Dialplan `/opt/fs-xml-api-1.2.5/dialplan_service.py:148,:205` `u.status = 'ACTIVE' AND u.deleted_at IS NULL`, `:1889-1930` person-state block (present in the backup taken before the last restart, `.bak-callbacks-20260909-161746`, SUSPENDED = 2). The pill's own sentence ("the phone is blocked: it cannot register") therefore matches the code. Not proved with a phone.

### 2.2 Removed tab

* Component `web/pages/directory/people-removed.tsx`; tab switch `people.tsx:374-406` (`<RemovedPeople canRestore={canDelete} />`).
* List: `POST /api/user/list-deleted` (`userRoute.ts:58`, `auth + RequireAdminRole`) → `DeletedUserService.listDeleted` (:92, cutoff = now − 72 h, adds `restore_until` :111); reply carries `restore_window_hours: 72` (`UserController.ts:1164`). A non-admin sees "Could not load removed people. Only an administrator can see this list." (people-removed.tsx:131-135).
* Restore: `POST /api/user/restore/:uuid` (`userRoute.ts:59-65`: `auth + RequireAdminRole + RequireInScope`) → `DeletedUserService.restore` (:120): 410 after 72 h (:131), licence reused or created (:139-162), **routing not put back** — the confirm dialog and the reply say so (people-removed.tsx:20-24, :190-196).
* Retention: 72 h (`RESTORE_WINDOW_HOURS`, removalRouting.ts:202). After that `purgeExpired` frees the e-mail and phone the next time someone is added or validated (`UserController.ts:1238-1240, :2637`) — it is lazy, not a cron.

### 2.3 Invite

Invite link with a 3-day TTL, sha256-stored token (`user_invites`), public `inspect`/`accept` behind the login rate limiter, admin-only `resend`/`pending` (`api/routers/inviteRoute.ts`). A person added with no password starts PENDING and no password is ever e-mailed (`UserController.ts:1247-1256`). The setup step reads "Send them an invite link… The link works for 3 days. You can send it again from the People list" (`setup-options/index.tsx:19-21`) — **that last sentence is not true on the live People page**: the only Resend button is in the dead `admin-settings/people/index.tsx:205`.

### 2.4 Role vocabulary, People vs Roles

One map now (`role-names.ts`: ADMIN → Account owner, MANAGER → Location admin, SUB-ADMIN → Group admin, SUPERVISOR → Supervisor, AGENT → Agent) on People, Removed, Roles, role-change, assign-users, the drawer and Admin scope. Left over: Invite form raw names; tier labels in `role-permission-defaults.ts:170-228`; the server's plain-English refusals say "administrator" / "account owner" (fine) but its comments still use the 3 Sep names (`roleGuard.ts:18-22`).

### 2.5 Admin scope — is `canActOn` called? No, it no longer exists

0 hits in `web/` (control 26). The scope decision moved to the server (section 1.3). The web keeps `canSetScope` (who may set whose scope, `web/lib/admin-scope.ts:217`) and `reachOf` (:260) for the Admin scope screen only.

### 2.6 Roles list — owner row

Shown, read-only, synthesised in the browser (`roles.tsx:86-113`); "Cannot be changed" in the actions cell (:218-220). The server list still omits ADMIN.

### 2.7 Permission-tree enforcement — new middleware

* `api/middlewares/PermissionGuard.ts` — `RequirePermission(key,{target})` and `RequireInScope(key,target)`; 10 route files; report/enforce by `PERMISSION_ENFORCE` (enforce on mcm-new).
* `api/middlewares/RoleGuard.ts` — `RequireAdminRole` on the resolved system role; 10 route files (userRoute, rolesRoute, tenantUserTemplate, personStateRoute, adminScopeRoute, inviteRoute, retentionRoute, auditRoute, sipDeviceRoute, companySelfRoute).
* `api/middlewares/WorkdayPermissionGuard.ts` (9 Sep 14:16; dist 14:34) — `RequireWorkdayPermission(key,{target,othersKey})`, **always enforced** (:30-35), reads resolved role → role tree box (`agent_workday.action.*`) → company lock; wired in `api/routers/callQueueRoute.ts:5` and live in dist/routers/callQueueRoute.js:36-37 on `POST …/agent/duty` (`duty.own`, target `body.user_uuid`, othersKey `duty.others`) and `…/agent/duty/list` (`reports.agents.view`). It writes the resolved role back to `req.auth.role` (:107) so campaign-api receives ADMIN/MANAGER/SUB-ADMIN/AGENT, **on those two routes only**.
* grep of `api/middlewares` + `api/helpers`: `permission` → PermissionGuard.ts, WorkdayPermissionGuard.ts, permissionTree.ts; `roleGuard` → RoleGuard.ts + roleGuard.ts; `canActOn` 0; `capability` 0 (control: `RequireAdminRole` in 10 route files).

### 2.8 Supervisor / duty controls

* Who may change another person's duty: `api/constants/workdayPermissions.ts:57-67` — `duty.others`: AGENT false, SUPERVISOR (= MANAGER and SUB-ADMIN, there is no SUPERVISOR string, :80-84) true, ADMIN true; `duty.own` true for all but refused for an AGENT while `duty_policy.lock_own_status` is on (:101-113). A custom role's tree box `agent_workday.action.duty_others` overrides the column (:104-107). The same table sits in `web/lib/workday-permissions.ts` (`can(user,key)` :216) and in the campaign-api bundle (mcm-new `campaign-api/dist/src/index.js`: 3 `duty.others` hits — the keys, sentences and defaults).
* Checked server-side: yes, twice — `WorkdayPermissionGuard` at the gateway (above) and campaign-api again on the forwarded role. Caveats: (a) campaign-api's **source** in /root/UCAAS/mcm-repos/campaign-api has none of it (0 hits in `src/`); only the live bundle patches do; (b) `campaign-api/src/middleware/RequireAdmin.ts:5` still falls back to the `x-user-role` header, which the skill said to remove first — moot while campaign-api is only reachable through the gateway (`Auth.ts:17` reads the same header), not moot if it ever is not.
* UI: header chip `web/components/custom/header/duty-control.tsx` (lock read-out "Your supervisor sets your status" :67-79); Performance › Agents `agents-tab.tsx:29-48` DutyCell with `canManageOthers` from `use-agent-duty`. **The People page itself has no duty control** — the "Availability" select on your own row (`people.tsx:498-516`) is presence (`POST /api/user/update-status`), the other axis.

---

## 3. The People row actions today (`web/pages/directory/people.tsx`)

Up to eleven buttons; the screenshot's ten are these (the "x" one only appears when a caller ID is set):

| # | Icon (`Ic n=`) | Lines | What it does | UI gate | Server gate |
|---|---|---|---|---|---|
| 1 | `star` | 521-538 | toggle favourite (`useDirectoryFavourites`, localStorage) | none | none — browser only |
| 2 | `phone` | 539-550 | `dial(extension)` in the console dialer | disabled without an extension | dialer's own |
| 3 | `chat` | 551-559 | `/messenger?chatId=<uuid>` | none | chat-api's own |
| 4 | `video` | 560-574 | `startVideoCall` instant meeting | disabled while starting | video-api's own |
| 5 | `sliders` = **Edit** | 575-585 | opens `UpdateForwarding` drawer (:968-986) → `POST /api/user/update/:uuid` | `canEdit` = `account_setting.access.USER.action.edit` (:122) | `RequirePermission(edit, target)` + `CompanyPolicyLock` (userRoute.ts:75-81) + `decidePersonEdit` (UserController.ts:1888: only the owner edits the owner) |
| 6 | `clock` = **Activity** | 586-596 | navigates `/activity/<uuid>` | `isAdmin` = `user_info.role === 'ADMIN'` (:121) — **still the raw string** | none on the navigation; the activity page's own reads |
| 7 | `shield` = **Change role** | 597-607 | `RoleChangeModal` (:942-948) → `POST /api/user/assign-role-bulk-users` | `canChangeRoleOf`: `canEdit` and target not ADMIN (:198-199) | `RequireAdminRole` + `RequirePermission(edit, body.users[])` (userRoute.ts:85-94) + `decideRoleChange` per target (UserController.ts:2758: not yourself, only an admin, only the owner grants/changes owner) |
| 8 | `pause` = **Suspend** / `play` = **Reactivate** | 608-629 | `POST /api/person/suspend/:uuid` / `/reactivate/:uuid` (confirm dialogs :902-940) | `canSuspendOf`: `canDelete` and not self and target not ADMIN and state known (:205-209) | `auth + RequireAdminRole + RequireInScope` (personStateRoute.ts:18-19) + `decidePersonSuspend` inside the service (never yourself, never the owner) |
| 9 | `x` = **Remove caller ID** | 630-640 | `POST /api/did/remove-assign-did` | `canAssignCallerId && row.callerId` (:123-125) | DID controller (numbers audit) |
| 10 | `trash` = **Remove** | 644-654 | `DELETE /api/user/delete/:uuid` after `RemovalWarning` (:856-880) | `canDelete` and not self (:130) | `RequireAdminRole + RequirePermission(delete, target)` (userRoute.ts:49-55) + `decidePersonDelete` (UserController.ts:929) + `removalRouting` |
| 11 | `vm` (two circles and a bar — the "link"/binoculars-looking glyph, `web/components/mcm/icons.tsx:132`) = **Assign caller ID** | 655-665 | `AssignCallerIdModal` (:952-963) → `/api/did/assign-did` | `virtual_numbers.action.assign_number` (:123-125) | DID controller |

The header comment (:45-55) still says the server reads none of this; that is out of date (see P1).

---

## 4. The ACD SKILLS column

`people-rows.ts:270-273`: for each person, the names of the **queues whose member list contains their uuid or extension** (`queues[].memberKeys` from `web/hooks/use-live-contact-centre.ts:52,77-88`). The code says so: "Queue membership is the platform's nearest thing to an ACD skill." It is **not** the Skills feature from 6da4537 / f8ee608 — that lives at `/api/campaign/skills/*` (`web/services/api/routes.tsx:1181-1217`) and is shown only in the person drawer's Skills tab (`update-forwarding/skills-tab.tsx`, `getUserSkills`) and the Skills catalogue. So the column header now describes a different thing from what the row shows; "Queues" would be honest, or the column should read `skills/users/get`.

---

## 5. Wire words still visible (NAMING.md rule 4)

Live People / Roles screens (`web/pages/directory/*.tsx`, role-change-modal, assign-users-modal, people-removed): **none** — the only hit is "Extension", which is allowed. Elsewhere on these flows:

| File:line | Text | Reachable? |
|---|---|---|
| `web/pages/admin-settings/people/add-users/index.tsx:106` | fallback toast `'Member created successfully'` | yes (Invite), only when the server sends no message |
| `web/pages/admin-settings/roles/add-new-role/select-role/index.tsx:118` | heading "Describe User Role" | yes (New role drawer) |
| `web/lib/role-permission-defaults.ts:189,228` | tier labels "Department Admin", "User" | yes (Default permissions, Capability matrix, access-control tiers) |
| `web/pages/admin-settings/roles/index.tsx:114,152,268-272` | "Users" column, "Assign Users", breadcrumb "Users › Role" | **no** — 0 importers (dead file) |
| `web/pages/admin-settings/people/index.tsx` | old list incl. "Resend invite" | **no** — 0 importers (dead file) |

"Site is required" is gone (`add-users/schema.ts:35` → "Location is required"). `assign-caller-id-modal.tsx:103,199` uses `item.User.first_name` — a payload field, not a label; allowed.

---

## 6. Things worth acting on, in order

1. **Commit the default-api working tree** (26 M + 12 untracked) — every guard here is one `git checkout` from disappearing, exactly the P4 failure mode.
2. Update the two stale honesty labels (`roles.tsx:148-153`, `people.tsx:45-55,118-119`) — they now under-claim.
3. Put Resend invite / pending invites on the live People page, or change the sentence in `setup-options/index.tsx:21`.
4. Rename the "ACD skills" column or read the real skills.
5. Invite form: show `roleDisplayName`; retire `web/lib/role-display-names.ts` and the two dead admin-settings index files.
6. Roles routes: add tree keys (there is none for "manage roles"); forward the resolved role to tenant-api, not the raw column.
7. Activity button: gate on a permission, not `role === 'ADMIN'`.
8. Retest with a control: one Suspend against a registered phone; one non-admin `POST /api/user/assign-role-bulk-users` expecting 403; one `PERMISSION_ENFORCE` refusal in the log.
