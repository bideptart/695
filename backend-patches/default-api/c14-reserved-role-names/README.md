# C14 — "super admin" is reserved as a custom role name

**Status: CLAIMED / TESTED. NOT DEPLOYED. Nothing here has been run on 181.**
Status ends at TESTED. An auditor, not the builder, decides CONFIRMED.

---

## The sizing question first, because it decides how big this is

The specification asked: **does `default-api` match role NAMES as strings
anywhere?** It does. Here is every hit, with a positive control, read on
**104.194.8.181** (`ssh mcm-api-new`) on **21 September 2026** from the live
compiled `dist`, and from the source on **215** at
`/home/ucaas/UCAAS/mcm-repos/default-api`.

### Hits — the server matching on a role's name or on a "super admin" string

| Where (181, live dist) | Where (215, source) | What it does |
|---|---|---|
| `dist/controllers/AuthController.js:145` | `src/controllers/AuthController.ts:454` | `MFA_ADMIN_ROLES = ["ADMIN","SUB-ADMIN","SUPER-ADMIN","SUPERADMIN"]`, matched against `users.role` |
| `dist/controllers/AuthController.js:146` | `src/controllers/AuthController.ts:458` | `\|\| role.includes("ADMIN")` — any role string containing ADMIN |
| `dist/controllers/AuthController.js:203` | `src/controllers/AuthController.ts:472` | `roles.name` upper-cased, `.includes("ADMIN")` |
| `dist/controllers/AuthController.js:208` | `src/controllers/AuthController.ts:476` | **`custom_roles.name`** upper-cased, `.includes("ADMIN")` |
| `dist/constants/workdayPermissions.js:67` | `src/constants/workdayPermissions.ts:80` | `key === "ADMIN" \|\| key === "SUPER-ADMIN"` → the account owner's column |
| `dist/services/alerts/QueueAlertService.js:129` | `src/services/alerts/QueueAlertService.ts:155` | `/supervisor/.test(roleName)` against `roles.name` |
| `dist/controllers/Roles/index.js:209` | (absent at base `97553ab`) | the reserved-names check itself — **the positive control**: the same grep finds a name check that is known to be there |

`dist/interfaces/IUser.js:8` and `dist/controllers/Admin/CompanyController.js:1082`
carry `CreatedByEnum2.SUPER_ADMIN`, which records **who created a company**, not
a role. Not a hit.

### What that means for the blast radius

**All of them are defensive.** They widen who counts as an administrator. None
grants a permission, none crosses a company boundary, and none turns a custom
role into the account owner.

**And the one branch that could matter is unreachable with today's data.**
`workdayPermissions` treats the literal string `SUPER-ADMIN` as the owner's
column, but that key would have to be in `users.role`, and on 181:

```
users.role   MANAGER 4009 · ADMIN 83 · SUB-ADMIN 75 · AGENT 22
```

Nothing else, and `users.role` is written from the resolved role key
(`UserController.ts:2828`), never from a custom role's name.

**So this stays tidy-up, not an escalation, and the specification's framing is
correct.** It is still worth closing: it is the same shape the four reserved
names exist to close, and it makes one word mean two things in one product.

**One thing worth noticing on the way.** `mfaIsAdmin` already treats a custom
role whose name merely *contains* "ADMIN" as an administrator. So a role called
"Super Admin" is already caught there, and so is "Billing Admin" — which is the
deliberate behaviour `company-security.tsx` documents. Reserving the word does
not change that path; it stops the name existing in the first place.

## What changed

**Server.** `lib/reservedRoleNames.ts` holds the list and one normaliser that
takes the separators out, so `"Super Admin"`, `"SUPER-ADMIN"`, `"Super_Admin"`
and `"super  admin"` are one word. `upsertCustomRole` refuses it on **create
and on rename** — both arrive at that one method — with a 422 naming the
reserved word.

The refusal for a built-in name keeps its **exact existing wording**, so
nothing that depends on that string changes:

```
"ADMIN" is the name of a built-in role. Choose a different name.
"Super Admin" uses the reserved name "SUPER-ADMIN". Choose a different name.
```

**Website.** `src/lib/reserved-role-names.ts` is the same decision, so the role
form says so inline before Save rather than after. It also holds
`resolvedRoleKey`, and two screens now read the KEY instead of a role's NAME:

- `src/pages/admin-settings/company/company-security.tsx` — `FIXED_ADMIN_ROLES`
  became `ADMIN_ROLE_KEYS = ['ADMIN','SUB-ADMIN']`, which is what the server's
  own `MFA_ADMIN_ROLES` holds. **The "Billing Admin" widening is kept exactly
  as documented** — it is now applied *on top of* the key rather than instead of
  it. Reading the name first was a real hole: an account owner whose custom role
  is called "Reports and monitoring" was read as not an administrator and could
  be put on the MFA exception list.
- `.../call-queue/add-edit-call-queue/add-members/index.tsx` — `MANAGER_ROLES`
  became `MANAGER_ROLE_KEYS`, read through `resolvedRoleKey`, with the old name
  list kept only as a fallback for rows where no key resolves.

`SUPER-ADMIN` and `SUPERADMIN` are out of both lists. They are not keys this
server ever issues; the word is refused on the way in instead.

## What is NOT changed, deliberately

- `normaliseSystemRole` in `helpers/roleGuard.ts` is untouched. Teaching it
  `SUPER-ADMIN` would make it a system role key everywhere role resolution runs.
  The reserved-name decision is a separate module for that reason.
- `workdayPermissions`' `SUPER-ADMIN` branch is left alone. It is dead against
  today's data and removing it is not C14's to do.
- `MANAGER` is **not** added to the MFA admin list. The server's
  `MFA_ADMIN_ROLES` does not hold it either, and adding it on the screen alone
  would make the screen refuse what the server would honour. Whether a location
  admin should be exemptible is a question for the owner, not a side effect of
  this item.

## Behaviour change to be aware of

Because matching is now separator-insensitive, `"Sub Admin"` and `"Super User
Admin"`-style spellings behave as follows:

- `"Sub Admin"` is now **refused** (it was accepted). That is correct — it is
  the built-in role under another spelling.
- Every custom role name live on 181 on 21 Sep 2026 is still accepted: *Full
  access, Custom Sub-Admin, Company Admin, Reports and monitoring, Call flow
  builder, Custom Subadmin,* and the two junk names. All 16 rows checked; the
  test asserts it.

## What is here

| File | What it is |
|---|---|
| `patch_c14_reserved_role_names.py` | The dist patcher. `--check` is the default. |
| `verify-c14.sh` | Read-only. Reports what is on a host. |
| `default-api-c14.bundle` | The source commit as a git bundle (`build/c7-c14-20260921`, base `d7fbce7`, which is C7). |
| `default-api-c14.patch` | The same commit as a `git am` patch. |
| `src/lib/reservedRoleNames.ts` | Source twin of the decision. |
| `src/controllers/Roles/index.ts` | Source twin of the controller. |
| `expected/Roles-index.reserved-block.before.js` | The exact 7 live lines the patcher replaces. md5 `5d8aae8cef50967fc2e80776a6755370`. |
| `expected/Roles-index.reserved-block.after.js` | What it replaces them with. |
| `tests/c14-reserved-role-names-test.cjs` | 115 assertions over BOTH the source module and the installed dist block. |

## The test, and its control

```
node backend-patches/default-api/c14-reserved-role-names/tests/c14-reserved-role-names-test.cjs
```

Two things are under test and they must agree: the **source** decision compiled
from the real `.ts`, and the **dist block** the patcher installs, run as
JavaScript. A specification and an implementation that were never compared are
two opinions, not one answer.

**The control is "Billing Admin".** It must be **accepted** by both. That case
is what stops the rule quietly becoming a blanket ban on the word admin. So are
`Administrator`, `Admin Assistant`, `Super User`, `Superb Admin`, `Supervisors`
and all sixteen live custom role names.

Result on 215, 21 Sep 2026: **passed 115, failed 0**, exit code 0.

The website side has its own gate entry, `tests/reserved-role-names-test.cjs`,
with the same control. Both are in `npm run test:core`.

## Deploying it (NOT APPROVED — this is the procedure, not permission)

```bash
# 1. Look first. This writes nothing.
ssh mcm-api-new 'bash -s' < verify-c14.sh

# 2. Dry run. --check is the default.
scp patch_c14_reserved_role_names.py expected/*.js mcm-api-new:/root/c14/
ssh mcm-api-new 'cd /root/c14 && python3 patch_c14_reserved_role_names.py --check'
#    Expect: anchor block 1 occurrence(s), md5 5d8aae8cef50967fc2e80776a6755370

# 3. Apply. The backup is written in the same step and node --check runs after.
ssh mcm-api-new 'cd /root/c14 && python3 patch_c14_reserved_role_names.py --apply'
#    A second --apply prints ALREADY APPLIED and writes nothing.

# 4. Restart, then prove the PROCESS has it, not just the disk.
ssh mcm-api-new 'pm2 restart default-api'
ssh mcm-api-new 'bash -s' < verify-c14.sh
```

No migration. No data change. No existing row is touched.

### Rollback

```bash
ssh mcm-api-new 'ls /var/www/prod/default-api/dist/controllers/Roles/index.js.bak-c14-reserved-role-names-*'
ssh mcm-api-new 'cd /root/c14 && python3 patch_c14_reserved_role_names.py --rollback <that file>'
ssh mcm-api-new 'pm2 restart default-api'
```

The rollback refuses a backup without this patch's tag in its name, one
belonging to a different target path, one that already carries the marker, and
one that fails `node --check`. All exercised on 215 against a copy.

## The post-deploy test, and its control

This one is safe in a real company, because it only ever creates a role that is
refused. Still, do it in a disposable company if you have one.

1. **Company → Roles → Add role.** Name it `Super Admin`. Save.
   **Pass:** refused, and the message names `SUPER-ADMIN`.
   *The website refuses it inline before the request is sent; to see the server
   refuse it, post directly to `POST /api/roles/custom/upsert` with
   `{"name":"Super Admin"}` and expect **422**.*
2. Repeat with `SUPERADMIN`, `Super_Admin` and `super  admin`. All refused.
3. **The control.** Name a role `Billing Admin`. Save.
   **Pass:** it is **accepted**. If it is refused, the rule is wrong and must be
   rolled back — `company-security.tsx` documents that "Billing Admin" is meant
   to carry admin powers here.
4. Name a role `ADMIN`. Refused, with the old wording unchanged.
5. **Rename**, not just create: open an existing custom role, rename it to
   `Super Admin`, save. Refused the same way. Rename it back.

## What is NOT done

- **Not deployed.** Not applied, not restarted on any host.
- **Not live-verified.** No role has been created or renamed on 181.
- No existing custom role is renamed or migrated. The 16 live rows are all
  still legal under the new rule, and the test asserts each one.
- The other name-matching sites listed above are **left as they are**. They are
  defensive, they do not grant anything, and changing `workdayPermissions` or
  `QueueAlertService` is outside this item.
