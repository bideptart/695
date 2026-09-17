# Deployment record — central transcription, AI monitoring and voicemail PIN

Date: 17 Sep 2026  
Runtime host: `104.194.8.181`

## Delivered

- Call transcription and AI monitoring now consult the shared company → office
  → user resolver when that office has a versioned section.
- `/api/internal/call-monitor` rechecks effective policy instead of trusting a
  prior caller decision.
- Voicemail-to-text now applies the versioned office layer while preserving the
  historical company/person default when no office row exists.
- Office voicemail persistence and the canonical UI strip PINs, recipient lists
  and unknown keys. Offices govern voicemail-to-text only.
- `*97` supports a protected PIN challenge. Only a peppered digest reaches the
  switch. Messages are marked read after successful authentication through a
  tenant- and mailbox-scoped private endpoint.
- Users with no configured PIN retain the previous access path, avoiding a
  platform-wide lockout.

## Production evidence

- PIN readiness: 145 active users, 145 extensions, 143 office assignments,
  0 valid configured PINs, 145 missing PINs, 0 invalid/weak stored PINs.
- Central media policy assertions: 18 passed against the candidates and again
  against installed live modules.
- PIN digest assertions: 5 passed.
- Dialplan candidate compiled and imported using the production Python runtime.
- FreeSWITCH loaded the Lua script through `mod_lua` with no error.
- Canonical frontend TypeScript compilation passed.
- `default-api`: online after restart.
- `fs-xml-api.service`: active; `/health` returned HTTP 200 `OK`.
- New internal route rejected unsigned access with HTTP 401 and accepted the
  switch credential before rejecting an invalid payload with HTTP 422.
- fs-xml-api error-level log entries after deployment: 0.
- PIN pepper: root-owned, mode 0600; its value is not in this package.

## Rollback

Backup stamp: `20260917-1225`.

- `/var/www/prod/default-api/dist/controllers/CallTranscribe/index.js.bak-central-media-20260917-1225`
- `/var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js.bak-central-media-20260917-1225`
- `/var/www/prod/default-api/dist/services/SitePolicyService.js.bak-central-media-20260917-1225`
- `/var/www/prod/default-api/dist/routers/internalRoute.js.bak-central-media-20260917-1225`
- `/opt/fs-xml-api-1.2.5/dialplan_service.py.bak-central-media-20260917-1225`

The Lua script was new, so rollback removes
`/etc/freeswitch/scripts/verify-voicemail-pin.lua`, restores the five backups,
then restarts `default-api` and `fs-xml-api`.

## Remaining gap

PIN verification is built but not mandatory because no existing user has a PIN.
Dialpad-level completion requires a safe per-user PIN setup/reset workflow,
progress reporting, and a deliberate enforcement switch after adoption—not a
shared default or silent mass update.
