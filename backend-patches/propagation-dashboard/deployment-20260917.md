# Central propagation dashboard — deployment record

Date: 17 September 2026 (Asia/Kolkata)

## Outcome

The tenant-scoped propagation dashboard is live at:

`https://unified.mycountrymobile.com/admin-settings/company/change-log`

It separates three facts that were previously easy to confuse:

1. A central change was recorded.
2. A product dispatcher is connected.
3. That product delivered the individual change.

The dashboard reports PBX, Video, Campaigns, AI and Billing independently and
keeps missing integrations visible as **Not connected** rather than treating
the change as successful.

## Verified production findings

For the authenticated company used during verification:

| Central change | Required systems | Connected / receipt evidence | Missing integration |
| --- | --- | --- | --- |
| User profile | PBX, Video, Campaigns, AI, Billing | PBX, Campaigns, Billing | Video, AI |
| Company profile | PBX, Video, Campaigns, AI, Billing | None | PBX, Video, Campaigns, AI, Billing |
| Office phone rules | PBX | PBX | None |
| Office transcription and AI | PBX, AI | PBX | AI |

The live tenant displayed two recent user-profile events. Each showed
Delivered for PBX, Campaigns and Billing, and Not connected for Video and AI.
The full correlation ID is retained for troubleshooting.

## Source and API

- Canonical source: `/home/ucaas/mycountrymobile-web`
- API route: `POST /api/site/policy/propagation`
- Protection: authentication, administrator role and Site view permission
- Tenant boundary: `domain_outbox.tenant_id = auth.company_uuid`
- Read limit: 1–250 events
- Sensitive raw payloads are not returned.
- New registry: `domain_outbox_consumer_registry`
- Identity and office-policy dispatchers heartbeat their configured consumers.

No customer setting, profile, company rule or role assignment was changed by
this deployment.

## Checks completed

- Source contract tests: 6 of 6 passed.
- Frontend ESLint: passed.
- Frontend TypeScript project build: passed.
- Backend JavaScript syntax checks: passed.
- Isolated Vite production build: passed (5,778 modules).
- Public page: HTTP 200.
- Protected API without login: HTTP 401.
- Public lazy chunk SHA-256:
  `fddf1f41a91936d0df4991a0a64c97ab6599ff771f81779d81b007a2493ca27b`
- Authenticated browser: dashboard, delivery table, coverage map and preserved
  configuration-history tab all rendered successfully.
- Browser console after verification: no logged errors.

## Production deployment

API host `104.194.8.181`:

- Added migration `20260918010000-propagation-consumer-registry.js`.
- Added `dist/services/PropagationAuditService.js`.
- Updated `dist/controllers/SitePolicyController.js`.
- Updated `dist/routers/siteRoute.js`.
- Updated identity and office-policy dispatcher workers.
- Restarted only `default-api`, `identity-outbox-dispatcher` and
  `office-policy-outbox-dispatcher`; all returned online.

Frontend host `134.119.214.215`:

- Replaced only the existing lazy route chunk:
  `/home/mycountrymobile-web/dist/assets/company-change-log-Bdn-L6Va.js`
- The main bundle, HTML and CSS were not replaced, avoiding publication of
  unrelated unfinished source changes.

## Backups and rollback

Backend backups on `104.194.8.181`:

- `dist/controllers/SitePolicyController.js.bak-20260917-propagation-dashboard`
- `dist/routers/siteRoute.js.bak-20260917-propagation-dashboard`
- `dist/workers/IdentityOutboxDispatcher.js.bak-20260917-propagation-dashboard`
- `dist/workers/OfficePolicyOutboxDispatcher.js.bak-20260917-propagation-dashboard`

Frontend backup on `134.119.214.215`:

- `/home/mycountrymobile-web/dist/assets/company-change-log-Bdn-L6Va.js.bak-20260917-propagation-dashboard`
- Backup SHA-256:
  `0181a44721c81ecde4f16ce22dcec4f4cca5b11ac4ca10be3a50715123feb964`

Rollback is performed by restoring the listed backups and restarting the same
three PM2 processes. The registry table can remain safely unused; removing it
is not required for application rollback.

## Next build order

1. Add Video and AI consumers for `identity.profile.updated.v1`.
2. Add the AI consumer for office transcription and AI-monitoring policy.
3. Add PBX, Video, Campaigns, AI and Billing consumers for
   `company.profile.updated.v1`.
4. Add alert thresholds and retry controls after the missing consumers exist.

