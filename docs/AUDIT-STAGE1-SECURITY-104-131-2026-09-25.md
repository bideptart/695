# Audit — Stage-1 security re-cut for 104.131.68.96 (NB-S1a, NB-S1b, NB-S1c)

**Auditor:** Claude (auditor role), 25 September 2026. **Builder audited:** Claude session 065d7f (security-engineer).
**Package:** `backend-patches/stage1-security-104-131/` at `b8348b00` (no later commit touches it; checked against `origin/main` `baa96303`).
**Freshness cutoff: 2026-09-25 13:48:48Z** for the four pins and the absence of the package; **13:44:23Z** for the
whole-tree identity. Nothing was rechecked after that. The host is patched by other sessions several times a day: at
13:47:58Z, while I was committing, a sign-up session changed `routers/authRoute.js`, `routers/validatorRoute.js`,
`middlewares/SignupIdentityValidationGuard.js` and `middlewares/SignupPlanGuard.js` and restarted default-api
(13:48:04Z, pid 194979). None is a target file; the `/logout` and `/update-user-setting` chains in `authRoute.js` are
unchanged (now lines 169 and 181). My module-load proof is on the 13:21Z bytes, so the deploy-day re-read and gate are
required, as README §7 already says.

**What I changed:** this report, three State cells and the Claims row in `docs/PROGRAM-BOARD.md`, and my own test
scripts under `docs/audit-evidence/stage1-104-131-2026-09-25/`. Nothing on any host. No builder file.

---

## For the owner, in plain words

Three locks were built for the new live server. I checked them myself, on a copy of the server's files, without
touching the real server.

1. **The sign-out lock works.** Today anyone can sign anyone else out. With the lock, you can only sign yourself out,
   and an account owner can sign out people in their own company only.
2. **The "cannot promote yourself" lock works.** Today a person can secretly write "I am an admin" into their own
   saved preferences. With the lock, those words are thrown away and everything else still saves.
3. **The security-settings lock works, but there is a second door.** The lock closes the main place where ordinary
   users can read the company's security settings. But I found an older screen's data (the "Company Default"
   template) that still hands out the list of allowed internet addresses to anyone signed in. Today the server's own
   log shows that happened 42 times for 2 companies. The new lock does not cover that door. It needs its own fix.

I also found that the server writes some secrets into its own log files, including desk-phone admin passwords
(147 log lines today). None of the three locks changes that.

The files these locks change on the live server are still exactly the files they were made for, as of 13:48 UTC.
Other work changed four other files on that server at 13:47. If the locks' own files change before installing, the
install scripts refuse by themselves.

My verdict: all three locks are **safe to install** as they are (CONFIRMED on a copy). They are not proven on the
live server until they are installed and tested there with throw-away accounts.

**Question for you:** would you like the three locks installed now, with the second door and the log problem
handed to the builder as two new jobs straight after? Or would you rather wait until the second door is fixed too?

---

## Verdicts

| Row | Verdict | Meaning |
|---|---|---|
| **NB-S1a** logout gate | **CONFIRMED** (on a copy) | Every builder claim reproduced; hole real on the host's current bytes; attack refused and controls pass through a real HTTP stack; no code blocker. Not LIVE VERIFIED. |
| **NB-S1b** D-1 | **CONFIRMED** (on a copy) | As above. Follow-ups below; none blocks installing. |
| **NB-S1c** read guard | **CONFIRMED** (on a copy), **scoped to the four company-settings routes** | The row's claim holds for `list`, `get`, `history`, `policy` (and `save`). The same data leaks through a different route, filed below as proposed row **NB-S1d**. |

No builder was bounced twice for the same reason; no recurring pattern to report.

---

## 1. Host identity and pins (a)

Host `mcm-backend-new` → hostname `Unified-Backend`, owns 104.131.68.96; `pm2 jlist`: `default-api` pid 169581 started
13:01:02Z, `tenant-api` pid 88093. Behavioural control: port 443 answers from 215 (`nc -z`).

| File (`/var/www/prod/default-api/dist`) | Package pin | Host 13:21:26Z | Host 13:44:23Z | Host 13:48:48Z |
|---|---|---|---|---|
| `controllers/AuthController.js` | `5c928afa…` | `5c928afa…` | `5c928afa…` | `5c928afa…` |
| `controllers/UserController.js` | `56b9c667…` | `56b9c667…` | `56b9c667…` | `56b9c667…` |
| `routers/TenantRouter/tenantCompanySettings.js` | `505119ba…` | `505119ba…` | `505119ba…` | `505119ba…` |
| `controllers/Tenant/TenantCompanySettingsController.js` | `ccaf353e…` | `ccaf353e…` | `ccaf353e…` | `ccaf353e…` |
| `helpers/settingsPrivilege.js`, `middlewares/CompanySettingsReadGuard.js` | absent | absent | absent | absent |

- Control for "absent": the same `ls` finds `helpers/roleGuard.js` and `middlewares/CompanySettingsSectionGuard.js`.
- Markers of this package: 0 files (excluding `.bak`); control `MCM_POLICYREAD_V1`: 1 file. **Nothing of the package is on the host.**
- My own full read (13:21:46Z, `tar czf - dist package.json`, 498 files, md5 on host = md5 on 215) is **identical line for
  line** to the builder's `live-bytes-104-131/20260925T1315Z-default-api/MD5SUMS.read-on-host`. No `.js` file in `dist`
  was newer than `AuthController.js` (13:00:55Z) at 13:44Z; at 13:48Z four non-target files were (see the cutoff note).
- **The package applies now.** The patchers refuse on any md5 drift (checked: one appended byte → exit 3, nothing written).

## 2. Each hole is real on the host's current bytes (b)

| Hole | Host code path (read from the 13:21Z bytes) |
|---|---|
| Logout | `app.js:215` mounts `authRoute` at `/api`; `authRoute.js:168` `POST /logout` = `AuthMiddleware`, `validate(logoutValidation)`, `logout`. `logout()` takes `user_uuid` from the body; `logOutUser()` destroys `DeviceSecurity` rows `where { user_uuid }` with no company clause. Joi only requires a string. |
| D-1 | `authRoute.js:180` `POST /update-user-setting` = validator (key ∈ settings, notification_settings, greetings, call_forwarding), `AuthMiddleware`, `CompanyPolicyLock`, `VoicemailPinPolicy`, `updateUserSetting` → `User.update({[key]: value})`. `userRoute.js:52` `POST /api/user/update/:uuid?` → `RequirePermission(people.edit)` (a self-edit passes: `permissionTree.js:177` returns ok for `isSelf`), same two middlewares, `update()` → `obj.settings = settings`. |
| D-1: do the new middlewares close it? | **No.** Neither file mentions any privileged key (grep for all 12 keys: 0; control `voicemail`: 5 in `VoicemailPinPolicy.js`). Both read `req.body.settings`, which `/update-user-setting` never sends (its body is `{key, value}`), so on that route both are inert. `CompanyPolicyLock` compares only company-locked rules, skips ADMIN, and defaults to report mode. |
| Read guard | `app.js:244` mounts `/api/tenant`; `tenantCompanySettings.js`: `list`, `get`, `history`, `policy` have `AuthMiddleware` only. tenant-api `CompanySettingsController.js` (md5 `1b993259…`, 09:07Z) redacts only `desk_phones.admin_password` for a non-`ADMIN` `X-User-role`. |

tenant-api trusts the `X-User-*` headers. That is safe only because `iptables` drops 3000–3022 from anywhere but
127.0.0.1 (persisted in `/etc/iptables/rules.v4`, `netfilter-persistent` enabled); from 215, `nc -z` to 3000/3001 fails
while 443 succeeds. No global IPv6 address, so the open `ip6tables` policy is not reachable today.

## 3. Builder's tests and prove-on-copy, re-run by me (c)

| Run | Result |
|---|---|
| `node tests/s1-104-131-test.cjs` (node 22.23.2, python 3.12.3) | **97 passed, 0 failed** |
| `prove-on-copy.sh` against **my own** 13:21Z read | **all steps passed**: 498 files = host list; apply ×3; `node --check` ×6; module-load gate 114/114 with its control; planted fault caught in each of the six files; rollback in reverse, all 498 files byte-identical, 5 `.bak-MCM_*` left |

## 4. My adversarial tests (c) — 43 hold, 8 gaps shown, 0 unexpected

`docs/audit-evidence/stage1-104-131-2026-09-25/adv-test.cjs`. Unlike the builder's suite it goes through a **real
Express 4.22 app** with the host's own `express.json` and `express.urlencoded` settings, the host's real Joi validators,
real `CompanyPolicyLock` / `VoicemailPinPolicy` / `responseHelper`, and **tenant-api's real `CompanySettingsController`**
behind default-api (repository stubbed). The users table is stubbed with MySQL `utf8mb4_general_ci` matching
(case-insensitive, trailing spaces ignored) and Sequelize-style `JSON.stringify` on write. Section A first shows each
hole **open** on the unpatched bytes through the same stack (4/4), so the attack checks can fail.

| Area | Holds | Gaps shown |
|---|---|---|
| D-1 | admin_scope stripped over HTTP (JSON, JSON-string, urlencoded); nested key inert; `__proto__` smuggling on both routes stores nothing privileged and does not pollute `Object.prototype`; `constructor.prototype` inert; double-encoded string cannot carry a key; `key:"Settings"` refused 422 | `Admin_Scope`, `IS_ADMIN`, `"admin_scope "` are stored as sent (inert: the host's `scopeFromSettings` reads the exact key, control proves it reads the real one); the `__proto__` attempt is **not logged**; a malformed save replaces the person's own blob with `{}`; **a key planted before D-1 is preserved forever** |
| Logout | agent→colleague 403; own uuid with whitespace acts on self only; own uuid upper-case 403 (fail closed); array 422; `type:single` with a colleague's device id is scoped to the caller; owner→other company upper-case 403; free-text `ADMIN` with resolver `AGENT` 403; manager 403; resolver throws 403; control owner→colleague 200 | a caller whose free-text `users.role` is `GLOBAL` ends sessions in **another company** (by design, same as 181; no writer found that sets it) |
| Read guard | `" company_security"`, `"company_security\n"`, trailing space → 403; `COMPANY_SECURITY`, `Company_Security`, `…\u0000` → 400 at tenant-api (its section regex `^[a-z][a-z0-9_]{1,63}$`); array → 403; urlencoded `history` → 403; `list` with a section in the body still redacted; `policy` in tenant-api's real shape redacted; rules summary clean; resolver failure → redacted list / 403 get, never a 500 | a MANAGER or SUB-ADMIN gets the whole section incl. the SCIM token hash (as the card says; tenant-api itself only lets `ADMIN` save it); if tenant-api ever returned `sections` as an array the redaction would **fail open** (today's shape is a map: `CompanySettingsRepository.list` builds `sections[row.section] = row`) |

## 5. Byte identity (d)

| Claim | My check | Result |
|---|---|---|
| Logout re-cut = original `default-api/patch_logout_privilege_gate.py` output | both run on copies of my 13:21Z read; `cmp` (control: `cmp` flags a one-byte change) | **identical**, `5911fbd9…` |
| D-1 re-cut = original `c1-settings-privilege/apply-settings-privilege.sh --accept-md5` output | same, after the logout gate | **identical**: UserController `2c0eee66…`, AuthController `ef681bbc…`, helper `8ac25a2b…` |
| Read-guard edits = original | compared the 16 edit strings of both patchers | 14 identical; only `C_OLD_IMPORT`/`C_NEW_IMPORT` differ (anchor), the inserted require line is identical; payload md5 `6517a01c…` = `default-api/CompanySettingsReadGuard.dist.js` |
| Inserted blocks = 181 post-Stage-1 read (22 Sep 13:13Z) | verbatim count in 181's files | logout gate block 1; D-1 AuthController guard 1, require 1; UserController drop 1, merge 1, require 1; control string 0; 181's helper md5 `8ac25a2b…` |

**Fidelity note the README omits:** 181's 13:13Z `logout()` also carried `MCM_MA4_LOGOUT_SELF_ONLY_V1` ("self only; signing
others out is `POST /api/person/sign-out/:uuid`"). So 181's final rule was stricter than this re-cut: there, an owner
could not sign a colleague out through `/api/logout`. The re-cut restores the earlier rule. `/api/person/sign-out/:uuid`
exists on 104.131 (`personStateRoute.js:23`, `RequireAdminRole` + `RequireInScope`). Owner decision, not a hole.

## 6. "The read guard was never on 181" (e)

Every saved 181 read, searched for the marker, the file name and `RequireAdminForSensitiveSection` (all 0), with the
control `CompanySettingsSectionGuard.js`:

| Read | Contains the router/controller/middlewares? | Guard | Control |
|---|---|---|---|
| 21 Sep 18:06 | **No** (42 js files, 5 middlewares) | 0 | 0 — cannot speak to the question |
| 21 Sep 18:30 | yes (30 middlewares) | 0 | present |
| 22 Sep 07:58 | yes (37) | 0 | present |
| 22 Sep 13:13 (post-Stage-1) | yes (30) | 0 | present |
| 22 Sep 14:12 (partial, 2 files), 22 Sep 14:29 (tenant-api only) | No | 0 | 0 |

**The correction holds, narrowed:** absent in the three reads that contain the files, the last at 22 Sep 13:13Z. The
18:06 read cannot evidence absence. Nothing saved after 13:13Z can say what 181 had later.

## 7. Rollback (f)

| Check | Result |
|---|---|
| Reverse order required | rolling back the logout gate while D-1 is on: exit 3, names D-1 (builder's test, re-run) |
| Two-phase, my variant: drift **AuthController** (builder drifted UserController) | exit 3, whole tree unchanged, helper still present |
| CA-Q13 override `--accept-md5` | restores the backup and **discards the other session's change** (drift line gone, md5 back to `5c928afa…`) — as documented; the override must never be used when the drift is another session's deploy |
| Backup deleted | exit 3, marker left on |
| Installed helper edited after apply | exit 3, tree unchanged |
| Half-applied tree | apply refuses, says "half-applied" |
| Read guard alone, apply then rollback | all 498 files byte-identical to the host list |
| Full order, rollback in reverse | byte-identical (prove-on-copy step 6) |

---

## 8. New findings (proposed rows — the board is only changed in the three State cells I was allowed)

**NB-S1d (OPEN, proposed) — the legacy template door serves `company_security` to any signed-in member.**
`POST /api/tenant/user/template/list` (`tenantUserTemplate.js:14`, `AuthMiddleware` only) → tenant-api
`user/template/listing` → `withCompanyDefaultRow()` (`helpers/companyDefaults.js`) injects the folded "Company Default"
row, whole `settings` blob included, **for every caller with no role check**. `GET /api/tenant/user/template/info/:uuid`
returns any template row by uuid, and the listing's `filter` lets a caller set any `where` key, including `created_by`.
Evidence of use, 104.131 `default-api/logs/combined-2026-09-25.log` (counts only, no values printed): 1,252 template
listing responses; **49 carry `company_security`, 42 of them with real `"cidr"` IP-allowlist entries, from 2 tenant
databases**; 0 carry `token_hash` or `allowed_domains` (control: 134 `company-settings/list` lines carry
`company_security`). The read guard does not touch this door.

**NB-S1e (OPEN, proposed) — secrets written to default-api's log files.** `services/TenantApiService.js` logs every
successful tenant-api reply with `responseData` to `logs/combined-<date>.log` (mode 644). Today's file: **147 lines with a
non-empty `"admin_password"` value** (desk-phone admin password), 505 with `allowlist`, 510 with `company_security`,
0 with `token_hash`. 29 daily files, 759 MB. The log is written before any redaction, so the read guard changes nothing
here.

## 9. Corrections to the builder's paperwork (not code; none blocks)

- The change card and the board section header still name the **12:22Z read and 488 files**; the pins are the
  **13:15Z read, 498 files** (README §1 is right; README §5 still says 488).
- Card: "Ordinary users stop receiving security data they never needed" is true for the company-settings routes only
  (see NB-S1d, NB-S1e).
- Card: "byte-for-byte the same code that ran on the old server" is true of the inserted blocks; 181 also ran MA4 (§5).
- README §2 / row NB-S1c: "none of the four saved 181 reads" — one of the four does not contain the files (§6).
- Payload comment says `RoleResolverService` reads `role_uuid` / `custom_role_uuid` from settings; it reads the
  **columns** (`RoleResolverService.js:10-11`). Harmless, but the keys are stripped for a reason that does not apply.
- README §7 step 4 runs `scripts/module-load-gate.cjs` "on the host", but step 2 copies only the package directory.
  Either copy the gate script too or run step 4 on 215 against a fresh read (what I did).

---

## 10. Gap analysis against industry standards

### Blockers for installing these three patches

**None in the code.** The deploy-day conditions already in README §7 stay mandatory and are not new blockers:
re-read the pins at the moment of install (the patchers refuse on drift); module-load gate on a fresh copy; the owner's
yes reaching the deploying session; nobody else deploying; live attack/control pairs with disposable users, then prove
they are deleted.

### Follow-ups — should not hold back closing live holes (ordered by dependency and priority)

**P0**
1. **NB-S1d** — close the template door: no `settings.company_security` in `user/template/listing` / `info` for a
   non-administrator, ownership check on `info/:uuid`, no caller-controlled `where` keys. (ASVS 4.0 V4.2.1, OWASP A01.)
2. **NB-S1e** — stop logging `responseData` in `TenantApiService`; rotate or purge the existing `combined-*.log` files;
   treat the desk-phone admin passwords in them as disclosed to anyone with shell access. (ASVS V7.1.1, V7.1.2.)
3. **Exposure already done** — the holes have been open on this host since it went live. Read-only DB checks the
   patches cannot do: users whose `settings` carry any of the 12 privileged keys without `granted_by` (D-1 preserves
   them forever); any `users.role = 'GLOBAL'`. Callers' roles are not logged, so who read `company_security` cannot be
   reconstructed; `token_hash` never appears in today's log, so a SCIM token rotation is likely not needed, but the IP
   allowlists and allowed domains should be treated as read.

**P1**
4. **Deny by default for D-1** — the strip list is a denylist of 12 exact names. A privileged key added later is
   writable by default. An allowlist of self-writable keys, or privileged data moved out of `users.settings`, is the
   standard mass-assignment defence (ASVS V5.1.2). Also log the `__proto__` attempt and re-read the stored row inside a
   transaction, so a concurrent self-save cannot write back a scope an owner has just revoked (lost update).
5. **Security event logging** — logout-gate and read-guard refusals are not logged at all; D-1 logs to `console.warn`
   only when a key is stripped. No alert on any of the three. (ASVS V7.2.1/V7.2.2.) For the first days after install,
   count 403s on `/api/logout` and `company-settings/*` and the `settingsPrivilege` warn lines.
6. **Fail closed on an unexpected tenant reply shape** in the read guard, or alert, plus a contract test that ties
   default-api's redaction to tenant-api's reply. Today it fails open by design.
7. **Defence in depth between services** — tenant-api believes `X-User-role`; one iptables rule is the only thing
   standing between the internet and a forged header. A shared secret or mTLS on that hop.
8. **Least privilege** — the owner decides whether MANAGER and SUB-ADMIN should read the SCIM token hash, and whether
   `GLOBAL` should keep bypassing company scope on the free-text column; and whether to carry 181's MA4 self-only rule.

**P2**
9. **Reproducibility** — these are hand edits to compiled JavaScript on a host whose code line differs from 181 and
   from the repository. A clean rebuild of default-api from any source would silently drop all three locks. The
   standard is a source change in the repository that builds this host, plus a deploy check that fails when a
   `MCM_*` marker disappears. Until then, every rebuild of this host needs these patchers re-run.
10. **Change management (SOC 2 CC8.1)** — present: change card, independent audit, owner approval, rollback plan.
    Missing: a source-of-truth build, CI, and an accurate card (§9). Separation of duties holds: builder, auditor and
    deployer are different sessions.
11. **Staged rollout** — one `pm2 reload` of one process; no canary or flag. Acceptable for three small guards given
    the tested byte-identical rollback; the 60-second log watch and live pairs are the only early warning.
12. **Test depth** — builder's suite drives handlers directly; mine adds the real Express/Joi/parser stack and
    tenant-api's controller. Neither uses the real `AuthMiddleware`, MySQL or the network. Only the post-install
    live pairs close that gap.
13. **Engine hygiene** — the patcher truncates and rewrites in place (not write-then-rename), and host reads include
    `dist/logs/` (the committed ones are benign: 0 hits for 9 sensitive keys, control `level` found).

## 11. What I did not or could not determine

- No live request was sent to 104.131; nothing is LIVE VERIFIED.
- I did not query any database (outside my read-only limits), so planted keys, `GLOBAL` rows and which callers read
  `company_security` are **unknown**, not absent.
- I did not check the website against the redacted `company_security` shape beyond the builder's claim that only
  `idle_timeout` is needed on every page.

## Reproduce

```
node backend-patches/stage1-security-104-131/tests/s1-104-131-test.cjs
bash backend-patches/stage1-security-104-131/prove-on-copy.sh <dir with default-api-dist.tgz + MD5SUMS.read-on-host>
docs/audit-evidence/stage1-104-131-2026-09-25/README.txt   # layout for adv-test.cjs and the rollback checks
```
