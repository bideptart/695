# Central profile frontend deployment — 2026-09-16

Canonical source: `/home/ucaas/mycountrymobile-web`, server 215.

Published frontend: `/home/mycountrymobile-web/dist`.
Build: `/tmp/unified-central-final.adZIlm`.
Backup: `/home/mycountrymobile-web/.central-profile-backup.DfXKJy/dist`.
Published index SHA-256: `ea5318a851c2f3f515759cb1fc3e311c2809bea2844e180c910d80844fb139de`.

## Change and validation

- Shared user context reads `/api/profile/self` and merges the authoritative
  name fields only when the user UUID matches the session user.
- Active tabs refresh the profile every 30 seconds. Profile settings saves
  invalidate the shared profile query immediately.
- Jitsi display-name updates use the current room reference and react to shared
  name changes after joining.
- TypeScript build passed; Vite production build passed (existing CSS import
  order and large-chunk warnings).
- Public `/video` entry assets matched the deployed HTML references, and the
  fetched JavaScript/CSS bytes matched the deployed files.
- Reloaded signed-in browser `/video`: loaded successfully and displayed
  `Sajid Kapadia` in the account menu.
- No profile mutation or live meeting was used as a test. Propagation during an
  active meeting remains an acceptance test, not an observed result.

## Deployment incident and recovery

The first copy inherited mode 700 from the temporary build directory. Nginx
could not read the release and returned HTTP 500. Restoring the original live
directory mode (755) recovered the site. The deployment script was corrected
to set asset permissions explicitly and preserve the live directory mode.
Existing hashed assets were retained. The API was not restarted for this release.

## Remaining scope

Dispatcher files and the per-consumer delivery table are installed on the API
host, but no consumers are configured and dispatch is inactive. This release
does not prove PBX/campaign/billing synchronization, company/office policy
inheritance, retries under real delivery failures, or complete Dialpad parity.
