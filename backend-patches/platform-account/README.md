# Platform account — off-server backup of the backend lanes

The backend repos are on Bitbucket and cannot be pushed from 215, and two are
new repos with no remote. These git bundles are the backup. They are not a
release and nothing here is deployed.

| Bundle | Restores | Lane |
|---|---|---|
| `bundles/platform-api-main.bundle` | new repo `platform-api`, branch `main` (full) | PA-1 |
| `bundles/admin-portal-platform-console.bundle` | `build/platform-console-20260921` on top of admin-portal `81a413a`; includes the snapshot commit of the deployed tree | PA-9 |
| `bundles/admin-portal-live-console-snapshot-20260928.bundle` | `snapshot/live-console-tree-20260928`: the live admin console source as found on 104.131.68.96 `/opt/mcm-repos/admin-portal` on 28 Sep (81a413a + 45 uncommitted paths), pulled read-only; tree-identical to the 21 Sep snapshot 8dd5657 | PA-9 |
| `bundles/metering-main.bundle` | new repo `metering`, branch `main` (full) | PA-4 |
| `bundles/default-api-admin-gate.bundle` | **Snapshot** of `security/platform-admin-gate-20260921` at `fe36a2f`: the whole tree (src, tests, delivery, docs) as one commit, no history. The branch's full-history bundle grew to 116 MB (its early commits carried copies of their own bundles) and GitHub refuses files over 100 MB, so the full history lives only on 215 at `/home/ucaas/pa-bundles/default-api-admin-gate-full-history-fe36a2f.bundle` and in the worktree; the audited SHAs (bcd5229 … fe36a2f) are therefore NOT backed up off 215 until Bitbucket is reachable | PA-2 |
| `bundles/call-manager-api-enforcement.bundle` | `build/service-state-enforcement-20260921` on top of `main` | PA-3 |
| `bundles/dialplan-router-main.bundle` | new repo `dialplan-router`, branch `main` (full): the Python router that actually runs on 181, byte-identical first commit, then emergency-first and admission | PA-3b |
| `bundles/fs-xml-api-enforcement.bundle` | `build/service-state-enforcement-20260921` on top of its base | PA-3 |

Every bundle carries the full history of its branch and restores from an empty repo (`git clone <bundle> -b <branch>`). Restore into an existing clone: `git fetch <bundle> <branch>:<branch>`
(`git clone <bundle>` for `metering`). Verify first with `git bundle verify`.

`pa3-delivery/` holds the deploy order, per-component deploy notes and the outstanding list for the switch lanes.

## Security sightings recorded while backing up

- `dialplan-router` `running/call_waiting.py` and `running/mwi.py` hard-code the FreeSWITCH event-socket password, and it is the factory default. Host is `127.0.0.1` only. Seen in the live copy from `reliablesite` (104.194.8.181), 21 Sep. Change it and move it to the environment as part of S6.
