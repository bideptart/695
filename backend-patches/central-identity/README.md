# Central identity foundation — profile version, audit and transactional outbox

Status: profile owner/audit/outbox deployed to production on 2026-09-16. The
campaign, PBX and billing consumers, dispatcher and recurring reconciliation safety net
were activated on 2026-09-17. Production verification finished with all 146
current users synchronized in all three consumers and all deliveries published.

This is the first central-data foundation for Unified. It upgrades the existing
`/api/profile/self` owner introduced by `backend-patches/trusted-devices-profile`.
It does not create another profile endpoint.

For every real self-profile change, one database transaction now:

1. locks the user's authoritative row;
2. compares only the allowed profile fields;
3. updates the row and increments `users.profile_version`;
4. writes an immutable before/after row to `identity_profile_history`;
5. writes `identity.profile.updated.v1` to `domain_outbox` with the same event,
   tenant, user, version and correlation IDs.

If nothing changed, no version is incremented and no audit/outbox row is
created. The API returns the current profile and `saved: []`.

## Why this is central rather than "copy the name everywhere"

The `users` row remains the owner. PBX, video, campaigns, directory and other
services may keep projections, but each projection must store the immutable
`user_uuid` and last applied `profile_version`. Consumers must ignore duplicate
or older versions. The outbox makes the source update and the promise to publish
inseparable: either both commit, or neither commits.

## Event contract

```json
{
  "event_id": "uuid",
  "event_type": "identity.profile.updated.v1",
  "tenant_id": "company uuid",
  "aggregate_type": "user_profile",
  "aggregate_id": "user uuid",
  "aggregate_version": 2,
  "occurred_at": "ISO-8601",
  "actor": { "type": "user", "id": "user uuid" },
  "correlation_id": "uuid or accepted request correlation id",
  "changed_fields": ["first_name", "last_name"],
  "data": {
    "uuid": "user uuid",
    "first_name": "Sajid",
    "last_name": "Kapadia",
    "job_title": null,
    "pronouns": null,
    "interface_language": "en",
    "profile_version": 2
  }
}
```

## Files

- `default-api/migrations/20260916120000-central-identity-profile-outbox.js`
  adds `users.profile_version`, `identity_profile_history`, and the generic
  `domain_outbox` table. The migration is idempotent.
- `default-api/src/services/identityProfileEvent.ts` is the import-free event,
  diff, snapshot and correlation-ID contract.
- `default-api/src/services/ProfileSelfService.ts` replaces the existing
  service with the transactional version.
- `default-api/src/controllers/ProfileSelfController.ts` passes tenant, actor
  and correlation context and returns version/event information.
- `tests/` proves the pure contract and checks the migration/service contain
  the atomicity invariants.
- `build-dist.sh` creates syntax-checked CommonJS deployment files and a
  SHA-256 manifest without rebuilding or overwriting the live API.

## Dependency

The target default-api must already contain the profile-self files from
`backend-patches/trusted-devices-profile`. `apply.sh` refuses to proceed if the
expected route/service are absent.

## Source build reference

```bash
bash backend-patches/central-identity/apply.sh --check /path/to/default-api
bash backend-patches/central-identity/tests/run.sh
bash backend-patches/central-identity/build-dist.sh /path/to/default-api-source
bash backend-patches/central-identity/apply.sh /path/to/default-api
cd /path/to/default-api
npm run build
```

Deploy only after compiling against the actual API source and checking live
dist hashes. Production API artifacts reside at `/var/www/prod/default-api` on
104.194.8.181; canonical patch sources remain here on server 215. Inspect pending
migrations and execute only the reviewed migration; a blanket migration run can
also apply unrelated pending work. The Phase 2 run additionally recorded the
previously pending `20260907160000-create-sip-devices-table.js` migration.

## Dispatcher and delivery ledger

`domain_outbox_deliveries` records delivery independently for every consumer.
This prevents a successful video delivery from hiding a failed PBX or campaign
delivery. The worker claims rows with `FOR UPDATE SKIP LOCKED`, recovers stale
claims, signs the exact JSON body with HMAC-SHA256, retries with exponential
backoff, and moves a consumer delivery to `dead_letter` after the configured
attempt limit.

Consumers are explicit; secrets do not live in Git:

```text
IDENTITY_OUTBOX_CONSUMERS_JSON=[{"key":"video","url":"https://consumer/events/identity","secret":"..."}]
```

Run the worker as its own supervised process:

```bash
node dist/workers/IdentityOutboxDispatcher.js
```

If no consumer is configured, the worker exits without claiming or marking any
event. A 2xx response is the only delivery success. Consumers must deduplicate
by `event_id` and reject an `aggregate_version` not newer than their stored
version.

## Consumer rollout after this patch

1. Integration-test and activate the dispatcher with a reviewed consumer.
2. Add one consumer at a time: directory, PBX/SIP,
   campaigns, notifications.
3. Store `profile_version` in every projection and reject older events.
4. Add reconciliation comparing owner version with every consumer version.
5. Remove copied-name ownership and the legacy whole-user profile write only
   after every tenant has zero mismatches for the agreed observation window.

The web application now overlays `/api/profile/self` into its global signed-in
user context. Video/Jitsi therefore reads the authoritative central name rather
than the lagging broad session payload; this is a direct read, not a second
video-owned profile copy.

The frontend also refreshes the central profile every 30 seconds in active tabs,
checks the returned user UUID before merging name fields, and updates the Jitsi
conference display name when the shared name changes after joining. Existing
open tabs must first reload to receive this frontend code. This does not yet
implement backend consumers, company/office policy propagation, or cross-product
reconciliation. A real rename during an active meeting remains an end-to-end
acceptance check; compilation and page loading alone do not prove it.

## Definition of done for a rename

`SK3 Developer -> Sajid Kapadia` is complete only when the owner version and all
required consumer versions match, failed deliveries are visible/retriable, and
the audit row links the actor, before/after state and propagation event.

## Phase 3: campaign projection consumer

`campaign-identity-consumer/` is the first product consumer. It runs as a
separate localhost-only service rather than rebuilding the patched campaign API
bundle. For each signed `identity.profile.updated.v1` event it:

1. verifies the exact request body with HMAC-SHA256;
2. validates event, tenant, user and monotonic profile-version invariants;
3. updates matching queue members, queue managers and active agent
   `user_detail` projections by immutable user UUID;
4. records the applied version and counts in the campaign MongoDB
   `identity_profile_projections` collection;
5. rejects older events and safely replays the current version to repair drift
   without overwriting a newer version;
6. provides a signed reconciliation endpoint reporting stored version and
   any queue/agent rows still behind.

It does not alter membership, extensions, duty state, routing, historical call
records or the central `users` owner. Secrets remain outside Git in
`/etc/unified/identity-outbox.env`. `run-identity-outbox.sh` and the consumer's
`run.sh` are secret-free PM2 entry points.

`bootstrap-identity-profiles.js` creates missing snapshot events for existing,
non-deleted users without changing their owner rows or fabricating a profile
change audit. It is dry-run by default and requires `--apply`.
`reconcile-campaign-identity.js` compares every current owner version with the
campaign consumer's applied version and embedded queue/agent projections; it
returns a non-zero exit status when any user is behind or cannot be checked.
With `--repair`, it replays drifted current-version events sequentially so
concurrent writes to the same embedded queue document cannot hide one another;
the consumer then fills only missing or older projections.

`run-identity-maintenance.sh` is a supervised safety net for existing data.
Every cycle creates missing current-version bootstrap events, allows the
dispatcher to deliver them, then reconciles and repairs campaign projections.
Normal profile edits propagate immediately through the transactional outbox.
For future users, `patch-profile-creation-hook.cjs` installs one model-level
`afterCreate` hook: version 1 history and its initial outbox event use the same
SQL transaction as `User.create` (including bulk creation with individual
hooks), so every supported creation route is covered without relying on the
maintenance interval.

## Phase 4: PBX/SIP receipt and integrity consumer

PBX identity is deliberately not another copied-name projection. The live
FreeSWITCH directory, desk-phone provisioning, browser SIP headers and
call-history labels already derive names from the central user. The
`pbx-identity-consumer/` service acknowledges each profile version and stores
only a version receipt plus device-integrity counts in
`pbx_identity_receipts`.

The PBX reconciliation endpoint verifies receipt version, company ownership,
device login/extension alignment, and orphaned assigned devices. This makes
PBX independently observable while retaining one name owner. It never changes
extensions, credentials, device assignment, caller-ID numbers, routing, or
historical calls. `reconcile-pbx-identity.js` supports a sequential `--repair`
replay for missing receipts and is included in the supervised maintenance loop.

## Phase 5: billing receipt and transaction-integrity consumer

Billing transactions already point to immutable `user_uuid` and `company_uuid`
and historical purchase snapshots contain product, price and license fields—not
copied person names. `billing-identity-consumer/` therefore stores only the
acknowledged profile version and transaction-integrity counts in
`billing_identity_receipts`.

Reconciliation verifies every person-linked billing row still belongs to the
same company and reports references to users that do not exist. It never edits
historical financial records, cards, payment intents, tax evidence or Stripe.
Company legal name, tax address, invoice email and Stripe customer identity are
company-level settings and require a separate company-profile event contract;
they are intentionally not overwritten by a person's profile rename.
