# Invitation sender branding

Applied on 2026-09-17 to the production notification API on `104.194.8.181`.

- Setting: `SMTP_FROM_UCASS`
- Display name: `MyCountryMobile`
- Address: the existing UCaaS notification mailbox (unchanged)
- Backup: `/var/www/prod/notification-api/backups/qa-report-20260917/.env`

This changes the visible sender from the mailbox local-part (`notifications`) to the product name while preserving the authenticated sender address.
