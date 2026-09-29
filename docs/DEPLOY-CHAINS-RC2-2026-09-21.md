# Deploy chains — one order per live file · RC2 · 21 September 2026

**Assembled on host 215** (this build machine) from branch
`release/customer-account-rc2-20260921`. **Status: TESTED.** Not CONFIRMED, not
MERGED, not DEPLOYED. **Deploy is not approved.**

Every live md5 below was read **read-only from 181** (`104.194.8.181`,
`ssh mcm-api-new`) on 21 September 2026. Nothing was written, restarted or left
behind on that host. Every *produced* md5 was measured by running the real
patchers against a **local replica** of those bytes on 215.

> **RC2 PHASE 3/4.** Every chain except the two named at the end is PROVEN, hop
> by hop, forward and in exact reverse, by **`scripts/prove-deploy-chains.sh`** —
> **669 checks, 0 failures** as of phase 8 (227 in phase 3, 233 in phase 4, 299
> in phase 5, 323 in phase 6, 360 in phase 7 — AUDIT D-A12: quote the number
> your own run prints, not a remembered one), and the replica comes back
> byte-for-byte with nothing installed left behind. **That script is what the
> owner's developer re-runs on deploy day**, after re-reading 181 and re-cutting
> the pins per `scripts/recut-pins-for-deploy-day.md`. It exits non-zero on any
> mismatch.
>
> **Phase 4 added hop 41** (`person-office-transfer`, step 9b) and two printed
> tables — the six files `contact-center-authz` pins, and `userRoute.js` — so the
> md5s those packages are pinned to are re-measured on every run rather than
> copied from here.
>
> **Phase 4 also found this script did not run on a fresh checkout of the
> branch.** The `20260921T1806Z` read of 181 lays its files out as
> `var/www/prod/.../dist/...`, which the bare `dist` rule in `.gitignore` hid, so
> its 41 files were never committed and survived on one disk only. The script
> read the empty glob as `.` and carried on. Both are fixed: the files are
> committed and verified against the package's own `MD5SUMS`, and the script now
> refuses when no dated read is present.

The replica is built from two dated read-only copies of 181, both taken on
21 Sep 2026 and neither overwriting an older one:

| Copy | What it holds |
|---|---|
| `backend-patches/live-bytes-181/20260921T1806Z/` | 43 named live files, laid out as 181's own absolute paths, with the md5 and mtime read **on 181** beside them |
| `backend-patches/live-bytes-181/20260921T1830Z/` | the WHOLE `default-api` and `tenant-api` dist as one tarball, 728 files, minus backups and source maps |

The two reads agree on every shared file, and the 156-file closure
`c12-service-half` ships agrees with both. Those three agreements are checks in
the script, not assumptions.

Sources: the patchers, apply scripts, edit specs and MANIFESTs themselves.
**No README was trusted for a target path** — several describe files they do not
touch, which is the defect `tests/patch-marker-rollback-test.cjs` was rewritten
to catch.

---

## 0. What is actually on 181 today

| Live file | md5 on 181 | mtime (UTC) | Running? |
|---|---|---|---|
| `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `22be917025c0fb7b5d84f815a3f76630` | 21 Sep 14:02:59 | **NO** — fs-xml-api entered active 14:02:33, so the file is newer than the process |
| `/opt/esl-manager/lib/index.js` | `1d1c58dc0c1da978fae1f559970d5753` | 21 Sep 14:03:32.339 | **CANNOT BE SETTLED** — `ActiveEnterTimestamp` is 14:03:32 and systemd reports it only to the second, so file and process are inside the same second. Do not claim either way |
| `/var/www/prod/socket-api/dist/src/index.js` | `93518945669af4363c6c261adae54400` | 21 Sep 14:03:35.429 | **YES** — pm2 `pm_uptime` is 14:03:35.702, 0.27 s **after** the file |
| `.../default-api/dist/controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` | 18 Sep 13:37:57 | yes (default-api restarted 21 Sep 11:16:54) |
| `.../default-api/dist/controllers/AuthController.js` | `52f2989ae5e68be2928e9f9cf4ca008e` | 19 Sep 08:58:32 | yes |
| `.../default-api/dist/controllers/CronController.js` | `1b62a0ce82c0f72fe50ab5a6b1a9e497` | 15 Sep 17:11:00 | yes |
| `.../default-api/dist/controllers/DID/DidController.js` | `dc6853b4626485df58c47b2fa57bf53f` | 15 Sep 11:01:11 | yes |
| `.../default-api/dist/controllers/DID/DidwwControllerOwn.js` | `30cf31b36b60f7b6cc8db5d45154b6c6` | 15 Sep 11:01:11 | yes |
| `.../default-api/dist/controllers/DID/DidwwController.js` | `506e597b5d089ebc1b642591aae657fa` | 3 Sep 11:51:25 | yes |
| `.../default-api/dist/controllers/Tenant/TenantController.js` | `11feac22cf68cb5936042a59c4bfab0f` | 10 Sep 17:28:38 | yes — **but 181 is on `ba9bf891` since 22 Sep 10:49, OFF the order.** See rows 14a–14c |
| `.../default-api/dist/controllers/Tenant/TenantDepartmentController.js` | `6e7c1a4bcca0d04609f722c5f2619c53` | — | yes — 181 is on `d5ba3a07` since 22 Sep 10:49, which is d6's own published output and ON the order |
| `.../default-api/dist/controllers/CallQueue/CallQueueControllerNew.js` | `b167051111bf02d3da9a78328516b755` | — | yes — 181 is on `c84c54b7` since 22 Sep 10:49, which is d7's own published output and ON the order |
| `.../default-api/dist/services/SocketApiService.js` | `c2123609b1569d7f2495a8aac9216717` | — | yes |
| `.../default-api/dist/middlewares/PrivateCallAuth.js` | `6834e0a3b7495d91e29b233788714af8` | — | yes |
| `.../tenant-api/dist/middlewares/PrivateCallAuth.js` | `4b26650cd2f7881d9f2c07474bedf940` | — | yes |
| `.../default-api/dist/controllers/Roles/index.js` | `009cd40eb17f207677f07795d118f1d3` | 3 Sep 11:51:25 | yes |
| `.../default-api/dist/controllers/SitePolicyController.js` | `e06238327f75d76063d294954c2acd57` | 18 Sep 13:27:35 | yes |
| `.../default-api/dist/routers/mediaRoute.js` | `460c4100ae346bbf650509a31f8d818e` | 19 Sep 10:58:44 | yes |
| `.../default-api/dist/routers/tenantRoute.js` | `37524bfa48a28e9d5a3dd9634c81bb16` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/routers/userRoute.js` | `ac41dd7ede656e708d5925be91fea952` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/routers/companySelfRoute.js` | `2a2fee1fdacf2898bbbe708ed4006ed2` | 3 Sep 11:51:22 | yes |
| `.../default-api/dist/routers/callQueueRoute.js` | `e409dee03a3ed6bf5bbe3fd772c090f4` | 19 Sep 13:50:19 | yes |
| `.../default-api/dist/routers/aiRoute.js` | `2b4e83785191f67eaf06fa801e739f50` | 4 Sep 12:59:13 | yes |
| `.../default-api/dist/services/RetentionSweepService.js` | `a5a6899d99ba40c902a0b7999b9c4db6` | 9 Sep 19:14:35 | yes |
| `.../default-api/dist/services/AuditLogService.js` | `231e993b12c58621633f4112f9c7c21e` | 18 Sep 10:25:39 | yes |
| `.../default-api/dist/services/DeletedUserService.js` | `5aa482d1d0080c5485ca901a376c6af1` | 11 Sep 07:02:15 | yes |
| `.../default-api/dist/services/AdminScopeService.js` | `3cf64a4f187845b3426bc0b2a802c70d` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/services/TenantApiService.js` | `4e12491549d4f16622cdbd3f34e25424` | 3 Sep 11:51:20 | yes |
| `.../default-api/dist/middlewares/AuditTrail.js` | `3fec0fc696f721ec319a2ce3bcb9ed72` | 18 Sep 10:25:39 | yes |
| `.../default-api/dist/middlewares/CompanyPolicyLock.js` | `90de325bd57580f44f27b25389c52581` | 17 Sep 13:53:43 | yes |
| `.../default-api/dist/middlewares/PermissionGuard.js` | `ad7734faa4d653f00c0c49e30d3b0f13` | 19 Sep 10:59:37 | yes |
| `.../default-api/dist/middlewares/WorkdayPermissionGuard.js` | `0eb09c61fb9004fa7c607b3429a58760` | 10 Sep 10:41:42 | yes |
| `.../default-api/dist/middlewares/VoicemailPinPolicy.js` | `770c85807b8ffa8b64c5a41bccf8a172` | 17 Sep 13:53:43 | yes |
| `.../default-api/dist/constants/workdayPermissions.js` | `20fd43c75401a8d029c4a5ac20489132` | — | yes |
| `.../default-api/dist/helpers/adminScope.js` | `d2ca5a430ea8bf7c6a9c9c4ae4b20697` | 15 Sep 17:34:22 | yes |
| `.../default-api/dist/helpers/CommonHelper.js` | `5b4c2de0688aa3fe9ae815ab63a67000` | 19 Sep 12:26:08 | yes |
| `.../default-api/dist/models/CompanyAuditLog.js` | `16d4d32d20af327106281fd0289f95f2` | 14 Sep 11:51:32 | yes |
| `.../tenant-api/dist/routers/api.js` | `aeb73ddae0b79504cbbef0cb0e0af088` | 19 Sep 14:57:49 | yes |
| `.../tenant-api/dist/controllers/VoicemailController.js` | `47e337e9b256a24105a6a78e4f5a6f18` | 10 Sep 17:25:18 | yes |
| `.../tenant-api/dist/repositories/CallListRepository.js` | `018c9bfc17970ce8bdbe86dd783aca03` | 18 Sep 04:55:47 | yes |
| `.../crm-integration-api/dist/src/index.js` | `7039913a66eff03573243950c20b8c16` | 8 Sep 09:18:20 | yes |
| `.../default-api/dist/services/settingsResolver.js` | **ABSENT** | — | C5 installs it |
| `.../default-api/dist/services/voicemailRetentionRules.js` | **ABSENT** | — | C10 installs it |

**Today's `dialplan_service.py` carries none of this programme's markers.** The
only `MCM_*` markers on it are `MCM_RING_ROTATION`, `MCM_ONNET_ROUTING`,
`MCM_CAMPAIGN_RELEASE`, `MCM_XFER_VIA_LOOPBACK`, `MCM_POLICY_PERSON_FALLBACK`
and `MCM_CAMPAIGN_CONNECT_15SEP` — all from other lanes. Nothing here is on 181.

Restart method per service: **pm2** for `default-api`, `tenant-api`,
`socket-api`, `crm-integration-api`; **systemd** for `esl-manager` and
`fs-xml-api` — neither appears in `pm2 list`.

---

## THE ONE LADDER — `bash scripts/prove-deploy-chains.sh` · PROVEN

Every row below was produced by the real patcher against the replica, in this
order, on 21 September 2026. Every row was then rolled back in exact reverse
and the replica compared byte-for-byte with the copy it was built from.

| # | Step | Live file | before | after |
|---|---|---|---|---|
| 1 | `c1-guard-dist` e01 workday-permission-keys | `constants/workdayPermissions.js` | `20fd43c7` | `67a1f95d` |
| 2 | **D-1** `c1-settings-privilege` | `controllers/AuthController.js` | `52f2989a` | `c8c98ee6` |
| 2 | (same step) | `controllers/UserController.js` | `b346ec06` | `65885209` |
| 3 | e02 queue-duty-scope-service | `services/QueueDutyScopeService.js` | absent | `6fbe39a3` |
| 4 | e05 admin-office-scope | `helpers/adminScope.js` | `d2ca5a43` | `d666440a` |
| 5 | e03 workday-permission-guard | `middlewares/WorkdayPermissionGuard.js` | `0eb09c61` | `a6153afc` |
| 6 | e04 call-queue-duty-route | `routers/callQueueRoute.js` | `e409dee0` | `178cbcf1` |
| 7 | e06 audit-record-rejections | `middlewares/AuditTrail.js` | `3fec0fc6` | `47af1623` |
| 8 | **e07 auth-monitor-claims — the minter** | `controllers/AuthController.js` | `c8c98ee6` | `2013a821` |
| 9 | e08 auth-logout-self-only (MA-4) | `controllers/AuthController.js` | `2013a821` | `805fbfa5` |
| 10 | e11 admin-scope-provenance | `helpers/adminScope.js` | `d666440a` | `70007c1b` |
| 11 | e12 admin-scope-route-rules | `services/AdminScopeService.js` | `3cf64a4f` | `1c3ffc70` |
| 12 | `contact-center-authz` queue-scope guard | `routers/tenantRoute.js` | `37524bfa` | `2d69373d` |
| 12a | **(same package, same run) — new row, 22 Sep, see the incident note** | `routers/campaignRoute.js` | `f3cf7e79` | **`2fb8b499`** |
| 13 | e13 tenant-report-permission ⚠ see the note below the table | `routers/tenantRoute.js` | `2d69373d` | `2431c607` |
| 14 | `contact-center-authz` queue-series scope | `controllers/Tenant/TenantController.js` | `11feac22` | `94401c96` |
| 14a | **`d6-menu-delete-keeps-routing` — Step 5c, new in phase 8** | `controllers/Tenant/TenantController.js` | `94401c96` | **`aec06e54`** |
| 14b | (same package, same run) | `controllers/Tenant/TenantDepartmentController.js` | `6e7c1a4b` | **`d5ba3a07`** |
| 14c | **`d7-queue-delete-cleanup` — Step 5c, new in phase 8** | `controllers/CallQueue/CallQueueControllerNew.js` | `b1670511` | **`c84c54b7`** |
| 15 | `c2-recordings-scope` | `routers/mediaRoute.js` | `460c4100` | `b00e2893` |
| 16 | `c2-ai-recap-scope` | `routers/aiRoute.js` | `2b4e8378` | `4da28469` |
| 17 | `account-people-truth` | `controllers/UserController.js` | `65885209` | `fbf01b0c` |
| 18 | `c7-delete-keeps-routing` — **Step 5b** | `controllers/UserController.js` | `fbf01b0c` | `739699b9` |
| 18a | **`c6b/patch_c6b_user_controller.py`** — Step 7, new in phase 7 | `controllers/UserController.js` | `739699b9` | `1accce1e` |
| 18b | **`c6b/patch_c6b_person_delete_routing.py`** — Step 7, LAST of the three | `controllers/UserController.js` | `1accce1e` | `4f182a38` |
| 19 | `c14-reserved-role-names` | `controllers/Roles/index.js` | `009cd40e` | `522d413c` |
| 20 | internal auth — **default-api SENDS** | `services/TenantApiService.js` | `ede89c45` (after c2) | `2d75e283` |
| 20a | `c2-recordings-scope` reach cache — **22 Sep follow-up**, after row 20 | `services/RecordingScopeService.js` | `62cc05ee` (as c2 installs it) | `561dc40f` |
| 21 | `c5-settings-resolver` | `middlewares/CompanyPolicyLock.js` | `90de325b` | `6a9e3864` |
| 22 | `c5` did-caller-id | `controllers/DID/DidController.js` | `dc6853b4` | `2e43cf0e` |
| 23 | `c5-apply-scope` | `routers/companySelfRoute.js` | `2a2fee1f` | `28421080` |
| 24 | `c6` did-controller | `controllers/DID/DidController.js` | `2e43cf0e` | `0e895ba5` |
| 25 | `c6` didww-own | `controllers/DID/DidwwControllerOwn.js` | `30cf31b3` | `fcfd19b8` |
| 26 | `c6` didww-provider | `controllers/DID/DidwwController.js` | `506e597b` | `f3e6128f` |
| 27 | `c6` person-purge | `services/DeletedUserService.js` | `5aa482d1` | `58f43077` |
| 28 | `c10` voicemail pin policy | `middlewares/VoicemailPinPolicy.js` | `770c8580` | `23e19702` |
| 29 | `c10` retention sweep | `services/RetentionSweepService.js` | `a5a6899d` | `f0ab7a38` |
| 30 | `c6` queue retention (after C10) | `services/RetentionSweepService.js` | `f0ab7a38` | `7a7b6567` |
| 31 | `c10` listen grant — **SKIPPED-BY-DESIGN in Stage 1**, see below | `routers/mediaRoute.js` | `b00e2893` | `c6c9abae` |
| 32 | `c10-voicemail-access` | `routers/mediaRoute.js` | `c6c9abae` | `731ffd59` |
| 32 | (same package, same run) | `routers/tenantRoute.js` | `2431c607` | `8abe4a6e` |
| 32 | (same package, same run) | `controllers/SitePolicyController.js` | `e0623832` | `8af1e00e` |
| 32s | **`c10-voicemail-access` at the STAGE 1 position**, row 31 skipped | `routers/mediaRoute.js` | `b00e2893` | **`f1f503c2`** |
| 33 | `c6` CommonHelper release — **LAST** | `helpers/CommonHelper.js` | `5b4c2de0` | `4af116a3` |
| 34 | `c6` CronController purge — **LAST** | `controllers/CronController.js` | `1b62a0ce` | `4482affe` |
| 35 | `c12-service-half` | `controllers/UserController.js` | `4f182a38` | `b0cc3ed9` |
| 36 | `c2-recordings-scope` (tenant-api) | `tenant-api routers/api.js` | `aeb73dda` | `edba087d` |
| 37 | `c10-voicemail-access` (tenant-api) | `tenant-api repositories/CallListRepository.js` | `a9e890a5` | `cf00986c` |
| 38 | internal auth — **tenant-api REQUIRES** | `tenant-api middlewares/TenantAuthMiddleware.js` | `c705f617` | `95f00ee7` |
| 36–38 | **the SAME three rungs from the SECOND tenant base** — see §2.2 | — | — | — |
| 39 | `crm-integration-api` owner scope | `crm dist/src/index.js` | `7039913a` | `19220599` |
| 40 | `crm-integration-api` integration health | `crm dist/src/index.js` | `19220599` | `71004832` |
| 41 | **`person-office-transfer` — step 9b, new in phase 4** | `routers/userRoute.js` | `2d113c9e` (after `account-people-truth`) | `d3813123` |
| 42 | **e20 default socket internal sender — step 4, new in phase 8** | `services/SocketApiService.js` | `c2123609` | `ae6fa548` |
| 43 | **e24 default private-call dual secret — step 4, new in phase 8** | `middlewares/PrivateCallAuth.js` | `6834e0a3` | `e98d438e` |
| 44 | **e25 tenant private-call dual secret — step 4, new in phase 8** | `tenant-api middlewares/PrivateCallAuth.js` | `4b26650c` | `a143462d` |

**Rows 42 onwards are the socket-api, esl-manager and log-fix ladders**, and
they are in **§2.1** rather than in this table because they are a different
service each and, for socket-api, a redacted replica whose md5s are not the live
ones. The same run produces them: §1b `e09 → e30`, §1c `e10 → e19`, §1d `e28`
and `e29`.

Also proved in the same run: every dry run leaves the **whole-tree** fingerprint
unchanged; `node --check` passes on every patched `.js`; the fully patched tree
passes `c1-guard-dist`'s module-load and symbol harness (an unknown guard key
throws at **module load**, so that check is run on the finished tree, never per
package); and all rollbacks exit 0 in exact reverse. The current counts are in
the RESULT block the script prints; this document quotes them in §0.

### Rows 18, 18a and 18b — the collision that stopped Stage 1, and the fix

**Added 22 September 2026, on deploy day.** Rows 18a and 18b are new. The two
c6b rungs were in `scripts/prove-deploy-chains.sh` but in the OTHER order
(c6b/user, then C7), with `-` for every expected md5 — so the script asserted
neither end of any of the three hops and this table never carried them at all.
That is why nobody could see that `c7-delete-keeps-routing` accepted only bytes
with `patch_c6b_user_controller.py` already applied while
`patch_c6b_user_controller.py` accepted only bytes without it. No single
ordering satisfies both. Stage 1 stopped at Step 5b with C7 exiting 3.

**The order is RC2 §3's: C7 at Step 5b, both c6b rungs at Step 7.** Both
accepted sets were re-cut to it, and **no anchor was re-cut**: C7's anchor
block (the delete block) and c6b/user's five anchors (the require line,
`update-caller-id`, `update-status` and the two bulk-role sites) are disjoint
regions of the file, each still matching by content exactly once either way
round. The two orders converge on the same `1accce1e`, which is why
`c6b/person-delete-routing`'s pins did not move at all —
`docs/DEPLOY-DAY-PREP-2026-09-22.md` §4b's `1accce1e` was the post-**c6b/user**
number, not C7's own output, and is corrected there.

All three hops now assert **both** ends, and the run adds one in-place control:
c6b/user is driven against the replica while it still holds `fbf01b0c` — the
bytes 181 is on today — and must exit **3**, move no byte and name C7 in its
refusal. `backend-patches/default-api/tests/pin-set-order-consistency.test.cjs`
(in `npm run test:core`) derives the same check from the patchers' own pin sets
plus the ORDER table, and keeps the pre-fix sets as the control that must still
be reported as a contradiction.

### Rows 14a–14c and 42–44 — the packages this table did not know it was missing

**Added 22 September 2026, phase 8, and this is the second structural defect of
the day.** `d6-menu-delete-keeps-routing` is in RC2 §3 Step 5c. It writes
**two** live controllers. Neither had a row here, `scripts/prove-deploy-chains.sh`
never ran it, and the proof was green **because it had no row to fail** — it
had never visited either file. On 181 the deployer applied d6 at Step 5c to the
pristine `TenantController.js`, producing `ba9bf891`, a position the ORDER
stopped producing the moment `contact-center-authz`'s default-api half was
named at Step 3. `ba9bf891` is in **no** accepted set and must not be added to
one; the remedy is in RC2 §3 Step 5c.

The same check found four more: `d7-queue-delete-cleanup` (Step 5c, one
controller and three installed files, no row for any), **e20** — the rung the
whole socket chain depends on, because default-api mints the identity socket-api
reads — and **e24/e25**, the two halves of the dual-secret `PrivateCallAuth`
that must land before the rotation. All five are rows now.

**How it is prevented rather than corrected.** `docs/deploy-order.json` is the
ORDER as data, one entry per package, with the live files each one writes —
and that file list is **derived from each patcher's own source** by
`scripts/derive-patcher-targets.cjs`, never read off this document, because
this document is the thing being checked. §5c of the proof script fails the run
if a package in the ORDER was never driven, or if a live file a patcher writes
has no ladder row of its own. A row belonging to **another** package no longer
answers for a missing one: two packages write `TenantController.js`, and that
is exactly how the gap hid. `tests/deploy-order-matches-rc2-test.cjs`, in the
core gate, compares `deploy-order.json` with RC2 §3 in both directions.

Nine packages in the ORDER **cannot** be replayed offline — three migrations,
the two MySQL steps of `audit-outcome`, C12's migrations and reports, the two
C12 switch hops and `contact-center-authz`'s socket half. Each one says why in
writing, the count is asserted, and the run prints the list. That is a named
and counted gap, not an invisible one.

### Row 12a — the row that was not here, and the outage that came of it

**Added 22 September 2026, after the incident.**

`routers/campaignRoute.js` is the sixth of the six files `contact-center-authz`
writes, and until now it had no row of its own — it was declared `also_written`
in `docs/deploy-order.json` and its produced bytes were never measured or
published anywhere. It now has one, because a file whose output nobody has
measured is a file nobody can check.

**What went wrong.** `patch_queue_scope_guard.py` inserted the guard's `require`
after the LAST top-level `require` in the file. `campaignRoute.js` has two of
them *below* its routes, under a "compliance/report added 2026-09-06" comment.
The emitted file therefore read `WorkdayPermissionGuard_1` at line 86 and only
defined it at line 134 — a temporal dead zone. The file parses, so `node
--check` passed and the package's dry run passed. `pm2 reload default-api` at
**13:04:42** loaded it:

```
ReferenceError: Cannot access 'WorkdayPermissionGuard_1' before initialization
    at Object.<anonymous> (dist/routers/campaignRoute.js:86:119)
```

default-api crash-looped, restarts **183 → 226**, and the API did not answer for
about **70 seconds**. The deployer restored the file from this patcher's own
backup (`campaignRoute.js.bak-queuescope-20260922-125458`, md5 `f3cf7e79`) and
reloaded at **13:05:31**, pid 2238253, stable.

**What is fixed.** The anchor is now the last top-level `require` *above the
first route*, and the patcher reads the finished text back and refuses unless
the define precedes every use. The other three router files are unaffected —
their last require was already above their first route, so their published md5s
are unchanged. The produced bytes were measured twice and agree: once from the
07:58 pre-deploy closure this ladder is pinned against, once from a replica of
181's 13:13 bytes. **`f3cf7e79` → `2fb8b499`.**

**And a gate, because a pin would not have caught this.** `node --check` cannot
see a temporal dead zone; only loading the module can.
`scripts/module-load-gate.cjs` requires every router the app mounts and every
file the ORDER names, with the npm boundary stubbed, and fails on any throw.
`prove-deploy-chains.sh` §4b runs it on the fully patched replica, with a
planted-dead-zone control that must fail. Run against the exact 13:04 bytes
(rebuilt from the pre-fix patcher at branch tip `642f9fde`, md5 `7d6bd900`), it
exits 1 with the error above; `node --check` on the same file exits 0.

**Where 181 is, as of 13:13 UTC on 22 September.** Hop 2 is applied to **five**
of its six files and `campaignRoute.js` is pristine at `f3cf7e79`. Re-running
the patcher there is a no-op on the five and writes only the sixth: its
idempotence is decided per file and printed as a plan before anything is
written.

### Rows 12, 13 and 31 — the two corrections made on deploy day

**Added 22 September 2026.**

**Rows 12 and 13 are the right way round, and RC2 §3 was the document that was
wrong.** Row 12 (`contact-center-authz` queue-scope guard) goes on
`routers/tenantRoute.js` before row 13 (e13 `tenant-report-permission`). That is
not only this table's opinion: `patch_queue_scope_guard.py`'s pin says *"this
package is FIRST on this file in the order"*, and its
`SUCCESSOR_MARKERS_READ_ONLY` lists `MCM_REPORT_PERMISSION_V1` as a successor.
RC2 §3 Step 3 named nine `c1-guard-dist` rungs and **not** the two
`contact-center-authz` default-api patchers, so the deployer ran e13 on the
pristine file and 181 is on `e1edd175`, a position this ladder cannot produce.
RC2 §3 Step 3 now names them, and carries the three-command remedy. `e1edd175`
was added to **no** accepted set; `c10-voicemail-access` carries it in an
`OFF_ORDER` table that refuses it and prints the remedy. The script proves this:
it reproduces `e1edd175` from the pristine bytes on a copy and then requires
**both** packages to refuse it, cc-authz with exit 3 and the word ORDERING.

**Row 31 is skipped in Stage 1.** `c10-voicemail-levels`' listen-grant is a bare
`RequirePermission` with no `scopeMode()` and no `*_ENFORCE` variable, asking
for `voicemail.action.mailbox_listen`, which is in **0** role trees on 181
(positive control on the same query: `%reports%` = 24). Applying it refuses every
voicemail playback for every customer, and only the sandbox-only role migration
mints the key. RC2 §3 Step 8 carries the precondition to un-skip it and the
route-by-route table showing that `c10-voicemail-access` guards the same route
report-first, so nothing is unguarded. The ladder still proves row 31 — the
skip must not need a re-cut to undo — and row 32s proves the position the skip
actually creates, on a separate copy taken just before row 31 runs.

### Two preconditions that govern steps in this table (AUDIT D-A11)

Both were written down only in `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`, and
this is the document a developer opens for the byte detail. RC2:195-196 claims
the two "disagree with nothing"; on these two points this one was silent, which
is not the same thing. Repeated here so the step and its condition are in one
place.

**Step 13, `e13 tenant-report-permission`.** Installing it is safe. FLIPPING it
to enforce is not: the call-report routes would then refuse most of the **4,108
non-owner users**, because the permission key it asks for resolves in no seeded
role tree until the per-company role-tree migration has run — and the owner has
ruled that migration out on 181 (sandbox only). So: apply the step, leave the
switch on `report`, and do not flip it until that migration has landed
somewhere it is allowed to land. RC2:423-431 is the longer version.

**Step 0, `audit-outcome`.** It is **Step 0 of the whole release**, not a file
that "needs no ordering beyond its own phase" — nothing records a refusal
before it, so every guard deployed ahead of it refuses silently. §4 of this
document previously filed it under the one-package files; that was wrong and is
corrected there. Its own MySQL migration is 0.1 and must precede the files at
0.2. `c1-role-model` and `c1-settings-privilege` both name it step 0.
`apply-audit-outcome-columns.sh` **cannot be piped over ssh** — its S0-6 guard
needs `BASH_SOURCE`, so copy the file to the host and run it there.
`scripts/prove-deploy-chains.sh` does **not** exercise Step 0, and says so
rather than implying coverage it has not got.

---

## What replaying it found, and what was changed

Five things no per-package test could see. Each is a change in this release.

### 1. A genuine ANCHOR COLLISION on `mediaRoute.js` (c2 → c10 listen-grant)

`c2-recordings-scope` splices
`/*MCM_RECORDING_SCOPE_V1*/ (0, RecordingScopeGuard_1.RecordingScopeGuard)("play"), `
into the **exact line** `c10-voicemail-levels`'s listen-grant anchors on. In the
documented order c10 therefore aborted with "anchor not found", and its md5 pin
named only the pristine file, so it never got that far.

**Fixed in the LATER package**, as the rule requires. `patch_default_api_
voicemail_listen_grant.py` now carries `ROUTE_SHAPES`: the route anchor in both
shapes, each named for the position it belongs to, and **exactly one** must
match — zero means the file moved for another reason, two would mean the route
is duplicated. Its md5 pin is a set of the same two positions, with
`--accept-md5` for one run.

### 2. Pins that were photographs of files that had already moved

| Package | Was | Now |
|---|---|---|
| `c10` listen grant | `460c4100` only | `{460c4100 live, b00e2893 after c2}` |
| `c6` queue retention | `f2349267` and C10 rules `442e9d25` | both, **plus** `f0ab7a38` and `79877592` — C10's audit fixes changed what its patcher writes |
| `c10-voicemail-access` mediaRoute | 3 positions | **+ `c6c9abae`**, after c2 AND c10 listen-grant |
| `c10-voicemail-access` tenantRoute | 2 positions | **+ `2431c607`**, after cc-authz AND e13 |
| `c12-service-half` callQueueRoute | `e409dee0` only | **+ `9e4e6dda`**, after e04 and cc-authz |
| `c12-service-half` DeletedUserService | `5aa482d1` only | **+ `58f43077`**, after c6 person-purge |
| `c12-service-half` UserController | `b346ec06` only | **+ `739699b9`** and **+ `4f182a38`** — after D-1, account-people-truth and c7, and again after both c6b rungs |

`c12-service-half` now also records in its state file the md5 that was
**actually** there, not the pin, so a rollback verifies the backup whichever
position it ran at. `_patchkit` (all seven C6 patchers) takes one hex or a
`{hex: why}` map. No pin was replaced; every historical hash is still named.

### 3. D-1 and the AuthController chain now refuse symmetrically

`c1-settings-privilege/apply-settings-privilege.sh` hard-refused, while
`c1-guard-dist`'s steps 6 and 7 were advisory on the same file. Now:

- D-1 takes `--root <dist>` (a replica rehearsal is a flag, not an env var),
  pins as a SET with `--accept-md5`, and exits **3**, not 1.
- Its refusal reads **differently** for the two different mistakes. A file
  carrying `MCM_C2_MONITOR_CLAIMS_V1` or `MCM_MA4_LOGOUT_SELF_ONLY_V1` gets
  *"This is an ORDERING mistake, not a stale patcher … Do NOT regenerate this
  patcher"*, naming the step to roll back. A file with no later marker gets
  *"re-cut the pin as a SET"*. Tested both ways, with a control.
- Steps 6 and 7 gained `require_md5` naming every AuthController position
  measured today (`52f2989a`, `c8c98ee6`, `cea078b9`, `2013a821`), so the wrong
  order refuses from that side too.
- D-1's rollback is **two-phase**: every backup and marker verified, nothing
  moved unless all verify. Destroying one backup now refuses the whole rollback
  and leaves both controllers alone.

### 4. `patch_tenant_client_auth_header.py` had no rollback at all

It wrote three files with no `node --check` and no undo, so "roll everything
back" could never reach the bytes it started from. It now parses every
candidate **before writing any**, and ships a two-phase rollback.

### 5. C6's shared `governedWriteGuard.js` was never removed

Seven C6 patchers install it and none could remove it without breaking the
others. The **last one out** now takes it, once no `MCM_C6_` marker is left on
the tree — read from the files, not from a note.

### 6. The C4/C13 CLI trap is fixed, not just documented

Both took the target as the first argument that did not start with `--`, so
`--accept-md5 <hex> <file>` made the **hex** the target and aborted with
"not found: <hex>". Both now consume a value-taking flag's value.
`backend-patches/switch/test_target_argument_order.py` drives both patchers in
**both** orders against today's live bytes; a missing target is its control, and
the pre-fix parser fails it. It is in `npm run test:core`.

---

## 1. `/opt/fs-xml-api-1.2.5/dialplan_service.py` — six packages · PROVEN

Unchanged from the previous release and re-proved in this one.
`systemctl restart fs-xml-api`, **once, after the last hop.**

| # | Package | Entry point | md5 expected before | md5 produced |
|---|---|---|---|---|
| 0 | — | live on 181 | — | `22be9170` |
| 1 | `switch/c4-office-hours-resolved` | `patch_office_hours_resolved.py <file> --apply` | `390acb43`, **`22be9170`** | `871cb888` |
| 2 | `switch/c13-open-closed-routing` | `patch_routing_options.py <file> --apply` | `38cbc837`, **`871cb888`** | `4fee6366` |
| 3 | `switch/c14-switch-policy-parity` | `patch_switch_policy_parity.py --root <dir> --apply` | `4fee6366` | `688521d7` |
| **3.5** | `c10-voicemail-levels` group mailbox | `patch_fs_xml_api_group_mailbox.py --root <dir> --apply` | `22be9170` pinned, **`688521d7` via `--accept-md5`** | `996deef8` |
| 4 | `fs-xml-api/c12-caller-id-name` | `apply-c12-caller-id-name.py --target <file> --apply` | anchor-matched, **no pin** | `f3d8c2f8` |
| 5 | `fs-xml-api/c12-room-operators` | `apply-c12-room-operators.py --target <file> --apply` | anchor-matched, **no pin** | `477f0b95` |

Hop 3.5 also installs `group_mailbox.py`, md5 `5ba26a208410abab84eed735f340877c`.

### Hop 6 — a DIFFERENT file, on default-api, and it goes LAST of the C13 work

AUDIT D-A10. `default-api/c13-routing-options` was named in the deploy order and
**nowhere in this document or in the proof script**, so a developer following
the byte detail finished the chain above and never ran it. It is now hop 6 and
`scripts/prove-deploy-chains.sh` §5b proves it.

| # | Package | File | Entry point | md5 before | md5 produced |
|---|---|---|---|---|---|
| 6 | `default-api/c13-routing-options` | `/var/www/prod/default-api/dist/services/policyRegistry.js` | `node patch-dist-routing-options.cjs <file> --apply` | `58ffc7c9` | `cde344f5` |

Marker: `"routing_options"` on `OFFICE_POLICY_CONTRACTS.operational_hours`, plus
`capabilities: { routing_options: true }`.

> **It goes AFTER hops 1–5, and the reason is not cosmetic.** This hop is what
> tells the three office-policy editors the field is really read. Run it BEFORE
> the switch reads the key and three honest read-only previews become three
> inert controls. Leave it out and the office API refuses `routing_options`
> with a **400 before the transaction opens**, so the whole C13 lane is dead on
> the website while the switch half looks deployed.

> **Restart:** this is default-api, not fs-xml-api. It needs default-api's own
> restart, not the single `systemctl restart fs-xml-api` above.

Rollback: `node patch-dist-routing-options.cjs <file> --rollback` — it verifies
the backup's md5 and refuses a restored file that still carries the marker.

**Markers**, in order: `MCM_C4_OFFICE_HOURS` · `MCM_C13_ROUTING_OPTIONS` ·
`MCM_C14_SWITCH_POLICY_PARITY` · `MCM_C10_GROUP_MAILBOX` · the C12
caller-ID-name marker · the C12 room-members marker.

> **C10 goes at 3.5, not last**, and its patcher enforces it (exit 3 without
> `MCM_C14_SWITCH_POLICY_PARITY`): C14's edit 3 puts the `voicemail` key on the
> department record. An earlier ordering measured `9f878eb3` with C10 last;
> **that number is superseded.**

> **The two C12 post-md5s in their own READMEs are wrong for this chain.** They
> were measured without C10 in front. Neither package pins an md5 at apply, so
> nothing refuses over it. It is a documentation correction, and the READMEs
> still carry the old numbers.

> **Rolling C10 back needs the PREVIOUS step's post-md5**, not the current one.

**The order is enforced by the packages, not by this document.** With a pristine
file, `c13 --check` exits **3** ("C4's marker is absent") and `c14 --check`
exits **3** naming both missing predecessors. Both refusals were exercised.

`backend-patches/c10-voicemail-levels/exercise/run-switch-chain.sh` reproduces
hops 1–3.5 independently, and `scripts/prove-deploy-chains.sh` §5 runs it.

### 1a. DATED SECOND BASE — 23 September 2026, after S8-2 (`69b9ca1d`)

Section 8's S8-2 deploy rewrote the live router at 12:35:45 on 23 Sep 2026
(`MCM_RECORDING_NOTICE_ASYNC` x2, fs-xml-api restarted 12:35:56). A read-only
copy is committed at
`backend-patches/live-bytes-181/20260923T1330Z/opt/fs-xml-api-1.2.5/dialplan_service.py`,
md5 `69b9ca1d144406ed910f73a1755da0c0`, 311,269 bytes. The table above is the
**21 September base and stays as history** — nothing about it is wrong, it is
just no longer what is on 181. This is a second, dated base for the same six
packages, not a replacement of the first.

All six packages were re-run against this base, in the documented order, each
on the previous one's output. **Every anchor still matched exactly the
documented number of times — all six are PIN-ONLY on this base.** No dialplan
text S8-2 touched overlaps any of the six packages' anchors.

| # | Package | Entry point | md5 before | md5 produced |
|---|---|---|---|---|
| 0 | — | live on 181, 23 Sep 13:30 read | — | `69b9ca1d144406ed910f73a1755da0c0` |
| 1 | `switch/c4-office-hours-resolved` | `patch_office_hours_resolved.py <file> --apply --accept-md5 69b9ca1d...` | `69b9ca1d144406ed910f73a1755da0c0` | `bf9ddb871fb049181b7df631a59bf788` |
| 2 | `switch/c13-open-closed-routing` | `patch_routing_options.py <file> --apply --accept-md5 bf9ddb87...` | `bf9ddb871fb049181b7df631a59bf788` | `165470a717e65155eba650f839153e5b` |
| 3 | `switch/c14-switch-policy-parity` | `patch_switch_policy_parity.py --root <dir> --apply --accept-md5 165470a7...` | `165470a717e65155eba650f839153e5b` | `39e302a36d06c276309f4bce43464de5` |
| **3.5** | `c10-voicemail-levels` group mailbox | `patch_fs_xml_api_group_mailbox.py --root <dir> --apply --accept-md5 39e302a3...` | `39e302a36d06c276309f4bce43464de5` | `66b01c614799065be3bc5e003bb4b804` |
| 4 | `fs-xml-api/c12-caller-id-name` | `apply-c12-caller-id-name.py --target <file> --apply` | anchor-matched, no pin | `a3aa955c3efbe4cc899db741f6889307` |
| 5 | `fs-xml-api/c12-room-operators` | `apply-c12-room-operators.py --target <file> --apply` | anchor-matched, no pin | `17ebc9121fc1a6817864fb111f89fbb5` |
| **6** | **`switch/caller-id-policy`** — CA-B2/CA-Q10, new 24 Sep 2026 | `patch_caller_id_policy.py --root <dir> --apply --accept-md5 17ebc912...` | `17ebc9121fc1a6817864fb111f89fbb5` | `a4a70acb3f78c45e77a3da9b6cf5ab63` |

Hop 3.5 still installs `group_mailbox.py`, md5 `5ba26a208410abab84eed735f340877c`
(unchanged — it is a fresh file, not derived from the router's bytes). Hop 6
installs no sibling file; it edits `dialplan_service.py` only.

**Row 5's output is what is live on 181 right now.** CA-D4 (PROGRAM-BOARD)
records Stage 3 (hops 1–5) deployed 23 Sep 14:13:19 UTC. Read read-only from
104.194.8.181 again on 24 Sep ~06:41 UTC while building hop 6: md5 still
`17ebc9121fc1a6817864fb111f89fbb5`, file mtime unchanged at 14:12:40 UTC 23
Sep, process pid 4052165 started 14:13:18 UTC (18 s after the file — the
running process serves these bytes). Nothing has moved since Stage 3.

`python3 -m py_compile` passes on the router at every hop, including the final,
fully-chained file. `scripts/prove-deploy-chains.sh` §5 now runs this base by
default (`run-switch-chain.sh` picks the **newest** dated
`live-bytes-181/*/opt/fs-xml-api-1.2.5/dialplan_service.py` on disk, same rule
the script already uses for the other services; `MCM_SWITCH_LIVE_SRC` overrides
it), applies all seven packages, then **rolls all seven back in exact reverse**
(6 → 5 → 4 → 3.5 → 3 → 2 → 1) and asserts the file is back to `69b9ca1d`
byte-for-byte. That run is what `LADDER RESTORED to base: yes` in
`switch-chain.log` proves.

**No new dated `live-bytes-181/` snapshot was added for the 24 Sep read.**
`run-switch-chain.sh` picks the *newest* dated copy as its base, and 181's
current bytes are already the hop-5 OUTPUT (Stage 3 is live) — pointing the
ladder's base at them would make hops 1–5 permanent no-ops (marker already
present, nothing to roll back) and silently stop exercising them. The existing
`20260923T1330Z` (pre-Stage-3) copy stays the base so hops 1–5 keep applying
and rolling back for real; the 24 Sep read is recorded here as prose evidence
that 181 has not moved, not as a new snapshot directory.

**Hop 6's own rule for "office/group" and "own":** `company_owns_did` (the
same ownership test `display_number`'s `R` rule and the campaign caller-ID
override already use — a `did_numbers` row for this company) is "office/group
number"; `users.caller_id` — the column `build_user_dialplan` itself reads
first, before any fallback — is "own". No `users.caller_id` on the person
means nothing to fall back to, so the office/group check is skipped rather
than forced; the hidden check needs no own-DID at all, since dropping the
BLANK rule reveals whatever the number already resolved to.

**A bug found and fixed doing this**: `c14`'s `--rollback` did not accept
`--accept-md5`, unlike `c4`, `c13` and `c10`'s. Its `KNOWN_GOOD_MD5S` was a
single hardcoded tuple, so a hop applied against ANY re-cut base (this one
included) could never be rolled back through the patcher's own `--rollback` —
it refused every backup whose md5 was not the original 21-Sep pin
(`4fee6366...`), exit 3, even though the backup was exactly the file this
patcher itself had just replaced. Fixed in
`backend-patches/switch/c14-switch-policy-parity/patch_switch_policy_parity.py`:
`rollback()` now takes the same `--accept-md5` escape hatch its siblings have.
`test_patcher_contract.py` and `test_switch_policy_parity.py` (110 checks, both
files unmodified elsewhere) still pass, exit 0.

---

## 2. `socket-api/dist/src/index.js` — the WHOLE ladder is replayed, e09 → e30

Live today `93518945…`, written at 14:03:35 by a session that is not this one,
and **running** (pm2 started 0.27 s after the file).

| # | Package / step | State |
|---|---|---|
| 1 | `c1-guard-dist` step 8 — `apply-socket-monitor-scope.sh` (e09) | **now pinned**, `93518945` → `0e459ea4` |
| 2 | `c1-guard-dist` — `apply-socket-hangup-identity.sh` (e14) | **being revised** |
| 3 | `contact-center-authz` — `patch_socket_monitor_authz.py` | no pin |

**e09 is proven on today's bytes.** It was anchor-only, so it would have applied
to bytes nobody in this programme had read; it now names **both** bases in
`require_md5` — the 15 Sep replica `89a61bd6` and 181's 21 Sep `93518945` — and
`run-lifecycle.sh` drives it through check, apply, re-apply, rollback and a
foreign tree against today's bytes. A trailing comment that breaks no anchor is
refused exit 3, with a control that the same tree without it is accepted.
243 → 279 checks, none failing.

**PHASE 5: all three lanes are now merged, and this paragraph used to say they
were not.** `security/transcript-loop-tenant-proof-20260921` (`3dde00a9`) —
which the previous revision of this document named **nowhere at all**, an
omission the final release audit picked up — contains
`security/call-control-tenant-proof-20260921` (`901c6289`) and the revised
hang-up **V2** (`3de48220`), and it is merged.
`security/internal-secret-rotation-ready-20260921` (`138b5c50`) is merged after
it and brings e22–e25.

The socket-api and esl-manager ladders are therefore:

| Service | Ladder, in deploy order |
|---|---|
| default-api | **e20 socket internal sender FIRST** — it mints the identity the others read |
| `socket-api/dist/src/index.js` | e09 → e14 **V2** → e16 → e18 → **e31** → e21 → e22 → e23 → e26 → e27 → e30 |
| `esl-manager/lib/index.js` | e10 → e15 **V2** → e17 → e19 |
| chat-api, default-api | e28, e29 — the two D-R2 log fixes, BEFORE the rotation |
| default-api, tenant-api | e24, e25 — dual-secret `PrivateCallAuth`, BEFORE the rotation |

### 2.1 · The ladders as bytes, exactly as today's run prints them

`bash scripts/prove-deploy-chains.sh <work-dir>` — **669 checks, 0 failed, 64
rollbacks in exact reverse.** These are the eight-character prefixes the run
emits under `THE LADDER`.

**socket-api — `src/index.js`. Every md5 here is a REDACTED md5** (see the note
below); the ladder starts on `22228aaa`, not on the live `93518945`.

| Rung | Patcher | Before | After |
|---|---|---|---|
| e09 | `apply-socket-monitor-scope.sh` | `22228aaa` | `e6dcc452` |
| e14 V2 | `apply-socket-hangup-identity.sh` | `e6dcc452` | `bfaeb7a0` |
| e16 | `apply-socket-callctl-identity.sh` | `bfaeb7a0` | `9355ece3` |
| e18 | `apply-socket-transcript-identity.sh` | `9355ece3` | `e2df35f7` |


> **Twins, 24 Sep:** every socket-api ladder value has two md5s — the one on the committed **redacted** replica (259-byte placeholder for the internal secret), which is what this table prints, and the one on the **live** file. Pairs measured on 181 on 23–24 Sep: e18's output `e2df35f7` redacted = **`176612e0` live**; e31's output `1b629677` redacted = **`337429be` live** (reproduced locally on the unredacted base; e21's pin set names both). **On deploy day compare against the LIVE twin.** (A first version of this note paired the values wrongly; corrected 24 Sep 08:3x.)
| **e31** | `apply-socket-incall-audit.sh` (24 Sep 2026) | `e2df35f7` | `1b629677` (redacted) / **`337429be` LIVE** |
| e21 | `apply-socket-internal-call-auth.sh` | `1b629677` | `6cd81c9e` |
| e22 | `apply-socket-internal-secret-source.sh` | `6cd81c9e` | `24b366a4` |
| e23 | `apply-socket-transcribe-login.sh` | `24b366a4` | `0cc86c4b` |
| **e26** | `apply-socket-relay-field-allowlist.sh` | `0cc86c4b` | `0f9a115c` |
| **e27** | `apply-socket-internal-gate-fail-closed.sh` | `0f9a115c` | `21d8f6fa` |
| **e30** | `apply-socket-transcribe-login-removed.sh` | `21d8f6fa` | `d349a295` |

e21 through e30's md5s above moved on 24 Sep 2026 because e31 now sits between
e18 and e21 — the edits themselves are unchanged, only what precedes them in
the file. Every `require_md5` was re-measured for real (not derived) and the
pre-24-Sep values are kept in each edit's `require_md5_notes` as history, not
as accepted bases. See `backend-patches/c1-guard-dist/edits/e31_socket_incall_audit.py`.

**esl-manager — `lib/index.js`.** This replica carries no secret and is not
redacted, so these are the live md5s.

| Rung | Patcher | Before | After |
|---|---|---|---|
| e10 | `apply-esl-monitor-reach.sh` | `1d1c58dc` | `0bb599e1` |
| e15 V2 | `apply-esl-hangup-tenant.sh` | `0bb599e1` | `6e3aa236` |
| e17 | `apply-esl-callctl-tenant.sh` | `6e3aa236` | `07109d3b` |
| e19 | `apply-esl-transcript-tenant.sh` | `07109d3b` | `ae79d7df` |

**The two D-R2 log fixes (§1d), on the 00:00 22 Sep read of 181.** Different
services, different files, and neither chains on anything — but both must land
**before** the rotation, or the new credential goes into the same two
world-readable pm2 logs within hours.

| Rung | Service · file | Before | After |
|---|---|---|---|
| **e28** | chat-api · `src/index.js` | `86e33cf1` | `ced118cd` |
| **e29** | default-api · `services/SecurityAlertApiService.js` | `e3149d65` | `8e32e4b5` |

**What is proven, and where, said exactly.**
`backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` (in the core gate)
drives every rung through check, apply, re-apply, rollback, a foreign tree and
its chain pin. `scripts/prove-deploy-chains.sh` replays **both** ladders as real
byte ladders — §1b socket-api, §1c esl-manager, §1d the two log fixes — and then
rolls all 59 hops back in exact reverse, checking every original file is back
byte for byte and that nothing is left behind.

> **CORRECTED 22 Sep 2026.** A previous revision of this section said the script
> "cannot replay the socket ladder" and proved "the opposite": that every rung
> refuses the committed replica. That stopped being true when the replicas were
> redacted with a **same-length** placeholder and each edit began naming **both**
> generations in `require_md5` — the live bytes the patcher must accept on 181
> and the redacted replica the harness patches. Nothing is relaxed by replaying
> it. The ladder above is the redacted one; the live one differs only in the
> starting bytes. See `docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md`.

**The order refusal is the control for both ladders.** A ladder that applies in
any order proves nothing about order, so §1b runs e21 **and** e30 against an
unpatched replica: each must exit 3 and write not one byte. e30 is the rung with
the most to chain on, which is why it is the second control.

> **`HANGUP_IDENTITY_ENFORCE` is no longer blocked on the website — but the
> website must be DEPLOYED FIRST.** `build/call-control-refused-ui-20260921` is
> merged into this release: the website now listens for `call-control-refused`
> and `call-hangup-refused` and rolls the optimistic UI back. That code is in
> this RC and is **not on the live site**. Flipping the switch before this RC is
> deployed still means a button that does nothing and says nothing. RC2 §4
> carries the item-by-item honesty.

`contact-center-authz/patch_socket_monitor_authz.py` (hop 3) is the one patcher
in that package RC2 phase 4 left unpinned, for the same reason. Its two
default-api siblings and the shared rollback were brought to the standard.

**Senders before requirers.** Step 8 must come after step 6 (default-api mints
the claim). Without it every scope reads as nothing — noise in `report` mode,
and in `enforce` mode **it refuses every supervisor on the platform**.
`pm2 restart socket-api` after the last hop.

---

## 2.2 · The tenant-api ladder has TWO bases, and both are proven

**Added 22 September 2026, phase 9.** Rows 36–38 above are cut from
`CallListRepository.js` = `018c9bfc`, which is the 07:58 read and the copy the
`c10-voicemail-access` package ships. **That is not what 181 is on.** At
**11:55:26** on 22 September an office developer put a self-only clause on
**one** of that file's **two** identical call-list scope blocks and tenant-api
was restarted, leaving **`c5ed107e`**. The deployer's 14:29 read of 181 is
committed at `backend-patches/live-bytes-181/20260922T1429Z/`.

```
-   if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
+   if ((request && request.self_only === true) || (0, callHistoryFilter_1...
```

That one line is **the whole diff** between the two bases, it is kept **byte
for byte** through every rung, and it is the line `c2-recordings-scope`'s
`LIST_ANCHOR` used to be. The anchor is now the invariant **tail** inside an
`if (` whose head is either empty or that clause; the total across both shapes
must be exactly 2, and each occurrence is rewritten with its own head carried
through unchanged.

**Both sets are named. No hash is deleted** — a dated read is never rewritten
to make a gate green, so the older base stays as a documented position.

| # | Step | Live file | base `018c9bfc` | base **`c5ed107e`** |
|---|---|---|---|---|
| 36 | `c2-recordings-scope` (tenant-api) | `routers/api.js` | `aeb73dda` → `edba087d` | `aeb73dda` → `edba087d` |
| 36 | (same run) | `repositories/CallListRepository.js` | `018c9bfc` → `a9e890a5` | **`c5ed107e` → `553a7345`** |
| 36 | (same run) | `middlewares/TenantAuthMiddleware.js` | `c163590e` → `c705f617` | `c163590e` → `c705f617` |
| 37 | `c10-voicemail-access` (tenant-api) | `repositories/CallListRepository.js` | `a9e890a5` → `cf00986c` | **`553a7345` → `4b5d7d72`** |
| 37 | (same run) | `controllers/VoicemailController.js` | `47e337e9` → `1c0e0a1e` | `47e337e9` → `1c0e0a1e` |
| 38 | internal auth — tenant-api REQUIRES | `middlewares/TenantAuthMiddleware.js` | `c705f617` → `95f00ee7` | `c705f617` → `95f00ee7` |
| 44 | e25 tenant private-call dual secret | `middlewares/PrivateCallAuth.js` | `4b26650c` → `a143462d` | `4b26650c` → `a143462d` |

**Every value in the right-hand column was MEASURED**, by running the real
patchers against a replica of the 14:29 read in `§2b` of
`scripts/prove-deploy-chains.sh`. None was computed by hand. The one the
deploy log of 22 September recorded as *"cannot be computed at all yet"* —
c10's starting position on the second base — is `553a7345`, and it could not be
computed then only because c2 refused on that base.

**§2b also proves, on the second base:** the dry run writes nothing; a second
`--apply` moves no `.js` byte; `node --check` passes on all six files; the
peer's line is present **exactly once** after c2 and **both** call-list blocks
are narrowed; the fully patched tree passes the `tenant-api` module-load gate;
and every rung rolls back in exact reverse to the peer's own bytes, with the
replica byte-for-byte identical to the copy it was built from.

**The order control, with its acceptance beside it.** On a separate copy of the
same base, `c10` first and then `c2` must refuse **exit 3** and move nothing,
printing both accepted bases. Re-running `c2` on the already-patched tree would
have proved nothing: its marker is on the file, so a second run is correctly a
no-op.

**Two defects fixed to get here**, both found by the deployer's 14:29 run:

1. `patch_tenant_api_recording_scope.py` matched one anchor shape, so it refused
   `c5ed107e` with *"an anchor appears 1 times, wanted 2"*.
2. It was **not two-phase**. It installed three `utils/` modules and rewrote
   `TenantAuthMiddleware.js` and `routers/api.js` **before** reading the third
   file, then closed with *"nothing was changed by the failing step"* — true of
   the step, false of the tree. On 181 with `--apply` that would have left
   tenant-api partially patched with no marker on the file that refused. It now
   follows its sibling: phase one checks every pin and every anchor count and
   writes nothing, phase two backs up and writes, all or nothing, and rollback
   is manifest-driven and md5-verified.

`backend-patches/c2-recordings-scope/tests/lifecycle.test.cjs` (163 checks, in
the core gate) drives both bases end to end and makes the **third** and then the
**second** target foreign, requiring every other file's md5 to be exactly what
it was. Run against the patcher as it stood at `3f093a4a` it gives **106 passed,
59 failed**.

---

## 3. `/opt/esl-manager/lib/index.js` — the whole ladder is replayed, e10 → e19

**UPDATED 23 Sep 2026, branch `build/c1-guard-esl-recut-20260923`.** Live
today is `3b77824f70499e575aaccdf566b028fd`, 218,207 bytes, mtime
08:56:44 — a DIFFERENT and NEWER deploy than the `1d1c58dc…`/14:03:32 bytes
this section previously described. That earlier deploy was from another
session on 21 Sep; today's is `codex/multileg-controls-20260922`, read
read-only into `backend-patches/live-bytes-181/20260923T1150Z/`. Both bases are
named below; neither replaces the other. `systemctl show esl-manager` on 181,
23 Sep: `MainPID` started at 11:43:25/26 UTC, AFTER the file's mtime, so the
running process is these bytes — measured, not assumed.

**CA-Q6, 23 Sep 2026, CLOSED.** Two lanes had built protection for the same
function: `build/section-07-switch-patches-20260921` already routes
`removeCallToConf` through its own gated `confMemberControl` (tenant = stamped
domain, current-member check), live on 181 since 22 Sep 11:40 —
`static async removeCallToConf(e){return this.confMemberControl(Object.assign
({},e,{action:"drop"}))}`, with the old ungated body surviving, unreachable,
as `removeCallToConf_UNGATED_DO_NOT_CALL`. e15 (`MCM_HANGUP_TENANT_ESL_V2`)
dropped its own `removeCallToConf` edit rather than add a second gate on the
same function, and gained positive-control anchors that REFUSE unless section
7's gate is on the bundle. e17 and e19 re-measured after.

The measured md5 ladder on today's base, e10 applied first, each hop on the
last (`node --check` passes at every step):

| # | Step | md5 before → after | Result |
|---|---|---|---|
| 1 | `c1-guard-dist` e10 — `apply-esl-monitor-reach.sh` | `3b77824f70499e575aaccdf566b028fd` → `80a34e2ba23e1a6b67307ad1b4d9a29b` | **APPLIES** |
| 2 | `c1-guard-dist` e15 — `apply-esl-hangup-tenant.sh` V2 | `80a34e2ba23e1a6b67307ad1b4d9a29b` → `f3dc9cf212351901e625b9aad8233932` | **APPLIES** |
| 3 | `c1-guard-dist` e17 — `apply-esl-callctl-tenant.sh` | `f3dc9cf212351901e625b9aad8233932` → `f3c89ff3524e7ea0e2616aa396de7844` | **APPLIES** |
| 4 | `c1-guard-dist` e19 — `apply-esl-transcript-tenant.sh` | `f3c89ff3524e7ea0e2616aa396de7844` → `69ce9b99061116dd62e9eb66e8c92fc1` | **APPLIES** |

Rollback runs in exact reverse over all four hops and lands back on
`3b77824f70499e575aaccdf566b028fd` exactly, verified. `find /opt/esl-manager/lib
-newermt "2026-09-23 11:50"` on 181 returns 0 files after the dry runs below,
against a positive control of 1 file (`index.js`) at a 08:00 cutoff.

**CA-Q9, 23 Sep 2026, DECIDED — e19 no longer refuses.** It first refused on
this same base: e19's own Row 9 (`OLD_CONFMEM`, "our tenant proof in front of
the other lane's member decision") also targeted `confMemberControl`, and the
SAME 23 Sep deploy that closed CA-Q6 rewrote that function's body — it no
longer reads `static async confMemberControl(e){const d=__mcmConfCtl.decide(`,
the shape Row 9's anchor was written against; it now reads
`const req=Object.assign({},e,{action:...});const d=__mcmConfCtl.decide(Le(...)
,req)` and already returns before any switch command when `!d.ok`, with one of
its own refusal reasons literally `requester-not-in-conference`. That is the
SAME situation CA-Q6 already settled for `removeCallToConf` - a second gate in
front of a gate that already refuses is a second source of truth for one
decision - so CA-Q9 applies the identical rule: Row 9 is dropped, kept as
positive-control anchors instead (`static async confMemberControl(e){`,
`MCM_CONF_MEMBER_CTL_START`, `requester-not-in-conference` — measured at 2
occurrences, not 1, because e15's own dormant `decideConfRemoval`, kept unused
per CA-Q6, happens to use the same English reason string once more). Every
other anchor in e19 (`OLD_START`, `OLD_DOMAIN`, `OLD_STOP`, `OLD_RESTART`,
`OLD_QUEUE`, the `uuid_audio_stream`/`callcenter_config`/
`ws://localhost:5555 mono 16k`/`sip_h_X-Domain` counts, the negative controls)
was already matching exactly once on today's bytes before this decision, and
still does. `node --check` passes on the result.

The 21/22 Sep bases (`1d1c58dc…`, `0bb599e1…`, `9c308f79…`, etc.) remain in
each edit's `require_md5` as documented history only. e15's positive-control
anchors do not match those bytes — section 7's `removeCallToConf` forward
postdates them — so in practice e10 through e19 can now only be exercised for
real against 23 Sep bytes or later; `scripts/prove-deploy-chains.sh` §1c and
`backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` were both re-pointed
at a copy of today's read
(`backend-patches/c1-guard-dist/live-bytes/20260923-0856/`) for exactly this
reason.

The RC1 field-name clash is reconciled:
`backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh`
applies all three halves to copies of the real live bytes and asserts they meet
on **one** field. It is in the core gate and passes. **Reconciled is not proven
live.** `systemctl restart esl-manager` — it is not in `pm2 list`.

---

## 4. Files only one package touches

51 live files are touched by exactly one package each. Being touched by one
package means no ordering **between packages on that file** — it does not mean
no ordering at all. The notable ones are `middlewares/PermissionGuard.js` and
`controllers/SitePolicyController.js`.

> **CORRECTION (AUDIT D-A11).** `services/AuditLogService.js` and
> `models/CompanyAuditLog.js` (`audit-outcome`) were listed here, which read as
> "no ordering beyond their own phase". That contradicted RC2:198, which makes
> `audit-outcome` **Step 0 of the release**. It is Step 0: nothing records a
> refusal before it, so any guard deployed ahead of it refuses silently and
> leaves no trace. Its migration is 0.1 and precedes its files at 0.2. See the
> note under the ladder in §0.

---

## 5. Things that bite, kept from the previous release

- **`RETENTION_SWEEP_MODE` is `dry-run` on 181** (`.env:107`) and neither C10
  nor C6 changes it. Never run that job by hand and never flip it to `apply` to
  test. Any claim about the retention sweep that does not name
  `RETENTION_SWEEP_MODE` must not be accepted.
- **`settingsResolver.js` is an existence chain, not an md5 chain.**
  `c5-settings-resolver` installs it; `c5-apply-scope` and C6's DidController
  patcher **refuse** without it, and their own tests prove the refusal leaves
  the router untouched.
- **`default-api` must SEND the internal-auth header before `tenant-api`
  REQUIRES it.** In the wrong order every recording and voicemail call across
  the two services 401s. Steps 20 and 38 of the ladder, in that order.
- **Three `--root` shapes are in use and they are not interchangeable**:
  `<dist>` for `c1-guard-dist`, `c2-*`, `c10-voicemail-access` and D-1;
  `<install root>` for `c10-voicemail-levels`, `c5-*` and `c6-*`, which append
  `dist/` themselves; a **positional** path for `account-people-truth`, the two
  internal-auth halves, `c7`, `c14` and the two C12 switch packages.
  `scripts/prove-deploy-chains.sh` prints this table at the top of every run.

---

## What this document does NOT claim

- **`socket-api` and `esl-manager` are NOT PROVEN end to end**, for the reason
  in sections 2 and 3. Their first hops are.
- **Nothing here has been installed, restarted, migrated or backfilled on any
  host.** A patch on disk is not a patch in the running process.
- The live files in section 0 will move again. Re-derive before deploy day:
  `scripts/recut-pins-for-deploy-day.md`, then `bash scripts/prove-deploy-chains.sh`.
