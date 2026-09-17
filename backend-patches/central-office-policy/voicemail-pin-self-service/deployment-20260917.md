# Deployment record — 2026-09-17

## Live API

Host: `104.194.8.181`

Changed:

- `/var/www/prod/default-api/dist/middlewares/CompanyPolicyLock.js`
- `/var/www/prod/default-api/dist/middlewares/VoicemailPinPolicy.js`
- `/var/www/prod/default-api/dist/routers/authRoute.js`

Backups:

- `CompanyPolicyLock.js.bak-voicemail-selfservice-20260917`
- `VoicemailPinPolicy.js.bak-voicemail-selfservice-20260917`
- `authRoute.js.bak-voicemail-selfservice-20260917`

Process: `pm2 restart default-api --update-env`; process returned online and logged successful MySQL/Mongo connections and `Server running at http://localhost:3000`.

Public route check: unauthenticated `POST https://api2.mycountrymobile.com/api/update-user-setting` returned the expected request validation response (`Key is required`), confirming the route loaded after restart.

No customer PIN was created or changed during verification.

## Canonical frontend

Host: `134.119.214.215`

Project: `/home/ucaas/mycountrymobile-web`

Source was implemented and tested, then included in the coordinated full canonical frontend build.

Public entry asset: `/assets/index-D2DglXRF.js`.

Public browser verification passed at:

`https://unified.mycountrymobile.com/admin-settings/account/preferences?verify=voicemail-pin-20260917`

Visible controls: Voicemail settings, New PIN, Confirm new PIN, Set PIN, and the company-valid range of 4–10 digits. No PIN was entered or changed during verification.
