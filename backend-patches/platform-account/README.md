# Platform account — off-server backup of the backend lanes

The backend repos are on Bitbucket and cannot be pushed from 215, and two are
new repos with no remote. These git bundles are the backup. They are not a
release and nothing here is deployed.

| Bundle | Restores | Lane |
|---|---|---|
| `bundles/metering-main.bundle` | new repo `metering`, branch `main` (full) | PA-4 |
| `bundles/default-api-admin-gate.bundle` | `security/platform-admin-gate-20260921` on top of default-api `origin/main` | PA-2 |
| `bundles/call-manager-api-enforcement.bundle` | `build/service-state-enforcement-20260921` on top of `main` | PA-3 |
| `bundles/fs-xml-api-enforcement.bundle` | `build/service-state-enforcement-20260921` on top of its base | PA-3 |

Restore: `git fetch <bundle> <branch>:<branch>` inside a clone of the repo
(`git clone <bundle>` for `metering`). Verify first with `git bundle verify`.
