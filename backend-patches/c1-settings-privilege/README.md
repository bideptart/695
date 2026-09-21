# D-1 — self-escalation through the `users.settings` blob

**NOT DEPLOYED. NOT MERGED. NOT APPLIED ANYWHERE.** Status: **TESTED** — the
harness is green against the real live bytes on 215. Nobody here writes CONFIRMED.

The audit (`docs/AUDIT-C1-C2-C3-2026-09-21.md`, D-1, HIGH) found that a MANAGER
or SUB-ADMIN can widen their own admin reach by writing their own `settings`
blob, because `admin_scope` lives inside it and nothing strips it. This package
closes that. It is a **blocker for `ADMIN_SCOPE_ENFORCE=enforce`** — see the box
at the top of `docs/ENV-SWITCHES-181-2026-09-21.md`.

---

## 1 · Every writer of `users.settings` on the live dist

Read-only on **104.194.8.181** (`ssh mcm-api-new`, `hostname` = `reliablesite`),
21 September 2026, in `/var/www/prod/default-api/dist`. `node_modules` excluded.

**Positive control for the whole sweep:** the search had to find the two known
writers `controllers/UserController.js:1481` and `:1557`, and it did — both were
returned by `grep -rn '\[.settings.\] *=' --include=*.js`.
**Negative control:** `zzqqnothing_control` → **0** across the same tree.

| # | File:line | Route | Value from | Stripped now? |
|---|---|---|---|---|
| 1 | `controllers/UserController.js:1481` → write at `:1586` | `POST /api/user/update/:uuid?` | **client** `req.body.settings`, verbatim | **YES** — `mergeSettings` |
| 2 | `controllers/UserController.js:1557` (same write) | `POST /api/user/update/:uuid?` | client blob, server overwrites `settings.role` after `roleGuard` | **YES** — operates on the sanitised blob |
| 3 | `controllers/AuthController.js:4096` (`updateUserSetting` `:4048`) | `POST /api/update-user-setting` | **client** — `User.update({[key]: value})` with `key:"settings"` allowed by `validators/AuthValidator.js:207`. Replaces the WHOLE blob. Self-target only, and `CompanyPolicyLock` returns early for an ADMIN | **YES** — `mergeSettings` |
| 4 | `controllers/UserController.js:1269` `bulkCreate` (spread at `:1116`) | `POST /api/user/add-member` | client per-person object | **Already closed** by Joi — see note below. Stripped anyway (defence in depth) |
| 5 | `controllers/UserController.js:1333` seed overwrite | `POST /api/user/add-member` | server defaults **merged with the raw request body** (`users.find(...)?.settings`) | **YES** — `stripPrivileged` |
| 6 | `controllers/UserController.js:2320` (`assignBulkRoleToUser`) | `POST /api/user/assign-role-bulk-users` | **server**, from the stored blob | no change needed |
| 7 | `services/ScimService.js:110` (`setExternalId`) | `POST/PUT/PATCH /scim/v2/Users` | server; only `scim_external_id`, from the IdP | **privileged writer, by design** |
| 8 | `services/AdminScopeService.js:346` (`setScope`) | `POST /api/person/scope/:uuid` | server, after `decideScopeChange` + `checkScopeValue` | **the ONLY writer of `admin_scope`** |
| 9 | `controllers/DID/DidController.js:1921` (`buyVirtualDid`) | `POST /api/did/buy-virtual-did` | server-generated defaults | no change needed |
| 10 | `controllers/CRMController.js:368` → `:406` | **none — dead file** | would be client | D-11; see §5 |

**Checked and confirmed NOT to write `users.settings`:** `services/ProfileSelfService.js:192`
(its `SET` clause is built only from `CENTRAL_PROFILE_FIELDS` = `first_name,
last_name, job_title, pronouns, interface_language`; the row it reads is
column-listed and `settings` is absent); `SmsController.js:672/:1876` (a plain
object for a push payload, never saved); `Admin/CompanyController.js:880/890`
(`{status}` / `{plan_status}` only); `controllers/Tenant/*` (proxies to
tenant-api, never touches the `users` table); `services/UserInviteService.js:217`
(`{password, status}` only); every `*.candidate.js` and `*.js.bak-*` (nothing
requires them). No `INSERT INTO users` and no `ON DUPLICATE KEY UPDATE` on
`users` exists anywhere in the dist.

**An honest correction to the finding.** Row 4 is *not* exploitable today.
`createUserValidator` (`src/validators/UserValidator.ts:109`) is a plain
`Joi.object({...})` with no `.unknown(true)`, and `validate(user)` is called
with no options, so Joi's default `allowUnknown:false` makes any `settings` key
a validation error and that person is skipped. The strip there is defence in
depth against someone later adding `.unknown(true)`. Row 5, which reads the
**raw** body rather than the validated copy, was the real remaining path.

---

## 2 · The privileged keys, and why each one is on the list

Derived from the readers, not from memory. The full list with its reader is in
`src/helpers/settingsPrivilege.ts` / `payload/settingsPrivilege.js`.

| Key | Read for a decision by |
|---|---|
| `admin_scope` | `helpers/adminScope.js:233` `scopeFromSettings`; `services/AdminScopeService.js:145,415`; `middlewares/PermissionGuard.js:97`; `middlewares/ScopeListFilter.js:106`; **`lib/blockReach.js:110`** |
| `admin_office_ids` | `helpers/adminScope.js normaliseAdminScope` — `"ALL"` means the whole company |
| `is_admin`, `is_account_owner` | the screen contract's `PERSON_SCOPE_SET` fields |
| `role` | `helpers/CommonHelper.js:1972` (control flow); `controllers/CRMController.js:380-384` writes `users.role` from it (dead) |
| `role_uuid`, `custom_role_uuid` | the same grant under another name |
| `membership_role`, `membership_roles` | `services/QueueDutyScopeService` |
| `scim_external_id` | `services/ScimService.js:77` resolves a **person** from it — an identity binding |
| `permission`, `permissions` | `helpers/permissionTree` |

**`voicemail_pin` is deliberately NOT on this list.** It is a credential, but a
person legitimately sets their own and it already has two dedicated guards
(`middlewares/VoicemailPinPolicy`, `middlewares/CompanyPolicyLock`
`withStoredPrivatePin`). Putting it here would break the feature.

**Why a denylist and not an allowlist.** Live 181, all 4,189 users:

```
role 4169 · group 4169 · recording 4169 · voicemail_pin 4169 · display_number 4169
operational_hours 4169 · ai_call_monitoring 51 · transcription 49
international_calling 11 · away 1 · ringtone 1 · vm_setting 1 · profile_fields 1
scim_external_id 1          admin_scope 0
```

Fourteen top-level keys, and the tail is real. An allowlist of the common ones
would silently delete `international_calling` from 11 people. The `admin_scope`
count of **0** is also why requiring provenance (§3) costs nothing.

---

## 3 · What changed

1. **One choke point.** `mergeSettings({stored, incoming})` strips every
   privileged key from the client blob and copies the stored record's copies
   back. String in, string out — the live code's two shapes both work.
2. **Provenance.** The admin-scope route stamps `granted_by` / `granted_at`.
   `effectiveScope` treats a stored scope without both as **ABSENT** and reports
   `ignored_stored: "no_provenance"`. 0 of 4,189 users have a scope today, so
   nobody loses reach.
3. **Three new rules on the dedicated route** (`decideScopeChange`): nobody
   grants wider than their own effective scope (`scopeContains`), nobody edits
   their own scope (this one already existed), and only an account owner grants
   `ALL` / company-wide. Every outcome, granted or refused, is logged and the
   route now carries `SCOPE_RULES` with `record_rejections`.

---

## 4 · Files, and the deploy ORDER

```
payload/settingsPrivilege.js        the new dist helper (no dependencies)
apply-settings-privilege.sh         the dist patcher   (--check is the DEFAULT)
live-bytes/                         the real live bytes the patcher is written against
tests/settings-privilege-test.cjs   the harness
d1-settings-privilege.bundle/.patch the source commit
```

| # | Step | Why here |
|---|---|---|
| 1 | Back up, then `apply-settings-privilege.sh --apply` | Installs the helper FIRST, then patches the two controllers that require it. A controller shipped before its helper is a module-load throw. |
| 2 | `pm2 restart default-api`, watch `pm2 logs default-api` 60 s | A module-load throw shows here and nowhere else. |
| 3 | Run the D-1 live pair (attack **and** control) | In `docs/ENV-SWITCHES-181-2026-09-21.md`. |
| 4 | Only then the rest of the C1 package, and only last `ADMIN_SCOPE_ENFORCE=enforce` | Flipping that switch before step 3 turns a self-written blob into company-wide reach. |

Rollback: `apply-settings-privilege.sh --rollback` restores both `.bak-` copies,
removes the helper, and **refuses** a file that does not carry
`MCM_SETTINGS_PRIVILEGE_V1`. Then restart.

Note: the source commit also changes `helpers/adminScope.ts`,
`services/AdminScopeService.ts`, `middlewares/AuditTrail.ts` and
`routers/adminScopeRoute.ts`. Those files are **already replaced wholesale** by
the C1 package's own deploy (step 3 of `../c1-role-model/README.md`), so there
is no separate dist patch for them here — they arrive with that step. The two
controllers in this package are the ones C1 never touched, which is exactly why
D-1 was missed.

---

## 5 · D-11 — the dead file

`dist/controllers/CRMController.js:379-385` maps client `settings.role.value`
straight into `users.role` with no `roleGuard`:

```js
obj["role"] = JSON.parse(settings).role.value;
```

It is **unreachable**: `routers/crmRoute.js:8` requires
`../controllers/CRM/CRMController` (a different file, different md5), and a
repo-wide `grep "CRMController" | grep require` returns exactly that one line.
It should be **deleted by the owner's developer**. Nothing in this package
touches it, and nothing on 181 was changed.

---

## 6 · The contract with the screen lane

`build/c1-screens-wiring-20260921` (`d5acbf91`) wired four screens against API
shapes it had to **propose**, because the C1 package documents guards and a
migration but no endpoints. This is the server half, and what is still missing.

| Screen constant | Endpoint | Built here? | Notes |
|---|---|---|---|
| `ROLE_MODEL_CAPABILITY` | `GET /api/meta/role-model` | **YES** | Auth only. Returns `{capabilities:{role_model:{…}}}` with strict booleans, plus a `reasons` map for the auditor. Never hard-coded true — see below. |
| `PERSON_SCOPE_SET` | `POST /api/person/scope/:uuid` | **YES** (already existed; hardened by D-1) | The only writer of privileged keys. Stamps `granted_by`/`granted_at`; refuses wider-than-own, self-edit and non-owner `ALL`; every outcome audited. |
| `PERSON_SCOPES` | `POST /api/person/scope` | already existed | unchanged |
| per-company role tree write / reset | `POST /api/roles/custom/upsert`, `DELETE /api/roles/custom/remove/:uuid` | **already existed** | Not rebuilt. `decideRoleChange` untouched. Reserved-name refusal is **C14's lane** (`origin/build/c7-c9-c14-20260921`, which ships a compiled `install/lib/reservedRoleNames.js` and patches `controllers/Roles/index.ts`) — not duplicated here. |
| `membership_role` on department / contact-centre members | `POST /api/membership/role` | **YES** | Optional `member_type: 'user'|'room'` (default `user`); a room is operator-only. `group_type` validated: supervisor refused on a department **and** on an office with a 422 naming the rule. The id shape must match the store — 24-hex ObjectIds for contact centres and coaching teams (MongoDB `members`), uuids for offices and departments (ring_groups via tenant-api). A tenant-api failure is a 502, never a silent 200. |
| `supervisors_may_change_duty` switch | `POST /api/membership/duty-switch` | **YES** | Writes the exact key the PE-5 guard already reads, per contact centre, with the company setting as the default. `false` is stored, not removed — the narrower answer must survive. |

**Rooms are a kind of MEMBER, not a kind of group.** There is no `room` group
type — the four are `office`, `department`, `contact_centre`, `coaching_team`.
What a room is, is a member: a department or an office operator list can carry a
common-area handset instead of a person. A room is a `sip_devices` row nobody
owns (`lib/sipDeviceLogic` `deviceKind`), so there is nobody behind it to hold
authority.

`POST /api/membership/role` takes an optional `member_type: 'user' | 'room'`,
defaulting to `'user'` — which is every row saved before today. For a room the
user lookup is skipped, the device must belong to the caller's company, and the
only role accepted is `operator` (or none). `admin` and `supervisor` are refused
**422** naming the rule. The wording mirrors `AUTHORITY_ROLES` in the C12 lane's
`src/lib/room-operators.ts` (`origin/build/c12-service-half-20260921`), and the
contract test asserts the two agree when that file is on the branch.

Two refusals worth calling out: a handset that **does** belong to a person is
refused with "give the person the role, not the handset", and another company's
handset reads exactly like one that does not exist.

**One field the screens propose that this server does not accept.** The screen
constant sends `is_admin` and `admin_office_ids` in the `PERSON_SCOPE_SET` body.
`admin_office_ids` is accepted (including the explicit `ALL`, owner-only).
**`is_admin` is NOT, and must not be**: an admin flag in a request body is a
grant, and grants come from the role, through `roleGuard`/`RoleResolverService`,
never from a field beside a scope. The frontend should drop `is_admin` from the
`PERSON_SCOPE_SET` payload in `src/services/api/routes.tsx`; the role is already
changed through the role endpoints. **I did not edit their screens.**

**An honesty label on "refusals are audited".** `SCOPE_RULES` and
`MEMBERSHIP_RULES` both set `record_rejections`, and the contract test proves a
refused request produces an audit row *in the handler*. But on **181 today**
`company_audit_logs` has **13 columns and neither `outcome` nor `status_code`**
(measured read-only, 21 Sep; positive control: `action` and `entity_type` are
both present in the same query). The dist also has **no `helpers/auditOutcome.js`**
and `services/AuditLogService.js` contains **0** occurrences of `outcome`
(positive control: 8 occurrences of `company_audit_logs`/`CompanyAuditLog` in
the same file).

So until `build/audit-outcome-20260920` is deployed — its two columns **and** its
dist patch — a refusal row has nowhere to record that it was a refusal. The code
is right; the storage is not there yet. That is deploy **step 0** in
`../c1-role-model/README.md`, and it is a precondition for this package's audit
claims, not an optional extra.

**How each capability is decided** — from something checkable on the running
box, never a flag someone can set by hand:

| Capability | True only when |
|---|---|
| `office_scope` | the office axis is in the build **and** `ADMIN_SCOPE_ENFORCE=enforce` **and** D-1's choke point is installed (without it a scope is self-writable, so the screen would promise a protection that is not there) |
| `per_company_roles` | `roles` carries migration 001's unique index on `(company_uuid, name)`, read from `information_schema.STATISTICS` |
| `membership_roles` | **never, today** — nothing installs a role field on membership rows, and that is said out loud rather than guessed |
| `supervisor_duty_switch` | `QueueDutyScopeService` is in the build **and** the choke point is installed |

On today's live box (`ADMIN_SCOPE_ENFORCE=report`, migration 001 not run) this
route tells the screens that **office scope and per-company roles are NOT
available**, so they render read-only. That is the correct answer.

---

## 7 · Test commands and their real exit codes

Exit codes were redirected to a file and echoed, never read through a pipe.
All on **215**, in this worktree.

```
node backend-patches/c1-settings-privilege/tests/settings-privilege-test.cjs   -> 0   38 checks
  the same suite, MUTANT build (MCM_D1_MUTANT=1)                              -> 1   it can fail
node backend-patches/c1-settings-privilege/tests/monitor-scope-test.cjs        -> 0   39 checks
node backend-patches/c1-settings-privilege/tests/capability-contract-test.cjs  -> 0   24 checks
node backend-patches/c1-settings-privilege/tests/contract-app-test.cjs        -> 0   60 checks (real Express app)
node tests/patch-marker-rollback-test.cjs                                     -> 0   29 checks
npm run test:core                                                             -> 0   all three wired in
npx tsc -b --force                                                            -> 0
tsc --noEmit (default-api source, before my edits)                            -> 2   8 errors
tsc --noEmit (default-api source, after my edits)                             -> 2   the SAME 8, diffed byte for byte
```

The harness checks its own inputs first: it refuses unless the files it loads
are md5-identical to the live bytes (`UserController.js`
`b346ec0601c72e79bf94fdd17a98aa4d`, `AuthController.js`
`52f2989ae5e68be2928e9f9cf4ca008e`, `roleGuard.js`
`c48a5f7f1438d4fe1100d6f9854d250d`, all read from 181).

**What is NOT proven:** no live request pair was fired. No disposable company
and no deploy were approved. This is harness evidence against the real compiled
bytes, not a live result.
