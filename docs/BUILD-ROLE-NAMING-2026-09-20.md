# Role naming and role-permission defaults — the reversal, 20 September 2026

Builder: Full-Stack Engineer. Branch `fix/role-alias-tier-reversal`.
Status: **CLAIMED**. Nothing here is CONFIRMED — that is the Auditor's word.

---

## The short answer

**Yes, something was genuinely reversed, and it was not the display names.**

Two of the platform's four built-in role names were mapped to the wrong tier in
`src/lib/role-permission-defaults.ts`. `MANAGER` and `SUB-ADMIN` were swapped:

| Stored role | Tier the code chose (wrong) | Tier the server enforces (right) |
|---|---|---|
| `MANAGER` | `department_admin` | **`location_admin`** |
| `SUB-ADMIN` | `location_admin` | **`department_admin`** |

The display names in `src/pages/admin-settings/roles/role-names.ts` were already
**correct** and match the server exactly. They were not changed.

One file changed in `src/`, four test assertions corrected, four new guard
assertions added.

---

## Step 1 — ground truth, from the running system

All evidence below is from **181** (`104.194.8.181`, hostname `reliablesite`),
confirmed by `hostname` at the start of the session. Nothing from
`142.93.121.121` was used; it is retired.

### The database says nothing about the hierarchy

`mycountrymobile_db.roles` on 181 holds exactly four `PREDEFINED` rows —
`ADMIN`, `AGENT`, `MANAGER`, `SUB-ADMIN`. There is **no `SUPERVISOR` row**.

The table has **no hierarchy column at all**: `id, uuid, company_uuid, name,
permission (json), description, display, created_at, updated_at`. No level, no
rank, no parent.

And the permission blobs are no help either — `AGENT`, `MANAGER` and
`SUB-ADMIN` are **byte-identical**:

| name | MD5 of `permission` | length |
|---|---|---|
| ADMIN | `cba7d75bcf685e57b8ee8344b9cdae6d` | 3443 |
| AGENT | `58d14521348f1ce18c031d9bcfb22a83` | 3443 |
| MANAGER | `58d14521348f1ce18c031d9bcfb22a83` | 3443 |
| SUB-ADMIN | `58d14521348f1ce18c031d9bcfb22a83` | 3443 |

`SELECT IF(m.permission = s.permission, ...)` for MANAGER vs SUB-ADMIN returns
`IDENTICAL`; ADMIN vs MANAGER returns `DIFFERENT`.

**So the roles table cannot settle which is wider. It had to come from the code
that enforces.** Per-plan `role_features` rows differ for only 2 of 17 plans
between MANAGER and SUB-ADMIN, which is not a rule either.

*Controls used:* the same `information_schema` query that returned zero
permission tables returned 86 tables in the schema, found `users`, and found
`mysql.default_roles` for the `%role%` search — so the zero was real, not a
broken query.

### default-api settles it, in executable code

`/var/www/prod/default-api/dist/helpers/adminScope.js` on 181. Running process
**pid 2089285**, `node /var/www/prod/default-api/dist/app.js`, started
**Sat 19 Sep 2026 13:50:20**, cwd `/var/www/prod/default-api`. The file's mtime
is **15 Sep 2026 17:34** — older than the process, so the running process
loaded this content.

Not the comment, the code:

```js
function effectiveScope(input) {
    if (role === "ADMIN")     return { scope: companyScope(), ... };
    if (role === "MANAGER")   { ... return { scope: locationScope(site ? [site] : []), ... }; }
    if (role === "SUB-ADMIN") { ... return { scope: groupScope(input.managed_group_uuids ?? []), ... }; }
```

```js
function levelFitsRole(targetRole, level) {
    if (targetRole === "SUB-ADMIN" && wanted !== "group")  return SCOPE_CHANGE_MESSAGES.GROUP_ADMIN_LEVEL;
    if (targetRole === "MANAGER"   && wanted === "group")  return SCOPE_CHANGE_MESSAGES.LOCATION_ADMIN_LEVEL;
```

```js
function decideScopeChange(args) {
    if (caller.systemRole !== "ADMIN" && caller.systemRole !== "MANAGER")
        return refuse(SCOPE_CHANGE_MESSAGES.NOT_ALLOWED);
```

And the server's own customer-facing wording, from the same file:

> `GROUP_ADMIN_LEVEL`: "A group admin's reach is the groups they run. To give
> someone a location or the whole company, **make them a Location admin**."
>
> `LOCATION_ADMIN_LEVEL`: "A location admin's reach is a location or the whole
> company. **Groups are for group admins.**"

So the server's position is explicit:

- **`MANAGER` is the location admin.** Defaults to their own site, may be
  widened to the whole company, is refused a group scope, and is one of only
  two roles that may set anybody's admin scope.
- **`SUB-ADMIN` is the group admin.** Always group level, refused a location or
  company scope, and refused every identity action (`GROUP_IDENTITY_KEYS` —
  delete, restore, suspend, reactivate, and any edit carrying identity fields).

**Second, independent reading:** the source twin on **215**,
`/home/ucaas/UCAAS/mcm-repos/default-api/src/helpers/adminScope.ts`, is
character-for-character the same logic. Two hosts, one answer.

Corroborating, in the same direction: `controllers/AuthController.js` on 181 has
`MFA_ADMIN_ROLES = ["ADMIN", "SUB-ADMIN", "SUPER-ADMIN", "SUPERADMIN"]` and
`controllers/Admin/Admin.js:139` looks up `role IN ('ADMIN','SUB-ADMIN')` —
both treat SUB-ADMIN as an administrator in its own right, which is consistent
with it being a real admin tier rather than an agent.

---

## Step 2 — exactly what was reversed, line by line

### The wrong side: `src/lib/role-permission-defaults.ts`

```ts
  { tier: 'location_admin',   ... aliases: ['sub admin', 'subadmin', 'location admin', ...] },
  { tier: 'department_admin', ... aliases: ['manager', 'department admin', 'group admin', ...] },
```

`tierForRoleName` matches on the whole flattened name, so:

| call | returned (before) | server says |
|---|---|---|
| `tierForRoleName('MANAGER')` | `department_admin` | `location_admin` |
| `tierForRoleName('SUB-ADMIN')` | `location_admin` | `department_admin` |

### The right side, left alone: `src/pages/admin-settings/roles/role-names.ts`

```ts
  MANAGER:     { name: 'Location admin', ... }
  'SUB-ADMIN': { name: 'Group admin',    ... }
```

These already agree with the server, including the server's own vocabulary
("Location admin", "group admin"). **Not changed.**

### Why it was not merely cosmetic

The crossed aliases are read on a write path, not only a label:

`src/pages/admin-settings/roles/default-permissions/index.tsx` uses
`tierForRoleName` twice — in `roleForTier` (line 157) and in `baseRoleUuid`
(line 215). `baseRoleUuid(tier)` finds the **system role to base a new custom
role on**, and `applyDefault(tier)` then saves that role with
`buildDefaultPermission(plan, tier)`.

With the aliases crossed, that screen:

- based a **Location Admin** tree on the **SUB-ADMIN** built-in — promising
  "adds and removes people" to a role the server holds at group scope and
  refuses every identity action to; and
- based a **Department Admin** tree on the **MANAGER** built-in — writing the
  boundary "Cannot create, delete or edit a person" onto the one non-owner role
  the server actually grants all of that to, plus the power to set other
  people's admin scope.

So a real role saved from that screen carried a permission tree the server
would refuse, on a person the server scoped differently. That is a defect, not
a label.

The second caller, `src/lib/invite-role.ts:156`, is affected in wording only:
both tiers sit in `ADMINISTRATIVE_TIERS` and neither is in
`AUTO_CHOOSABLE_TIERS`, so the *chosen* role never changed — only the sentence
`describeRole` printed about it, which was the wrong tier's boundary.

### The CC-13 check: does anything key off the *name*?

Asked and answered before proposing anything, because this is where CC-13 went
wrong twice.

- **The write path sends ids, never labels.**
  `src/pages/admin-settings/people/add-users/add-user-info/index.tsx:880-881`
  builds options as `{ label: roleDisplayName(role?.name), value: <uuid> }`, and
  lines 163-164 `setValue` the `role_uuid` / `custom_role_uuid`. The label is
  display only.
- `src/lib/role-selection.ts` states it and keeps it: "Labels are presentation
  only. Preserve the server's original key/name in the form."
  `displayedRoleSelection` rewrites `label` and carries `value` through
  untouched.

**Conclusion: renaming is not on the table and was not needed.** The stored
strings are the gate (`role !== "ADMIN"` across the API), the display names are
already right, and the only thing wrong was a lookup table inside the frontend.
The fix is one file, at the single place the mapping is written down — the same
shape of fix as CC-13's "fix the server at its single writer".

---

## Step 3 — what changed

### `src/lib/role-permission-defaults.ts` (the only source change)

- `location_admin.aliases`: `'sub admin'`, `'subadmin'` removed; `'manager'`
  added. Now `['manager', 'location admin', 'site admin', 'branch admin']`.
- `department_admin.aliases`: `'manager'` removed; `'sub admin'`, `'subadmin'`
  added. `'department manager'`, `'team manager'`, `'team lead'` and
  `'group admin'` stay — matching is on the whole flattened name, never a
  substring, so they are unaffected.
- A block comment on `aliases` recording that the server decides this, naming
  the file on 181 and its twin on 215, and recording what was wrong before.

**No tier definition changed.** The tier descriptions, boundaries, scopes and
all the `RULES` were already right and already match the server — e.g.
`location_admin` "adds and removes people" vs `department_admin` "Cannot
create, delete or edit a person" is exactly the server's `GROUP_IDENTITY_KEYS`
line. Only which name lands in which tier was wrong.

### `tests/role-permission-defaults-test.cjs`

Four assertions encoded the bug and were corrected, under one comment saying
why the old expectation was wrong (it was written from the frontend's own alias
table rather than from the server):

| line | old expectation | new |
|---|---|---|
| `tierForRoleName('SUB-ADMIN')` | `location_admin` | `department_admin` |
| `tierForRoleName('Sub Admin')` | `location_admin` | `department_admin` |
| `tierForRoleName('sub_admin')` | `location_admin` | `department_admin` |
| `tierForRoleName('MANAGER')` | `department_admin` | `location_admin` |

Four assertions added as a guard against it crossing back:

- a MANAGER's resolved tier has `scope === 'location'`
- a SUB-ADMIN's resolved tier has `scope === 'department'`
- `'Department manager'` is still `department_admin`
- `'team lead'` is still `department_admin`

### Regenerated bundles

`tests/role-permission-defaults.build.cjs` and `tests/invite-role.build.cjs`
are checked-in esbuild bundles of the source, regenerated with the same
invocation `scripts/test-core-regressions.mjs` uses.

**Note for the Auditor:** `npm run test:core` does **not** run the role suites.
Its list is nine `src/lib` modules, none of them role files. The role tests are
standalone and were run directly.

---

## Results

| Gate | Command | Exit |
|---|---|---|
| 1 | `npm run test:core` | **0** |
| 2 | `npx tsc -b` | **0** |
| 3 | `npx vite build` | **1 — pre-existing permissions, not this change** |
| — | `npx vite build --outDir <scratch>` | **0**, built in 1m 1s |
| — | `npx eslint src/lib/role-permission-defaults.ts` | **0** |

**On gate 3, honestly:** the build compiled for 47 s and then failed at
`prepareOutDir → emptyDir` with
`EACCES: permission denied, rmdir '/home/ucaas/mycountrymobile-web/dist/assets'`.
`dist/` is owned by `root:root` with mtime **2026-09-19 13:52:46**, a day before
this branch existed; `touch dist/canary` as `ucaas` is denied. The same build
into a writable directory exits 0. This is board **P0-8** (root-owned build
output), not a defect in this change — but gate 3 did not pass in the repo, and
it is recorded as 1 rather than dressed up.

Role suites, run directly:

| suite | result |
|---|---|
| `tests/role-permission-defaults-test.cjs` | 151 passed, 0 failed (was 147) |
| `tests/invite-role-test.cjs` | 63 passed, 0 failed |
| `tests/role-display-names-test.cjs` | 28 passed, 0 failed |
| `tests/role-templates-test.cjs` | 17 passed, 0 failed |
| `tests/workday-permissions-roles-test.cjs` | exit 0 |

`tests/invite-role-test.cjs` needed **no** changes — it asserts on tier
membership and on the display name "Location admin", both of which were already
right. That is a small independent check that the fix went the correct way: the
suite that reads the display layer never had to move.

---

## Two things found in passing, not fixed, not mine to close

**1. `src/lib/role-display-names.ts` is dead code carrying a third vocabulary.**
Nothing imports it. Control: the identical grep finds **11** files importing the
sibling `src/pages/admin-settings/roles/role-names.ts`, and `ROLE_NAMES` is
consumed only from that sibling. The dead file maps `MANAGER → 'Account admin'`
and `SUB-ADMIN → 'People admin'`, has no `SUPERVISOR`, and exports a
`ROLE_NAMES` list containing "Call flow builder", which is not a role. If
anyone ever wires it up they will reintroduce a third mapping. Recommend
deleting it; not done here because deletion is a separate decision.

**2. `SUPERVISOR` is a system role on the server with no row in `roles`.**
`helpers/adminScope.js`, `services/scimMapping.js` and
`services/RoleResolverService.js` on 181 all handle `SUPERVISOR`, and
`role-names.ts` displays it — but `SELECT * FROM roles` returns only four rows
and none is SUPERVISOR. `constants/workdayPermissions.js` on 181 says so out
loud: *"there is no SUPERVISOR role string today, so these two
[MANAGER / SUB-ADMIN] play the supervisor's part"*. That is already known in
`role-presets.ts` (the Group supervisor preset falls back to `MANAGER`). Flagged
for whoever owns the roles data, not touched.

---

## What this is, and what it is not

- The change is **committed** to branch `fix/role-alias-tier-reversal`. That is
  a local checkpoint.
- It is **not** merged, **not** deployed, and **not** live verified.
- It is **CLAIMED**, not CONFIRMED. The Auditor decides that, independently,
  from the real files on 181 and the real tests.
- **Nothing was deployed and nothing on 181 was written to.** Every database and
  file access on 181 in this work was read-only.

### For the Auditor — the one check that settles it

Read `/var/www/prod/default-api/dist/helpers/adminScope.js` on **181**,
functions `effectiveScope` and `levelFitsRole`, and confirm `MANAGER` takes the
location branch and `SUB-ADMIN` the group branch. Then run
`node tests/role-permission-defaults-test.cjs` and confirm the two new scope
guards pass. If the server ever says the opposite, this change is wrong and the
guards will say so.
