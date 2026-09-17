# Non-AI propagation rollout — deployment record

Date: 17 September 2026 (Asia/Kolkata)

## Scope

AI was explicitly deferred. This rollout closes every other known central
profile propagation gap:

- user profile -> Video;
- company profile -> PBX, Video, Campaigns and Billing;
- company-profile transactional-outbox dispatch and consumer registration.

The propagation dashboard intentionally continues to show AI as missing.

## Production result

All 148 existing `identity.profile.updated.v1` events now have published
delivery receipts for each non-AI target:

| Consumer | Published | Pending/retry | Failed |
| --- | ---: | ---: | ---: |
| PBX | 148 | 0 | 0 |
| Video | 148 | 0 | 0 |
| Campaigns | 148 | 0 | 0 |
| Billing | 148 | 0 | 0 |

Video created 148 versioned identity projections. A read-only reconciliation
found zero drift in meeting host names, internal invitee names and recording
sharer names.

There were no company-profile events in the outbox at deployment time. The new
dispatcher registered PBX, Video, Campaigns and Billing and is ready for the
first real company update. No test company edit was manufactured.

## Architecture

- Video consumer runs on localhost port 3034 and accepts signed user-profile
  and company-profile events.
- Video user events update only records matching both company UUID and user
  UUID. External guests are never rewritten.
- Campaign and Video keep separate versioned company projections.
- PBX and Billing validate the central `companies` owner and store monotonic
  version receipts because they already use the central SQL owner.
- The company dispatcher uses the same delivery table, retries, dead-letter
  handling, HMAC signing and consumer heartbeat registry as user propagation.
- Consumer secrets remain in root-only files under `/etc/unified` and were not
  printed during setup.

## Verification

- Focused test suite: 33 of 33 passed.
- All modified/new JavaScript files passed syntax checks.
- Company dispatcher compiled from canonical TypeScript with esbuild.
- PBX, Video, Campaign and Billing health endpoints returned HTTP 200.
- `video-identity-consumer` and `company-profile-outbox-dispatcher` are online
  in PM2 and saved for reboot recovery.
- Authenticated dashboard verification showed:
  - User profile: PBX, Video, Campaigns and Billing connected; AI missing.
  - Company profile: PBX, Video, Campaigns and Billing connected; AI missing.
  - Two visible tenant events showed Delivered in all four non-AI columns.
  - Browser console contained no errors.

## Production files and processes

API host: `104.194.8.181`

New:

- `/var/www/prod/video-identity-consumer`
- `/var/www/prod/default-api/dist/workers/CompanyProfileOutboxDispatcher.js`
- `/var/www/prod/default-api/run-company-profile-outbox.sh`
- `/etc/unified/company-profile-outbox.env`
- PM2 `video-identity-consumer`
- PM2 `company-profile-outbox-dispatcher`

Updated:

- `/var/www/prod/campaign-identity-consumer/src/server.js`
- `/var/www/prod/billing-identity-consumer/src/server.js`
- `/var/www/prod/pbx-identity-consumer/src/server.js`
- `/etc/unified/identity-outbox.env`

## Backups and rollback

Live file backups:

- `/var/www/prod/campaign-identity-consumer/src/server.js.bak-20260917-non-ai-propagation`
- `/var/www/prod/billing-identity-consumer/src/server.js.bak-20260917-non-ai-propagation`
- `/var/www/prod/pbx-identity-consumer/src/server.js.bak-20260917-non-ai-propagation`
- `/etc/unified/identity-outbox.env.bak-before-non-ai-propagation-20260917`

Rollback consists of stopping and deleting the two new PM2 processes,
restoring the four listed backups, restarting the three existing consumers and
the identity dispatcher, then saving PM2. Projection and receipt tables may be
left unused; they do not alter the central owners.

## Customer impact

No profile, company setting, office policy, role assignment or billing record
was changed to test this release. Only existing copied Video display names were
reconciled to their already-authoritative central profile values.

