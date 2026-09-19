# Release log

One row per release, newest first. Written when a deploy is verified live.

Raw machine facts are appended by the deploy script to
`/var/log/mcm-web-deploys.log` on 215 (root-owned). This file is the version
people read, and records what that log cannot: the version name, who approved
it, whether the database changed, and the undo command.

## Backend releases

| When (UTC) | What | Host | File before → after | DB? | Approved by | Result | Undo |
|---|---|---|---|---|---|---|---|
| 2026-09-19 08:58 | **Q-2 logout privilege gate.** Closed the one exposure on the board a customer could exploit: `/api/logout` took `user_uuid` from the request body with no privilege check, so any signed-in user could end a colleague's sessions and a company admin could do it across companies. | 181 `reliablesite` | `AuthController.js` `7c8d8424…` → `52f2989a…` (exactly the md5 predicted in testing) | no | **Owner, explicitly, 19 Sep** | **LIVE VERIFIED** | `bash backend-patches/default-api/rollback-logout-privilege-gate.sh` — restores `AuthController.js.bak-logoutgate-20260919-085832`, one file, one block, no schema change |

### Verification actually run, 09:00 UTC

| Check | Result |
|---|---|
| ATTACK agent → colleague | **403** "You can only sign out your own sessions." Sessions unchanged 1→1 |
| ATTACK admin → another company | **403** "You can only sign out people in your own company." Sessions unchanged 1→1 |
| CONTROL admin → own company | **200**, sessions correctly cleared |
| CONTROL person → their own other devices | **200**, 2→1, current session kept |
| Process newer than file | pid 1646389 started 08:58:49; file mtime 08:58:32 |
| Disposable accounts removed | 0 left, proven with a cleanup control |

**The first run reported three failures and they were not real.** The test omitted
`type`, which `AuthValidator` requires, so those requests were rejected at
validation and never reached the gate — a 422, not the 403 the test wanted. The
sessions-unchanged checks passed throughout, which is the tell: a gate that is
never reached also leaves sessions alone. The test was corrected and re-run. Worth
recording because "it failed, roll back" and "nothing broke, ship it" would both
have been wrong, and the difference was only visible by reading *why* it failed.

---

**No FRONTEND release has been made under this procedure yet.** The rows below are
the reconstructed history of 18 Sep, recorded so the gap is visible rather than
forgotten.

| Version | When (UTC) | Commit | Live bundle | DB? | Approved by | Result | Undo |
|---|---|---|---|---|---|---|---|
| *(untagged)* | 2026-09-18 15:58 | `b0c6a68` **stale main** | `index-CRu5Eo9S.js` | no | not recorded | ok | `dist.bak-deploy-20260918-155835` |
| *(untagged)* | 2026-09-18 15:35 | `b0c6a68` **stale main** | `index-fZ8YSojj.js` | no | not recorded | ok | `dist.bak-deploy-20260918-153549` |
| *(untagged)* | 2026-09-18 15:12 | `b0c6a68` **stale main** | `index-DHcCK279.js` | no | not recorded | ok | `dist.bak-deploy-20260918-151239` |
| *(untagged)* | 2026-09-18 13:57 | `e675c16` | `index-BwybY-IX.js` | no | not recorded | ok | `dist.bak-deploy-20260918-135723` |
| *(untagged)* | 2026-09-18 13:48 | `e675c16` | `index-BwybY-IX.js` | no | not recorded | ok | `dist.bak-deploy-20260918-134823` |
| *(untagged)* | 2026-09-18 12:43 | `e675c16` | `index-C6UH9Ry7.js` | no | not recorded | ok | `dist.bak-deploy-20260918-124302` |

## What this history shows

**The live site went backwards.** At 13:57 it was serving `e675c16`. From 15:12
it was rebuilt from `b0c6a68` — the stale `main`, 13 commits behind — and that
is what is live now.

Proven, not inferred: the live sign-up chunk `get-started-flow-BOzs0I8e.js`
does **not** contain `"A few details about you"` (present only in `e675c16`),
while the control `"Your work email is needed"` (present in both) **is** there.
So the search works and the newest sign-up change is genuinely absent from the
live site.

**Nobody intended this.** It is exactly the failure the commit message
*"Give main a deploy path, so builds stop silently reverting each other"* was
written to prevent.

## Live-vs-git state, 18 Sep 2026

| | |
|---|---|
| Live site built from | `b0c6a68` + uncommitted working-tree changes |
| `main` now points at | `e675c16` (corrected during this session) |
| Reproducible from a commit? | **No.** 86 uncommitted changes were in the build |

**Consequence: the next deploy from `main` will change the live sign-up flow**,
because `main` is now 13 commits ahead of what is serving. That is a real change
to the money path and it must be planned, not discovered.
