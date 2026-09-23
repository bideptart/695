# Correction package — S-1, S-2, S-3 only

Prepared in response to the independent audit's rejection. **No new lanes, no new
features.** Nothing merged, deployed, restarted, migrated, backfilled. No calls
placed. No live roles changed. Read-only on 181 throughout, with one exception
disclosed in §5.

**Status: TESTED. Not CONFIRMED.** Returned for independent audit.

---

## S-1 · Authenticated cross-tenant information leak

**Audit said:** *"authentication was added, but an authenticated cross-tenant
information leak may remain. The canonical backend source is also not updated."*

**Both correct.** The leak is real and was the substantive defect.

`infoViaEmail` resolves the target from the e-mail in the request body and
**never reads `req.auth` at all**. Adding `AuthMiddleware` stopped an anonymous
caller and nothing else: a signed-in user of company A names any address in
company B and receives B's `uuid`, `payment_status`, **`db_name`**, plan, amount,
plan dates, address and seat count. `db_name` is the one key `tenant-api` accepts
without verification.

Verified independently on the live bytes:

```
req.auth inside infoViaEmail (from :448) :  0
req.auth in the same controller          : 41     <- control
User.findOne({ where: { email } })                 <- no company predicate
```

*(The building lane reported the control as 20; the coordinator measured 41.
Neither figure changes the finding. The auditor should take their own count.)*

| | |
|---|---|
| Canonical repository | `/home/ucaas/UCAAS/mcm-repos/default-api` → `git@bitbucket.org:mycountry/default-api.git` |
| Base commit | `97553ab` |
| Feature commit | `9bb9f70` |
| Changed files | 3 |
| Fix | `company_uuid` enters the `User.findOne` where clause. **403 for no auth context and, identically, for no match** — so the route is not an e-mail-enumeration oracle |
| Delivery | `backend-patches/default-api/s1-tenant-scope-info-via-email.{bundle,patch}` + containment patcher |

```
node tests/tenant-scope-info-via-email-test.cjs                 -> 0   19 passed
same test against the UNFIXED canonical source                  -> 1   attack succeeds
patch --apply / node --check / re-apply / --rollback            -> 0,0,0,0
patch against a file it was not written for                     -> 3   refused
bundle fetched into a fresh canonical clone, retested           -> 0
verify-info-via-email-scope.sh                                  -> 2   deliberately UNFIRED
npm run test:core                                               -> 0
```

The test **lifts the real method out of the real source, compiles it and runs
it** — not string assertions. Its case 9 runs the *pre-fix* method through the
identical harness and **requires the attack to succeed**, so a pass is not vacuous.

---

## S-2 · Cross-tenant CRM overwrite

**Audit said:** *"ownership logic appears reasonable, but it needs a real commit
in the canonical CRM backend repository and behavioral isolation tests."* Both
supplied.

| | |
|---|---|
| Canonical repository | `/home/ucaas/UCAAS/mcm-repos/crm-integration-api` → `git@bitbucket.org:mycountry/crm-integration-api.git` |
| Base commit | `76ddf9c` |
| Feature commit | `e1a845d` |
| Changed files | 2 |
| Fix | `companyId` + `createdById` in **both** filters — the check and the update are separate round trips, so one filter is not enough |
| Delivery | `backend-patches/crm-integration-api/s2-crm-owner-scope.{bundle,patch}` |

```
node tests/crm-owner-scope-test.cjs                             -> 0   23 passed
same test against the UNFIXED canonical source                  -> 1
bundle fetched into a fresh canonical clone, retested           -> 0
npm run test:core                                               -> 0
```

`CRMRepository.ts` is **byte-identical (`ba4806bb…`) across all three candidate
checkouts**, so the repository question does not arise for this fix.

---

## S-3 · Queue-level authorization

**Audit said:** *"role-level monitoring is not queue-level authorization.
Recordings and other contact-centre areas remain incomplete."* Correct on every
point.

| | |
|---|---|
| Branch | `security/correction-s3-queue-authz-20260920` |
| Base commit | `204d0f60` (lane R tip, carrying lane L `2a5a7e4b`) |
| Tip | `6e1150c4` |
| Canonical repositories | `mcm-repos/default-api`, `mcm-repos/esl-manager` → `git@bitbucket.org:mycountry/*` |
| Delivery | two `diff -u` patches, both `patch -p1 --dry-run` clean; bundle sha256 `219bb5a1…` |

**Where the queue is resolved.** `esl-manager`, off the live channel:
`uuid_getvar <target> cc_queue_id`, beside the `sip_h_X-Domain` call that already
proves the tenant. The agent leg carries it because `callcenter-queue.lua`'s
`stamp_queue_bridge_vars` (:242) stamps it onto the bridged channel; the value
originates as `sip_h_X-Queue` from the running `dialplan_service.py`. socket-api
carries the reach and **deletes** any queue the browser sent.

**Routes: 0 guarded today, 32 wired by the patch** (lane R had 8). Lane R's count
of 32 was right; its file attribution was not — three queue-alert routes live in
`routers/TenantRouter/tenantQueueAlerts.js`, mounted by `.use()`.

### 🔴 Three defects in the previous attempt, all found by driving the artefact

All the same shape: **403 on the attack and 403 on the control**, which reads as
a working guard and is a broken one.

1. **Queue ids are 24-hex ObjectIds, not uuids.** `QueueModel.js` declares no
   `uuid` field (control `extension` 3). The previous `cleanQueueUuids` dropped
   every real queue id. Its 361 assertions passed because its fixtures used
   dashed uuids.
2. **A supervisor's reach is not on `req.auth`.** The previous work read
   `auth.queue_uuids` (does not exist) and `settings.admin_scope` (set on **0 of
   4,166** users).
3. **The 422 never fired** — gated on `!isSelf`, always true on a route with no
   `target`.

### 🔴 And the previous attempt would have stopped default-api from starting

`RequireWorkdayPermission` **throws at module load** on an unknown key
(`WorkdayPermissionGuard.js:59`). The previous work used `workforce.decide` on
three routes. Verified on the deployed constants:

```
workforce.decide   0        queue.view   0        queue.configure   0
workday           11   <- control        zzz.invented   0   <- negative control
```

**Applying it and restarting would have taken the API down.**

### It would narrow nobody today, and that is the un-deployed state

The deployed `workdayPermissions.js` has no `SUPERVISOR` case in
`workdayColumnForRole`; the source on 215 does. Its own comment says so: *"there
is no SUPERVISOR role string today."* Controls both sides: `workdayColumnForRole`
2 vs 5, `WORKDAY_KEYS` 3 vs 3, invented 0 vs 0. **The live answer stays OPEN.**

### Recordings — needed nothing from this lane
A separate surface, already enforced server-side and **running** (`mediaRoute`
19 Sep 10:58 < process start 20 Sep 07:46). Fired pair without credentials:
`recording`/`voicemail`/`mms`/`greeting`/`prompt` → **401**;
`fax`/`video_recording` → **404**, which are the control. Reach is
**company-scoped, not queue-scoped** — a call row carries both `queue_uuid` and
`recording`, so it is expressible and simply not expressed. Not built; out of scope.

```
npm run test:core                                        -> 0   (166 + 361 + 458 + 1662 + gate)
verify-queue-scope-guard.sh                              -> 0   20 checks, 0 failed
verify-monitor-queue-chain.sh                            -> 0   17 checks
patch_queue_scope_guard.py                               -> 2   refuses on 215
patch_esl_monitor_queue.py                               -> 2
patch_tenant_queue_series_scope.py                       -> 2
```

**The cross-queue pair** is section A of `verify-queue-scope-guard.sh`: a
supervisor of SALES **allowed** in SALES, **refused** in SUPPORT — same route,
same body shape, refused with the *queue* sentence. Real ObjectIds from the live
journal. The role half and `permissionTree.js` are the real files from 181.

---

## 4. The canonical repository is still formally unresolved

The owner has not answered. Measured so the answer can be one word — each
candidate compiled and diffed against the bytes running on 181:

| `default-api` candidate | `userRoute` | `UserController` |
|---|---|---|
| **`mcm-repos`** (bitbucket) | **20** | **198** |
| same repo at HEAD `97553ab` | 20 | 664 |
| `votaal/ucaas` | 39 | 732 |
| `mcm-backend` (no remote) | 39 | 732 |

`mcm-repos` wins on both files by both measures. **Note: the live dist is closer
to that checkout's working tree (198) than to its committed HEAD (664)** — the
deployed bytes include work uncommitted in a shared checkout.

**Re-targeting cost, measured:** S-2 applies cleanly to all three. S-1's
controller hunk — the actual fix — applies to all three; only the `userRoute.ts`
hunk fails elsewhere, and since their route line is identical with `auth` already
imported, **re-targeting S-1 is one line.**

Nothing was pushed to any backend repository. Everything is delivered as bundle
plus patch inside `bideptart/mycountrymobile-web`.

---

## 5. Not proven, and one disclosure

**No live proof for any of the three.** 181 was read-only; no account created, no
call placed. The live allowed/denied pairs need disposable accounts and, for S-3,
two real queue calls on two handsets. Every verification script that would need
them **exits 2 rather than passing vacuously**.

**A measurement error, found and fixed by the lane that made it.** Its first
bundle-verification script piped each test into `tail` and read *tail's* exit
code, reporting a PASS for a harness that had bailed out for want of TypeScript.
Same shape as this programme's six withdrawals. Recorded rather than quietly
corrected.

**Disclosure — one write to 181.** Reading the switch's channel list left
`/tmp/chan.json` (24,795 bytes, root-owned). It contained **52
phone-number-shaped strings and caller-id fields and was world-readable**. The
coordinator ran **`chmod 600`** on it — the minimum action that removes the
exposure while destroying nothing, chosen over deletion because the file could
not be proven to belong to this work. **It is still present and should be removed
by someone who can confirm its origin.** No other write was made to 181.

---

## 6. What this package does NOT close

Recording playback enforced in the browser only · billing's missing server-side
permission check · five further `default-api` holes · and everything in the
frozen register's partial/blocked list. **These remain OPEN.**
