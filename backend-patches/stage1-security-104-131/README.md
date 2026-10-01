# Stage-1 security fixes, re-cut for the new backend 104.131.68.96

**Status: CONFIRMED on a copy by the Auditor (`docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md`). NOT DEPLOYED.**
Nothing here has been installed on any host and no service was restarted. Deploying needs the
owner's explicit yes, given to the session that deploys, and never while another agent is deploying.

Owner's summary: `docs/CHANGE-CARD-STAGE1-SECURITY-104-131-2026-09-25.md`.

| Marker | What it closes | Files on the host |
|---|---|---|
| `MCM_LOGOUT_PRIVILEGE_GATE_V1` | any signed-in person can end anyone's sessions by naming their uuid; an owner can reach another company | `controllers/AuthController.js` |
| `MCM_SETTINGS_PRIVILEGE_V1` (D-1) | a person can write `admin_scope`, `role`, `is_admin`, `is_account_owner`, `admin_office_ids`, `scim_external_id`, `permission(s)`, `membership_role(s)` into their own settings blob | `controllers/UserController.js`, `controllers/AuthController.js`, new `helpers/settingsPrivilege.js` |
| `MCM_COMPANY_SETTINGS_READ_GUARD_V1` | every signed-in person can read the company's `company_security` section (sign-in token hash, allowed domains, IP allowlist) | `routers/TenantRouter/tenantCompanySettings.js`, `controllers/Tenant/TenantCompanySettingsController.js`, new `middlewares/CompanySettingsReadGuard.js` |

## 1. The read these are cut against

`../live-bytes-104-131/20260925T1315Z-default-api/` — the whole default-api `dist` of 104.131.68.96
(`mcm-backend-new`, hostname `Unified-Backend`) at 13:15:52Z, 498 files, md5-verified against a list
computed on the host. It is after the sign-up re-cut (12:07:45Z), the SMS/RCS admin routes (12:20:38Z),
the company-rules read (12:28:54Z) and login-flow plus signup-sso-proof (13:00Z). The first cut was
against the 12:22:38Z read beside it; only `AuthController.js` changed between the two, and not in
`logout()` or `updateUserSetting()`. Provenance and the secret scan are in its `READ.txt`. The six files the tests load are
copied into `live-bytes/` here, each equal to the host's md5.

| File | md5 on the host | md5 after this package |
|---|---|---|
| `controllers/AuthController.js` | `5c928afaa39be6c4b5ed08e7332c43d8` | `5911fbd9148d88793b14e379ba63bf03` after the logout gate, `ef681bbcf4f4c6af07d961993a4ee19e` after D-1 too (`3c84893a9025feddb256a44acfa674e0` if D-1 goes on alone) |
| `controllers/UserController.js` | `56b9c66779571c9c1b696daf698313b1` | `2c0eee66ebed8f6968eb90fdf41678b5` |
| `routers/TenantRouter/tenantCompanySettings.js` | `505119ba506810fced05d2ba7d76fcb3` | `b7d2c89734f1efc49e1991a569cb9f8a` |
| `controllers/Tenant/TenantCompanySettingsController.js` | `ccaf353e8c6968ed7c728629b12fe40f` | `8518f1de5988a45d355d1f1e7b654cc9` |
| `helpers/settingsPrivilege.js` | absent | `8ac25a2bd328d26375a69c4fae27267c` (the same file 181 ran) |
| `middlewares/CompanySettingsReadGuard.js` | absent | payload `6517a01c…` plus a marker line |

Every patcher refuses (exit 3, nothing written) unless each input md5 is one it lists, and it also
pins the md5 it must produce.

## 2. What 181 actually had — a correction to the brief

Checked in the saved reads of 181 (21 Sep 18:30, 22 Sep 07:58, and 13:13 after Stage 1; the 21 Sep 18:06
read does not contain these files, so it shows nothing either way):

- **Logout gate:** present from 21 Sep 18:30 at the latest, so before Stage 1.
- **D-1:** present only in the 22 Sep 13:13 read, so it went on with Stage 1.
- **Company-settings read guard:** in **none** of the three that contain these files, and no deploy log names it. Most likely it
  was never deployed on 181. `docs/LANE-K-TENANT-ISOLATION-2026-09-20.md` says a
  `CompanySettingsReadGuard` file was in the deployed tree; the reads show only
  `CompanySettingsSectionGuard.js`, a different file. The hole is real on the new host (tenant-api
  there redacts only `desk_phones.admin_password`), so the guard is prepared anyway.

## 3. Fidelity to what ran on 181

- The logout gate and D-1 edit text is copied from `../default-api/patch_logout_privilege_gate.py`
  and `../c1-settings-privilege/apply-settings-privilege.sh`. On the new host's bytes each re-cut
  produces **byte-identical** output to the original patcher (original run with `--accept-md5`).
- The inserted blocks (logout gate; D-1 in both controllers) are byte-identical to the blocks in 181's
  post-Stage-1 read.
- The target functions match 181: `updateUserSetting()` is byte-identical; `update()` differs only in
  how first and last names are saved; `RoleResolverService.js`, `BaseController.js`, `roleGuard.js`
  and `DeviceSecurityModel.js` are byte-identical.
- Read guard: the router edit equals the original's. The controller edit equals the original's
  blocks, with one re-cut anchor: the original hooked its `require` under a campaign-api import that
  this host's controller does not have, so it goes under `TenantApiService` instead.

## 4. Order and usage

Order: **logout gate, then D-1, then the read guard.** That is 181's order. Each can also go alone:
D-1 accepts `AuthController.js` with or without the logout gate; the logout gate refuses after D-1
and says ORDERING. The read guard touches none of the same files. Rollback is the reverse order.

```
python3 backend-patches/stage1-security-104-131/patch_s1_logout_gate.py <dist>
```

With no flag every patcher is a dry run. `--apply` writes: new files first, then each edited file is
backed up as `<file>.bak-<MARKER>-<stamp>`, written, and `node --check`ed; any failure restores
everything that run touched (exit 4). A second `--apply` prints ALREADY APPLIED and writes nothing.

Rollback is `rollback-s1-*.sh <dist>`; with no flag it only reports. It is two-phase: phase one checks
every file and writes nothing if any check fails (exit 3). It refuses (CA-Q13) when a live file is
not exactly what this patch produced from its backup, because something changed it after `--apply`
and restoring would destroy that; `--accept-md5 <that md5>` is the deliberate override. A file that
no longer carries the marker has nothing to undo and is left alone.

## 5. Proof, on 215

```
node backend-patches/stage1-security-104-131/tests/s1-104-131-test.cjs
bash backend-patches/stage1-security-104-131/prove-on-copy.sh
```

- `tests/s1-104-131-test.cjs` — **97 passed, 0 failed.** It drives the host's own compiled handlers
  (`update`, `updateUserSetting`, `logout`, the settings controller and router) with the database and
  services stubbed. It first shows each hole **open** on the unpatched bytes, so the attack checks
  can fail. Then: D-1 attack (an agent writes `admin_scope` and other privileged keys through both
  routes) refused, with the control (an ordinary settings write saves exactly what was sent); logout
  attacks (agent, manager, owner-to-other-company, unresolvable role) 403, controls (owner in own
  company, anyone on themselves) 200; read guard attacks (agent `list`/`policy` redacted, agent
  `get`/`history`/`save` of `company_security` 403) with controls (owner and manager see everything,
  agent `break_reasons` and `idle_timeout` untouched, `list`/`policy` never gated). Also: dry run
  writes nothing, idempotence, ORDERING refusal, foreign-file refusal, CA-Q13 refusal and override,
  and rollback back to the read's md5 on every file.
- `prove-on-copy.sh` — **all steps passed** on a full copy of the 488-file read: md5 check, apply in
  order, `node --check` on all six touched files, `scripts/module-load-gate.cjs` (every module loads;
  its own control passes; a fault planted in each of the six patched files is caught, which proves
  the gate loads them), the tests, then rollback in reverse and **every file byte-identical to the
  read**, nothing added except the five `.bak-MCM_*` backups.

## 6. Not done, not proven

- **No live attack/control pair has been fired**, because nothing is deployed.
- **Other sessions keep changing this host.** `AuthController.js` changed twice on 25 Sep while this
  was being prepared (it is shared with the sign-in work). The patchers refuse by themselves if a pin
  differs; re-read and re-cut, then re-run the module-load gate on a fresh copy, before any install.
- **D-1 covers the two writers 181's D-1 covered.** One narrower path is left, as it was on 181: add
  member merges the raw request's `settings` for a person into their seed
  (`CompanyPolicyService.seedNewUserSettings`). Validation rejects a `settings` key, so it needs two
  entries with the same e-mail, and only someone allowed to add people can send it. Not built here.
- The provenance rules of D-1 (`granted_by`, `decideScopeChange`) came to 181 with the C1 package and
  are also absent here. `ADMIN_SCOPE_ENFORCE` is unset on this host.
- The dead `controllers/CRMController.js` (D-11) is still on this host and still unreachable.
- Checks already failing on `origin/main` before this package, unchanged by it:
  `tests/patch-marker-rollback-test.cjs` (2, other packages), `tests/patchers-default-dry-run-test.cjs`
  (8 patchers, including 181's logout patcher, which writes by default; this re-cut does not),
  `tests/reference-platform-naming-test.cjs` (2 files).

## 7. Deploy day (needs the owner's yes; do not run while another agent is deploying)

1. Confirm nobody else is deploying to 104.131.68.96, and that the owner's yes names this package.
2. Copy this directory to the host (for example `/root/patches-staged/stage1-security-104-131`).
3. Dry-run all three against `/var/www/prod/default-api/dist`. Any REFUSED means the host changed:
   stop and re-read.
4. On 215, take a fresh read of the host's `dist` and run `prove-on-copy.sh <that read>` (it runs
   `scripts/module-load-gate.cjs`, which is not in this package).
5. Apply on the live `dist` in order, `node --check` the six files, then one `pm2 reload default-api`
   and watch `pm2 logs default-api` for 60 seconds.
6. Live pairs with disposable users only: the attack must be refused and the control must succeed,
   for each of the three. Delete the disposable users and prove the count.

To undo one, run its `rollback-s1-*.sh` with the live `dist`, read the report, then run it again with
`--apply` and reload. Undo in reverse order. After undoing, check only the controls, never the attacks.
