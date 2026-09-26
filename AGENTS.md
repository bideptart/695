# Unified application development

## READ FIRST

- **`docs/WORKING-AGREEMENT.md` governs this project.** Agreed with the owner
  18 Sep 2026. Binding on Codex and Claude equally.
- **`docs/PLATFORM-MAP.md`** is the only trusted record of which host does what.
  Do not work from memory or from older documents. `142.93.121.121` is RETIRED.
- Commit / push / pull request / merge / deploy / live-verified are six different
  things. Only *deploy* reaches customers.
- **You never mark your own work CONFIRMED.** The other agent verifies it, from
  the real files, the real commit, the real tests and the real live result.
- **One builder per feature.** If Claude is building it, Codex reviews it, and the
  reverse. Never both editing the same files.
- **Never deploy without the owner's approval, and never while the other agent is
  deploying.**


- Canonical source: `/home/ucaas/mycountrymobile-web` on server 215 (`134.119.214.215`).
- Keep all application development and patch sources in this directory. Other directories and servers may contain deployed artifacts, not alternative source checkouts.
- User-confirmed scope: requested Unified feature changes are platform-wide for all companies, existing and future, unless explicitly narrowed. This does not authorize unrelated changes, user role assignments, or permission escalation.
- Preserve existing work, including other active agents' changes. Inspect Git status and relevant deployment configuration before editing or publishing.
- Run appropriate tests. Report source edits, builds, deployments, and observed public behavior separately.
- Website: `https://unified.mycountrymobile.com`. Its current API is `https://api2.mycountrymobile.com`.
- Updated 2026-09-26: frontend deployed artifacts are `/home/mycountrymobile-web/dist` on 215. The backend/telephony host is `104.131.68.96` (`Unified-Backend`) and is reached as `root` through server 215. Identify the active PM2 service and working directory before making backend changes.
- Retired host `104.194.8.181` is no longer controlled by the user. Never connect to it, inspect it, deploy to it, or treat it as a Unified target. Older references to `142.93.121.121` are also stale.
- Never overwrite live files from old source mirrors or old patch bundles. Check current hashes, keep backups, and deploy only reviewed changes.
