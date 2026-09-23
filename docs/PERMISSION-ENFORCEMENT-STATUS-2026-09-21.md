# Permission enforcement: what actually refuses today

**Host of every measurement: 181 (`104.194.8.181`, hostname `reliablesite`),
`/var/www/prod/default-api`, read-only, 21 September 2026.**
Running process: `default-api` pid **3205044**, started **20 Sep 07:46:18 UTC**.

Status: **TESTED**. Nothing in this lane is deployed, restarted or CONFIRMED.
Nothing here turns enforcement on. The table is what the owner decides from.

---

## 1. The plain-English version

There is a lock on most of the admin actions in the API. The lock has two
settings: **"write it down"** and **"actually stop them"**.

We expected to find the whole system set to "write it down". It is not — the
system-wide setting is already **"actually stop them"**. But **90 individual
doors were each given their own private note saying "for this door, just write
it down"**, and that private note beats the system-wide setting. So those 90
doors are unlocked inside a locked building.

The change in this lane does **not** lock them. It replaces the private notes on
four of those corridors with **one switch the owner can turn**, still set to
"write it down" so nothing changes today.

And there is a second problem, which is the real reason not to just turn the
switch on. **The same permission is written down two different ways in two
different places.** Most of the lists of who-may-do-what spell it one way; one
list — the fallback used when a company has no list of its own — spells it the
other way, and only the other way. Thirteen of the locks were asking in the
spelling that most lists do not use.

The first attempt at this fixed it by changing the locks to the other spelling.
**That was wrong, and an independent audit caught it**: it would have fixed the
common case and broken the fallback case, turning a "yes" into a "no" for anyone
relying on it. What is built now is a lock that **accepts either spelling** —
and only when the answer is "that word is not in my list at all", never when the
answer is "no". Nobody is refused who is not refused today.

Nobody has been locked out either way, because the companies that would have
been affected have only account owners on them, and owners skip the lock
entirely. But the reason mattered, because the reason is what the next person
will rely on.

---

## 2. The live settings, read from 181

Read from `/var/www/prod/default-api/.env` (mtime **20 Sep 07:45:57**; the
process started **07:46:18**, 21 seconds later, so this is the file it loaded).

| Setting | Live value on 181 |
|---|---|
| `PERMISSION_ENFORCE` | **`enforce`** |
| `COMPANY_POLICY_LOCK` | **`enforce`** |
| `ADMIN_SCOPE_ENFORCE` | `report` |
| `IP_ALLOWLIST_ENFORCEMENT_ENABLED` | `true` |

`ROUTE_PERMISSION_ENFORCE` (the switch this lane adds) is **not set**, which is
its "everything reports" default.

**Control for that read.** The same grep listed all 82 keys in the file.
`NODE_ENV` and `PORT` are genuinely absent — this app uses `ENVIRONMENT` and
`APP_PORT` — so an earlier zero for those was my grep, not the file. The key
names above were each read back individually.

**Control that the process has no overriding environment.** `/proc/3205044/environ`
holds 64 variables, all pm2 bookkeeping (`pm_exec_path`, `autorestart`, …) and
shell variables. It contains **no** application configuration at all, so the
`.env` is the only source. `PERMISSION_ENFORCE` does not appear there.

### The fail-closed patch is already live, contrary to its own script header

`backend-patches/default-api/apply-permission-failclosed.sh` still carries the
line *"NOT APPLIED. This script has never been run against 181."* **That is out
of date.**

| Check | Result |
|---|---|
| `MCM_PERMISSION_FAILCLOSED_V1` in live `dist/middlewares/PermissionGuard.js` | **1** |
| same marker in its own `.bak-failclosed-20260919-105937` backup | 0 |
| CONTROL `RequirePermission` in live file / in backup | 5 / 5 |
| live file mtime | 19 Sep 10:59:37 |
| process start | 20 Sep 07:46:18 — **newer than the file, so it is running this code** |

Someone applied it on 19 Sep and the header was never updated. Correcting that
header is not in this lane's scope; it is recorded here so the next reader is
not misled.

---

## 3. Why `PERMISSION_ENFORCE=enforce` does not reach 90 routes

The live guard decides the mode on one line
(`dist/middlewares/PermissionGuard.js:131`):

```js
const mode = options.mode || mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE);
```

**`options.mode` is read first.** Any route that passes its own mode never sees
the environment variable. 90 route x guard pairs pass `{ mode: "report" }`,
either written out in full, through a per-router `const mcmShadow = { mode:
"report" }`, or through the `mcmAddOrEdit` wrapper that closes over it.

Measured on the live compiled routers:

| | Count |
|---|---|
| route x guard rows on mounted routers | **117** |
| …in **report** mode (never refuse) | **90** |
| …in **enforce** mode (do refuse) | **27** |
| mounted router files covered | **21**, including 5 under `TenantRouter/` |

> **Corrected after the audit (defects A-1 and A-4).** The first version of this
> table said 100 / 86 / 14 and covered no `TenantRouter/*` file at all. It was
> built by a **line-level grep**, which is wrong: on `userRoute.js:38` the
> `mode:"report"` on the line belongs to `ScopeListFilter`, a different
> middleware, while `RequirePermission` is called with **one argument** and
> therefore follows `PERMISSION_ENFORCE=enforce`. **`POST /api/user/list` — the
> busiest route on the box — does refuse today**, and the old table told the
> reader it could not refuse anyone.
>
> The table below is now generated from an **argument-level** parse
> (`live-dist-routes.json`), and `tests/route-guard-table-test.cjs` fails the
> build if the document drifts from it. The unit is one row per **route x guard**:
> a guard assigned to a const and reused — `tenantReportSchedules`' `canReport`,
> which guards all 8 report-schedule routes — contributes one row per route.
> Counting `RequirePermission` call sites instead gives a smaller number for the
> same facts.

---

## 4. Every route, its guard, and whether it refuses today

Generated from the live compiled routers on 181. Commented-out blocks are
excluded; `siteRoute.candidate.js` is excluded because `app.js` does not mount it.

<!-- BEGIN ROUTE-GUARD-TABLE (generated; do not edit by hand) -->

Rows: **117** route x guard pairs — **90** report, **27** enforce — across **21** mounted router files.

| Router | Method | Route | auth | admin | Permission key | Mode today | Refuses today? |
|---|---|---|---|---|---|---|---|
| `auditRoute.js` | GET | `/api/audit/log` | yes | yes | `phone_system_action.action.edit` | enforce | YES |
| `auditRoute.js` | GET | `/api/audit/timeline` | yes | yes | `phone_system_action.action.edit` | enforce | YES |
| `callQueueRoute.js` | DELETE | `/api/call-queue/remove` | yes | - | `phone_system_action.access.QUEUE.action.delete` *(old shape; tolerated)* | report | no - logs only |
| `callQueueRoute.js` | POST | `/api/call-queue/save` | yes | - | `phone_system_action.access.QUEUE.action.add/.edit` *(old shape; tolerated)* | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/analytics` | yes | - | `campaign.action.summary` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/call-script/answers-report` | yes | - | `campaign.action.summary` | report | no - logs only |
| `campaignRoute.js` | DELETE | `/api/campaign/call-script/delete` | yes | - | `campaign.action.delete` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/call-script/upsert` | yes | - | `campaign.action.add/.edit` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/change-state` | yes | - | `campaign.action.pause` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/compliance/report` | yes | - | `campaign.action.summary` | report | no - logs only |
| `campaignRoute.js` | DELETE | `/api/campaign/delete` | yes | - | `campaign.action.delete` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/detail` | yes | - | `campaign.action.view` | report | no - logs only |
| `campaignRoute.js` | DELETE | `/api/campaign/disposition/delete` | yes | - | `campaign.action.delete` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/disposition/general-single-summary` | yes | - | `campaign.action.summary` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/disposition/general-summary` | yes | - | `campaign.action.summary` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/disposition/upsert` | yes | - | `campaign.action.add/.edit` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/list` | yes | - | `campaign.action.view` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/live/snapshot` | yes | - | `campaign.action.summary` | report | no - logs only |
| `campaignRoute.js` | DELETE | `/api/campaign/template/campaign/delete` | yes | - | `campaign.action.delete` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/template/campaign/upsert` | yes | - | `campaign.action.add/.edit` | report | no - logs only |
| `campaignRoute.js` | POST | `/api/campaign/upsert` | yes | - | `campaign.action.add/.edit` | report | no - logs only |
| `contactRoute.js` | POST | `/api/contact/bulk/upsert` | yes | - | `contact.action.add` | report | no - logs only |
| `contactRoute.js` | DELETE | `/api/contact/delete` | yes | - | `contact.action.delete` | report | no - logs only |
| `contactRoute.js` | POST | `/api/contact/group/delete` | yes | - | `contact.action.delete` | report | no - logs only |
| `contactRoute.js` | POST | `/api/contact/group/upsert` | yes | - | `contact.action.edit` | report | no - logs only |
| `contactRoute.js` | POST | `/api/contact/upsert` | yes | - | `contact.action.edit` / `contact.action.add` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/disconnect` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/espocrm/connect` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/get-token` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | GET | `/api/crm/monday/get-token` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/msteams/connect` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/msteams/disconnect` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/odoo/connect` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/pipedrive/get-token` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/settings` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `crmRoute.js` | POST | `/api/crm/zoho/get-token` | yes | - | `integration.action.action_performed` | report | no - logs only |
| `didRoute.js` | PATCH | `/api/did/:uuid` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.update_forwarding` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/assign-did/:uuid` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/assign-number` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/assign-to-ivr` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.set_forwarding` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/call-forwarding` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.set_forwarding` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/create-order` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.buy` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | DELETE | `/api/did/delete-did/:did_number` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.release` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | GET | `/api/did/release-forwarding/:did_number` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.remove_forwarding` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/remove-assign-did` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/remove-forward-call-actions` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.remove_forwarding` *(old shape; tolerated)* | report | no - logs only |
| `didRoute.js` | POST | `/api/did/undo-release/:uuid` | yes | - | `virtual_numbers.access.VIRTUAL_NUMBER.action.release` *(old shape; tolerated)* | report | no - logs only |
| `faxRoute.js` | POST | `/api/fax/buy-did-numbers` | yes | - | `virtual_numbers.action.buy` | report | no - logs only |
| `faxRoute.js` | POST | `/api/fax/reserve-did-number` | yes | - | `virtual_numbers.action.buy` | report | no - logs only |
| `faxRoute.js` | POST | `/api/fax/send` | yes | - | `messages.action.send_fax` | report | no - logs only |
| `mediaRoute.js` | GET | `/api/media/:uuid/:type/:file_name` | yes | - | `reports.action.call_recording_listen` | enforce | YES |
| `omniRoute.js` | POST | `/api/omni/change-status` | yes | - | `omni_channel.action.edit` | report | no - logs only |
| `omniRoute.js` | POST | `/api/omni/connect` | yes | - | `omni_channel.action.add_team` | report | no - logs only |
| `omniRoute.js` | DELETE | `/api/omni/delete` | yes | - | `omni_channel.action.delete` | report | no - logs only |
| `omniRoute.js` | POST | `/api/omni/instagram/messages` | yes | - | `omni_channel.action.send` | report | no - logs only |
| `omniRoute.js` | POST | `/api/omni/system-token/generate` | yes | - | `omni_channel.action.add_team` | report | no - logs only |
| `omniRoute.js` | POST | `/api/omni/system-token/refresh` | yes | - | `omni_channel.action.add_team` | report | no - logs only |
| `paymentRoute.js` | ? | `/api/payment?` | **NO** | - | `billing.action.renew_plan` | report | no - logs only |
| `paymentRoute.js` | POST | `/api/payment/upgrade-trial-plan` | yes | - | `billing.action.change_plan` | report | no - logs only |
| `planRoute.js` | POST | `/api/plan/buy-extra-storage` | yes | - | `billing.action.change_plan` | report | no - logs only |
| `planRoute.js` | GET | `/api/plan/cancel/request/:uuid` | yes | - | `billing.action.cancel_plan` | report | no - logs only |
| `planRoute.js` | POST | `/api/plan/change/request` | yes | - | `billing.action.change_plan` | report | no - logs only |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/add` | yes | yes | `account_setting.access.USER.action.add` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/bulk-add` | yes | yes | `account_setting.access.USER.action.add` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/credentials` | yes | yes | `account_setting.access.USER.action.view` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/list` | yes | - | `account_setting.access.USER.action.view` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/remove` | yes | yes | `account_setting.access.USER.action.delete` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/resync` | yes | yes | `account_setting.access.USER.action.edit` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/rotate-secret` | yes | yes | `account_setting.access.USER.action.edit` | enforce | YES |
| `sipDeviceRoute.js` | POST | `/api/desk-phones/update` | yes | yes | `account_setting.access.USER.action.edit` | enforce | YES |
| `siteRoute.js` | DELETE | `/api/site/delete/:uuid` | yes | - | `account_setting.access.SITE.action.delete` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/bulk` | yes | yes | `account_setting.access.SITE.action.edit` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/bulk/preview` | yes | yes | `account_setting.access.SITE.action.edit` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/catalog` | yes | yes | `account_setting.access.SITE.action.view` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/company` | yes | yes | `account_setting.access.SITE.action.view` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/effective/user/:uuid` | yes | yes | `account_setting.access.USER.action.view` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/propagation` | yes | yes | `account_setting.access.SITE.action.view` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/save/:site_uuid` | yes | yes | `account_setting.access.SITE.action.edit` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/voicemail-pin/adoption` | yes | yes | `account_setting.access.USER.action.view` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/voicemail-pin/remind` | yes | yes | `account_setting.access.USER.action.edit` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/policy/voicemail-pin/save` | yes | yes | `account_setting.access.SITE.action.edit` | report | no - logs only |
| `siteRoute.js` | POST | `/api/site/upsert/:uuid?` | yes | - | `account_setting.access.SITE.action.edit` / `account_setting.access.SITE.action.add` | report | no - logs only |
| `smsV1Route.js` | DELETE | `/api/v1/meeting/:meetingId` | yes | - | `video.action.delete` | report | no - logs only |
| `smsV1Route.js` | POST | `/api/v1/meeting/record` | yes | - | `video.access.RECORDING` | report | no - logs only |
| `smsV1Route.js` | POST | `/api/v1/meeting/save` | yes | - | `video.action.create` | report | no - logs only |
| `smsV1Route.js` | POST | `/api/v1/meeting/send-invite` | yes | - | `video.action.invite` | report | no - logs only |
| `smsV1Route.js` | POST | `/api/v1/omni/setting/save` | yes | - | `omni_channel.action.edit` | report | no - logs only |
| `smsV1Route.js` | DELETE | `/api/v1/sms/delete-history` | yes | - | `messages.action.send_message` | report | no - logs only |
| `smsV1Route.js` | POST | `/api/v1/sms/send` | yes | - | `messages.action.send_message` | report | no - logs only |
| `smsV1Route.js` | POST | `/api/v1/sms/send-omni` | yes | - | `omni_channel.action.send` | report | no - logs only |
| `tenantRoute.js` | POST | `/api/tenant/greeting/create` | yes | - | `settings.action.greeting.add` | report | no - logs only |
| `tenantRoute.js` | DELETE | `/api/tenant/greeting/delete` | yes | - | `settings.action.greeting.delete` | report | no - logs only |
| `tenantRoute.js` | POST | `/api/tenant/greeting/update` | yes | - | `settings.action.greeting.edit` | report | no - logs only |
| `tenantRoute.js` | POST | `/api/tenant/greeting/upload-v2` | yes | - | `settings.action.greeting.add` | report | no - logs only |
| `tenantRoute.js` | POST | `/api/tenant/greeting/voice-upload-base64` | yes | - | `settings.action.greeting.add` | report | no - logs only |
| `tenantRoute.js` | DELETE | `/api/tenant/ivr/delete` | yes | - | `phone_system_action.action.delete` | report | no - logs only |
| `tenantRoute.js` | POST | `/api/tenant/ivr/upsert` | yes | - | `phone_system_action.action.add/.edit` | report | no - logs only |
| `TenantRouter/tenantCallHandling.js` | DELETE | `/api/tenant/call-handling/template/delete/:uuid` | yes | - | `phone_system_action.action.delete` | report | no - logs only |
| `TenantRouter/tenantCallHandling.js` | POST | `/api/tenant/call-handling/template/upsert/:uuid?` | yes | - | `phone_system_action.action.add/.edit` | report | no - logs only |
| `TenantRouter/tenantCompanySettings.js` | POST | `/api/tenant/user/company-settings/save` | yes | - | `phone_system_action.action.edit` | enforce | YES |
| `TenantRouter/tenantDepartment.js` | DELETE | `/api/tenant/department/delete/:uuid` | yes | - | `phone_system_action.action.delete` | report | no - logs only |
| `TenantRouter/tenantDepartment.js` | POST | `/api/tenant/department/upsert/:uuid?` | yes | - | `phone_system_action.action.add/.edit` | report | no - logs only |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/create` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/delete` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/get` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/list` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/run-now` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/toggle` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/types` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantReportSchedules.js` | POST | `/api/tenant/report/schedules/update` | yes | - | `reports.action.call` *(shared guard)* | enforce | YES |
| `TenantRouter/tenantUserTemplate.js` | DELETE | `/api/tenant/user/template/delete/:uuid` | yes | yes | `phone_system_action.action.edit` | enforce | YES |
| `TenantRouter/tenantUserTemplate.js` | POST | `/api/tenant/user/template/upsert/:uuid?` | yes | yes | `phone_system_action.action.edit` | enforce | YES |
| `userRoute.js` | POST | `/api/user/add-member` | yes | yes | `account_setting.access.USER.action.add` | enforce | YES |
| `userRoute.js` | POST | `/api/user/assign-role-bulk-users` | yes | yes | `account_setting.access.USER.action.edit` | enforce | YES |
| `userRoute.js` | DELETE | `/api/user/delete/:uuid` | yes | yes | `account_setting.access.USER.action.delete` | enforce | YES |
| `userRoute.js` | POST | `/api/user/list` | yes | - | `account_setting.access.USER.action.view` | enforce | YES |
| `userRoute.js` | POST | `/api/user/update/:uuid?` | yes | - | `account_setting.access.USER.action.edit` | enforce | YES |

<!-- END ROUTE-GUARD-TABLE -->

---

## 5. The 13 guards that asked in the minority spelling

This was the finding that gated the decision. **The premise stated here was
partly wrong and was corrected after an independent audit — read section 5a
before relying on anything below.** This section records what was measured and
what that measurement did, and did not, establish.

The seeded role trees live in `role_features.permission` (MySQL
`mycountrymobile_db` on 181): **4 roles** (`ADMIN`, `AGENT`, `MANAGER`,
`SUB-ADMIN`).

> **Correction, made after the first draft of this document.** An earlier version
> of this section said "17 plan rows each". That was wrong, and it made the
> numbers worse than reality. Each of the three non-owner roles has 17
> `role_features` rows, but **9 of them have `permission = NULL`** and only **8
> carry a real tree** (and those 8 are all distinct). The first measurement
> parsed the NULL rows as empty trees and counted them as refusals.
> A NULL row is **not** a refusal: `selectTree()` falls through to the next
> candidate — the PREDEFINED `roles` row, then `users.permission`, then the
> default-plan tree. Everything below uses the **8 real trees**.
> Measured with `SUM(permission IS NULL)`: 9 for each of AGENT, MANAGER and
> SUB-ADMIN. `ADMIN` has no row at all and passes everything by design.

Two key shapes the routers ask for **do not exist in `role_features` or
`custom_roles`** (they do exist in `roles.permission` — see 5a):

| Router asks for | The tree actually stores | Routes affected |
|---|---|---|
| `virtual_numbers.access.VIRTUAL_NUMBER.action.*` | `virtual_numbers.action.*` — `virtual_numbers` has only `IS_SHOW` and `action`, **no `access`** | 11 (`didRoute.js`) |
| `phone_system_action.access.QUEUE.action.*` | `phone_system_action.action.*` — `access.QUEUE` is the **boolean `true`**, not an object | 2 (`callQueueRoute.js`) |

A missing path is a refusal by design ("a missing key is NOT permission"), so
against **these two sources** the 13 refuse every non-`ADMIN` caller. That is
not the whole picture: `roles.permission` answers them `true`, which is exactly
what section 5a corrects.

**Controls that prove this is a key-shape bug and not simply an unticked box:**

- `faxRoute.js` asks `virtual_numbers.action.buy` — the shape the tree really
  uses — and it **is** granted, on 5–6 of the 17 plans depending on role.
- `siteRoute.js` asks `account_setting.access.SITE.action.add`, the same
  `access.X.action.verb` shape, and `account_setting.access.SITE` **is** an
  object with an `action` block. Granted on 7 of 17 plans. So the reader handles
  that shape correctly.
- `contact.action.*` reads back `{"add":true,"edit":true,"view":true,"delete":false}`.
- An invented key `zzz.nope` reads `None` against every tree, so the reader is
  not returning true for everything.

### The live log proves it independently

The guard writes a reason code with every report-mode line. In the live pm2 log
on 181 (`/root/.pm2/logs/default-api-error-23.log`) there are **915**
`permissionGuard: report mode, would have refused` lines. Cross-tabulating the
reason against whether the key is one of the broken shapes:

| reason | broken key shape | lines |
|---|---|---|
| `missing` | **yes** | **113** |
| `refused` | no | 801 |
| `scope` | no | 1 |

**Every single `missing` is a broken shape, and every `refused` is not — zero
exceptions.** `missing` means the dotted path was not found; `refused` means it
was found and was `false`. That is the guard's own verdict, arrived at
independently of my reading of the trees.

(Note: the same log holds **11,016** `planGuard` would-have-refused lines. Those
are a different guard on `PLAN_ENFORCE` and are not counted here.)

---

## 5a. The fix: canonical keys in the routers, and a guard that tolerates both shapes

> **This section was rewritten after an independent audit (defect A-2), and the
> first version of the fix was wrong in a way that would have refused people.**
>
> Section 5 said the old shape was "a shape no tree stores". **That is false.**
> `roles.permission` — candidate 3 in `PermissionTreeService.js:168`, the tree a
> company falls back to when its plan has a NULL `role_features` row — stores
> **both** old shapes and resolves them to `true` for **all four** roles, while
> storing **neither** new shape. I re-read it myself on 181: for ADMIN, AGENT,
> MANAGER and SUB-ADMIN alike, `virtual_numbers.access.VIRTUAL_NUMBER.action.buy`
> and `phone_system_action.access.QUEUE.action.add` are both `true`, and
> `virtual_numbers` there has the single sub-key `["access"]` — no `action` at all.
>
> So a **one-way** key change would have turned a pass into a refusal for any
> caller whose tree resolves that way. The exposure today is nil (0 companies sit
> on a plan with a NULL row, and the 6 with no row at all have only ADMIN users,
> who bypass the tree), but the reason was wrong, and the reason is what the next
> person relies on.

**Decision taken by the coordinator, 21 Sep, and revised by it after the audit:**
the seeded trees stay canonical for what the **routers ask for**, but the
**lookup tolerates both spellings**, because neither spelling is universal in
the real data.

| Tree source | `<module>.action.<verb>` | `<module>.access.<AREA>.action.<verb>` |
|---|---|---|
| `role_features` (24 real rows) | **yes** | no |
| `custom_roles` (16 rows) | **yes** | no |
| `roles.permission` (4 rows) | no | **yes, and true** |

So: the routers ask in the tree/website shape, and `RequirePermission` falls back
to the other shape when — and only when — the first lookup comes back `missing`
(absent), never when it comes back `false` (ticked off). A ticked-off box is
still a refusal.

**The data clean-up — adding the new shape to the four predefined
`roles.permission` rows so the fallback can be retired — belongs to the C1
migration lane, not here.** Every fallback logs one line naming both shapes and
the tree source, so that lane can see exactly what is still relying on it.

Both routers built their keys from a single constant, so 13 call sites are
fixed by two edits.

| File | Line | Was | Now |
|---|---|---|---|
| `src/routers/didRoute.ts` | 17→18 | `const NUMBERS = "virtual_numbers.access.VIRTUAL_NUMBER.action"` | `const NUMBERS = "virtual_numbers.action"` |
| `src/routers/callQueueRoute.ts` | 9→10 | `const QUEUES = "phone_system_action.access.QUEUE.action"` | `const QUEUES = "phone_system_action.action"` |

Resulting key mapping, old → new:

| Old key (resolved nowhere) | New key | Routes |
|---|---|---|
| `virtual_numbers.access.VIRTUAL_NUMBER.action.buy` | `virtual_numbers.action.buy` | `POST /api/did/create-order` |
| `…action.release` | `virtual_numbers.action.release` | `DELETE /api/did/delete-did/:did_number`, `POST /api/did/undo-release/:uuid` |
| `…action.assign_number` | `virtual_numbers.action.assign_number` | `/assign-number`, `/assign-did/:uuid`, `/remove-assign-did` |
| `…action.remove_forwarding` | `virtual_numbers.action.remove_forwarding` | `/remove-forward-call-actions`, `GET /release-forwarding/:did_number` |
| `…action.set_forwarding` | `virtual_numbers.action.set_forwarding` | `/assign-to-ivr`, `/call-forwarding` |
| `…action.update_forwarding` | `virtual_numbers.action.update_forwarding` | `PATCH /api/did/:uuid` |
| `phone_system_action.access.QUEUE.action.add` | `phone_system_action.action.add` | `POST /api/call-queue/save` (add branch) |
| `phone_system_action.access.QUEUE.action.edit` | `phone_system_action.action.edit` | `POST /api/call-queue/save` (edit branch) |
| `phone_system_action.access.QUEUE.action.delete` | `phone_system_action.action.delete` | `DELETE /api/call-queue/remove` |

**They stay in REPORT mode. This change does not start refusing anyone.**

### Why these are the right replacements — the website agrees with the trees

| Evidence | Where |
|---|---|
| The website asks for `virtual_numbers.action.view` — the tree shape, no `access` level | `src/router/index.tsx:1150`, `:1169`, `:1181`, `:1196` (9 uses) |
| The website treats `phone_system_action.access.QUEUE` as a **`feature:`** — an area gate, not a path to verbs | `src/router/index.tsx:1367`, `:1398`, `:1410`, `:1422` (6 uses) |
| The website asks for verbs at `phone_system_action.action.<verb>` under **`permission:`** | `src/router/index.tsx:622`, `:733`, `:1286`, `:1298` (18 uses of `.view`, 1 of `.edit`) |
| The trees store exactly those paths | `virtual_numbers.action` has `assign_number, buy, release, remove_forwarding, set_forwarding, update_forwarding, view`; `phone_system_action.action` has `add, delete, edit, view` |

So the website's own split — `feature:` for the area, `permission:` for the verb
— is the semantics the routers should have used. `access.QUEUE` is deliberately
left alone: it is the boolean area gate and remains valid.

One honest note: the compiled `callQueueRoute.js` never referenced the bare
`access.QUEUE` gate at all — every occurrence was followed by `.action`. So after
the patch that file contains zero `access.QUEUE` references, and that is correct,
not a lost check. The area gate is enforced by the website, not by this router.

### The test that would have caught all 13

`tests/permission-key-shape-test.cjs`, wired into `test:core`. It extracts every
key from the **first argument of every `RequirePermission` call** — in the source
twin *and* in the compiled bytes read from 181 — and evaluates each against all
24 real trees. A key that resolves in no tree fails the build.

`RequireInScope` keys are deliberately **excluded** and recorded separately
(`account_setting.access.USER.action.restore`, `person.suspend`,
`person.reactivate`, `person.signout`). `PermissionGuard` documents it as the
scope check alone, "for routes that have no tree key", so its key is a label.
An earlier draft of the test validated them and produced a false positive.

---

## 6. Blast radius, measured against the real trees

Each report-mode key evaluated against the real trees using the same reader as
`helpers/permissionTree.js`.

**A-3, wording corrected.** "8 real trees" is **per role**, not a platform total.
Across the three non-owner roles there are **24** non-NULL `role_features` rows,
plus **4** `roles.permission` trees and **16** `custom_roles` trees — **44 trees,
25 distinct**, all now in `tests/permission-trees-live-fixture.json`.

### Before the key fix

| Role | Granted on all 8 | Granted on some | **Refused on every tree** |
|---|---|---|---|
| `AGENT` | 4 | 70 | **13** |
| `MANAGER` | 8 | 66 | **13** |
| `SUB-ADMIN` | 10 | 64 | **13** |

### After the key fix

| Role | Granted on all 8 | Granted on some | **Refused on every tree** |
|---|---|---|---|
| `AGENT` | 4 | 83 | **0** |
| `MANAGER` | 8 | 79 | **0** |
| `SUB-ADMIN` | 10 | 77 | **0** |
| `ADMIN` | all | — | 0 — the account owner bypasses the tree |

Per switch area, after the fix, counting cases refused on every tree for every
role: **numbers 0, contacts 0, sites 0, queues 0.**

**The key fix removes the "locked out entirely" problem completely.**

**"Granted on some trees only" is the hazard that remains.** For AGENT, only 4
of 87 pairs are granted on all 8 trees; 83 depend on which tree the company's
plan resolves to. So flipping to enforce would still refuse real users based on
their plan, and those trees were seeded, not chosen by any customer.

### What the live log says would actually have happened

The 915 real `permissionGuard` would-have-refused lines in the pm2 log on 181,
re-evaluated for the same caller's role against the corrected key:

| | Requests |
|---|---|
| Logged as would-have-refused | **915** |
| Would now **pass**, purely because the key was corrected | **113** |
| Would **still** be refused after the fix | **802** |

And of those 802, **789 are one key**: `campaign.action.summary`, for `AGENT`.
The rest: `video.action.create` 8, `video.action.delete` 3,
`contact.action.edit` 1, `account_setting.access.USER.action.edit` 1.

So for the four areas this switch controls, after the key fix, the whole log
window contains **exactly one** request that would still be refused
(`contact.action.edit` ×1). `campaign.action.summary` is **not** covered by this
switch — `campaignRoute` still has its own `mcmShadow`.

---

## 7. The exact change to turn enforcement on

This lane adds `ROUTE_PERMISSION_ENFORCE` (`src/helpers/routeGuardMode.ts`).
It is **not set**, and unset means report — today's behaviour exactly.

Edit `/var/www/prod/default-api/.env` on 181 and restart `default-api`:

| Value | Effect |
|---|---|
| *(unset)* or empty | every area reports. **Today.** |
| `contacts` | only Contacts refuses; numbers, sites, queues still report |
| `contacts,sites` | those two refuse |
| `all` | all four areas refuse |
| `inherit` | the four areas stop overriding and follow `PERMISSION_ENFORCE` (currently `enforce`) |

The four areas are `numbers`, `contacts`, `sites`, `queues` — the four routers
that had the hard-coded constant. The other report-mode routers
(`campaignRoute`, `crmRoute`, `faxRoute`, `omniRoute`, `paymentRoute`,
`planRoute`, `smsV1Route`, `tenantRoute`) still carry their own `mcmShadow` and
are **not** covered by this switch; they are listed in the table and are a
follow-up.

### Recommended flip order

**Nothing has been flipped. This is a recommendation, not an action.**

1. **Deploy the key fix first, still in report mode.** `didroute-keys` and
   `callqueue-keys` in the dist patcher. This changes no refusal — every guard
   involved is in report mode — but it makes the log tell the truth. Today 113
   of the 915 log lines are noise from a key that could never match.
2. **Watch the would-have-refused log for a clean window.** The count to watch
   is `permissionGuard … "reason":"refused"` for the four areas. `"reason":
   "missing"` should fall to **0** once the fix is live; if it does not, a key
   was missed and the build gate in `permission-key-shape-test.cjs` will say so.
   ```
   ssh root@104.194.8.181 'grep "permissionGuard: report mode" /root/.pm2/logs/default-api-error-23.log \
     | grep -c "\"reason\":\"missing\""'      # expect 0 after the fix
   ```
3. **Flip one area at a time**, smallest blast radius first. On the evidence
   above the order is `queues` → `numbers` → `sites` → `contacts`: after the fix
   the log window holds zero would-be refusals for the first three and exactly
   one for contacts.
   ```
   ROUTE_PERMISSION_ENFORCE=queues            # then restart default-api
   ```
4. **Leave `all` and `inherit` until last.** Both pull in every area at once,
   and `inherit` additionally hands the four areas to `PERMISSION_ENFORCE`,
   which is already `enforce`.
5. **`campaign.action.summary` is the real remaining blocker** — 789 of the 802
   post-fix refusals, all `AGENT`. It is **not** covered by this switch.
   Whoever takes on `campaignRoute` should decide whether AGENT is genuinely
   meant to be denied campaign summaries, or whether that is a second seeding
   error, **before** campaign enforcement is contemplated.

---

## 8. Routes with no `auth` at all

Measured on the live compiled routers, and against 6h 24m of
`/var/log/nginx/api_access.log` on 181 (02:08–08:32 UTC, 21 Sep).

| Route | auth today | Live requests in that window | Decision |
|---|---|---|---|
| `POST /api/didw/list` | **none** | **0** | auth added in this lane |
| `POST /api/didw/order` | **already has auth on 181** | 0 | see section 9 — source is behind live |
| `GET /api/did/list` | **none** | **0** | **already built** by `security/lane-u-did-list-auth-20260920`, owner-approved 20 Sep, not yet deployed. Not rebuilt here. |
| `GET /api/plan/list` | **none** | **17** | stays public — see below |

**Control for those zeros**, same grep, same log file: `api/user/list` **8604**,
`api/call-queue` **13770**, `api/numbers/list` **742**. The grep works, so the
zeros are real absences.

**Control for "nothing calls them":** a sweep of both frontends, all 28 service
repos on 215 and `captain-api-py` found no caller for `didw/list`, `didw/order`
or `did/list`. In the unified frontend the `didw/list` constant was moved to
`/api/numbers/list`, which is authenticated. Seven FreeSWITCH/Lua/config repos
returned zero for every URL-shaped control too, so their zeros are **weak** and
are reported as such rather than asserted.

### `GET /api/plan/list` is deliberately left public

It is load-bearing. 17 real browser requests in the window, referer
`https://unified.mycountrymobile.com/`, returning 200. The pricing page provably
renders only when there is no token — the router puts it under `AuthRemover`,
which redirects to the dashboard when a token exists — so the request is
unconditionally anonymous. Sign-up, get-started and the sign-up payment step are
on the same branch. A 401 there would also trip the frontend's session-teardown
path (`services/api/axios.tsx`) for a visitor who never had a session.

So it is **narrowed, not gated**. It returns 7 plans with 55 fields each. An
anonymous caller now loses 12 internal fields; a caller with a valid token gets
exactly what it gets today.

Hidden from anonymous callers: `inbound_ratecard_uuid`, `outbound_ratecard_uuid`,
`sms_rate_card_uuid`, `mms_rate_card_uuid`, `fax_rate_card_uuid`, `fax_countries`,
`sms_countries`, `free_outbound_fax`, `free_outbound_mms`, `number_of_agents`,
`tollfree_did_count`, `tollfree_rates`.

Each was checked: the five rate-card ids are referenced only in
`src/pages/admin-settings/billing/plan/index.tsx`, which is behind
`ProtectedRoute`; the other seven appear nowhere in either frontend.

**What was deliberately NOT done:** rows are not filtered. Deciding which plans a
stranger may see (`show_on_pricing`, `custom_plan`, `status`) is a product
decision, and guessing it would break sign-up. **OPEN** for the owner.

---

## 9. The source is behind the live system, and deploying it would re-open doors

| Route | Live dist on 181 | Source, every branch in `mcm-repos/default-api` |
|---|---|---|
| `POST /api/didw/order` | has `auth` | **no auth** |
| `POST /api/didw/reservation/general` | has `auth` | **no auth** |
| `POST /api/didw/reservation/quantity` | has `auth` | **no auth** |

Checked across 8 branches including the three newest (`build/c7-c14-20260921`,
`build/c7-20260921`, `build/audit-outcome-20260920`). **Control:** the same probe
found `/entitlement` present on all of them, so the search works and the absence
is real.

**A rebuild-and-deploy from source today would silently remove authentication
from a route that places real carrier orders.** This lane's source commit adds
the `auth` back to all three so source matches live rather than regressing it.

Related: `src/helpers/permissionTree.ts` is not in the checked-out branch's tree
at all (only on `lane/roles`), and `tenantCompanySettings.ts` /
`CompanySettingsSectionGuard.ts` exist only as uncommitted working-tree files in
the shared checkout. Much of what runs on 181 has never been committed.

---

## 9a. Company settings: the save path, and three section names that do not exist

Live bytes on 181, `dist/routers/TenantRouter/tenantCompanySettings.js:18`:

```js
tenantCompanySettingsRoute.post("/user/company-settings/save", AuthMiddleware_1.default,
    (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.edit"),
    (0, CompanySettingsSectionGuard_1.RequireCompanySectionPermission)(),
    (0, responseHelper_1.catchErrors)(save));
```

The permission guard here passes **no** mode, so it inherits
`PERMISSION_ENFORCE=enforce` and does refuse. But there is **no
`RequireAdminRole`**, unlike the sibling template path.

`dist/middlewares/CompanySettingsSectionGuard.js:32-36` maps only three sections:

```js
exports.SECTION_PERMISSION_KEYS = {
    campaign_timers: "campaign.timers.manage",
    break_reasons:   "breaks.reasons.manage",
    duty_policy:     "duty.lock",
};
```

and line 103-104 is `if (!guard) return next();` — **any other section falls
straight through.**

### The brief's three section names are wrong, and I did not use them

The brief named `calling_permissions`, `ring_time` and `voicemail`. None of those
strings exists. Measured from the **real data**: all 82 tenant databases on 181,
`company_settings.section`, unioned.

| Section actually stored | Rows | Mapped to a permission key? |
|---|---|---|
| `transcription` | 30 | no — falls through |
| `recording` | 30 | no |
| `display_number` | 30 | no |
| `ai_call_monitoring` | 30 | no |
| `operational_hours` | 29 | no |
| `greetings` | 27 | no |
| `company_holidays` | 21 | no |
| `emergency_address` | 18 | no |
| `break_reasons` | 18 | **yes** |
| `duty_policy` | 14 | **yes** |
| `campaign_timers` | 13 | **yes** |
| `company_policies` | 12 | no |
| `company_messaging` | 11 | no |
| `queue` | 9 | no |
| `queue_alerts` | 8 | no |
| `desk_phones` | 8 | no |
| `company_security` | 8 | no |
| `numbers` | 5 | no |
| **`company_calling_permissions`** | 4 | no — the brief called this `calling_permissions` |
| **`voicemail_pin`** | 3 | no — the brief called this `voicemail` |
| `role` | 3 | no |
| `site_hours` | 2 | no |
| `cost_centres` | 2 | no |
| `company_profile_fields` | 2 | no |
| `company_identity` | 2 | no |
| **`company_ring_time`** | 1 | no — the brief called this `ring_time` |

So the gap is **23 of 26 sections**, not three. Adding the brief's three names
would have created exactly the bug in section 5: a guard keyed to a string the
data never contains.

### What was built, and what was deliberately not

**Built** (dist patcher, fix `settings-admin`): `RequireAdminRole` added to the
save route. This guards **all 26 sections uniformly** and makes the gateway
agree with tenant-api, which already answers 403 *"Only an admin can change
company settings"* (`tenant-api/src/controllers/CompanySettingsController.ts:138-139`,
`isAdmin` at line 34).

**Not built, deliberately:** no new entries were added to
`SECTION_PERMISSION_KEYS`. Mapping `company_ring_time` or
`company_calling_permissions` to a permission key means **inventing a policy** —
deciding which role may change ringing behaviour. That is the owner's decision,
not a builder's, and there is no existing key that obviously fits. **OPEN.**

**Worth noting for whoever takes that on:** tenant-api trusts the
`X-User-role` header that default-api sends (same controller, lines 16-18). The
gateway check is therefore the real one; the tenant-api check is only as strong
as the assumption that nothing else can reach tenant-api directly.

---

## 10. Recorded as OPEN — evidence only, deliberately not changed

### 10.1 Billing has no owning-user or role check
Another team's section; the pack says do not touch billing permissions. **No
change was made.**

- `dist/routers/billingRoute.js` — `POST /api/billing/list` scopes by company only.
- `dist/routers/cardRoute.js` — card set-default and delete likewise.
- For contrast, `paymentRoute.js` does carry `RequirePermission("billing.action.change_plan", mcmShadow)` on `/upgrade-trial-plan` — in **report** mode, so it never refuses either.

**Status: OPEN.**

### 10.2 captain-api tenant routers have company scoping but no role check
Out of this programme. `/home/ucaas/UCAAS/captain/captain-api-py`. **No change
was made. Status: OPEN.**

### 10.3 Recording playback
`GET /api/media/:uuid/:type/:file_name` carries
`RequirePermission("reports.action.call_recording_listen")` in **enforce** mode —
it is one of the 14 that do refuse. **This does not mean cross-tenant recording
access is closed.** A permission check answers "may this role listen to
recordings", not "does this recording belong to this caller". Ownership is a
different question and remains the owner's designated urgent item. Nothing in
this lane touched it. **Status: OPEN.**

### 10.4 Eight more routers still carry their own `mcmShadow`
`campaignRoute`, `crmRoute`, `faxRoute`, `omniRoute`, `paymentRoute`,
`planRoute`, `smsV1Route`, `tenantRoute` are not covered by the new switch.
They are in the table. **Status: OPEN.**

---

## 11. What an auditor should run after deploy

Full commands, expected output and the rollback are in
`backend-patches/default-api/api-guard-truth/README.md`. Every proof is a pair —
the call that must be refused **and** the call that must still succeed.
