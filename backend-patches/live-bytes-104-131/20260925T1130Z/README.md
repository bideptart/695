# Unified backend on 104.131.68.96 (`mcm-backend-new`), read 20260925T1130Z

A verified read of every service build and the admin portal on the new backend host,
taken **before** any patch was applied to it. Layout inside the tarball is the host's own
path without the leading `/`. `MD5SUMS` (read here) and `MD5SUMS.read-on-host` agree
on all 1466 files. No `.env`, key or node_modules file was copied.

Restore one service: `tar xzf all-services-dist-and-admin-portal.tgz var/www/prod/<svc>/dist`,
rsync it back to the host, `pm2 reload <svc>`.

## What the old host (104.194.8.181) had that this one does not - default-api

Compared with the full read in `../live-bytes-181/20260922T0758Z/default-api-and-tenant-api-dist.tgz`
(496 files). **That tarball is the backup to redeploy every file below.** Changes made on
181 after 22 Sep 07:58 are in their own `backend-patches/<name>/` folders.

### Files absent here (38)

- `controllers/CallTranscribe/index.js`
- `controllers/CaptainInternal/index.js`
- `controllers/CentralAuditHistoryController.js`
- `controllers/SitePolicyController.candidate.js`
- `controllers/SitePolicyController.js`
- `helpers/auditRedaction.js`
- `helpers/newUserSeeds.js`
- `helpers/queueTargets.js`
- `helpers/trustedDeviceToken.js`
- `lib/checkSync.js`
- `lib/numberRelease.js`
- `middlewares/ScopeListFilter.js`
- `middlewares/SignupCaptchaGuard.js`
- `routers/siteRoute.candidate.js`
- `services/AdminPortalAccessService.js`
- `services/AiConversationService.js`
- `services/AiReplySuggestionsService.js`
- `services/AiWritingService.js`
- `services/CentralAuditHistoryService.js`
- `services/companyProfileEvent.js`
- `services/identityOutboxLogic.js`
- `services/identityProfileEvent.js`
- `services/MasterOtpSettingService.js`
- `services/policyRegistry.js`
- `services/policyResponse.js`
- `services/ProjectionVerificationService.js`
- `services/PropagationAuditService.candidate.js`
- `services/PropagationAuditService.js`
- `services/propagationHealth.js`
- `services/settingsHierarchy.js`
- `services/SettingsHierarchyService.js`
- `services/sitePolicyEvent.js`
- `services/SitePolicyService.js`
- `services/VoicemailPinRolloutService.candidate.js`
- `services/VoicemailPinRolloutService.js`
- `workers/CompanyProfileOutboxDispatcher.js`
- `workers/IdentityOutboxDispatcher.js`
- `workers/OfficePolicyOutboxDispatcher.js`

### Files only here (8) - do NOT overwrite blindly

This host is a different line of development, not only an older one: it carries a
Retention Policy feature and a `services/ai/` layout the 22 Sep read does not.

- `controllers/RetentionPolicyController.js`
- `helpers/auditOutcome.js`
- `models/request/IRetentionPolicyAttributes.js`
- `models/RetentionPolicy.js`
- `routers/retentionRoute.js`
- `services/ai/AiConversationService.js`
- `services/ai/AiWritingService.js`
- `services/RetentionPolicyService.js`

### Files in both: 149 different, 309 identical, 

## Production patch markers found on this host at the time of the read

Only `plan-entitlement-guard` of the nine checked. Missing: support-line-sales-led,
sell-dial-tiers, addon-list-accepts-limit, renewal-honours-snapshot, own-plan-bypasses-status,
captcha-legacy-row-hotfix, MCM_PERM_SHADOW_V2, MCM_QUEUE_SCOPE_V2.

## Other services

The 181 reads saved chat-api, tenant-api, crm-integration-api and socket-api (22 Sep);
campaign-api is preserved as git tag `archive/rescue/campaign-api-20260921`. The remaining
services on this host (calendar, contact, media, notification, security, sms, socket-presence,
video) have no 181 copy in this repo to compare against.

## Applied on this host after the read (2026-09-25, 11:32-11:35Z)

The tarball above is the state **before** these; each patcher also left `*.bak-<marker>-<stamp>`
beside every file it touched on the host.

| Patch | Files | Result |
|---|---|---|
| renewal-honours-snapshot | helpers/CommonHelper.js | renewal charges the purchased price; prerequisite in CronController present |
| addon-list-accepts-limit | validators/AddonValidator.js, controllers/Admin/AdminAddonController.js | super-admin Add-ons list accepts `limit` |
| own-plan-bypasses-status | controllers/PlanController.js | anonymous plan list unchanged (13 rows before and after) |
| support-line-sales-led | models/Plan.js, controllers/Admin/PlansController.js | schema already had CX and sales_led; 24 plan rows identical; plan/list carries sales_led again |

Not applied (anchors refused on this host's different files): sell-dial-tiers, public-write-guard
(MCM_PERM_SHADOW_V2), the three contact-center-authz queue patches, captcha-legacy-row-hotfix
(its target, the signup-v2 captcha guard, is absent here).
