# Hand-patch inventory — the input to W1.2

**Status: CLAIMED.** Measured, not retested by a second party.
**Freshness cutoff: 2026-09-21 09:53 UTC.** Hand-patches are written to this host
daily; anything read after that moment needs re-measuring.

**Host: 181** — `ssh mcm-api-new`, `hostname` prints `reliablesite`, booted
2026-09-05 07:29:39 UTC. This is `104.194.8.181`, the API and switch box.
**Build host: 215** — `134.119.214.215`.

Everything here was read, listed or hashed. Nothing on 181 was written and no
service was restarted.

---

## What W1.2 actually faces

Every hand edit to a running compiled file on 181 leaves a dated
`.bak-<name>-<stamp>` copy beside it. Those backups are the only record that the
edit happened. Counting them across **every live-serving location** — the running
`dist` trees, the `/opt` Python and Node services, the consumer `src` trees and
`/etc/freeswitch`, and excluding the `dist.rollback-*` / `dist.bak-*` folders,
which are old copies rather than running code:

| | |
|---|---|
| Hand-patch backup files in live-serving locations | **905** |
| Distinct stamp families | **659** |
| Families whose source exists (a bundle or staged patch writes that backup name) | **323** |
| **Families with no source anywhere** | **336** |
| **Backup files with no source anywhere** | **424** |
| Date range | **2026-08-03 08:04 → 2026-09-20 06:40** |

The pack counted 516 and named six services. The real figure is 905 across
**41 locations**, and `/opt/fs-xml-api-1.2.5` — 137 backups in 112 families, the
second-largest population on the box — is not mentioned in the pack at all.

## The finding that decides W1.2

The pack says there is no source for the running services. That is half right, and
the half that is wrong matters more.

**There is a backend source repo on 215: `/home/ucaas/UCAAS/mcm-backend`.** It
holds 27 service directories, 63 commits, three branches
(`main`, `sync/215-20260919`, `fix/bnew7-media-log-redaction`), a clean working
tree, and a last commit of 2026-09-20 *"B-NEW-7: media-api logged complete signed
recording URLs"*. `default-api` was imported into it on 2026-09-19 "full history
kept".

**It has no git remote at all.** `git remote -v` returns nothing. So the source of
every backend service this platform runs exists on exactly one disk, with no
backup on GitHub or Bitbucket — the precise failure the working agreement's rule 2
was written after.

**And it is far behind the running build.** Of the **106** patch markers proven
live on 181, **1** appears anywhere in that source. Checked against controls, on
215:

```
grep -rlF <string> /home/ucaas/UCAAS/mcm-backend/default-api/src

export                  -> 337 files   POSITIVE CONTROL: tree and grep both work
AuthMiddleware          ->  33 files   POSITIVE CONTROL
zzq-nope                ->   0 files   NEGATIVE CONTROL
PermissionGuard         ->   0 files   <- live on 181
RequirePermission       ->   0 files   <- live on 181 (7 hits in one dist file)
ipAllowlist             ->   0 files   <- live on 181 (3 dist files)
```

`src/middlewares/` in that repo contains 12 files and **none** of
`PermissionGuard.ts`, `IpAllowlistApiGuard.ts`, `ipAllowlistFeatureFlag.ts` or
`WorkdayPermissionGuard.ts` — all four of which are running in
`/var/www/prod/default-api/dist/middlewares/` on 181 right now.

**So a clean build from the source that exists today would remove the permission
guard, the IP allowlist and the workday permission guard from production.** The
pack's warning is correct and this is the measurement behind it.

There is a second, worse copy: **`/tmp/mcmzip/MCM/`** holds 14 Bitbucket clones
(`bitbucket.org/mycountry/<service>.git`) of the same services, each with a single
"Initial commit" dated 31 August, in a **world-writable directory under `/tmp`**
that a reboot clears. Nothing should depend on it; it should be moved or deleted
deliberately rather than lost.

## How a family was matched to a source

A patcher writes its backup as `.bak-<its own name>-<stamp>`. Every literal
`.bak-<name>` string was extracted from all 73 `backend-patches/` bundles (read
out of git with `git ls-tree`/`git show`, never a checkout) and from all 76
`/root/patches-staged` items, giving 289 distinct backup names. A family matches
when that index contains its name; failing that, by exact directory name; failing
that, by substring. **No match at all = orphan**: something edited the running
build and nothing on either host records what or why.

The matcher is `scripts/05-bak-families.py`. Its weakness is named rather than
hidden: a substring match is a guess, and 72 families rest on one. Treat
`substring` rows as "probably this bundle", not as proof.

## What this does not say

- **A family proves an edit happened, not that it survived.** A later hand-patch on
  the same file may have overwritten it. The date range per family is given so the
  order is visible.
- **Process-vs-file time is checked per service, not per family.** All 14 Node
  services and 9 `/opt` services restarted after their own newest hand-patch, so
  none is running visibly stale code — except two same-second ties the timestamps
  cannot separate (`socket-api` 2026-09-15 11:41:53; `fs-configuration-manager`
  2026-09-15 16:38:13), which are **unknown**, not OK.
- **`.env` backups are counted as hand-patches here but are a separate problem.**
  57 of them sit beside running services and 31 are world-readable (mode 0644),
  including `/var/www/prod/default-api/.env.bak-jwt-20260920-074557`, written the
  day `JWT_SECRET` was rotated. Contents were not read. That belongs to S6.


## Per service — families, files, and how many have no source

| service / location | families | backup files | orphan families | orphan files | first | last |
|---|---|---|---|---|---|---|
| `default-api` | 214 | 379 | **94** | **126** | 2026-08-13 10:36 | 2026-09-19 13:50 |
| `/opt/fs-xml-api-1` | 112 | 137 | **46** | **68** | 2026-08-28 08:46 | 2026-09-20 02:39 |
| `tenant-api` | 63 | 81 | **44** | **56** | 2026-08-13 10:44 | 2026-09-18 04:55 |
| `campaign-api` | 68 | 70 | **32** | **33** | 2026-08-13 13:22 | 2026-09-20 06:40 |
| `/etc/freeswitch/scripts` | 35 | 42 | **24** | **30** | 2026-08-31 16:08 | 2026-09-18 12:58 |
| `/opt/esl-manager` | 15 | 36 | **6** | **15** | 2026-08-28 06:52 | 2026-09-15 12:01 |
| `/opt/cdr-ingest` | 33 | 34 | **18** | **18** | 2026-09-01 11:43 | 2026-09-17 15:04 |
| `/opt/queue-agent-service` | 27 | 27 | **13** | **13** | 2026-09-01 13:35 | 2026-09-13 13:45 |
| `socket-api` | 10 | 10 | **2** | **2** | 2026-08-27 16:39 | 2026-09-15 11:31 |
| `/etc/freeswitch/autoload_configs` | 8 | 9 | **5** | **6** | 2026-08-28 06:12 | 2026-09-10 08:14 |
| `contact-api` | 7 | 9 | **3** | **5** | 2026-08-13 10:37 | 2026-09-14 08:10 |
| `/opt/fs-directory-manager` | 8 | 8 | **5** | **5** | 2026-08-28 07:46 | 2026-09-08 12:02 |
| `/opt/fs-configuration-manager` | 6 | 6 | **3** | **3** | 2026-08-28 07:21 | 2026-09-05 11:02 |
| `/etc/freeswitch` | 5 | 5 | **5** | **5** | 2026-09-03 13:07 | 2026-09-10 17:40 |
| `/opt/status-monitor` | 4 | 5 | **2** | **3** | 2026-09-11 08:52 | 2026-09-16 13:31 |
| `notification-api` | 4 | 5 | **3** | **4** | 2026-08-13 10:42 | 2026-09-18 13:20 |
| `socket-presence-api` | 5 | 5 | **4** | **4** | 2026-08-13 10:46 | 2026-09-18 13:00 |
| `/opt/did-inventory` | 2 | 3 | **2** | **3** | 2026-09-11 10:58 | 2026-09-18 10:47 |
| `campaign-identity-consumer` | 3 | 3 | **2** | **2** | 2026-09-17 05:32 | 2026-09-17 05:50 |
| `/opt/call-manager-api` | 2 | 2 | **1** | **1** | 2026-09-05 11:02 | 2026-09-05 11:02 |
| `/opt/recording-upload` | 2 | 2 | **1** | **1** | 2026-09-05 20:34 | 2026-09-09 18:07 |
| `/opt/test-outbound-trunk` | 2 | 2 | **2** | **2** | 2026-09-03 11:18 | 2026-09-04 11:56 |
| `ai-central-consumer` | 1 | 2 | **0** | **0** | 2026-09-18 13:49 | 2026-09-18 13:49 |
| `chat-api` | 2 | 2 | **2** | **2** | 2026-09-05 09:09 | 2026-09-05 09:09 |
| `media-api` | 2 | 2 | **2** | **2** | 2026-08-13 10:40 | 2026-09-20 03:56 |
| `pbx-identity-consumer` | 2 | 2 | **1** | **1** | 2026-09-17 07:09 | 2026-09-17 11:04 |
| `pbx-identity-consumer.bak-office-policy-20260917-2225` | 2 | 2 | **0** | **0** | 2026-09-17 07:09 | 2026-09-17 07:09 |
| `sms-api` | 2 | 2 | **2** | **2** | 2026-09-05 11:29 | 2026-09-10 13:54 |
| `/opt/call-transcribe` | 1 | 1 | **1** | **1** | 2026-09-10 17:41 | 2026-09-10 17:41 |
| `/opt/kamailio-live-calls` | 1 | 1 | **1** | **1** | 2026-08-03 08:04 | 2026-08-03 08:04 |
| `/opt/voicemail-process` | 1 | 1 | **1** | **1** | 2026-09-10 17:41 | 2026-09-10 17:41 |
| `/opt/ws-contact-reaper` | 1 | 1 | **1** | **1** | 2026-09-16 10:55 | 2026-09-16 10:55 |
| `billing-identity-consumer` | 1 | 1 | **0** | **0** | 2026-09-17 07:26 | 2026-09-17 07:26 |
| `calendar-api` | 1 | 1 | **1** | **1** | 2026-08-27 06:47 | 2026-08-27 06:47 |
| `composio-connector` | 1 | 1 | **1** | **1** | 2026-09-07 06:14 | 2026-09-07 06:14 |
| `crm-integration-api` | 1 | 1 | **1** | **1** | 2026-09-08 07:30 | 2026-09-08 07:30 |
| `espocrm-connector` | 1 | 1 | **1** | **1** | 2026-09-05 08:29 | 2026-09-05 08:29 |
| `msteams-connector` | 1 | 1 | **1** | **1** | 2026-09-09 05:25 | 2026-09-09 05:25 |
| `odoo-connector` | 1 | 1 | **1** | **1** | 2026-09-07 05:09 | 2026-09-07 05:09 |
| `security-api` | 1 | 1 | **1** | **1** | 2026-09-05 11:29 | 2026-09-05 11:29 |
| `video-api` | 1 | 1 | **1** | **1** | 2026-08-27 16:39 | 2026-08-27 16:39 |
| **total** | **659** | **905** | **336** | **424** | | |

---

## Every stamp family, per service

`source on 215?` answers the W1.2 question directly: is there anything on the build host from which this edit could be rebuilt.


### `default-api` — 214 families, 379 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-permshadow2` | 11 | 2026-09-03 11:51 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/routers/TenantRouter/tenantCallHandling.js` | `staged:roles` (suffix-index match) | yes — via staged:roles |
| `.bak-pr` | 9 | 2026-08-31 16:17 | 2026-09-03 07:23 | `/var/www/prod/default-api/dist/controllers/Media/MediaController.js` | `bundle:callcenter-config-shim,bundle:campaign-api,bundle:central-company-profile` (substring match) | yes — via bundle:callcenter-config-shim |
| `.bak-audittrail` | 8 | 2026-09-03 11:51 | 2026-09-14 14:02 | `/var/www/prod/default-api/dist/app.js` | `bundle:default-api,staged:patch_audit_trail.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-ipallowlist` | 8 | 2026-08-31 16:17 | 2026-09-02 09:30 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-plan-product-lines` | 8 | 2026-09-12 06:32 | 2026-09-15 11:02 | `/var/www/prod/default-api/dist/controllers/Admin/PlansController.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-activation` | 6 | 2026-09-07 10:45 | 2026-09-08 13:15 | `/var/www/prod/default-api/dist/controllers/SipDeviceController.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-people1` | 6 | 2026-09-11 07:02 | 2026-09-11 07:02 | `/var/www/prod/default-api/dist/app.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-alias` | 5 | 2026-09-02 10:30 | 2026-09-02 10:30 | `/var/www/prod/default-api/dist/lib/ip-allowlist.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-numbers-lane` | 5 | 2026-09-03 11:51 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/controllers/CronController.js` | `staged:numbers` (suffix-index match) | yes — via staged:numbers |
| `.bak-permshadow` | 5 | 2026-09-03 11:51 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/middlewares/PermissionGuard.js` | `bundle:default-api,staged:patch_permissions_shadow.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-scopev2` | 5 | 2026-09-03 11:51 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/helpers/adminScope.js` | `staged:roles` (suffix-index match) | yes — via staged:roles |
| `.bak-20260917-propagation-dashboard` | 4 | 2026-09-17 11:08 | 2026-09-17 15:13 | `/var/www/prod/default-api/dist/controllers/SitePolicyController.js` | `bundle:propagation-dashboard` (substring match) | yes — via bundle:propagation-dashboard |
| `.bak-central-media` | 4 | 2026-09-09 18:21 | 2026-09-17 08:47 | `/var/www/prod/default-api/dist/controllers/CallTranscribe/index.js` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-dispositionreads` | 4 | 2026-09-19 13:50 | 2026-09-19 13:50 | `/var/www/prod/default-api/dist/controllers/CallQueue/CallQueueControllerNew.js` | `bundle:campaign-api,bundle:default-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-googlesso` | 4 | 2026-09-03 10:12 | 2026-09-03 11:55 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-it` | 4 | 2026-09-03 08:56 | 2026-09-03 08:56 | `/var/www/prod/default-api/dist/controllers/Admin/UserController.js` | `bundle:audit-history-completeness,bundle:blocked-numbers,bundle:campaign-api` (substring match) | yes — via bundle:audit-history-completeness |
| `.bak-queue-alerts` | 4 | 2026-09-03 11:51 | 2026-09-09 15:07 | `/var/www/prod/default-api/dist/app.js` | `staged:queue-alerts-live` (substring match) | yes — via staged:queue-alerts-live |
| `.bak-route-auth` | 4 | 2026-09-03 11:51 | 2026-09-10 08:17 | `/var/www/prod/default-api/dist/controllers/Campaign/campaignController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-signup-hardening` | 4 | 2026-09-03 11:51 | 2026-09-11 14:11 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-signup-lead-gate` | 4 | 2026-09-03 11:51 | 2026-09-17 04:49 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:addon-catalogue,bundle:plan-status-default,bundle:signup-v2` (suffix-index match) | yes — via bundle:addon-catalogue |
| `.bak-suppliedby` | 4 | 2026-09-07 10:45 | 2026-09-14 14:02 | `/var/www/prod/default-api/dist/controllers/SipDeviceController.js` | `bundle:default-api,staged:patch_sip_device_supplied_by.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-20260917-2045-central-office-management` | 3 | 2026-09-17 15:13 | 2026-09-17 15:13 | `/var/www/prod/default-api/dist/controllers/SitePolicyController.js` | `bundle:central-office-management` (substring match) | yes — via bundle:central-office-management |
| `.bak-company-settings` | 3 | 2026-08-31 16:17 | 2026-08-31 16:17 | `/var/www/prod/default-api/dist/controllers/UserController.js` | `bundle:company-settings,bundle:fs-xml-api` (suffix-index match) | yes — via bundle:company-settings |
| `.bak-didfix` | 3 | 2026-09-05 10:50 | 2026-09-07 11:19 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-googlesignup` | 3 | 2026-09-03 11:15 | 2026-09-03 11:55 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-livequeue` | 3 | 2026-09-09 15:09 | 2026-09-09 15:09 | `/var/www/prod/default-api/dist/services/alerts/QueueAlertEvaluator.js` | `staged:queue-alerts-live` (suffix-index match) | yes — via staged:queue-alerts-live |
| `.bak-numberpool` | 3 | 2026-09-11 13:01 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | `bundle:default-api,staged:patch_number_pool.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-people2` | 3 | 2026-09-11 07:02 | 2026-09-11 07:02 | `/var/www/prod/default-api/dist/app.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-person-notify` | 3 | 2026-09-09 18:07 | 2026-09-15 13:35 | `/var/www/prod/default-api/dist/controllers/SmsController.js` | `bundle:default-api,staged:patch_notifications_person_toggles.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-plan-sms-allowance` | 3 | 2026-09-03 11:51 | 2026-09-11 13:44 | `/var/www/prod/default-api/dist/controllers/SmsController.js` | `bundle:plans-billing` (suffix-index match) | yes — via bundle:plans-billing |
| `.bak-resync` | 3 | 2026-09-09 18:20 | 2026-09-11 09:10 | `/var/www/prod/default-api/dist/controllers/SipDeviceController.js` | `staged:deskphone-resync` (suffix-index match) | yes — via staged:deskphone-resync |
| `.bak-signup-short-token` | 3 | 2026-09-03 11:51 | 2026-09-12 07:05 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-sl-series` | 3 | 2026-09-03 11:51 | 2026-09-09 11:45 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js` | `bundle:fs-xml-api,bundle:tenant-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-tls` | 3 | 2026-09-08 06:48 | 2026-09-09 10:05 | `/var/www/prod/default-api/dist/lib/provisioningTemplates.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-twostep` | 3 | 2026-09-03 11:51 | 2026-09-13 17:14 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api,staged:patch_trusted_devices_two_step.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-voicemail-selfservice` | 3 | 2026-09-09 19:14 | 2026-09-17 08:47 | `/var/www/prod/default-api/dist/middlewares/CompanyPolicyLock.js` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-addip` | 2 | 2026-09-01 10:14 | 2026-09-01 10:22 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-b2native` | 2 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/helpers/CommonHelper.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-blocked-reach` | 2 | 2026-09-10 05:17 | 2026-09-10 05:18 | `/var/www/prod/default-api/dist/lib/blockedNumbers.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-bulkroom` | 2 | 2026-09-08 13:15 | 2026-09-08 14:05 | `/var/www/prod/default-api/dist/lib/sipDeviceLogic.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callbacks` | 2 | 2026-09-09 14:34 | 2026-09-09 14:55 | `/var/www/prod/default-api/dist/controllers/CallQueue/CallQueueControllerNew.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-did-subject` | 2 | 2026-09-03 11:51 | 2026-09-08 16:13 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-draft` | 2 | 2026-09-04 09:55 | 2026-09-04 09:55 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-email-normalize` | 2 | 2026-09-03 11:51 | 2026-09-11 12:59 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-fields` | 2 | 2026-09-03 08:02 | 2026-09-04 05:54 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-intl-default` | 2 | 2026-09-03 11:51 | 2026-09-09 18:31 | `/var/www/prod/default-api/dist/lib/companySection.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-labelroute` | 2 | 2026-09-03 11:51 | 2026-09-07 13:51 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | `bundle:default-api,staged:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-logins` | 2 | 2026-09-08 06:56 | 2026-09-08 06:58 | `/var/www/prod/default-api/dist/lib/sipDeviceLogic.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-material` | 2 | 2026-09-03 06:37 | 2026-09-03 06:49 | `/var/www/prod/default-api/dist/helpers/companyRuleFlags.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-npanxx` | 2 | 2026-09-03 09:49 | 2026-09-03 09:49 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-number-purchase-auth` | 2 | 2026-09-11 11:27 | 2026-09-11 11:40 | `/var/www/prod/default-api/dist/routers/authRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-numberowner` | 2 | 2026-09-03 11:51 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | `bundle:default-api,staged:patch_number_owner.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-outsidenumber` | 2 | 2026-09-11 07:02 | 2026-09-13 13:29 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api,staged:patch_outside_number_rows.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-pagesize` | 2 | 2026-09-03 08:01 | 2026-09-04 05:54 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-people-validation` | 2 | 2026-09-03 11:51 | 2026-09-05 10:36 | `/var/www/prod/default-api/dist/controllers/UserController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-plan-pricing` | 2 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/Admin/PlansController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-policyread` | 2 | 2026-09-11 07:02 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/middlewares/AuthMiddleware.js` | `staged:policyread` (suffix-index match) | yes — via staged:policyread |
| `.bak-reset-forcewrap` | 2 | 2026-09-10 09:25 | 2026-09-15 10:37 | `/var/www/prod/default-api/dist/controllers/Campaign/campaignController.js` | `staged:dialer,staged:re-anchor` (suffix-index match) | yes — via staged:dialer |
| `.bak-role` | 2 | 2026-09-02 10:30 | 2026-09-02 10:31 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-saml` | 2 | 2026-09-03 13:47 | 2026-09-03 13:47 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-scopelists` | 2 | 2026-09-14 14:10 | 2026-09-15 10:37 | `/var/www/prod/default-api/dist/routers/tenantRoute.js` | `staged:roles` (suffix-index match) | yes — via staged:roles |
| `.bak-seedexplicit` | 2 | 2026-09-03 11:51 | 2026-09-09 19:14 | `/var/www/prod/default-api/dist/helpers/companyRuleFlags.js` | `bundle:default-api,staged:patch_seed_explicit_settings.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-self-setup` | 2 | 2026-09-07 11:25 | 2026-09-07 11:25 | `/var/www/prod/default-api/dist/controllers/SipDeviceController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-signup-captcha-shared` | 2 | 2026-09-17 13:53 | 2026-09-18 10:03 | `/var/www/prod/default-api/dist/routers/authRoute.js` | `staged:captcha-shared` (substring match) | yes — via staged:captcha-shared |
| `.bak-skill` | 2 | 2026-09-09 05:28 | 2026-09-09 05:28 | `/var/www/prod/default-api/dist/controllers/Campaign/campaignController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-sms-messaging-rules` | 2 | 2026-09-03 11:51 | 2026-09-09 18:31 | `/var/www/prod/default-api/dist/controllers/SmsController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-sso` | 2 | 2026-09-03 12:49 | 2026-09-03 12:49 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:google-sso` (substring match) | yes — via bundle:google-sso |
| `.bak-ssoresolve` | 2 | 2026-09-03 13:57 | 2026-09-03 13:57 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-stageD` | 2 | 2026-09-10 10:41 | 2026-09-10 10:41 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantReportScheduleController.js` | `bundle:campaign-api,bundle:default-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-stagec` | 2 | 2026-09-10 10:41 | 2026-09-10 10:41 | `/var/www/prod/default-api/dist/middlewares/WorkdayPermissionGuard.js` | `bundle:campaign-api,bundle:default-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-trunkbind` | 2 | 2026-09-07 13:02 | 2026-09-07 13:02 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-trust-secret` | 2 | 2026-09-12 09:27 | 2026-09-15 17:08 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api,staged:patch_trusted_device_secret.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-v3compat02` | 2 | 2026-09-03 08:01 | 2026-09-03 13:02 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-v3compat04` | 2 | 2026-09-03 08:02 | 2026-09-04 05:54 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-vm-text-default` | 2 | 2026-09-15 13:35 | 2026-09-15 17:08 | `/var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js` | `staged:phone` (suffix-index match) | yes — via staged:phone |
| `.bak-vmgateway` | 2 | 2026-09-10 17:28 | 2026-09-10 17:28 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-(unnamed)` | 1 | 2026-08-13 10:36 | 2026-08-13 10:36 | `/var/www/prod/default-api/seeders/20241112114111-demo-ivr.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260902-065807-blegfix` | 1 | 2026-09-02 06:58 | 2026-09-02 06:58 | `/var/www/prod/default-api/dist/controllers/Recording/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260903-052559-livepush` | 1 | 2026-09-03 05:26 | 2026-09-03 05:26 | `/var/www/prod/default-api/dist/controllers/Recording/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-activate-limit` | 1 | 2026-09-12 06:32 | 2026-09-12 06:32 | `/var/www/prod/default-api/dist/controllers/Admin/PlansController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-addon-catalogue` | 1 | 2026-09-19 07:54 | 2026-09-19 07:54 | `/var/www/prod/default-api/dist/helpers/AddonCatalogue.js` | `bundle:addon-catalogue` (suffix-index match) | yes — via bundle:addon-catalogue |
| `.bak-addon-route-mount` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/routers/Admin/index.js` | `bundle:addon-catalogue,staged:addon-catalogue-18sep` (suffix-index match) | yes — via bundle:addon-catalogue |
| `.bak-aiwriting` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-alert-webhook-rules` | 1 | 2026-09-09 15:09 | 2026-09-09 15:09 | `/var/www/prod/default-api/dist/services/alerts/queueAlertRules.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-alert-webhook-service` | 1 | 2026-09-09 15:09 | 2026-09-09 15:09 | `/var/www/prod/default-api/dist/services/alerts/QueueAlertService.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-areacodes` | 1 | 2026-09-03 08:03 | 2026-09-03 08:03 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-authfix` | 1 | 2026-09-03 12:24 | 2026-09-03 12:24 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-b2trunk` | 1 | 2026-09-03 13:47 | 2026-09-03 13:47 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-billing` | 1 | 2026-09-17 07:09 | 2026-09-17 07:09 | `/var/www/prod/default-api/run-identity-maintenance.sh` | `bundle:central-identity,bundle:non-ai-propagation` (suffix-index match) | yes — via bundle:central-identity |
| `.bak-before-pbx` | 1 | 2026-09-17 06:01 | 2026-09-17 06:01 | `/var/www/prod/default-api/run-identity-maintenance.sh` | `bundle:central-identity,bundle:central-office-policy,bundle:non-ai-propagation` (suffix-index match) | yes — via bundle:central-identity |
| `.bak-blocked-routes` | 1 | 2026-09-06 15:47 | 2026-09-06 15:47 | `/var/www/prod/default-api/dist/routers/contactRoute.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-blocked-shared-sms` | 1 | 2026-09-10 05:18 | 2026-09-10 05:18 | `/var/www/prod/default-api/dist/controllers/SmsController.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-blocked-sms` | 1 | 2026-09-09 18:37 | 2026-09-09 18:37 | `/var/www/prod/default-api/dist/controllers/SmsController.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-call-transcribe` | 1 | 2026-09-05 20:34 | 2026-09-05 20:34 | `/var/www/prod/default-api/dist/routers/internalRoute.js` | `bundle:call-transcribe` (suffix-index match) | yes — via bundle:call-transcribe |
| `.bak-callintel` | 1 | 2026-09-05 09:17 | 2026-09-05 09:17 | `/var/www/prod/default-api/dist/services/ai/AiCallRecapService.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-captain-internal` | 1 | 2026-09-15 17:08 | 2026-09-15 17:08 | `/var/www/prod/default-api/dist/routers/internalRoute.js` | `staged:captain-internal-routes` (suffix-index match) | yes — via staged:captain-internal-routes |
| `.bak-captcha` | 1 | 2026-09-10 13:54 | 2026-09-10 13:54 | `/var/www/prod/default-api/.env` | `bundle:signup-v2,staged:captcha-legacy-row-hotfix,staged:captcha-shared` (substring match) | yes — via bundle:signup-v2 |
| `.bak-captcha-field` | 1 | 2026-09-10 12:12 | 2026-09-10 12:12 | `/var/www/prod/default-api/dist/validators/UserValidator.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-captcha-field-otp` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/validators/AuthValidator.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-captcha-legacy-row-hotfix` | 1 | 2026-09-19 05:10 | 2026-09-19 05:10 | `/var/www/prod/default-api/dist/middlewares/SignupCaptchaGuard.js` | `staged:captcha-legacy-row-hotfix` (exact match) | yes — via staged:captcha-legacy-row-hotfix |
| `.bak-captcha-memo` | 1 | 2026-09-12 07:05 | 2026-09-12 07:05 | `/var/www/prod/default-api/dist/routers/authRoute.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-captcha-mobile` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/services/CaptchaService.js` | `staged:phone` (suffix-index match) | yes — via staged:phone |
| `.bak-captcha-on` | 1 | 2026-09-03 13:40 | 2026-09-03 13:40 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-central-identity-20260916-v1` | 1 | 2026-09-16 17:36 | 2026-09-16 17:36 | `/var/www/prod/default-api/` | `bundle:central-identity` (substring match) | yes — via bundle:central-identity |
| `.bak-central-office-policy` | 1 | 2026-09-17 08:46 | 2026-09-17 08:46 | `/var/www/prod/default-api/` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-claim` | 1 | 2026-09-05 07:37 | 2026-09-05 07:37 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-coaching` | 1 | 2026-09-10 18:05 | 2026-09-10 18:05 | `/var/www/prod/default-api/dist/routers/tenantRoute.js` | `bundle:coaching-teams,bundle:switch,bundle:tenant-api` (suffix-index match) | yes — via bundle:coaching-teams |
| `.bak-company-profile` | 1 | 2026-09-17 07:53 | 2026-09-17 07:53 | `/var/www/prod/default-api/` | `bundle:central-company-profile` (suffix-index match) | yes — via bundle:central-company-profile |
| `.bak-complete-did-process-auth` | 1 | 2026-09-11 12:37 | 2026-09-11 12:37 | `/var/www/prod/default-api/dist/routers/didRoute.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-conversation` | 1 | 2026-09-03 14:39 | 2026-09-03 14:39 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-default` | 1 | 2026-09-05 11:28 | 2026-09-05 11:28 | `/var/www/prod/default-api/dist/models/QueueAgentModel.js` | `bundle:default-api,bundle:fs-xml-api,bundle:plan-status-default` (substring match) | yes — via bundle:default-api |
| `.bak-defaultfallback` | 1 | 2026-09-03 08:22 | 2026-09-03 08:22 | `/var/www/prod/default-api/dist/controllers/Media/MediaController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-deskphones` | 1 | 2026-09-07 10:45 | 2026-09-07 10:45 | `/var/www/prod/default-api/dist/app.js` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-did-purchase-failure-email` | 1 | 2026-09-15 17:11 | 2026-09-15 17:11 | `/var/www/prod/default-api/dist/controllers/Stripe/PaymentController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-diverse` | 1 | 2026-09-04 11:23 | 2026-09-04 11:23 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-dutybind` | 1 | 2026-09-09 14:34 | 2026-09-09 14:34 | `/var/www/prod/default-api/dist/routers/callQueueRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-entitlement` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/models/User.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-esl` | 1 | 2026-09-08 06:55 | 2026-09-08 06:55 | `/var/www/prod/default-api/.env` | `bundle:esl-manager` (substring match) | yes — via bundle:esl-manager |
| `.bak-extclash` | 1 | 2026-09-08 12:07 | 2026-09-08 12:07 | `/var/www/prod/default-api/dist/services/SipDeviceService.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-failclosed` | 1 | 2026-09-15 17:34 | 2026-09-15 17:34 | `/var/www/prod/default-api/dist/middlewares/PermissionGuard.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-faseed` | 1 | 2026-09-15 13:35 | 2026-09-15 13:35 | `/var/www/prod/default-api/dist/helpers/CommonHelper.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-faxrow-20260919-095646.sql` | 1 | 2026-09-19 09:56 | 2026-09-19 09:56 | `/var/www/prod/default-api/backups/addon_catalogue` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-faxrow-20260919-095820.sql` | 1 | 2026-09-19 09:58 | 2026-09-19 09:58 | `/var/www/prod/default-api/backups/addon_catalogue` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-feedback` | 1 | 2026-09-03 13:04 | 2026-09-03 13:04 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-free-plan` | 1 | 2026-09-11 13:28 | 2026-09-11 13:28 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-gateway-change-history-controller` | 1 | 2026-09-10 09:25 | 2026-09-10 09:25 | `/var/www/prod/default-api/dist/controllers/Campaign/campaignController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-gateway-change-history-route` | 1 | 2026-09-13 10:21 | 2026-09-13 10:21 | `/var/www/prod/default-api/dist/routers/campaignRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-gtv3` | 1 | 2026-09-03 13:00 | 2026-09-03 13:00 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-idcompat` | 1 | 2026-09-07 13:37 | 2026-09-07 13:37 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-identityscope` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/Identity/IdentityController.js` | `bundle:default-api,staged:identity-company-scope` (suffix-index match) | yes — via bundle:default-api |
| `.bak-internal-bearer` | 1 | 2026-09-03 13:12 | 2026-09-03 13:12 | `/var/www/prod/default-api/dist/routers/mediaRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-ipallowlist` | 1 | 2026-09-02 13:15 | 2026-09-02 13:15 | `/var/www/prod/default-api/.env` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-ipflag` | 1 | 2026-09-01 11:04 | 2026-09-01 11:04 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-jwt` | 1 | 2026-09-15 17:34 | 2026-09-15 17:34 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-keep-forwarding` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/DID/DidController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-liststatus` | 1 | 2026-09-10 11:53 | 2026-09-10 11:53 | `/var/www/prod/default-api/dist/controllers/UserController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-livesnapshot` | 1 | 2026-09-10 09:25 | 2026-09-10 09:25 | `/var/www/prod/default-api/dist/routers/campaignRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-local` | 1 | 2026-09-05 05:49 | 2026-09-05 05:49 | `/var/www/prod/default-api/dist/services/ai/AiCallRecapService.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-09 19:14 | 2026-09-09 19:14 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-logoutgate` | 1 | 2026-09-18 13:30 | 2026-09-18 13:30 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-lowbalunknown` | 1 | 2026-09-10 11:53 | 2026-09-10 11:53 | `/var/www/prod/default-api/dist/validators/UserValidator.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-masterotp` | 1 | 2026-09-01 07:24 | 2026-09-01 07:24 | `/var/www/prod/default-api/.env` | `staged:roles` (suffix-index match) | yes — via staged:roles |
| `.bak-masterotpip` | 1 | 2026-09-12 09:00 | 2026-09-12 09:00 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-mergeips` | 1 | 2026-09-01 07:47 | 2026-09-01 07:47 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mfa-everyone` | 1 | 2026-09-18 10:03 | 2026-09-18 10:03 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mfa-optin` | 1 | 2026-09-12 09:01 | 2026-09-12 09:01 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-mfa-required` | 1 | 2026-09-04 09:32 | 2026-09-04 09:32 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-migrateport` | 1 | 2026-08-13 10:36 | 2026-08-13 10:36 | `/var/www/prod/default-api/config/config.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mincharstest` | 1 | 2026-09-05 07:07 | 2026-09-05 07:07 | `/var/www/prod/default-api/dist/services/ai/AiCallRecapService.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mysqlmigration` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-newchat` | 1 | 2026-09-04 10:09 | 2026-09-04 10:09 | `/var/www/prod/default-api/dist/services/AiReplySuggestionsService.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-office-policy` | 1 | 2026-09-16 18:10 | 2026-09-16 18:10 | `/var/www/prod/default-api/dist/workers/IdentityOutboxDispatcher.js` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-operatoralert` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/AlertController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-optin` | 1 | 2026-09-01 08:04 | 2026-09-01 08:04 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-order` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/routers/mediaRoute.js` | `bundle:default-api,bundle:recorder-portal,staged:patch_did_order_by_reservation.py` (substring match) | yes — via bundle:default-api |
| `.bak-ordercontract` | 1 | 2026-09-07 13:02 | 2026-09-07 13:02 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-orderv3` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-otpdiag` | 1 | 2026-09-01 07:49 | 2026-09-01 07:49 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-own-plan-bypasses-status` | 1 | 2026-09-15 13:35 | 2026-09-15 13:35 | `/var/www/prod/default-api/dist/controllers/PlanController.js` | `bundle:own-plan-visibility` (suffix-index match) | yes — via bundle:own-plan-visibility |
| `.bak-p0errormask` | 1 | 2026-09-04 05:54 | 2026-09-04 05:54 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-permenforce` | 1 | 2026-09-08 09:14 | 2026-09-08 09:14 | `/var/www/prod/default-api/.env` | `staged:roles` (suffix-index match) | yes — via staged:roles |
| `.bak-pin-policy` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/routers/userRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-plan-active-cap` | 1 | 2026-09-12 12:40 | 2026-09-12 12:40 | `/var/www/prod/default-api/dist/controllers/Admin/PlansController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-plan-entitlement-guard` | 1 | 2026-09-15 11:18 | 2026-09-15 11:18 | `/var/www/prod/default-api/dist/middlewares/AuthMiddleware.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-plan-list-visibility` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/PlanController.js` | `bundle:plans-billing,staged:plans-billing-15sep` (suffix-index match) | yes — via bundle:plans-billing |
| `.bak-plan-status-default` | 1 | 2026-09-15 11:02 | 2026-09-15 11:02 | `/var/www/prod/default-api/dist/models/Plan.js` | `bundle:plan-status-default,staged:plan-status-default-17sep` (suffix-index match) | yes — via bundle:plan-status-default |
| `.bak-presence` | 1 | 2026-09-05 10:36 | 2026-09-05 10:36 | `/var/www/prod/default-api/dist/controllers/UserController.js` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-profile-quota` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/Media/MediaController.js` | `bundle:default-api,staged:patch_media_profile_upload_quota_exempt.py` (suffix-index match) | yes — via bundle:default-api |
| `.bak-prov` | 1 | 2026-09-07 13:59 | 2026-09-07 13:59 | `/var/www/prod/default-api/dist/app.js` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-prov` | 1 | 2026-09-07 13:59 | 2026-09-07 13:59 | `/var/www/prod/default-api/.env` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-queue-mirror` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantCompanySettingsController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-ratelimit` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/routers/Admin/organisationRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-recap` | 1 | 2026-09-04 12:59 | 2026-09-04 12:59 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-records` | 1 | 2026-09-05 20:34 | 2026-09-05 20:34 | `/var/www/prod/default-api/dist/controllers/Recording/index.js` | `staged:records` (suffix-index match) | yes — via staged:records |
| `.bak-records` | 1 | 2026-09-15 09:07 | 2026-09-15 09:07 | `/var/www/prod/default-api/migrations/tenant/20260915000000-call-history-ingest-columns.js` | `staged:records` (suffix-index match) | yes — via staged:records |
| `.bak-release-v3` | 1 | 2026-09-11 11:46 | 2026-09-11 11:46 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | `staged:did-release-v3` (suffix-index match) | yes — via staged:did-release-v3 |
| `.bak-renewal` | 1 | 2026-09-09 15:09 | 2026-09-09 15:09 | `/var/www/prod/default-api/dist/controllers/CronController.js` | `bundle:renewal-price-lock,bundle:signup-v2,staged:patch_did_renewal_never_deletes_included.py` (substring match) | yes — via bundle:renewal-price-lock |
| `.bak-renewal-honours-snapshot` | 1 | 2026-09-19 11:42 | 2026-09-19 11:42 | `/var/www/prod/default-api/dist/helpers/CommonHelper.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-renewal-price-lock` | 1 | 2026-09-15 11:01 | 2026-09-15 11:01 | `/var/www/prod/default-api/dist/controllers/CronController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-replay-repair` | 1 | 2026-09-17 05:46 | 2026-09-17 05:46 | `/var/www/prod/default-api/scripts/reconcile-campaign-identity.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-replysuggest` | 1 | 2026-09-04 09:26 | 2026-09-04 09:26 | `/var/www/prod/default-api/dist/routers/aiRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-report-agents` | 1 | 2026-09-09 15:07 | 2026-09-09 15:07 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-reportschedules` | 1 | 2026-09-10 18:05 | 2026-09-10 18:05 | `/var/www/prod/default-api/dist/routers/tenantRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reservation` | 1 | 2026-09-03 10:31 | 2026-09-03 10:31 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | `bundle:default-api,staged:patch_did_order_by_reservation.py` (substring match) | yes — via bundle:default-api |
| `.bak-retention-cron` | 1 | 2026-09-09 15:09 | 2026-09-09 15:09 | `/var/www/prod/default-api/dist/app.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-samlext` | 1 | 2026-09-04 09:32 | 2026-09-04 09:32 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-samljit` | 1 | 2026-09-04 09:27 | 2026-09-04 09:27 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-scheduled-reports-cron` | 1 | 2026-09-11 07:02 | 2026-09-11 07:02 | `/var/www/prod/default-api/dist/app.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-scopev2` | 1 | 2026-09-12 09:22 | 2026-09-12 09:22 | `/var/www/prod/default-api/.env` | `staged:roles` (suffix-index match) | yes — via staged:roles |
| `.bak-secfix` | 1 | 2026-09-03 14:05 | 2026-09-03 14:05 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-secretscope` | 1 | 2026-09-14 14:10 | 2026-09-14 14:10 | `/var/www/prod/default-api/dist/routers/mediaRoute.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-servicelevel` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-shortabandon` | 1 | 2026-09-09 07:47 | 2026-09-09 07:47 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-signup-token-auth` | 1 | 2026-09-11 10:41 | 2026-09-11 10:41 | `/var/www/prod/default-api/dist/routers/authRoute.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-signup-v2-provision` | 1 | 2026-09-09 18:33 | 2026-09-09 18:33 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (substring match) | yes — via bundle:signup-v2 |
| `.bak-signup-v2-routes` | 1 | 2026-09-04 12:33 | 2026-09-04 12:33 | `/var/www/prod/default-api/dist/routers/authRoute.js` | `bundle:signup-v2` (substring match) | yes — via bundle:signup-v2 |
| `.bak-signup-v2-tax` | 1 | 2026-09-07 09:02 | 2026-09-07 09:02 | `/var/www/prod/default-api/dist/helpers/CommonHelper.js` | `bundle:signup-v2` (substring match) | yes — via bundle:signup-v2 |
| `.bak-spa900` | 1 | 2026-09-08 12:02 | 2026-09-08 12:02 | `/var/www/prod/default-api/dist/lib/sipDeviceLogic.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-ssosignup` | 1 | 2026-09-03 12:58 | 2026-09-03 12:58 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-stream` | 1 | 2026-09-03 09:12 | 2026-09-03 09:12 | `/var/www/prod/default-api/dist/controllers/Media/MediaController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-superfix` | 1 | 2026-09-07 10:45 | 2026-09-07 10:45 | `/var/www/prod/default-api/dist/controllers/SipDeviceController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-tenantscope` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/controllers/Tenant/TenantForwardingActionController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-tls` | 1 | 2026-09-09 05:29 | 2026-09-09 05:29 | `/var/www/prod/default-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-to-text` | 1 | 2026-09-05 20:43 | 2026-09-05 20:43 | `/var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js` | `bundle:voicemail-transcription` (suffix-index match) | yes — via bundle:voicemail-transcription |
| `.bak-transcriptionseed` | 1 | 2026-09-16 07:54 | 2026-09-16 07:54 | `/var/www/prod/default-api/dist/services/CompanyPolicyService.js` | `staged:company,staged:re-anchor` (suffix-index match) | yes — via staged:company |
| `.bak-trial-needs-trial-period` | 1 | 2026-09-11 10:41 | 2026-09-11 10:41 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:signup-v2` (suffix-index match) | yes — via bundle:signup-v2 |
| `.bak-trialcard` | 1 | 2026-09-03 11:51 | 2026-09-03 11:51 | `/var/www/prod/default-api/dist/routers/cardRoute.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-trusteddevice` | 1 | 2026-09-01 07:24 | 2026-09-01 07:24 | `/var/www/prod/default-api/dist/controllers/AuthController.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-turnurls` | 1 | 2026-08-31 16:17 | 2026-08-31 16:17 | `/var/www/prod/default-api/dist/helpers/stunHelper.js` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-turnurls` | 1 | 2026-09-01 10:42 | 2026-09-01 10:42 | `/var/www/prod/default-api/.env` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-v3grouptypes` | 1 | 2026-08-31 16:17 | 2026-08-31 16:17 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-v3order` | 1 | 2026-09-03 08:02 | 2026-09-03 08:02 | `/var/www/prod/default-api/dist/controllers/DID/DidwwControllerOwn.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-vm-lock` | 1 | 2026-09-10 18:01 | 2026-09-10 18:01 | `/var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js` | `staged:vm-text-lock` (suffix-index match) | yes — via staged:vm-text-lock |
| `.bak-webhook-core` | 1 | 2026-09-10 10:41 | 2026-09-10 10:41 | `/var/www/prod/default-api/dist/services/scheduledReportCore.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/fs-xml-api-1` — 112 families, 137 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-(unnamed)` | 13 | 2026-08-28 08:46 | 2026-09-02 07:55 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-deskleg` | 3 | 2026-09-09 11:58 | 2026-09-19 12:40 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-handsets` | 3 | 2026-09-08 12:02 | 2026-09-09 06:25 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-srtp` | 3 | 2026-09-09 07:08 | 2026-09-09 11:18 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-aibranch-17` | 2 | 2026-09-15 16:45 | 2026-09-16 08:33 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callbacks` | 2 | 2026-09-09 07:57 | 2026-09-09 15:21 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-captainsip` | 2 | 2026-09-11 08:24 | 2026-09-17 08:10 | `/opt/fs-xml-api-1.2.5/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-clone` | 2 | 2026-09-05 11:02 | 2026-09-10 12:41 | `/opt/fs-xml-api-1.2.5/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-licence-channels` | 2 | 2026-09-01 16:12 | 2026-09-03 11:11 | `/opt/fs-xml-api-1.2.5/channel_limit.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-locallk` | 2 | 2026-09-17 12:46 | 2026-09-17 16:15 | `/opt/fs-xml-api-1.2.5/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-xmlescape` | 2 | 2026-09-10 08:43 | 2026-09-10 10:16 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-afterring-fraud` | 1 | 2026-09-10 12:41 | 2026-09-10 12:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-afterring-targets` | 1 | 2026-09-10 08:41 | 2026-09-10 08:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-aicontext` | 1 | 2026-09-16 09:59 | 2026-09-16 09:59 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-aiproxy` | 1 | 2026-09-17 06:29 | 2026-09-17 06:29 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-cap` | 1 | 2026-09-01 17:28 | 2026-09-01 17:28 | `/opt/fs-xml-api-1.2.5/queue_media.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-channel-limit` | 1 | 2026-09-01 12:56 | 2026-09-01 12:56 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-media` | 1 | 2026-09-01 16:27 | 2026-09-01 16:27 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-qhours` | 1 | 2026-09-01 17:26 | 2026-09-01 17:26 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-repeat` | 1 | 2026-09-01 18:11 | 2026-09-01 18:11 | `/opt/fs-xml-api-1.2.5/queue_media.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-strategy` | 1 | 2026-09-01 17:24 | 2026-09-01 17:24 | `/opt/fs-xml-api-1.2.5/queue_media.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-blocked-numbers` | 1 | 2026-09-09 19:15 | 2026-09-09 19:15 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-blocked-shared` | 1 | 2026-09-10 08:10 | 2026-09-10 08:10 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-callerid-deleted` | 1 | 2026-09-08 15:48 | 2026-09-08 15:48 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-callerloop` | 1 | 2026-09-19 10:10 | 2026-09-19 10:10 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-calllimits` | 1 | 2026-09-18 14:52 | 2026-09-18 14:52 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callwaiting` | 1 | 2026-09-10 17:24 | 2026-09-10 17:24 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-campaign` | 1 | 2026-09-06 04:44 | 2026-09-06 04:44 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-campaignrecording` | 1 | 2026-09-10 18:01 | 2026-09-10 18:01 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-campaignrelease` | 1 | 2026-09-19 14:04 | 2026-09-19 14:04 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-carrierprofile` | 1 | 2026-09-07 14:07 | 2026-09-07 14:07 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `staged:carrier` (substring match) | yes — via staged:carrier |
| `.bak-central-media` | 1 | 2026-09-17 11:44 | 2026-09-17 11:44 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-central-office-policy` | 1 | 2026-09-17 11:27 | 2026-09-17 11:27 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-coaching` | 1 | 2026-09-10 18:01 | 2026-09-10 18:01 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:coaching-teams,bundle:switch,bundle:tenant-api` (suffix-index match) | yes — via bundle:coaching-teams |
| `.bak-codec` | 1 | 2026-09-07 13:40 | 2026-09-07 13:40 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:desk-phones` (substring match) | yes — via bundle:desk-phones |
| `.bak-company-greetings` | 1 | 2026-09-09 18:07 | 2026-09-09 18:07 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:company-settings-enforcement` (suffix-index match) | yes — via bundle:company-settings-enforcement |
| `.bak-company-settings` | 1 | 2026-09-01 18:11 | 2026-09-01 18:11 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:company-settings,bundle:fs-xml-api` (suffix-index match) | yes — via bundle:company-settings |
| `.bak-connect-delay` | 1 | 2026-09-15 16:40 | 2026-09-15 16:40 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `staged:connect-delay` (suffix-index match) | yes — via staged:connect-delay |
| `.bak-consent-notice` | 1 | 2026-09-14 14:10 | 2026-09-14 14:10 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `staged:consent-notice` (suffix-index match) | yes — via staged:consent-notice |
| `.bak-cqs` | 1 | 2026-09-10 05:18 | 2026-09-10 05:18 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-defaultkey` | 1 | 2026-09-02 19:00 | 2026-09-02 19:00 | `/opt/fs-xml-api-1.2.5/queue_media.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-deletedat` | 1 | 2026-09-19 07:43 | 2026-09-19 07:43 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-deskphone-codec` | 1 | 2026-09-07 15:30 | 2026-09-07 15:30 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-device-logins` | 1 | 2026-09-08 11:43 | 2026-09-08 11:43 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-display-number` | 1 | 2026-09-09 16:17 | 2026-09-09 16:17 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-display-number-v2` | 1 | 2026-09-09 18:19 | 2026-09-09 18:19 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-earlymedia` | 1 | 2026-09-07 14:43 | 2026-09-07 14:43 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `staged:campaign-outcome-early-media` (suffix-index match) | yes — via staged:campaign-outcome-early-media |
| `.bak-failover` | 1 | 2026-09-07 13:54 | 2026-09-07 13:54 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-g1skill` | 1 | 2026-09-10 08:09 | 2026-09-10 08:09 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-g729` | 1 | 2026-09-16 08:33 | 2026-09-16 08:33 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `staged:ws-keepalive` (suffix-index match) | yes — via staged:ws-keepalive |
| `.bak-georoute` | 1 | 2026-09-10 08:42 | 2026-09-10 08:42 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-group-routing` | 1 | 2026-09-05 06:12 | 2026-09-05 06:12 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-holdnoagent` | 1 | 2026-09-09 16:17 | 2026-09-09 16:17 | `/opt/fs-xml-api-1.2.5/queue_media.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-holidayfix` | 1 | 2026-08-31 16:08 | 2026-08-31 16:08 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-holidayhours` | 1 | 2026-09-14 01:56 | 2026-09-14 01:56 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch,staged:patch_holiday_hours.py` (suffix-index match) | yes — via bundle:switch |
| `.bak-holidayorder` | 1 | 2026-09-01 07:17 | 2026-09-01 07:17 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-intl-xfer` | 1 | 2026-09-10 12:41 | 2026-09-10 12:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-ivr-transfers` | 1 | 2026-09-05 15:37 | 2026-09-05 15:37 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-line-hours` | 1 | 2026-09-03 06:43 | 2026-09-03 06:43 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-lkcloud` | 1 | 2026-09-17 11:27 | 2026-09-17 11:27 | `/opt/fs-xml-api-1.2.5/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-10 13:15 | 2026-09-10 13:15 | `/opt/fs-xml-api-1.2.5/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-luaabs` | 1 | 2026-09-01 12:20 | 2026-09-01 12:20 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-luaabs2` | 1 | 2026-09-01 12:23 | 2026-09-01 12:23 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-luapath` | 1 | 2026-09-01 11:09 | 2026-09-01 11:09 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mainnumber` | 1 | 2026-09-14 01:41 | 2026-09-14 01:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch,staged:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-member-ring` | 1 | 2026-09-10 13:15 | 2026-09-10 13:15 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch,staged:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-menu-ai` | 1 | 2026-09-14 14:44 | 2026-09-14 14:44 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:ivr-menu-ai,staged:ivr-menu-ai` (suffix-index match) | yes — via bundle:ivr-menu-ai |
| `.bak-menukeyguard` | 1 | 2026-09-13 13:20 | 2026-09-13 13:20 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch,staged:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-menuskill` | 1 | 2026-09-08 15:48 | 2026-09-08 15:48 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-onnet` | 1 | 2026-09-19 09:59 | 2026-09-19 09:59 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-onnetdomain` | 1 | 2026-09-19 12:30 | 2026-09-19 12:30 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-onnethdr` | 1 | 2026-09-19 12:28 | 2026-09-19 12:28 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-outboundfix` | 1 | 2026-09-10 10:16 | 2026-09-10 10:16 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-park-pickup-empty` | 1 | 2026-09-15 16:08 | 2026-09-15 16:08 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch,staged:park-pickup-empty` (suffix-index match) | yes — via bundle:switch |
| `.bak-partials` | 1 | 2026-09-10 17:24 | 2026-09-10 17:24 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-person-endpoints` | 1 | 2026-09-08 10:34 | 2026-09-08 10:34 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-person-external` | 1 | 2026-09-08 11:15 | 2026-09-08 11:15 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-person-rules` | 1 | 2026-09-03 07:11 | 2026-09-03 07:11 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-person-states` | 1 | 2026-09-03 07:51 | 2026-09-03 07:51 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:person-states` (suffix-index match) | yes — via bundle:person-states |
| `.bak-policy-person-fallback` | 1 | 2026-09-20 02:39 | 2026-09-20 02:39 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-position` | 1 | 2026-09-01 18:24 | 2026-09-01 18:24 | `/opt/fs-xml-api-1.2.5/queue_media.py` | `bundle:freeswitch,bundle:fs-xml-api` (suffix-index match) | yes — via bundle:freeswitch |
| `.bak-preautocommit` | 1 | 2026-08-30 09:15 | 2026-08-30 09:15 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-prepatch` | 1 | 2026-08-29 14:09 | 2026-08-29 14:09 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-prequeue-105227` | 1 | 2026-08-30 10:41 | 2026-08-30 10:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-prering` | 1 | 2026-08-30 11:18 | 2026-08-30 11:18 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-presence` | 1 | 2026-09-06 16:10 | 2026-09-06 16:10 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-presencettl` | 1 | 2026-09-08 12:02 | 2026-09-08 12:02 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-prevm` | 1 | 2026-08-30 10:52 | 2026-08-30 10:52 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-recdefault` | 1 | 2026-09-01 09:51 | 2026-09-01 09:51 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-recdefaultoff` | 1 | 2026-09-01 11:40 | 2026-09-01 11:40 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-ringrotation` | 1 | 2026-09-19 08:03 | 2026-09-19 08:03 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-roomcaller` | 1 | 2026-09-09 07:08 | 2026-09-09 07:08 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-roomphone` | 1 | 2026-09-08 12:12 | 2026-09-08 12:12 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-routetypes` | 1 | 2026-09-01 12:56 | 2026-09-01 12:56 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-rtcpmux` | 1 | 2026-09-07 13:54 | 2026-09-07 13:54 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-site-caller-id` | 1 | 2026-09-03 07:07 | 2026-09-03 07:07 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-sitehours` | 1 | 2026-09-14 14:10 | 2026-09-14 14:10 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch,staged:patch_site_hours.py` (suffix-index match) | yes — via bundle:switch |
| `.bak-skill` | 1 | 2026-09-10 08:08 | 2026-09-10 08:08 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-splithours` | 1 | 2026-09-10 08:20 | 2026-09-10 08:20 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-switchmigration` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/fs-xml-api-1.2.5/.env` | `bundle:switch,staged:switch` (substring match) | yes — via bundle:switch |
| `.bak-tollfraud` | 1 | 2026-09-09 07:53 | 2026-09-09 07:53 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-transfer-context` | 1 | 2026-09-04 12:53 | 2026-09-04 12:53 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-userblock` | 1 | 2026-09-10 08:42 | 2026-09-10 08:42 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-vm-length-notice` | 1 | 2026-09-09 18:28 | 2026-09-09 18:28 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:company-settings-enforcement` (suffix-index match) | yes — via bundle:company-settings-enforcement |
| `.bak-vmxfer-hardening` | 1 | 2026-09-10 12:41 | 2026-09-10 12:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-waitannounce` | 1 | 2026-09-03 08:17 | 2026-09-03 08:17 | `/opt/fs-xml-api-1.2.5/queue_media.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-waithold` | 1 | 2026-09-13 09:17 | 2026-09-13 09:17 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-welcomeflag` | 1 | 2026-09-19 09:38 | 2026-09-19 09:38 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-workerpool` | 1 | 2026-09-10 11:17 | 2026-09-10 11:17 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-xfer` | 1 | 2026-09-04 12:53 | 2026-09-04 12:53 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (substring match) | yes — via bundle:switch |
| `.bak-xferguard` | 1 | 2026-09-10 08:41 | 2026-09-10 08:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-xfervm` | 1 | 2026-09-10 08:41 | 2026-09-10 08:41 | `/opt/fs-xml-api-1.2.5/dialplan_service.py` | `bundle:switch` (suffix-index match) | yes — via bundle:switch |

### `tenant-api` — 63 families, 81 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-notif-media` | 6 | 2026-08-13 10:44 | 2026-09-03 06:32 | `/var/www/prod/tenant-api/src/controllers/IvrFilesController.ts` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-sl-series` | 4 | 2026-09-03 08:19 | 2026-09-09 11:44 | `/var/www/prod/tenant-api/dist/controllers/ReportController.js` | `bundle:fs-xml-api,bundle:tenant-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-reconcile` | 3 | 2026-08-24 13:23 | 2026-09-17 17:30 | `/var/www/prod/tenant-api/package.json` | `bundle:did-reconcile` (substring match) | yes — via bundle:did-reconcile |
| `.bak-routerestore` | 3 | 2026-09-17 07:57 | 2026-09-17 08:31 | `/var/www/prod/tenant-api/dist/controllers/ReportController.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-(unnamed)` | 2 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src/repositories/UserTemplateRepository.ts` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-blocked-calls` | 2 | 2026-09-09 18:22 | 2026-09-10 07:27 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-callscope` | 2 | 2026-09-04 11:40 | 2026-09-04 11:40 | `/var/www/prod/tenant-api/src/repositories/CallListRepository.ts` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-flowout` | 2 | 2026-09-09 15:06 | 2026-09-09 15:06 | `/var/www/prod/tenant-api/dist/helpers/queueSeries.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-inboundstatus` | 2 | 2026-09-17 11:50 | 2026-09-18 04:55 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-sections` | 2 | 2026-09-03 08:19 | 2026-09-03 08:19 | `/var/www/prod/tenant-api/dist/helpers/companyDefaults.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260902-083129-transcripturl` | 1 | 2026-09-02 08:31 | 2026-09-02 08:31 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260905-060953-perviewer` | 1 | 2026-09-05 06:09 | 2026-09-05 06:09 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-agentcallseconds` | 1 | 2026-09-17 08:41 | 2026-09-17 08:41 | `/var/www/prod/tenant-api/dist/routers/api.js` | `bundle:tenant-api` (suffix-index match) | yes — via bundle:tenant-api |
| `.bak-auditsrc` | 1 | 2026-09-17 17:47 | 2026-09-17 17:47 | `/var/www/prod/tenant-api/src/repositories/CompanySettingsRepository.ts` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-buildguard` | 1 | 2026-08-25 10:51 | 2026-08-25 10:51 | `/var/www/prod/tenant-api/package.json` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-call-quality` | 1 | 2026-09-15 10:36 | 2026-09-15 10:36 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `staged:phone` (suffix-index match) | yes — via staged:phone |
| `.bak-callbacks` | 1 | 2026-09-09 15:35 | 2026-09-09 15:35 | `/var/www/prod/tenant-api/dist/helpers/queueSeries.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-coaching` | 1 | 2026-09-10 18:02 | 2026-09-10 18:02 | `/var/www/prod/tenant-api/dist/routers/api.js` | `bundle:coaching-teams,bundle:switch,bundle:tenant-api` (suffix-index match) | yes — via bundle:coaching-teams |
| `.bak-company-settings` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src/routers/api.ts` | `bundle:company-settings,bundle:fs-xml-api` (suffix-index match) | yes — via bundle:company-settings |
| `.bak-hide2` | 1 | 2026-09-04 13:38 | 2026-09-04 13:38 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-hidexfer` | 1 | 2026-09-04 13:30 | 2026-09-04 13:30 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/tenant-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-material` | 1 | 2026-09-03 06:32 | 2026-09-03 06:32 | `/var/www/prod/tenant-api/src/helpers/companyRuleFlags.ts` | `bundle:default-api` (suffix-index match) | yes — via bundle:default-api |
| `.bak-mysqlmigration` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/tenant-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-rebuild-0755` | 1 | 2026-09-17 07:55 | 2026-09-17 07:55 | `/var/www/prod/tenant-api/dist/schemas/Calls.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-rebuildfix` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src/schemas/Calls.ts` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/controllers/IvrFilesController.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/helpers/companyRuleFlags.ts.bak-material` | 1 | 2026-09-03 06:32 | 2026-09-03 06:32 | `/var/www/prod/tenant-api/src` | `bundle:default-api,staged:company` (substring match) | yes — via bundle:default-api |
| `.bak-reconcile-20260918-045516/interfaces/CallListRequest.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/interfaces/requests/IvrFilesRequest.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/repositories/CallListRepository.ts.bak-callscope` | 1 | 2026-09-04 11:40 | 2026-09-04 11:40 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/repositories/CallListRepository.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/repositories/IvrFilesRepository.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/repositories/UserTemplateRepository.ts.bak` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/routers/api.ts.bak` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/routers/api.ts.bak-company-settings` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src` | `bundle:company-settings,bundle:fs-xml-api,staged:company` (substring match) | yes — via bundle:company-settings |
| `.bak-reconcile-20260918-045516/routers/api.ts.bak-notif-media` | 1 | 2026-09-03 06:32 | 2026-09-03 06:32 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/schemas/Calls.ts.bak-rebuildfix` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045516/utils/callHistoryFilter.ts.bak-callscope` | 1 | 2026-09-04 11:40 | 2026-09-04 11:40 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/controllers/IvrFilesController.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/helpers/companyRuleFlags.ts.bak-material` | 1 | 2026-09-03 06:32 | 2026-09-03 06:32 | `/var/www/prod/tenant-api/src` | `bundle:default-api,staged:company` (substring match) | yes — via bundle:default-api |
| `.bak-reconcile-20260918-045522/interfaces/CallListRequest.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/interfaces/requests/IvrFilesRequest.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/repositories/CallListRepository.ts.bak-callscope` | 1 | 2026-09-04 11:40 | 2026-09-04 11:40 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/repositories/CallListRepository.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/repositories/IvrFilesRepository.ts.bak-notif-media` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/repositories/UserTemplateRepository.ts.bak` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/routers/api.ts.bak` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/routers/api.ts.bak-company-settings` | 1 | 2026-08-30 08:10 | 2026-08-30 08:10 | `/var/www/prod/tenant-api/src` | `bundle:company-settings,bundle:fs-xml-api,staged:company` (substring match) | yes — via bundle:company-settings |
| `.bak-reconcile-20260918-045522/routers/api.ts.bak-notif-media` | 1 | 2026-09-03 06:32 | 2026-09-03 06:32 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/schemas/Calls.ts.bak-rebuildfix` | 1 | 2026-08-13 10:44 | 2026-08-13 10:44 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reconcile-20260918-045522/utils/callHistoryFilter.ts.bak-callscope` | 1 | 2026-09-04 11:40 | 2026-09-04 11:40 | `/var/www/prod/tenant-api/src` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-records` | 1 | 2026-09-10 07:30 | 2026-09-10 07:30 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `staged:records` (suffix-index match) | yes — via staged:records |
| `.bak-reportschedules` | 1 | 2026-09-10 18:02 | 2026-09-10 18:02 | `/var/www/prod/tenant-api/dist/routers/api.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-routing` | 1 | 2026-09-08 14:10 | 2026-09-08 14:10 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-screenrec` | 1 | 2026-09-10 18:02 | 2026-09-10 18:02 | `/var/www/prod/tenant-api/dist/routers/api.js` | `bundle:tenant-api` (suffix-index match) | yes — via bundle:tenant-api |
| `.bak-sentiment` | 1 | 2026-09-09 15:35 | 2026-09-09 15:35 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `bundle:call-transcribe` (suffix-index match) | yes — via bundle:call-transcribe |
| `.bak-servicelevel` | 1 | 2026-09-09 06:56 | 2026-09-09 06:56 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-shortabandon` | 1 | 2026-09-09 07:46 | 2026-09-09 07:46 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-tz` | 1 | 2026-09-05 06:10 | 2026-09-05 06:10 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `bundle:campaign-api` (substring match) | yes — via bundle:campaign-api |
| `.bak-vmactions` | 1 | 2026-09-10 17:25 | 2026-09-10 17:25 | `/var/www/prod/tenant-api/dist/routers/api.js` | `bundle:tenant-api` (suffix-index match) | yes — via bundle:tenant-api |
| `.bak-vmtab` | 1 | 2026-09-05 19:45 | 2026-09-05 19:45 | `/var/www/prod/tenant-api/dist/repositories/CallListRepository.js` | `bundle:tenant-api` (suffix-index match) | yes — via bundle:tenant-api |
| `.bak-webhook-tenant` | 1 | 2026-09-09 08:45 | 2026-09-09 08:45 | `/var/www/prod/tenant-api/dist/repositories/ReportScheduleRepository.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `campaign-api` — 68 families, 70 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-route-auth` | 2 | 2026-09-10 08:29 | 2026-09-11 07:31 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-stage5b` | 2 | 2026-09-11 07:28 | 2026-09-11 07:31 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-(unnamed)` | 1 | 2026-08-13 13:22 | 2026-08-13 13:22 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-agentdayqueuecalls` | 1 | 2026-09-19 13:50 | 2026-09-19 13:50 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-agentdefault` | 1 | 2026-09-05 11:29 | 2026-09-05 11:29 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-b3-duty-grace` | 1 | 2026-09-09 13:35 | 2026-09-09 13:35 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (substring match) | yes — via bundle:campaign-api |
| `.bak-campaign-priority` | 1 | 2026-09-14 12:47 | 2026-09-14 12:47 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-campaign-truth` | 1 | 2026-09-09 16:16 | 2026-09-09 16:16 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-campaign-truth-2` | 1 | 2026-09-10 07:10 | 2026-09-10 07:10 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-carrier-unreached` | 1 | 2026-09-15 16:11 | 2026-09-15 16:11 | `/var/www/prod/campaign-api/dist/src/index.js` | `staged:carrier` (suffix-index match) | yes — via staged:carrier |
| `.bak-categories` | 1 | 2026-09-09 06:39 | 2026-09-09 06:39 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-change-history` | 1 | 2026-09-14 12:47 | 2026-09-14 12:47 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-compliance-buckets` | 1 | 2026-09-15 16:38 | 2026-09-15 16:38 | `/var/www/prod/campaign-api/dist/src/index.js` | `staged:carrier` (suffix-index match) | yes — via staged:carrier |
| `.bak-deskphone` | 1 | 2026-09-08 07:46 | 2026-09-08 07:46 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:desk-phones,staged:deskphone-resync,staged:phone` (substring match) | yes — via bundle:desk-phones |
| `.bak-dialer` | 1 | 2026-09-05 11:30 | 2026-09-05 11:30 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-dialer-outcome-records` | 1 | 2026-09-10 08:14 | 2026-09-10 08:14 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api,staged:dialer,staged:records` (substring match) | yes — via bundle:campaign-api |
| `.bak-dialer-work-order` | 1 | 2026-09-13 13:37 | 2026-09-13 13:37 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api,staged:dialer` (substring match) | yes — via bundle:campaign-api |
| `.bak-disposition-parent` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:freeswitch,bundle:fs-xml-api` (substring match) | yes — via bundle:freeswitch |
| `.bak-dispositionagentname` | 1 | 2026-09-20 03:59 | 2026-09-20 03:59 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-dispositioncaveatscope` | 1 | 2026-09-20 06:40 | 2026-09-20 06:40 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:freeswitch,bundle:fs-xml-api` (substring match) | yes — via bundle:freeswitch |
| `.bak-dispositionreads` | 1 | 2026-09-19 13:50 | 2026-09-19 13:50 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api,bundle:default-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-dnc-expiry` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-duty` | 1 | 2026-09-09 12:00 | 2026-09-09 12:00 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-duty-gaps` | 1 | 2026-09-09 15:07 | 2026-09-09 15:07 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-duty-grace` | 1 | 2026-09-09 13:35 | 2026-09-09 13:35 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-duty-idle` | 1 | 2026-09-13 17:08 | 2026-09-13 17:08 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-engine-gating` | 1 | 2026-09-10 08:15 | 2026-09-10 08:15 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-flowfix` | 1 | 2026-09-09 17:50 | 2026-09-09 17:50 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-flowfix2` | 1 | 2026-09-10 07:03 | 2026-09-10 07:03 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-gating-restore` | 1 | 2026-09-10 10:21 | 2026-09-10 10:21 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-heldreason` | 1 | 2026-09-12 07:36 | 2026-09-12 07:36 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-hours` | 1 | 2026-09-09 11:52 | 2026-09-09 11:52 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:fs-xml-api,bundle:switch,staged:patch_holiday_hours.py` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-india-rule` | 1 | 2026-09-12 07:44 | 2026-09-12 07:44 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-india-window` | 1 | 2026-09-14 02:31 | 2026-09-14 02:31 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-lead-fields` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-live-calls` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | `staged:dialer-fixes-15sep` (substring match) | yes — via staged:dialer-fixes-15sep |
| `.bak-localdb` | 1 | 2026-09-06 07:55 | 2026-09-06 07:55 | `/var/www/prod/campaign-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mcm-live-calls-placehold` | 1 | 2026-09-14 12:47 | 2026-09-14 12:47 | `/var/www/prod/campaign-api/dist/src/index.js` | `staged:dialer-fixes-15sep` (substring match) | yes — via staged:dialer-fixes-15sep |
| `.bak-n44` | 1 | 2026-09-10 09:54 | 2026-09-10 09:54 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-originate-amd` | 1 | 2026-09-10 09:26 | 2026-09-10 09:26 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-orphan-queues` | 1 | 2026-09-14 02:46 | 2026-09-14 02:46 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-outcome-truth` | 1 | 2026-09-12 13:36 | 2026-09-12 13:36 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-outcome-truth2` | 1 | 2026-09-13 11:41 | 2026-09-13 11:41 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-pending-duty` | 1 | 2026-09-14 04:48 | 2026-09-14 04:48 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-per-day-cap` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-preview-duty` | 1 | 2026-09-09 15:39 | 2026-09-09 15:39 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-preview-reason` | 1 | 2026-09-14 12:47 | 2026-09-14 12:47 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api,staged:dialer-audit,staged:re-anchor` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-previewlock` | 1 | 2026-09-12 11:06 | 2026-09-12 11:06 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-progressive-round` | 1 | 2026-09-14 06:02 | 2026-09-14 06:02 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-queue-callbacks` | 1 | 2026-09-09 16:00 | 2026-09-09 16:00 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-queue-carryover` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-queue-list-type` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | `staged:queue-list-type` (suffix-index match) | yes — via staged:queue-list-type |
| `.bak-reapply` | 1 | 2026-09-10 08:15 | 2026-09-10 08:15 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reservation` | 1 | 2026-09-13 11:53 | 2026-09-13 11:53 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:default-api,staged:patch_did_order_by_reservation.py` (substring match) | yes — via bundle:default-api |
| `.bak-reset-forcewrap` | 1 | 2026-09-15 16:38 | 2026-09-15 16:38 | `/var/www/prod/campaign-api/dist/src/index.js` | `staged:dialer,staged:re-anchor` (suffix-index match) | yes — via staged:dialer |
| `.bak-ring-joined-tab` | 1 | 2026-09-10 08:15 | 2026-09-10 08:15 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-script-answers` | 1 | 2026-09-09 15:07 | 2026-09-09 15:07 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-script-answers-report` | 1 | 2026-09-09 15:10 | 2026-09-09 15:10 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-scripts` | 1 | 2026-09-09 08:26 | 2026-09-09 08:26 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (substring match) | yes — via bundle:campaign-api |
| `.bak-scripts-p3p5` | 1 | 2026-09-09 14:38 | 2026-09-09 14:38 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-skill-routing` | 1 | 2026-09-10 08:15 | 2026-09-10 08:15 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-stage5` | 1 | 2026-09-11 07:16 | 2026-09-11 07:16 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-stale-reservation` | 1 | 2026-09-14 04:11 | 2026-09-14 04:11 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-suspend` | 1 | 2026-09-03 09:04 | 2026-09-03 09:04 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:suspend-followups` (substring match) | yes — via bundle:suspend-followups |
| `.bak-tzalias` | 1 | 2026-09-11 12:40 | 2026-09-11 12:40 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-workday` | 1 | 2026-09-09 14:26 | 2026-09-09 14:26 | `/var/www/prod/campaign-api/dist/src/index.js` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-workforce-auth` | 1 | 2026-09-11 07:31 | 2026-09-11 07:31 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-wrapup-end` | 1 | 2026-09-14 06:56 | 2026-09-14 06:56 | `/var/www/prod/campaign-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/etc/freeswitch/scripts` — 35 families, 42 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-(unnamed)` | 6 | 2026-08-31 16:08 | 2026-09-02 06:57 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-agentlegfallback` | 2 | 2026-09-10 08:11 | 2026-09-10 17:24 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-deskphone-codec` | 2 | 2026-09-08 07:46 | 2026-09-08 07:46 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-20260902-070152-basedir` | 1 | 2026-09-02 07:01 | 2026-09-02 07:01 | `/etc/freeswitch/scripts/config.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260903-114245-curlpath` | 1 | 2026-09-03 11:42 | 2026-09-03 11:42 | `/etc/freeswitch/scripts/functions.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-agent-leg` | 1 | 2026-09-10 08:11 | 2026-09-10 08:11 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-answerstamp` | 1 | 2026-09-08 12:46 | 2026-09-08 12:46 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-cap` | 1 | 2026-09-01 13:39 | 2026-09-01 13:39 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-before-repeat` | 1 | 2026-09-01 18:09 | 2026-09-01 18:09 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callbacks` | 1 | 2026-09-09 11:58 | 2026-09-09 11:58 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callerskill` | 1 | 2026-09-08 12:47 | 2026-09-08 12:47 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-campaignheaders` | 1 | 2026-09-13 08:12 | 2026-09-13 08:12 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-cc-bridge-answer-agent` | 1 | 2026-09-08 12:46 | 2026-09-08 12:46 | `/etc/freeswitch/scripts/cc_answer_stamp.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-connect-delay` | 1 | 2026-09-13 08:12 | 2026-09-13 08:12 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `staged:connect-delay` (suffix-index match) | yes — via staged:connect-delay |
| `.bak-ctimings` | 1 | 2026-09-09 16:17 | 2026-09-09 16:17 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-curlpost` | 1 | 2026-09-08 12:40 | 2026-09-08 12:40 | `/etc/freeswitch/scripts/functions.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-deskphone` | 1 | 2026-09-08 07:46 | 2026-09-08 07:46 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:desk-phones,staged:deskphone-resync,staged:phone` (substring match) | yes — via bundle:desk-phones |
| `.bak-fallbackcause` | 1 | 2026-09-12 13:39 | 2026-09-12 13:39 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-handled` | 1 | 2026-09-02 19:03 | 2026-09-02 19:03 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-handoff` | 1 | 2026-09-02 06:57 | 2026-09-02 06:57 | `/etc/freeswitch/scripts/upload_recording.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-handsets` | 1 | 2026-09-09 06:56 | 2026-09-09 06:56 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-holdnoagent` | 1 | 2026-09-18 12:58 | 2026-09-18 12:58 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-improved` | 1 | 2026-09-06 11:00 | 2026-09-06 11:00 | `/etc/freeswitch/scripts/campaign-amd.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-leg-timeout` | 1 | 2026-09-10 10:49 | 2026-09-10 10:49 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:switch,staged:switch` (suffix-index match) | yes — via bundle:switch |
| `.bak-loopback` | 1 | 2026-09-02 07:01 | 2026-09-02 07:01 | `/etc/freeswitch/scripts/config.lua` | `bundle:tenant-api` (substring match) | yes — via bundle:tenant-api |
| `.bak-mcm-answer-stamp-on-camp` | 1 | 2026-09-13 08:12 | 2026-09-13 08:12 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-position` | 1 | 2026-09-01 18:24 | 2026-09-01 18:24 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:freeswitch,bundle:fs-xml-api` (suffix-index match) | yes — via bundle:freeswitch |
| `.bak-queue-exit` | 1 | 2026-09-05 12:00 | 2026-09-05 12:00 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-routerows` | 1 | 2026-09-10 08:11 | 2026-09-10 08:11 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-routestamp` | 1 | 2026-09-09 06:25 | 2026-09-09 06:25 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-srtp` | 1 | 2026-09-09 07:57 | 2026-09-09 07:57 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-vm-max` | 1 | 2026-09-08 12:41 | 2026-09-08 12:41 | `/etc/freeswitch/scripts/functions.lua` | `bundle:company-settings-enforcement` (suffix-index match) | yes — via bundle:company-settings-enforcement |
| `.bak-wait-media` | 1 | 2026-09-02 22:16 | 2026-09-02 22:16 | `/etc/freeswitch/scripts/callcenter-queue.lua` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-waitannounce` | 1 | 2026-09-09 07:08 | 2026-09-09 07:08 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-xcid` | 1 | 2026-09-15 16:45 | 2026-09-15 16:45 | `/etc/freeswitch/scripts/callcenter-queue.lua` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/esl-manager` — 15 families, 36 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-(unnamed)` | 6 | 2026-08-28 06:52 | 2026-09-03 11:48 | `/opt/esl-manager/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-parklots` | 6 | 2026-09-10 17:10 | 2026-09-14 03:12 | `/opt/esl-manager/lib/index.js` | `bundle:esl-manager,bundle:socket-api,staged:backend-patches` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-records` | 5 | 2026-09-05 19:24 | 2026-09-10 09:25 | `/opt/esl-manager/lib/index.js` | `staged:records` (suffix-index match) | yes — via staged:records |
| `.bak-amdmode` | 2 | 2026-09-10 09:58 | 2026-09-10 09:58 | `/opt/esl-manager/lib/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-bf` | 2 | 2026-08-29 09:52 | 2026-09-08 15:48 | `/opt/esl-manager/lib/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-earlymedia` | 2 | 2026-09-10 09:58 | 2026-09-14 04:01 | `/opt/esl-manager/lib/index.js` | `staged:campaign-outcome-early-media` (suffix-index match) | yes — via staged:campaign-outcome-early-media |
| `.bak-heldcalls` | 2 | 2026-09-14 03:21 | 2026-09-14 03:55 | `/opt/esl-manager/lib/index.js` | `bundle:esl-manager,bundle:socket-api,staged:backend-patches` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-outcome-token` | 2 | 2026-09-06 10:17 | 2026-09-10 08:12 | `/opt/esl-manager/lib/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-skill` | 2 | 2026-09-06 10:17 | 2026-09-08 15:48 | `/opt/esl-manager/lib/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-variable-recording-follo` | 2 | 2026-09-14 05:17 | 2026-09-14 14:10 | `/opt/esl-manager/lib/index.js` | `staged:dialer-fixes-15sep` (substring match) | yes — via staged:dialer-fixes-15sep |
| `.bak-monitor` | 1 | 2026-09-10 09:58 | 2026-09-10 09:58 | `/opt/esl-manager/lib/index.js` | `bundle:esl-manager,bundle:socket-api` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-privcall` | 1 | 2026-09-06 07:16 | 2026-09-06 07:16 | `/opt/esl-manager/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-routeauth` | 1 | 2026-09-14 05:17 | 2026-09-14 05:17 | `/opt/esl-manager/lib/index.js` | `bundle:esl-manager,staged:patch_route_auth.py` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-snapshotstate` | 1 | 2026-09-14 14:10 | 2026-09-14 14:10 | `/opt/esl-manager/lib/index.js` | `bundle:esl-manager` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-trunk-hygiene` | 1 | 2026-09-15 12:01 | 2026-09-15 12:01 | `/opt/esl-manager/lib/index.js` | `staged:carrier` (suffix-index match) | yes — via staged:carrier |

### `/opt/cdr-ingest` — 33 families, 34 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-blocked-status` | 2 | 2026-09-09 16:16 | 2026-09-10 07:27 | `/opt/cdr-ingest.py` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-(unnamed)` | 1 | 2026-09-01 11:43 | 2026-09-01 11:43 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260901-132510-preleg` | 1 | 2026-09-01 13:25 | 2026-09-01 13:25 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260902-125519-signalbond` | 1 | 2026-09-02 12:55 | 2026-09-02 12:55 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260902-133456-livepush` | 1 | 2026-09-02 13:34 | 2026-09-02 13:34 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260902-135453-blegbugfix` | 1 | 2026-09-02 13:54 | 2026-09-02 13:54 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260904-114920-preinternal` | 1 | 2026-09-02 13:55 | 2026-09-02 13:55 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-20260904-133635-prechildleg` | 1 | 2026-09-04 11:50 | 2026-09-04 11:50 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callback` | 1 | 2026-09-09 15:07 | 2026-09-09 15:07 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-cancel` | 1 | 2026-09-11 17:40 | 2026-09-11 17:40 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-cause` | 1 | 2026-09-11 18:07 | 2026-09-11 18:07 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-def ensure-call-history` | 1 | 2026-09-14 14:39 | 2026-09-14 14:39 | `/opt/cdr-ingest.py` | `bundle:call-history` (substring match) | yes — via bundle:call-history |
| `.bak-dial-prefix` | 1 | 2026-09-13 10:17 | 2026-09-13 10:17 | `/opt/cdr-ingest.py` | `staged:cdr-dial-prefix` (suffix-index match) | yes — via staged:cdr-dial-prefix |
| `.bak-digits` | 1 | 2026-09-15 10:33 | 2026-09-15 10:33 | `/opt/cdr-ingest.py` | `bundle:ivr-digits,staged:ivr-announcement,staged:ivr-digits` (suffix-index match) | yes — via bundle:ivr-digits |
| `.bak-direction` | 1 | 2026-09-05 17:25 | 2026-09-05 17:25 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-flow-out` | 1 | 2026-09-09 14:45 | 2026-09-09 14:45 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-hide-ring` | 1 | 2026-09-16 07:11 | 2026-09-16 07:11 | `/opt/cdr-ingest.py` | `bundle:cdr-ingest` (suffix-index match) | yes — via bundle:cdr-ingest |
| `.bak-hide-technical` | 1 | 2026-09-17 14:22 | 2026-09-17 14:22 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-merge-quality` | 1 | 2026-09-10 07:27 | 2026-09-10 07:27 | `/opt/cdr-ingest.py` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-missed-alert` | 1 | 2026-09-15 15:57 | 2026-09-15 15:57 | `/opt/cdr-ingest.py` | `bundle:cdr-ingest,staged:patch_missed_call_alert.py` (suffix-index match) | yes — via bundle:cdr-ingest |
| `.bak-missedalertv2` | 1 | 2026-09-15 17:54 | 2026-09-15 17:54 | `/opt/cdr-ingest.py` | `staged:patch_missed_call_person_ext.py` (suffix-index match) | yes — via staged:patch_missed_call_person_ext.py |
| `.bak-qos-loss` | 1 | 2026-09-15 17:15 | 2026-09-15 17:15 | `/opt/cdr-ingest.py` | `staged:qos-loss-fix,staged:re-anchor` (suffix-index match) | yes — via staged:qos-loss-fix |
| `.bak-quality-clamp` | 1 | 2026-09-10 07:24 | 2026-09-10 07:24 | `/opt/cdr-ingest.py` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-queueagentext` | 1 | 2026-09-17 15:04 | 2026-09-17 15:04 | `/opt/cdr-ingest.py` | `bundle:cdr-ingest` (suffix-index match) | yes — via bundle:cdr-ingest |
| `.bak-queuekeys` | 1 | 2026-09-08 14:05 | 2026-09-08 14:05 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-records` | 1 | 2026-09-14 14:39 | 2026-09-14 14:39 | `/opt/cdr-ingest.py` | `staged:records` (suffix-index match) | yes — via staged:records |
| `.bak-route-headers` | 1 | 2026-09-14 12:14 | 2026-09-14 12:14 | `/opt/cdr-ingest.py` | `staged:cdr-route-headers` (suffix-index match) | yes — via staged:cdr-route-headers |
| `.bak-routerows` | 1 | 2026-09-10 10:00 | 2026-09-10 10:00 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-sessiontoken` | 1 | 2026-09-11 18:23 | 2026-09-11 18:23 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-success` | 1 | 2026-09-11 18:08 | 2026-09-11 18:08 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-token` | 1 | 2026-09-10 10:48 | 2026-09-10 10:48 | `/opt/cdr-ingest.py` | `bundle:signup-v2,staged:trustedDeviceToken.cjs` (substring match) | yes — via bundle:signup-v2 |
| `.bak-unhide-merged` | 1 | 2026-09-16 10:11 | 2026-09-16 10:11 | `/opt/cdr-ingest.py` | `bundle:cdr-ingest` (suffix-index match) | yes — via bundle:cdr-ingest |
| `.bak-vmowner` | 1 | 2026-09-09 09:02 | 2026-09-09 09:02 | `/opt/cdr-ingest.py` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/queue-agent-service` — 27 families, 27 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-(unnamed)` | 1 | 2026-09-01 13:35 | 2026-09-01 13:35 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-answered` | 1 | 2026-09-05 07:38 | 2026-09-05 07:38 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:campaign-api` (suffix-index match) | yes — via bundle:campaign-api |
| `.bak-b3-disc` | 1 | 2026-09-09 13:36 | 2026-09-09 13:36 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callbacks` | 1 | 2026-09-09 15:07 | 2026-09-09 15:07 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-callerskill` | 1 | 2026-09-09 06:04 | 2026-09-09 06:04 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-categories` | 1 | 2026-09-09 07:57 | 2026-09-09 07:57 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-dispatch` | 1 | 2026-09-11 08:24 | 2026-09-11 08:24 | `/opt/queue-agent-service/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-duty` | 1 | 2026-09-09 08:28 | 2026-09-09 08:28 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-escalation` | 1 | 2026-09-01 13:35 | 2026-09-01 13:35 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-livebusy` | 1 | 2026-09-05 07:06 | 2026-09-05 07:06 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-09 16:17 | 2026-09-09 16:17 | `/opt/queue-agent-service/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-onduty` | 1 | 2026-09-13 13:45 | 2026-09-13 13:45 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-pace` | 1 | 2026-09-09 14:28 | 2026-09-09 14:28 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-partialwaive` | 1 | 2026-09-09 06:55 | 2026-09-09 06:55 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-pending-all` | 1 | 2026-09-10 08:13 | 2026-09-10 08:13 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-priority` | 1 | 2026-09-09 06:25 | 2026-09-09 06:25 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-reservation` | 1 | 2026-09-10 17:25 | 2026-09-10 17:25 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:default-api,staged:patch_did_order_by_reservation.py` (substring match) | yes — via bundle:default-api |
| `.bak-ringing` | 1 | 2026-09-09 16:17 | 2026-09-09 16:17 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (substring match) | yes — via bundle:queue-agent-service |
| `.bak-ringing-state` | 1 | 2026-09-05 10:55 | 2026-09-05 10:55 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-rotation` | 1 | 2026-09-05 10:55 | 2026-09-05 10:55 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-routing` | 1 | 2026-09-09 06:36 | 2026-09-09 06:36 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-skills` | 1 | 2026-09-09 05:09 | 2026-09-09 05:09 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-suspended` | 1 | 2026-09-02 22:15 | 2026-09-02 22:15 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:suspend-followups` (substring match) | yes — via bundle:suspend-followups |
| `.bak-talk` | 1 | 2026-09-02 19:01 | 2026-09-02 19:01 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |
| `.bak-waitest` | 1 | 2026-09-09 07:22 | 2026-09-09 07:22 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-widen` | 1 | 2026-09-09 05:43 | 2026-09-09 05:43 | `/opt/queue-agent-service/queue_agent_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-wrapup-modes` | 1 | 2026-09-10 10:43 | 2026-09-10 10:43 | `/opt/queue-agent-service/queue_agent_service.py` | `bundle:queue-agent-service,staged:queue-agent-service` (suffix-index match) | yes — via bundle:queue-agent-service |

### `socket-api` — 10 families, 10 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-heldcalls` | 1 | 2026-09-14 02:47 | 2026-09-14 02:47 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:esl-manager,bundle:socket-api,staged:backend-patches` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-livecalls` | 1 | 2026-09-14 03:55 | 2026-09-14 03:55 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:socket-api` (suffix-index match) | yes — via bundle:socket-api |
| `.bak-livecalls` | 1 | 2026-09-10 13:54 | 2026-09-10 13:54 | `/var/www/prod/socket-api/.env` | `bundle:socket-api` (suffix-index match) | yes — via bundle:socket-api |
| `.bak-localdb` | 1 | 2026-08-27 16:39 | 2026-08-27 16:39 | `/var/www/prod/socket-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-monitor` | 1 | 2026-09-05 19:24 | 2026-09-05 19:24 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:esl-manager,bundle:socket-api` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-park` | 1 | 2026-09-05 11:33 | 2026-09-05 11:33 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:esl-manager,bundle:socket-api,bundle:switch` (substring match) | yes — via bundle:esl-manager |
| `.bak-parklots` | 1 | 2026-09-10 17:10 | 2026-09-10 17:10 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:esl-manager,bundle:socket-api,staged:backend-patches` (suffix-index match) | yes — via bundle:esl-manager |
| `.bak-rescue-pin` | 1 | 2026-09-14 03:55 | 2026-09-14 03:55 | `/var/www/prod/socket-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-take-call-and-monitor-log` | 1 | 2026-09-14 03:55 | 2026-09-14 03:55 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:esl-manager,bundle:socket-api` (substring match) | yes — via bundle:esl-manager |
| `.bak-verifiedtenant` | 1 | 2026-09-15 11:31 | 2026-09-15 11:31 | `/var/www/prod/socket-api/dist/src/index.js` | `bundle:socket-api` (suffix-index match) | yes — via bundle:socket-api |

### `/etc/freeswitch/autoload_configs` — 8 families, 9 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-rtpip` | 2 | 2026-08-28 06:12 | 2026-08-28 06:12 | `/etc/freeswitch/autoload_configs/sofia.conf.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-(unnamed)` | 1 | 2026-08-29 13:51 | 2026-08-29 13:51 | `/etc/freeswitch/autoload_configs/modules.conf.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-candidateacl` | 1 | 2026-09-07 12:22 | 2026-09-07 12:22 | `/etc/freeswitch/autoload_configs/sofia.conf.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-carrierprofile` | 1 | 2026-09-07 12:22 | 2026-09-07 12:22 | `/etc/freeswitch/autoload_configs/sofia.conf.xml` | `staged:carrier` (substring match) | yes — via staged:carrier |
| `.bak-clone` | 1 | 2026-09-10 08:14 | 2026-09-10 08:14 | `/etc/freeswitch/autoload_configs/sofia.conf.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-g729` | 1 | 2026-09-07 13:34 | 2026-09-07 13:34 | `/etc/freeswitch/autoload_configs/modules.conf.xml` | `staged:ws-keepalive` (suffix-index match) | yes — via staged:ws-keepalive |
| `.bak-moh` | 1 | 2026-09-01 13:17 | 2026-09-01 13:17 | `/etc/freeswitch/autoload_configs/local_stream.conf.xml` | `bundle:fs-xml-api` (suffix-index match) | yes — via bundle:fs-xml-api |
| `.bak-multireg` | 1 | 2026-09-07 14:43 | 2026-09-07 14:43 | `/etc/freeswitch/autoload_configs/sofia.conf.xml` | nothing writes this backup name | **NO — orphan hand-patch** |

### `contact-api` — 7 families, 9 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-skill-column` | 3 | 2026-08-13 10:37 | 2026-09-10 08:20 | `/var/www/prod/contact-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-blocked-numbers` | 1 | 2026-09-08 08:23 | 2026-09-08 08:23 | `/var/www/prod/contact-api/dist/src/index.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-blocked-shared` | 1 | 2026-09-10 08:16 | 2026-09-10 08:16 | `/var/www/prod/contact-api/dist/src/index.js` | `bundle:blocked-numbers` (suffix-index match) | yes — via bundle:blocked-numbers |
| `.bak-importattach` | 1 | 2026-09-10 08:16 | 2026-09-10 08:16 | `/var/www/prod/contact-api/dist/src/queues/workers/index.js` | `bundle:contact-api` (suffix-index match) | yes — via bundle:contact-api |
| `.bak-lead-group-type` | 1 | 2026-09-14 08:10 | 2026-09-14 08:10 | `/var/www/prod/contact-api/dist/src/index.js` | `staged:lead-group-type-promote` (suffix-index match) | yes — via staged:lead-group-type-promote |
| `.bak-lead-upload-dup` | 1 | 2026-09-10 08:22 | 2026-09-10 08:22 | `/var/www/prod/contact-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-08 06:33 | 2026-09-08 06:33 | `/var/www/prod/contact-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/fs-directory-manager` — 8 families, 8 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-deskphones` | 1 | 2026-09-07 13:53 | 2026-09-07 13:53 | `/opt/fs-directory-manager/directory_service.py` | `bundle:desk-phones` (suffix-index match) | yes — via bundle:desk-phones |
| `.bak-device-logins` | 1 | 2026-09-08 11:18 | 2026-09-08 11:18 | `/opt/fs-directory-manager/directory_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/fs-directory-manager/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-multidevice` | 1 | 2026-09-07 13:53 | 2026-09-07 13:53 | `/opt/fs-directory-manager/directory_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-nopassword` | 1 | 2026-09-08 12:02 | 2026-09-08 12:02 | `/opt/fs-directory-manager/directory_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-person-states` | 1 | 2026-08-29 11:53 | 2026-08-29 11:53 | `/opt/fs-directory-manager/directory_service.py` | `bundle:person-states` (suffix-index match) | yes — via bundle:person-states |
| `.bak-switchmigration` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/fs-directory-manager/.env` | `bundle:switch,staged:switch` (substring match) | yes — via bundle:switch |
| `.bak-usercall` | 1 | 2026-08-28 07:46 | 2026-08-28 07:46 | `/opt/fs-directory-manager/directory_service.py` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/fs-configuration-manager` — 6 families, 6 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-20260727-build` | 1 | 2026-09-03 13:15 | 2026-09-03 13:15 | `/opt/fs-configuration-manager/fs-configuration-manager` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-announcement` | 1 | 2026-09-03 13:15 | 2026-09-03 13:15 | `/opt/fs-configuration-manager/fs-configuration-manager` | `bundle:ivr-announcement,staged:ivr-announcement` (suffix-index match) | yes — via bundle:ivr-announcement |
| `.bak-ivrfetch` | 1 | 2026-09-03 13:14 | 2026-09-03 13:14 | `/opt/fs-configuration-manager/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/fs-configuration-manager/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-preshim` | 1 | 2026-08-28 07:21 | 2026-08-28 07:21 | `/opt/fs-configuration-manager/.env` | `bundle:callcenter-config-shim` (suffix-index match) | yes — via bundle:callcenter-config-shim |
| `.bak-switchmigration` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/fs-configuration-manager/.env` | `bundle:switch,staged:switch` (substring match) | yes — via bundle:switch |

### `/etc/freeswitch` — 5 families, 5 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-codecprefs` | 1 | 2026-09-07 13:34 | 2026-09-07 13:34 | `/etc/freeswitch/vars.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-crypto` | 1 | 2026-09-10 17:40 | 2026-09-10 17:40 | `/etc/freeswitch/vars.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-opusrestore` | 1 | 2026-09-07 13:34 | 2026-09-07 13:34 | `/etc/freeswitch/vars.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-rtptimeout` | 1 | 2026-09-03 13:37 | 2026-09-03 13:37 | `/etc/freeswitch/vars.xml` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-sounds` | 1 | 2026-09-03 13:07 | 2026-09-03 13:07 | `/etc/freeswitch/vars.xml` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/status-monitor` — 4 families, 5 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-sourceservers` | 2 | 2026-09-11 08:52 | 2026-09-16 13:23 | `/opt/status-monitor/remote-check.py` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-campaignspbx` | 1 | 2026-09-16 13:31 | 2026-09-16 13:31 | `/opt/status-monitor/server.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-extrafrontends` | 1 | 2026-09-15 11:18 | 2026-09-15 11:18 | `/opt/status-monitor/server.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-policyread` | 1 | 2026-09-11 08:54 | 2026-09-11 08:54 | `/opt/status-monitor/server.js` | `staged:policyread` (suffix-index match) | yes — via staged:policyread |

### `notification-api` — 4 families, 5 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-copy` | 2 | 2026-08-13 10:42 | 2026-08-19 06:37 | `/var/www/prod/notification-api/dist/templates/ucaas/buyDidNotification.html` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-invite` | 1 | 2026-08-19 06:37 | 2026-08-19 06:37 | `/var/www/prod/notification-api/dist/templates/ucaas/addMemberNotification.html` | `bundle:invite-template,bundle:invites` (substring match) | yes — via bundle:invite-template |
| `.bak-sendgrid` | 1 | 2026-08-13 10:42 | 2026-08-13 10:42 | `/var/www/prod/notification-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-sendgrid-202609` | 1 | 2026-09-18 13:20 | 2026-09-18 13:20 | `/var/www/prod/notification-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `socket-presence-api` — 5 families, 5 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-b3-presence` | 1 | 2026-08-13 10:46 | 2026-08-13 10:46 | `/var/www/prod/socket-presence-api/dist/src/index.js` | `bundle:fs-xml-api` (substring match) | yes — via bundle:fs-xml-api |
| `.bak-emptysocket` | 1 | 2026-09-18 13:00 | 2026-09-18 13:00 | `/var/www/prod/socket-presence-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-localdb` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/socket-presence-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mysqlmigration` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/socket-presence-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-payloadlog` | 1 | 2026-09-09 14:30 | 2026-09-09 14:30 | `/var/www/prod/socket-presence-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/did-inventory` — 2 families, 3 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-(unnamed)` | 2 | 2026-09-11 10:58 | 2026-09-18 10:42 | `/opt/did-inventory/stock-inventory.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-5state` | 1 | 2026-09-18 10:47 | 2026-09-18 10:47 | `/opt/did-inventory/stock-inventory.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `campaign-identity-consumer` — 3 families, 3 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-20260917-non-ai-propagation` | 1 | 2026-09-17 05:50 | 2026-09-17 05:50 | `/var/www/prod/campaign-identity-consumer/src/server.js` | `bundle:non-ai-propagation` (substring match) | yes — via bundle:non-ai-propagation |
| `.bak-legacy-empty-name` | 1 | 2026-09-17 05:32 | 2026-09-17 05:32 | `/var/www/prod/campaign-identity-consumer/src/identityConsumerLogic.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-replay-repair` | 1 | 2026-09-17 05:32 | 2026-09-17 05:32 | `/var/www/prod/campaign-identity-consumer/src/server.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/call-manager-api` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/call-manager-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-switchmigration` | 1 | 2026-09-05 11:02 | 2026-09-05 11:02 | `/opt/call-manager-api/.env` | `bundle:switch,staged:switch` (substring match) | yes — via bundle:switch |

### `/opt/recording-upload` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-sidecar` | 1 | 2026-09-09 18:07 | 2026-09-09 18:07 | `/opt/recording-upload.sh` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-transcribe` | 1 | 2026-09-05 20:34 | 2026-09-05 20:34 | `/opt/recording-upload.sh` | `bundle:call-transcribe` (suffix-index match) | yes — via bundle:call-transcribe |

### `/opt/test-outbound-trunk` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-20260904-114443-routeuri` | 1 | 2026-09-03 11:18 | 2026-09-03 11:18 | `/opt/test-outbound-trunk.sh` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-clone` | 1 | 2026-09-04 11:56 | 2026-09-04 11:56 | `/opt/test-outbound-trunk.sh` | nothing writes this backup name | **NO — orphan hand-patch** |

### `ai-central-consumer` — 1 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-before-deleted-replay` | 2 | 2026-09-18 13:49 | 2026-09-18 13:49 | `/var/www/prod/ai-central-consumer/src/aiIdentityLogic.js` | `bundle:ai-central-consumer` (suffix-index match) | yes — via bundle:ai-central-consumer |

### `chat-api` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/chat-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-mysqlmigration` | 1 | 2026-09-05 09:09 | 2026-09-05 09:09 | `/var/www/prod/chat-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `media-api` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-bnew7` | 1 | 2026-09-20 03:56 | 2026-09-20 03:56 | `/var/www/prod/media-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-peergate` | 1 | 2026-08-13 10:40 | 2026-08-13 10:40 | `/var/www/prod/media-api/dist/src/index.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `pbx-identity-consumer` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-20260917-non-ai-propagation` | 1 | 2026-09-17 11:04 | 2026-09-17 11:04 | `/var/www/prod/pbx-identity-consumer/src/server.js` | `bundle:non-ai-propagation` (substring match) | yes — via bundle:non-ai-propagation |
| `.bak-gap-lock` | 1 | 2026-09-17 07:09 | 2026-09-17 07:09 | `/var/www/prod/pbx-identity-consumer/src/server.js` | nothing writes this backup name | **NO — orphan hand-patch** |

### `pbx-identity-consumer.bak-office-policy-20260917-2225` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-office-policy` | 1 | 2026-09-17 07:09 | 2026-09-17 07:09 | `/var/www/prod/pbx-identity-consumer` | `bundle:central-office-policy` (suffix-index match) | yes — via bundle:central-office-policy |
| `.bak-office-policy-20260917-2225/src/server.js.bak-gap-lock` | 1 | 2026-09-17 07:09 | 2026-09-17 07:09 | `/var/www/prod/pbx-identity-consumer` | `bundle:central-office-policy` (substring match) | yes — via bundle:central-office-policy |

### `sms-api` — 2 families, 2 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-05 11:29 | 2026-09-05 11:29 | `/var/www/prod/sms-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
| `.bak-pwalign` | 1 | 2026-09-10 13:54 | 2026-09-10 13:54 | `/var/www/prod/sms-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/call-transcribe` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-preport` | 1 | 2026-09-10 17:41 | 2026-09-10 17:41 | `/opt/call-transcribe.py` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/kamailio-live-calls` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-20260803-1` | 1 | 2026-08-03 08:04 | 2026-08-03 08:04 | `/opt/kamailio-live-calls/kamailio-live-calls.py` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/voicemail-process` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-preport` | 1 | 2026-09-10 17:41 | 2026-09-10 17:41 | `/opt/voicemail-process.py` | nothing writes this backup name | **NO — orphan hand-patch** |

### `/opt/ws-contact-reaper` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-(unnamed)` | 1 | 2026-09-16 10:55 | 2026-09-16 10:55 | `/opt/ws-contact-reaper/ws_contact_reaper.py` | nothing writes this backup name | **NO — orphan hand-patch** |

### `billing-identity-consumer` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-20260917-non-ai-propagation` | 1 | 2026-09-17 07:26 | 2026-09-17 07:26 | `/var/www/prod/billing-identity-consumer/src/server.js` | `bundle:non-ai-propagation` (substring match) | yes — via bundle:non-ai-propagation |

### `calendar-api` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-08-27 06:47 | 2026-08-27 06:47 | `/var/www/prod/calendar-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `composio-connector` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-07 06:14 | 2026-09-07 06:14 | `/var/www/prod/composio-connector/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `crm-integration-api` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-08 07:30 | 2026-09-08 07:30 | `/var/www/prod/crm-integration-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `espocrm-connector` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-05 08:29 | 2026-09-05 08:29 | `/var/www/prod/espocrm-connector/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `msteams-connector` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-09 05:25 | 2026-09-09 05:25 | `/var/www/prod/msteams-connector/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `odoo-connector` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-07 05:09 | 2026-09-07 05:09 | `/var/www/prod/odoo-connector/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `security-api` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-09-05 11:29 | 2026-09-05 11:29 | `/var/www/prod/security-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |

### `video-api` — 1 families, 1 backup files

| family (`.bak-<name>`) | files | first | last | target (example) | maps to | source on 215? |
|---|---|---|---|---|---|---|
| `.bak-localdb` | 1 | 2026-08-27 16:39 | 2026-08-27 16:39 | `/var/www/prod/video-api/.env` | nothing writes this backup name | **NO — orphan hand-patch** |
