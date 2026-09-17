# Campaign central-profile consumer

This localhost-only service is the first real consumer of
`identity.profile.updated.v1`. It projects the central user name and profile
version into campaign queue rosters and active agent rows using immutable
`user_uuid` and `company_uuid` keys. A replay of the current version repairs
embedded rows that were recreated later without changing already-current rows.

It never changes queue membership, extension, duty state, routing, historical
call records, or the central `users` owner. Duplicate and older versions are
acknowledged without rewriting newer data.

Endpoints:

- `POST /events/identity-profile` — HMAC-verified event delivery.
- `POST /reconcile/identity-profile` — HMAC-verified version/drift check.
- `GET /health` — localhost health only.

The service stores the last applied version in
`identity_profile_projections` and adds `profile_version` plus the current
profile fields to matching embedded queue members, queue managers and agent
`user_detail` objects.

Secrets stay outside source in `/etc/unified/identity-outbox.env`. The process
loads campaign database connection values from the existing campaign API env
file and binds to `127.0.0.1:3031`.
