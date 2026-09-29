# Build brief — Access control v2

**Status:** requirement, written 25 Sep 2026 after the owner chose the v2 prototype. Nothing here is built.
Every item below is **OPEN**.

**The design being built:** `docs/prototypes/roles-permissions-prototype-v2.html`
(live, no login: `https://unified.mycountrymobile.com/reports/roles-permissions-prototype-v2.html`).
Open it before reading on. Click "Check access" and try a few requests. It is the clearest description of what "done" looks like.

**Read these first. This brief continues them and does not restate them:**

| Document | What continues from it |
|---|---|
| `docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md` | The seven-role model (§4), the scope-in-the-grant rule (§4.3), Default / Lock / Required-value (§3.2, C5). Items AC-5, AC-9, AC-10 and AC-16 continue C1, C2, C3 and C5 |
| `docs/DESIGN-C5-THREE-INSTRUCTIONS-2026-09-24.md` | CA-B8, the design of the three instructions. AC-16 is its screen |
| `backend-patches/permissions/README.md` | `RequirePermission`: the order it looks up a role's tree in, and its report and enforce modes. AC-1 calls it |
| `backend-patches/admin-scope/` README | `AdminScopeService` and `RequireInScope`. AC-1 calls it; AC-10 widens it to lists |
| `docs/ENV-SWITCHES-181-2026-09-21.md` | Every existing enforce switch and its current value on 181 |
| `docs/PROGRAM-BOARD.md` → "Owner decisions — 25 September 2026" | v2 is chosen. Agents don't create meetings. Group admin and Supervisor are one role. Campaigns get a manager, supervisors and agents, the same as queues |

---

## 1. The story in five moments

1. **Riya (Supervisor of Sales A and Renewals) listens in on Kamran's call.**
   - Her role includes "Listen in".
   - Her reach covers Sales A.
   - Kamran works in Sales A, so she supervises him.
   - No condition or company lock applies.
   - Result: **allowed**. The action is sensitive, so it is logged.
2. **Riya tries the same on Sanjana, in Collections.**
   - Her role allows it, but her reach doesn't cover Collections.
   - Result: **refused at "Reach"**, and logged with that reason.
3. **Umar (Location admin, Mumbai) buys a number from home.**
   - His role allows it and his reach covers Mumbai.
   - But admin screens only open from the office networks.
   - Result: **refused at "Conditions"**.
   - From the office he is asked for a fresh one-time code, then it goes ahead.
4. **Vivek (Contact centre admin) downloads a recording.**
   - His role allows downloading.
   - But the company has locked recording downloads off.
   - Result: **refused at "Company lock"**, whatever his role.
5. **Rahul (User) co-hosts Vivek's meeting and mutes someone.**
   - Host controls depend on being host or co-host (ownership), not on reach.
   - Result: **allowed**.
   - Kamran (Agent) can't start a meeting at all. **Owner decision, 25 Sep 2026.**

Every one of these is answered by **one function on the server**, in the same order every time. The browser only shows the answer.

## 2. The decision point

```
decide(actor, permissionKey, target, context) →
  { allowed, layer, reason, needs?: 'fresh_code', steps: [ {layer, state: ok|no|ask|na, text} ×6 ] }

Order (the first "no" wins, but all six are always computed for "explain"):
  1 Role        does any grant the actor holds include the key?          (RequirePermission / role tree)
  2 Reach       does that grant's scope cover the target?                (AdminScopeService + contact-centre level)
  3 Ownership   is the actor linked to the record (own / host / supervises)? (scope guards + ownership resolvers)
  4 Conditions  network, fresh code, duty                                (IpAllowlistService + step-up + duty)
  5 Lock        does a company lock forbid it?                           (C5 settings-resolver / CompanyPolicyLock)
  6 Sharing     is a share inside the company's limit?                   (C5 fields, new)
Refused unless allowed. Every refusal and every sensitive success writes one audit row.
```

---

## 2a. Ground rules — every item is read against these

1. **Nothing is finished on the builder's word.** The builder reports CLAIMED. The Auditor retests with a control and marks CONFIRMED. See `.claude/agents/_SHARED_RULES.md` and `docs/WORKING-AGREEMENT.md`.
2. **Every new check ships in report mode.**
   - Its env switch ships **unset, and unset means report**. Follow the naming of `PERMISSION_ENFORCE`, `ADMIN_SCOPE_ENFORCE` and `RECORDING_SCOPE_ENFORCE`.
   - Changing any switch to enforce is the owner's decision, one switch at a time.
   - A per-route `mode:"report"` beats the env switch. On 181, 75 route lines already set it. List every route you touch.
3. **Never ship a control without its consumer.**
   - A setting nothing reads carries `enforcement: {status: 'none'}`.
   - Such a setting renders disabled, with the existing honesty label: `FIELD_ENFORCEMENT` in `src/lib/supervision-recording-policy.ts` and the `SettingCard` status `coming-soon`.
   - Its save path refuses the write.
   - Do not invent a second label pattern.
4. **181 is hand-patched and ahead of source.**
   - Deploy only through md5-pinned dist patchers under `backend-patches/<package>/`. Each needs apply and rollback, plus the live-file rollback check (CA-Q13).
   - Never rebuild a service from source.
   - Run the module-load gate before any reload.
   - Name the other lanes' dormant edits that a reload will make live.
5. **The five stored role words never change:** ADMIN, MANAGER, SUB-ADMIN, SUPERVISOR, AGENT. New words (CC-ADMIN, USER) are added only through C1's per-company tree.
6. **Merge, never replace, on shared records:**
   - role trees go through `PermissionTreeService` / `extractPlanFeatures`
   - `users.settings` merges per key; it is the target of the D-1 self-escalation fix
   - company policies go through the C5 resolver
7. **The server decides.** A screen hides or disables only what the decision API says. It never works out access itself.
8. **An audit write that cannot happen refuses or alerts**, using the CA-B3 pattern. It never returns `null` quietly (CA-Q16).
9. **No role migration runs on 181 without the owner's explicit yes.** This is the standing decision. Schema changes use sequelize-cli migrations, following the CA-B1 convention: copy into `/var/www/prod/default-api/migrations/`, run `db:migrate`, and check `db:migrate:status` shows only yours pending.
10. **No competitor names in UI text, code, comments, migration names or commit messages.**
11. **Before the first edit:**
    - run `scripts/before-you-build.sh <paths>`
    - add a Claims row on the board
    - commit to `main` through a worktree (owner rule, 23 Sep)
    - no time estimates anywhere
12. **Each role holds everything the one below it holds:** Supervisor / Group admin, then Location admin, then Account owner. `CONTAINMENT_CHAIN` in `src/lib/role-model.ts` already says this.
    - Group admin and Supervisor are **one role** (owner, 25 Sep). SUB-ADMIN and SUPERVISOR both resolve to it.
    - The research idea of keeping listening away from Location admins (`docs/company-structure-reference/02-role-permission-matrix.md`) is **not** adopted.

---

## 3. Blocking prerequisites — not part of this build, but they gate items

| ID | What | Blocks | Owner of the fix |
|---|---|---|---|
| **P-0** | **Checked 25 Sep 12:13Z. The live backend is `104.131.68.96`**, proven by behaviour: see `docs/HOST-CHECK-104-131-ACCESS-CONTROL-2026-09-25.md`. It is a different line of development from 181. **Present:** the permission guard, role resolver, `decideRoleChange`, IP allowlist, audit log with outcome column, workday guard and `CompanyPolicyLock`. **Absent:** the scope switch and list filter, every per-record scope guard including monitor scope, the C5 resolver and policy tables, C9's refusal recording, CA-B1 and CA-B3 | Read §3a | Done |
| **P-6** | **Stage-1 security fixes deployed on 181 are missing on the live host:** D-1 `MCM_SETTINGS_PRIVILEGE_V1` (self-escalation through the settings blob), the company-settings read guard and the logout privilege gate. They go back first, before any item here, with the owner's yes and after checking who else is patching the host | **Every item** | Owner + the lane that owns the move |
| **P-7** | **Port what AC items extend.** C2 scope guards, C3 switch and list filter, C5 resolver and tables, C9 refusals, CA-B1 and CA-B3 were built against 181's files. On this host their anchors may refuse, as three contact-centre patchers already did. Re-cut each against `backend-patches/live-bytes-104-131/` before it counts as "existing" | AC-4, AC-9, AC-10, AC-11, AC-16 | The builder of each item |
| **P-1** | CA-Q26 (OPEN, P0): "record all" resolves OFF because 4,172 stamped per-person defaults beat the company rule | AC-16 (a lock screen over a resolver that is wrong today would lie) | Section 6 lane |
| **P-2** | Owner's yes to run a role migration on 181 (C1 migrations 001–004; so far run in a sandbox only) | AC-5, AC-8 | Owner |
| **P-3** | CA-B6b deployed (server-side policy defaults; CONFIRMED, not deployed) | AC-16, AC-17 | Section 6 lane + owner |
| **P-4** | The D-1 attack/control pair run live before `ADMIN_SCOPE_ENFORCE` goes to enforce | Enforcing AC-10 (building it is not blocked) | Auditor |
| **P-5** | CA-Q25: socket-api has no `PRIVATE_CALL_SECRET`, so in-call audit rows are 0 | AC-4's coverage of in-call actions | Owner (secret) |

---

## 3a. What the live host has (read 25 Sep, 12:13Z)

| Item | Builds on | On 104.131.68.96 |
|---|---|---|
| AC-1, AC-6 | `RequirePermission`, `PermissionTreeService`, `RoleResolverService`, `decideRoleChange` | present |
| AC-4 | `AuditLogService`, `company_audit_logs.outcome` | present; C9 refusals, CA-B1 and CA-B3 **absent** |
| AC-5 | the `roles` table | 4 PREDEFINED rows (ADMIN, AGENT, MANAGER, SUB-ADMIN); 17 custom roles; 69 role features |
| AC-9, AC-10 | `AdminScopeService`, `RequireInScope` | present; the `ADMIN_SCOPE_ENFORCE` switch, C3 axis and `ScopeListFilter` **absent** |
| AC-11, AC-19 | the scope guards and queue scope | **absent** (recording, voicemail, AI recap, queue, monitor); `WorkdayPermissionGuard` present |
| AC-13 | `IpAllowlistService` | present and switched on |
| AC-16 | the C5 resolver and `company_policies` | **absent**; only `CompanyPolicyLock` is present |

## 4. The work, in dependency waves

Each item has an ID, a classification (**Gap** = never existed, **Extends** = builds on something CONFIRMED or DEPLOYED, **Regression**, **Leave alone**) and six facts:
- **Today**
- **Build**
- **Files**
- **Data**
- **Test**, the retest the Auditor will run, always with a control
- **Depends on**

### First wave — the decision point and its vocabulary

**AC-1 · One decision point · Gap (wraps existing guards)**
- **Today:** these each decide alone and log their own reason:
  - `PermissionGuard` (role tree)
  - `AdminScopeService` (scope)
  - `RecordingScopeGuard`, `VoicemailScopeGuard` and `AiRecapScopeGuard`
  - e09 monitor scope
  - `WorkdayPermissionGuard`
  - `IpAllowlistService`
  - `CompanyPolicyLock`

  Logged reasons include `not_on_plan`, `refused`, `missing` and `scope`. No one place gives the answer or the refusing layer.
- **Build:**
  - `AccessDecisionService.decide()` in default-api. It calls the existing guards in the order in §2, and does not rewrite them.
  - A new route, `POST /api/access/explain`, returns all six steps. It serves Check access, and it is itself gated by `roles.roles.view`, or self-only for everyone else.
  - Switch `ACCESS_DECISION_ENFORCE`: unset means report.
- **Files:** `backend-patches/default-api/access-decision/` (new). It calls `PermissionTreeService`, `AdminScopeService`, the three scope guards, `IpAllowlistService` and `settings-resolver`. Client: `src/lib/access-decision.ts` (new).
- **Data:** nothing stored. The response shape is as in §2.
- **Test:**
  - Seed a sandbox company with the prototype's people and roles.
  - Run its 15 Check-access scenarios through `/api/access/explain`. The verdict and refusing layer must equal the prototype's in all 15.
  - **Control:** a request the legacy guard allows and AC-1 refuses produces only a `would_refuse` row while the switch is unset.
- **Depends on:** AC-2.

**AC-2 · Permission catalogue v2 · Gap + deliberate divergence**
- **Today:**
  - The role tree is the company's plan tree plus the Agent-workday keys.
  - `phone_system_action` shares one set of add / edit / view / delete keys across IVR, QUEUE, DEPARTMENT and ANNOUNCEMENT.
  - Forwarding is split across three `virtual_numbers` keys.
  - Voicemail, own call history, meeting host and moderation controls, recording share and download, retention, API keys, sign-in-as and company locks have **no key**.
- **Build:**
  - One catalogue as the single source of truth. Each entry carries: `key`, label, area, section, `base`, `requires[]`, `anyOf[]`, `sensitive`, `ownerOnly`, `risky`, `ownership`, `legacyKeys[]`.
  - Seed it from the prototype's `MODS` data. Each prototype switch already shows its "Stored today as" key.
  - Legacy keys stay readable through an alias map: a new key is satisfied by its legacy key until that role is saved again.
  - This is where the divergence is deliberate: shared keys are split (IVR / queue / group / media).
- **Files:**
  - `src/lib/permission-catalogue.ts` (new; the prototype's `part2-data.js` is the seed)
  - `src/lib/role-permission-defaults.ts`
  - `backend-patches/permissions/` (alias read in `PermissionTreeService`)
- **Data:** a key string of the form `area.section.action`, plus the legacy mapping table.
- **Test:**
  - Compare effective permissions before and after for the 4 `PREDEFINED` roles and the 16 custom roles. Read them from a *copy* of 181's `roles`, `custom_roles` and `role_features`. The diff must be empty.
  - **Control:** delete one alias and the diff is no longer empty.
- **Depends on:** nothing.

**AC-3 · Dependency rules enforced on save · Gap**
- **Today:** the editor's only rule is "tick view first". The server accepts any tree.
- **Build:** the prototype's rules, run on every role save:
  - needs / needed-by, including across areas
  - a section's base action
  - Delete needs Edit
  - any-of prerequisites

  The server **refuses** an incoherent payload with 400 and a list of the missing keys. The editor raises prerequisites before it submits, so a user never sees the 400.
- **Files:** `backend-patches/default-api/role-save-rules/` (new, on `POST /api/user/role/custom/upsert`). The client engine is ported from the prototype's `part3-engine.js`.
- **Data:** `requires` / `anyOf` from AC-2.
- **Test:**
  - Upsert with `phonesys.ivr.edit` but without `phonesys.ivr.view` gives 400, naming the missing key.
  - **Control:** the same payload with the key gives 200.
- **Depends on:** AC-2.

**AC-4 · Every refusal logged, by layer · Extends C9 / CA-B3 (both DEPLOYED)**
- **Today:**
  - C9 writes an `outcome` only on routes that carry audit rules.
  - Report-mode "would refuse" lines go to the pm2 log, not the database.
  - CA-Q16: 5 of 13 write sites still fail silently.
- **Build:**
  - AC-1 writes one `company_audit_logs` row per refusal and per sensitive success.
  - Report mode writes `outcome = 'would_refuse'`.
  - Rows carry `layer` and `reason`.
  - Writes go through `recordOrRefuse()` (CA-B3).
- **Files:** `AuditLogService`, `backend-patches/default-api/audit-outcome`, `src/lib/audit-outcome.ts`.
- **Data:** a migration adding `layer VARCHAR(16)` and `reason VARCHAR(255)`, and `would_refuse` to the outcome values.
- **Test:**
  - A refused scenario in report mode writes one `would_refuse` row with its layer.
  - In enforce mode it writes `rejected`.
  - **Control:** an allowed, non-sensitive action writes nothing.
- **Depends on:** AC-1. P-5 gates in-call coverage only.

### Second wave — roles, and the screens that explain everything

**AC-5 · Six built-in roles, per company · Extends C1 (CONFIRMED; sandbox only)**
- **Today:** 181 has 4 shared `PREDEFINED` rows. AGENT, MANAGER and SUB-ADMIN are byte-identical, and SUPERVISOR is not seeded.
- **Build:**
  - Per-company role trees (C1 migrations 001–004).
  - Add CC-ADMIN and USER.
  - **SUPERVISOR resolves to the SUB-ADMIN tree:** one role, and both words are kept (owner, 25 Sep).
    - `supervisorTreeFrom()` stops deriving from MANAGER.
    - `CONTAINMENT_CHAIN`'s `['SUPERVISOR','SUB-ADMIN']` becomes equality.
    - `ROLE_REACH` for both becomes "the queues, groups and campaigns they manage or supervise".
  - Presets come from the prototype's `PRESET_SPEC`, written in AC-2 keys. The Location admin preset contains the Supervisor preset.
  - **The Agent preset has no meeting creation.** That is the owner's decision of 25 Sep.
- **Files:** `backend-patches/c1-role-model/`; `src/lib/account-role-model.ts`, `per-company-role-tree.ts`, `role-names.ts`.
- **Data:** C1's model.
- **Test:**
  - Two companies' trees can differ.
  - AGENT differs from MANAGER in at least one leaf that changes behaviour.
  - A SUPERVISOR person and a SUB-ADMIN person get identical effective permissions.
  - Agent lacks `video.host.create`. **Control:** User has it.
- **Depends on:** AC-2, **P-2**.

**AC-6 · Role editor v2 and the guardrails, on the server · Gap**
- **Today:** a 900-px dialog on an owner-only route. The role create, update and delete routes carry **no permission key**.
- **Build:**
  - The full-page editor from the prototype.
  - Built-in roles are read-only, with a Copy button.
  - Every role save checks all of these **on the server**:
    - **No escalation:** a save may not grant a key the actor doesn't hold, or a reach wider than the actor's own.
    - **No self-change:** nobody changes their own role.
    - **Owner-only keys:** only the Account owner role can hold them.
    - **Last owner:** the company always keeps one Account owner.
    - **Limit:** 50 custom roles.
    - **Delete:** a role's people must be moved first.
  - Keep `decideRoleChange` exactly as it is.
- **Files:**
  - `src/pages/directory/roles.tsx`
  - `src/pages/admin-settings/roles/add-new-role/*`, `role-presets.ts`
  - the role routes, gated by `RequirePermission('roles.roles.edit')` plus an escalation check (`backend-patches/default-api/role-guardrails/`, new)
- **Data:** AC-2 keys.
- **Test:**
  - A Location admin upserts a custom role that includes `monitor.tools.listen` and gets 403 at layer `role`, reason `escalation`. In report mode it is a `would_refuse` row.
  - **Control:** the same payload without that key gives 200.
- **Depends on:** AC-1, AC-3.

**AC-7 · Compare roles · Extends the reference table (labelled app-only today)**
- **Today:** `capability-matrix` and the reference table are hand-kept.
- **Build:** a Compare view generated from the catalogue and live role trees. It is read-only.
- **Files:** `src/pages/admin-settings/roles/capability-matrix/*`.
- **Data:** none.
- **Test:**
  - Every cell equals the explain API's role step for that role.
  - **Control:** change one role and its column changes.
- **Depends on:** AC-2.

**AC-18 · The Access control area, Check access and Change history · Gap**
- **Today:**
  - Roles, Admin scope and Authentication sit under Admin Hub › People.
  - Company Rules › Policies holds the default and lock settings.
  - There is no Check access page.
  - `company-change-log.tsx` exists.
- **Build:**
  - A new Admin Hub section, **Access control**, with Overview, Roles, Reach, Ownership, Conditions, Company locks, Sharing limits, Check access and Change history.
  - Each layer page ships with its layer's item. Until then its entry reads "coming soon".
  - **Check access** calls `/api/access/explain` and never computes anything in the browser. Agents see "My access" (self only).
  - **Change history** gains filters by layer and policy, the `would_refuse` rows, and "put this role back".
- **Files:**
  - `src/pages/admin-settings/sidebar/index.tsx`
  - `src/pages/admin-settings/roles/area-nav.tsx`
  - `src/lib/change-log.ts`
  - `company-change-log.tsx`
  - new `src/pages/admin-settings/access-control/*`
- **Data:** none new.
- **Test:**
  - For the 15 prototype scenarios, the screen shows the API's verdict and layer.
  - **Control:** stop the API and the page shows an error, never a guessed answer.
- **Depends on:** AC-1, AC-4.

### Third wave — reach and ownership

**AC-8 · More than one grant per person · Gap (data model)**
- **Today:**
  - `models/User.js` holds one `role`, `role_uuid`, `custom_role_uuid` and `site_uuid` (live bytes, lines 77–80 and 264–265).
  - C1 has a role per group membership (sandbox only).
  - PA-1 has multi-grant for platform staff (CONFIRMED on staging, not deployed).
- **Build:**
  - A `user_role_grants` table. Port the shape from `platform-api/src/services/grants.ts`; do not reinvent it.
  - The primary grant is mirrored into `users.role_uuid`, so every existing reader keeps working.
  - Effective access is the union of all grants. **Each key reaches only as far as the grant that gave it.**
- **Files:** a new migration and `backend-patches/default-api/grants/`; the Reach page (`src/pages/admin-settings/access-control/reach.tsx`); `src/lib/admin-scope.ts`.
- **Data:** `user_role_grants(uuid, company_uuid, user_uuid, role_uuid, scope_level ENUM(company,location,group,cc,own), scope_uuids JSON, granted_by, created_at, revoked_at)`.
- **Test:**
  - Neel holds Location admin (Pune) and Supervisor (Collections).
  - Explain "listen to Sanjana" gives **allowed**, via the Supervisor grant.
  - Explain "listen to Kamran" gives **refused at Reach**.
  - **Control:** revoke the Supervisor grant and "listen to Sanjana" is refused at Role.
- **Depends on:** AC-1, AC-5, **P-2**, **decision D-3**.

**AC-9 · "Their queues, groups and campaigns" as a reach level · Extends C2 (CONFIRMED, DEPLOYED in report mode)**
- **Today:** scope levels are company, location and group. C2's guards scope supervisors through queue membership.
- **Build:** a `cc` level whose list is **derived, never typed**: the queues, groups and campaigns the person is manager or supervisor of (AC-19). It is read by `AdminScopeService` and AC-1.
- **Files:** `backend-patches/admin-scope/`, `src/lib/admin-scope.ts`.
- **Data:** `scope_level = 'cc'`, with the list computed from AC-19's membership rows.
- **Test:**
  - A Contact centre admin scoped to Support edits the Renewals queue. It is refused at Reach (`would_refuse` in report).
  - **Control:** editing Support's queue is allowed.
- **Depends on:** AC-1.

**AC-10 · Reach narrows lists and reports, not only writes · Extends C3 (CONFIRMED, DEPLOYED in report mode)**
- **Today:**
  - `/api/user/list` and the reports are **not narrowed** by scope.
  - `ADMIN_SCOPE_ENFORCE=report`.
  - 0 of about 4,189 users have a scope set.
- **Build:** AC-1's reach step, applied as a **filter** on list and report queries.
- **Files:** the default-api user list and report controllers (the e13 route set), `backend-patches/admin-scope/`.
- **Data:** none.
- **Test:**
  - A Location admin (Mumbai) lists people and gets Mumbai rows only.
  - **Control:** the Account owner gets every row.
  - Do **not** enforce before **P-4**.
- **Depends on:** AC-1, AC-9.

**AC-11 · Ownership rules in one place · Extends C2 guards + Gap**
- **Today:** "own calls only" and the three scope guards exist. Other kinds of record have no written rule.
- **Build:**
  - One resolver per kind of record: call, recording, voicemail, meeting, meeting recording, chat message, lead, inbox conversation, agent. AC-1 uses them.
  - Per-contact-centre switches for agents:
    - play recordings of **own calls / all calls in this centre**
    - delete **nothing / own calls**

    They are stored through C5, at queue level.
  - Ship with the Ownership page.
- **Files:** `backend-patches/default-api/ownership/` (new; wraps `RecordingScopeGuard` and the others); `src/pages/admin-settings/access-control/ownership.tsx`.
- **Data:** C5 fields `agent_recording_access (own|all)` and `agent_delete (none|own)` per queue.
- **Test:**
  - An agent in Support (set to "all") plays another agent's Support recording: allowed.
  - The same in Sales A (set to "own"): refused at Ownership.
  - **Control:** switch Sales A to "all" and it is allowed.
- **Depends on:** AC-1, P-3.

**AC-12 · Meeting host controls checked on the server · Gap**
- **Today:** "host" is decided **in the browser only** (Jitsi `isHost`, `src/pages/meetings/.../EndMeetingConfirmation.tsx`).
- **Build:**
  - The meeting record stores its host and co-hosts.
  - Only host and co-host tokens carry the moderator claim.
  - These go through AC-1: end for everyone, mute, remove, lock, and start recording.
  - "Moderate any meeting" is the Account owner's sensitive key.
- **Files:** meeting token issuer (**NOT VERIFIED** which service mints the meeting tokens; find it first), `src/pages/meetings/*`.
- **Data:** `meetings.host_uuid` and `meetings.cohost_uuids`.
- **Test:**
  - A participant who calls end-meeting directly is refused at Ownership.
  - **Control:** the host succeeds.
- **Depends on:** AC-1.

**AC-19 · Campaigns get a manager, supervisors and agents, the same as queues · Extends the C1 membership model and the queue manager rule**
- **Today:**
  - A queue has members and **one manager**. The manager is picked with the radio button in `call-queue/add-edit-call-queue/add-members/index.tsx`. Eligible roles: `MANAGER_ROLE_KEYS = MANAGER, ADMIN, SUB-ADMIN`.
  - C1's model gives each group membership a role: `MembershipRole = admin | operator | supervisor`, on `GroupType = office | department | contact_centre | coaching_team` (`src/lib/account-role-model.ts`).
  - `decideMembershipGrant` lets only the group's admin hand out roles in that group.
  - Campaigns have a team of members, but no manager or supervisor rows. **NOT VERIFIED:** where campaign-api stores the team. Find the campaign team model first.
- **Build:**
  - Add `campaign` to `GroupType` and to `SUPERVISABLE_GROUP_TYPES`.
  - Every campaign gets **one manager**. Eligible: ADMIN, MANAGER, SUB-ADMIN/SUPERVISOR and CC-ADMIN. Add SUPERVISOR to `MANAGER_ROLE_KEYS`, since it is the same role.
  - Every campaign also has **supervisors**, who must hold Supervisor / Group admin or higher, and **agents**.
  - A supervisor adds and removes agents and supervisors in the queues, groups and campaigns they run. Only an admin picks the manager.
  - One table on the Reach page covers queues, groups and campaigns.
  - **Campaign permissions follow the Campaigns prototype** (`/reports/campaigns-role-prototype.html`, "Role rules for campaigns"). The v2 prototype's Access model › Campaigns tab fills all 25 rows from the v2 role switches and checks them against that table: 25 of 25 match (owner, 25 Sep). Agents never open a campaign. Supervisors run the campaigns they manage or supervise. Only the company-wide limits stay with the Account owner.
- **Files:**
  - `src/lib/account-role-model.ts` (`GroupType`, `checkRoleFitsGroup`, `decideMembershipGrant`)
  - `call-queue/.../add-members/index.tsx` (`MANAGER_ROLE_KEYS`)
  - the campaign form's team step, and campaign-api's campaign team model
  - the Reach page
- **Data:** one membership row per person per campaign: `{group_id: campaign_uuid, group_type: 'campaign', role: 'admin' (manager) | 'supervisor' | 'operator' (agent)}`. Exactly one manager per campaign, enforced on save.
- **Test:**
  - Riya is supervisor of Renewals Q4. She pauses Renewals Q4: allowed.
  - She tries the same on Payment reminders: refused at Reach.
  - She adds an agent to Renewals Q4: allowed.
  - She changes its manager: refused (`not_held`).
  - **Control:** Manish, supervisor of Payment reminders, can pause it.
- **Depends on:** AC-1, AC-5, AC-9.

### Fourth wave — conditions, company locks, sharing

**AC-13 · Admin screens only from allowed networks · Extends `IpAllowlistService` (LIVE since 2 Sep)**
- **Today:** when a company turns the allowlist on, it applies to **every sign-in and every request**, and each decision is logged to `CompanySecurityAuditLog`.
- **Build:**
  - A second mode, **admin screens only**: the list applies to keys in the Administration areas (company, rules, people, roles, numbers, phonesys, integrations, billing). Calls, chat and meetings work anywhere.
  - A break-glass route for the Account owner, logged, with the other admins told.
  - The option starts in report mode.
- **Files:** `backend-patches/default-api/src/services/IpAllowlistService.ts`, `src/lib/ip-allowlist.ts`, `company-security.tsx` (moves to Access control › Conditions).
- **Data:** `company_security.ip_allowlist.scope ENUM(all, admin_only)`. The default is `all`, today's behaviour.
- **Test:**
  - From an unlisted address, an admin route is refused (or `would_refuse` in report mode).
  - From the same address, a phone or chat route is allowed.
  - **Control:** from a listed address, both are allowed.
- **Depends on:** AC-1, **decision D-4**.

**AC-14 · A fresh one-time code before risky actions · Gap in the product; port PA-1**
- **Today:** none in the customer product. platform-api has `REAUTH_REQUIRED` (`src/middleware/gate.ts`, staging only).
- **Build:**
  - AC-2 marks the risky keys: the prototype's 33, pending **decision D-5**.
  - AC-1 returns `needs:'fresh_code'`, and the API answers `REAUTH_REQUIRED`.
  - The client asks for a code through the existing sign-in code sender.
  - One code covers 10 minutes.
  - Report mode first.
- **Files:** `backend-patches/default-api/step-up/` (new; port from platform-api), `src/lib/access-decision.ts`.
- **Data:** a `step_up_at` timestamp on the session.
- **Test:**
  - Exporting call reports without a fresh code gives `REAUTH_REQUIRED`.
  - With a fresh code it gives 200.
  - After 10 minutes it gives `REAUTH_REQUIRED` again.
  - **Control:** a non-risky action never asks.
- **Depends on:** AC-1, AC-2.

**AC-15 · Agents' contact-centre work only on duty (optional) · Gap**
- **Today:** duty decides who is *routed* calls. It does not restrict screens.
- **Build:** a condition in AC-1 on `campaign.work.*` and `campaign.leads.*` for AGENT grants when off duty. It reads the queue-agent duty rows. Report mode first.
- **Files:** `backend-patches/default-api/access-decision/`, reading duty through `campaign-api` / `queue-agent-service`.
- **Data:** none new.
- **Test:**
  - An agent off duty opens campaign leads: `would_refuse` at Conditions.
  - **Control:** on duty, it is allowed.
- **Depends on:** AC-1.

**AC-16 · The Company locks page · Extends C5 (CONFIRMED) + CA-B8 design**
- **Today:** the resolver, `CompanyPolicyLock` and the apply chooser are deployed. The screens sit in Company Rules.
- **Build:**
  - One table showing, per setting: value, must-be-on, and lock.
  - A column of exceptions for each location.
  - The "lock with no value" warning.
  - Each row shows its enforcement status (ground rule 3).
  - The prototype's settings (recording downloads, calls abroad, caller ID and the rest) are added only where a consumer reads them.
- **Files:** `src/lib/policy-instruction.ts`, `settings-resolver.ts`, `company-policy-fields.ts`, `src/pages/admin-settings/access-control/locks.tsx`.
- **Data:** C5's.
- **Test:**
  - Lock "Recording downloads: Off", then try a download as a role that has the download key: refused at Lock.
  - **Control:** unlock it and the download is allowed.
- **Depends on:** AC-1, **P-1**, **P-3**.

**AC-17 · Sharing limits · Gap**
- **Today:** not built anywhere.
- **Build:** five caps:
  - who can be made a meeting co-host
  - who own recordings can be shared with
  - who can be added to team chats
  - who personal contacts can be shared with
  - who can answer for someone (delegation)

  Each cap ships **with its consumer** (the co-host picker, the recording share box, and so on). Otherwise it stays disabled and labelled.
- **Files:** C5 fields, plus each consumer's screen and route.
- **Data:** `sharing.{cohost, recording_share, teamchat_add, contact_share, delegate}`.
- **Test:**
  - With recording sharing limited to "people in the company", sharing with an outside address is refused at Sharing.
  - **Control:** with "anyone with a link", it is allowed and the link ends after 7 days.
- **Depends on:** AC-1, P-3.

---

## 5. Do not rebuild — call these, don't replace them

- `decideRoleChange`
- `PermissionGuard`, `PermissionTreeService`, `RoleResolverService`
- `AdminScopeService` and `adminScope.js`. Enforcing them is one env switch, not a build.
- `RecordingScopeGuard`, `VoicemailScopeGuard`, `AiRecapScopeGuard`, and e09's monitor scope
- `WorkdayPermissionGuard` and the `agent_workday` keys
- The C5 resolver, `CompanyPolicyLock`, `CompanyApplyScopeController`
- C9's audit outcome, and the CA-B1 / CA-B3 fail-closed pattern
- `IpAllowlistService`, and the sign-in code patches
- platform-api's grants, step-up (`REAUTH_REQUIRED`), approvals and audit (PA-1). Port them.

## 6. Decisions to sign

| ID | Question | Recommendation |
|---|---|---|
| D-1 | May a Location admin make someone a Supervisor? | **Decided (owner, 25 Sep): yes.** Follows the role order: Supervisor / Group admin sits under Location admin, so a Location admin holds everything a Supervisor holds for their locations, including listening in, and can make Supervisors there |
| D-2 | Do Supervisors run campaigns, or configure nothing? | **Decided (owner, 25 Sep).** Group admin and Supervisor are one role, and campaigns work like queues: a manager, supervisors and agents. Supervisors run the queues, groups and campaigns they are manager or supervisor of (AC-19). Company-wide limits stay with the owner |
| D-3 | More than one grant per person? | Yes — it avoids making one-off custom roles for people who wear two hats |
| D-4 | Keep today's company-wide network allowlist as the only option, or add "admin screens only"? | Add it; companies choose |
| D-5 | The 33 risky actions that ask for a fresh code | Accept the prototype's list, and review the log before enforcing |
| D-6 | May a *custom* role copied from Agent create meetings? | Decide explicitly. The 25 Sep decision covers the Agent role itself |
| D-7 | Keep **Contact centre admin** as its own role, now that every queue and campaign has a manager? | Keep it only for someone who runs several contact centres without being a Location admin. Otherwise, make that person the manager of those queues and campaigns |

## 7. What this brief did not verify

- The state of 181 comes from the board, the deploy logs and the env-switch document, **not a fresh read today**.
- The backend moved to `104.131.68.96` while this brief was being written (see P-0). No fact in it has been re-read on the new host.
- The CA-B rows exist only on `origin/build/c1-guard-esl-recut-20260923-v2` (tip `3662d771`). They are not on `main`'s board.
- **The sign-in code: sources disagree.**
  - The auth patches record it as opt-in per company since 13 Sep.
  - A session note from 18 Sep says it became mandatory for everyone.

  Read the live auth bundle before relying on either.
- **Not found:**
  - which service mints the meeting tokens (AC-12)
  - whether recording *download* is a separate route from play (AC-16's test)
- Master OTP part 2 (the super-admin portal allowlist) answered 401 on 21 Sep, so it is installed on 181, but **it is not in git**. It is outside this brief's product; it is noted because AC-13's break-glass should not depend on it without it being saved first.
- The permission keys marked "stored today as" in the prototype come from the largest plan's fixture (`tests/plans-fixture.json`). Other plans may carry fewer.
