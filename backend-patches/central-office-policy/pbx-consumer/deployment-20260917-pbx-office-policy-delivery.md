# PBX office-policy delivery deployment — 17 Sep 2026

## Outcome

Unified now dispatches `office.policy.updated.v1` independently from identity
events. The PBX central consumer validates each event against the authoritative
`site_policy_sections` row and records only a version/integrity receipt. It does
not copy office settings.

This closes the central signal/acknowledgement gap. It does **not** yet make the
FreeSWITCH XML dialplan consume the six office sections; switch host
`167.99.4.91` did not accept the available SSH key, so no switch code was
changed or claimed as deployed.

## Production changes on 104.194.8.181

- Extended `/var/www/prod/pbx-identity-consumer` to accept:
  - `POST /events/office-policy`
  - `POST /reconcile/office-policy`
- Added receipt table `pbx_office_policy_receipts` at consumer startup.
- Added `/var/www/prod/default-api/dist/workers/OfficePolicyOutboxDispatcher.js`.
- Added and started PM2 process `office-policy-outbox-dispatcher`.
- Added `/etc/unified/office-policy-outbox.env` with mode `0600`.
- Restricted the existing identity dispatcher claim query to
  `identity.profile.updated.v1`, preventing the two workers from claiming each
  other's deliveries.

## Verification

- PBX consumer tests: 15 passed, 0 failed, in staging and after deployment.
- JavaScript syntax checks passed for both dispatcher workers and the consumer.
- PBX health returned `pbx-central-consumer`, both event types, and
  `office_policy_storage: version_receipt_only`.
- PM2: PBX consumer, identity dispatcher, and office-policy dispatcher online.
- Invalid unsigned office-policy request returned HTTP 401.
- Existing identity events remained healthy: 146 events published; 146
  published deliveries for each of billing, campaign, and PBX.
- Production had no office-policy rows/events at verification time, so the new
  receipt count correctly remained 0 and no customer policy was changed.
- The PBX deadlock messages visible in the old log predated this deployment
  (log mtime `2026-09-17 07:10:38 UTC`); the new worker error log was empty.

## Rollback

- PBX consumer backup:
  `/var/www/prod/pbx-identity-consumer.bak-office-policy-20260917-2225`
- Identity dispatcher backup:
  `/var/www/prod/default-api/dist/workers/IdentityOutboxDispatcher.js.bak-office-policy-20260917-2225`
- Stop/delete PM2 process `office-policy-outbox-dispatcher`, restore the two
  backups, restart `pbx-identity-consumer` and `identity-outbox-dispatcher`, then
  save the PM2 list.

## Remaining PBX runtime gap

The dialplan mirror still reads legacy office hours from company section
`site_hours`, and its recording/display-number paths do not yet use the central
office layer. The next build must add a direct read of
`site_policy_sections` with the same company → office → user resolver, then be
tested against and deployed to the verified live switch host.
