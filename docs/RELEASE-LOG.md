# Release log

One row per release, newest first. Written when a deploy is verified live.

Raw machine facts are appended by the deploy script to
`/var/log/mcm-web-deploys.log` on 215 (root-owned). This file is the version
people read, and records what that log cannot: the version name, who approved
it, whether the database changed, and the undo command.

**No release has been made under this procedure yet.** The rows below are the
reconstructed history of 18 Sep, recorded so the gap is visible rather than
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
