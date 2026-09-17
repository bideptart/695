# Unified application development

- Canonical source: `/home/ucaas/mycountrymobile-web` on server 215 (`134.119.214.215`).
- Keep all application development and patch sources in this directory. Other directories and servers may contain deployed artifacts, not alternative source checkouts.
- User-confirmed scope: requested Unified feature changes are platform-wide for all companies, existing and future, unless explicitly narrowed. This does not authorize unrelated changes, user role assignments, or permission escalation.
- Preserve existing work, including other active agents' changes. Inspect Git status and relevant deployment configuration before editing or publishing.
- Run appropriate tests. Report source edits, builds, deployments, and observed public behavior separately.
- Website: `https://unified.mycountrymobile.com`. Its current API is `https://api2.mycountrymobile.com`.
- Verified 2026-09-16: frontend deployed artifacts are `/home/mycountrymobile-web/dist` on 215. API runtime is `/var/www/prod/default-api` on `104.194.8.181`. Older references to `142.93.121.121` are stale; reverify before deployment.
- Never overwrite live files from old source mirrors or old patch bundles. Check current hashes, keep backups, and deploy only reviewed changes.
