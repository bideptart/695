# Part 1 — Release safety, environments and rollback

**Team profile:** DevOps / release engineering, 2–3 people
**Starts:** Day 1. **Must be finished:** Day 2 evening.
**This part blocks every other part.** Until it lands, nothing can be deployed
safely and nothing can be taken back.

Read `docs/WORKING-AGREEMENT.md` and `docs/PLATFORM-MAP.md` first. Then read
section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` — the nine ground rules apply to
every item below and are not repeated here.

---

## The goal in one sentence

At the end of Day 2, we can say exactly which version of the code is live, we
can put a specific older version back within ten minutes, and two people
deploying at the same time cannot corrupt the result.

---

## What exists today — measured, not assumed

**The architecture is two machines and that is all.**

| | |
|---|---|
| **215** — `134.119.214.215` | All source code. The frontend repo, and 29 backend service repos in `/home/ucaas/UCAAS/mcm-repos/` |
| **181** — `104.194.8.181` | Everything that runs: 15 APIs, FreeSWITCH, Kamailio, MySQL, MongoDB, Redis, recordings |

Other hosts in the SSH config (`167.99.4.91`, `151.106.57.254`, `45.58.113.194`,
`142.93.121.121`) **are not part of this application.** Do not deploy to them,
do not test against them. `142.93.121.121` is retired; five findings were once
evidenced against it and had to be discarded.

**What is already built and must not be rebuilt:**

- `scripts/with-deploy-lock.sh` and `tests/deploy-lock-test.sh` — a working
  `flock`-based deploy lock, 23 assertions, 0 failures. Board row P0-7. It
  needs a symlink guard because `/run/lock` is mode `1777`; that guard exists
  (P0-20). **Do not remove it as redundant.**
- `.github/workflows/ci.yml` — CI exists. `npm run test` runs
  `scripts/test-core-regressions.mjs`, then `tsc -b`, then `eslint`.
- `scripts/deploy-frontend.sh` — exists, but is **not proven** to be the only
  deploy path, nor safe under two concurrent publishers (P0-7 / UNVERIFIED
  table in `PLATFORM-MAP.md`).
- `scripts/git-commit-nonroot.sh` — a workaround for the root-ownership problem
  in item R3. Proven for commits, **not for merges**.

**The problems, with the evidence row for each:**

| Problem | Evidence |
|---|---|
| The live site matches no commit at all. Built from a working tree holding 86 uncommitted changes. | Board P0-10 |
| The live site went **backwards** six times in one day (18 Sep). Deploys at 13:48 and 13:57 shipped `e675c16`; deploys at 15:12, 15:35, 15:58 shipped the stale `b0c6a68`. Proven by the absence of a marker string in the live JS chunk, with a positive control in the same file. | Board P0-10, `docs/FOR-THE-DEVELOPERS.md` |
| `main` on GitHub is writable directly, with no required review and no required status check. Local `main` and GitHub `main` silently diverged on 18 Sep. | `docs/FOR-THE-DEVELOPERS.md` §1 |
| **153 of 1,447 files in the repo are owned by root**, including parts of `.git/objects`. The `ucaas` account has no sudo, so roughly 1 in 128 git objects lands in a root-owned directory and `git commit` or `git merge` dies partway through. | Board P0-8 |
| **154 commits exist on one disk only**, across 39 unpushed branches. `unified3-ai-service` (27 TypeScript files) has **no git remote at all** and exists on exactly one disk. | Board P0-17, P0-18 |
| Four of the six `/opt` service repos have **committed their `.env` files**, and `fs-xml-api` has no `.gitignore`. Pushing them as-is would publish live secrets. | Board P0-15 |
| Two deploy scripts in this repo have **opposite defaults**. `apply-logout-privilege-gate.sh` defaults to `--check` (writes nothing). Another defaults to applying. Someone will run the wrong one. | Board P0-21 |
| `/home/mycountrymobile-web/dist` — the live frontend — is root-owned and unreadable by `ucaas`, so nobody can verify what is actually deployed. | `PLATFORM-MAP.md` VERIFIED table |

---

## Items to build

Ordered. **R1, R2 and R3 gate everything else in this brief and in the other
nine briefs.**

| ID | What is wrong today | What to build | Where | Data / shape | The test that proves it |
|---|---|---|---|---|---|
| **R1** | Anyone can push to `main`; CI is not required | GitHub branch protection (or a Ruleset if protection is greyed out on this plan): require a pull request, require 1 approval, require the `CI` status check, **do not allow admins to bypass** | `github.com/bideptart/mycountrymobile-web` settings | — | A direct `git push origin main` from an admin account is **rejected**. Control: the same push to a feature branch succeeds. |
| **R2** | 153 root-owned files break `git commit` and `git merge` for the `ucaas` account | `chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web`, run as root by the owner's developer. Then decide with the owner: either agents stop running as root, or `ucaas` gets sudo — otherwise it recurs | 215 | — | `find /home/ucaas/mycountrymobile-web ! -user ucaas | wc -l` → **0**. Control: the same command before the change → 153. Then a real `git merge` of a branch with 2+ commits completes. |
| **R3** | 154 commits and one whole service exist on one disk | Push every unpushed branch to its remote. For `unified3-ai-service`, create a remote and push. **Before pushing any `/opt` repo: remove committed `.env` files from history and add a `.gitignore`** (P0-15) — four of six have secrets committed | 215, `/home/ucaas/UCAAS/mcm-repos/`, `/opt/*` | — | For each repo: `git log --branches --not --remotes | wc -l` → **0**. Control: run it before the push and record the non-zero number. And `git log -p --all -- .env | wc -l` → 0 for every repo pushed. |
| **R4** | Nobody can say what version is live | Every build stamps its own commit SHA into the artifact and exposes it: a `/version` route on the API and a `window.__BUILD__` value (or a `build-info.json`) on the frontend | `scripts/deploy-frontend.sh`, `vite.config`, API entrypoints | `{sha, branch, builtAt, builtBy}` | `curl https://unified.mycountrymobile.com/build-info.json` returns a SHA that **exists in `git log`**. Control: an invented SHA is not found by `git cat-file -e`. |
| **R5** | Deploys are built from dirty working trees | The deploy script **refuses to build** unless the working tree is clean and HEAD is an annotated tag that exists on `origin`. No `--force` without an explicit flag and a reason logged | `scripts/deploy-frontend.sh` | git tag `v2026.10.01-rc1` style | Deploy attempted with one uncommitted file → **exits non-zero, deploys nothing**. Control: the same deploy from a clean checkout at a tag succeeds. |
| **R6** | There is no way back | A rollback command that redeploys any previous tag, and keeps the last 5 builds on disk so rollback does not require a rebuild | 215 + 181 | `/home/mycountrymobile-web/releases/<tag>/` with a `current` symlink | Deploy tag A, deploy tag B, roll back to A. `build-info.json` reads A's SHA again, and the whole cycle is **under 10 minutes, timed and recorded**. |
| **R7** | The two deploy scripts have opposite defaults | Make **every** script in `scripts/` and `backend-patches/` default to a dry run. Applying requires `--apply`. Print a one-line summary of what would change | `scripts/`, `backend-patches/` | — | Every script run with no arguments changes zero files. Control: `find` mtimes before and after are identical for all of them. |
| **R8** | Staging and production are the same machine | Agree with the owner where a pre-production check happens before 1 Oct. **Do not build a second environment in ten days** — instead define a repeatable "deploy to 181, verify, roll back if wrong" loop, and write it down | `docs/RELEASE-PROCEDURE.md` | — | A written procedure the owner's developer can follow without asking a question, rehearsed once end to end on Day 8. |

---

## Must land by Day 2

R1, R2, R3, R5, R6. Without these, no other team's work can safely reach the
live system, and Day 6 integration will not be possible.

## Nice to have by Day 9

R4, R7, R8.

---

## What this team must NOT do

- **Do not run `scripts/deploy-frontend.sh --apply` on Day 1.** `main` was
  corrected on 18 Sep from `b0c6a68` to `e675c16` and is now 13 commits ahead of
  what is live — including a **rewritten sign-up flow**. Sign-up is the revenue
  path. That deploy is a decision for the owner, not a side effect. Run the
  script with no arguments (report-only) and send the owner its output first.
- Do not remove the `/run/lock` symlink guard (P0-20).
- Do not rewrite the deploy lock (P0-7). It is built and tested.
- Do not touch application code. This part changes how code ships, never what it does.

## What I did not verify

I have not run any deploy script, have not logged into either server for this
brief, and have not seen the GitHub settings page. Every fact above is read from
the repository and the board on 215. The "under 10 minutes" rollback target in
R6 is a goal I set, not a measured number.
