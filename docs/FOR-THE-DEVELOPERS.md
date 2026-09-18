# Four things for the developers

Written 18 Sep 2026. Four jobs that need someone with admin or root access.
Each is small. Together they unblock everything else.

None of them change application code. None affect customers.

---

## 1. Lock `main` on GitHub  *(5 minutes)*

**Repo:** `github.com/bideptart/mycountrymobile-web`

Settings → Branches → **Add branch protection rule**

| Setting | Value |
|---|---|
| Branch name pattern | `main` |
| Require a pull request before merging | ✅ |
| Require approvals | ✅ **1** |
| Require status checks to pass before merging | ✅ — select **CI** (`.github/workflows/ci.yml`) |
| Do not allow bypassing the above settings | ✅ (deliberately includes admins) |

If these are greyed out because the repo is private on a free plan, use
**Settings → Rules → Rulesets** instead, which is generally available.

**Why:** `main` is currently writable directly. On 18 Sep local `main` and
GitHub `main` had silently diverged, and a commit message in the history reads
*"builds stop silently reverting each other"*. This closes that.

---

## 2. Give the Codex agent access to server 215  *(owner's request)*

`134.119.214.215`, the canonical source checkout at
`/home/ucaas/mycountrymobile-web`.

Codex is the independent auditor for work Claude builds, and vice versa. Without
access it cannot verify anything, so every item stays CLAIMED and nothing
reaches CONFIRMED.

Read access to the repo and the ability to run read-only git commands is enough.
It does **not** need root, and does **not** need to deploy.

---

## 3. Fix the root ownership on 215  *(1 command)*

```bash
sudo chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web
```

**Why:** agents have been running as **root** inside the project. They left
`.git/config` and two directories under `.git/objects` owned by root, and
`backend-patches/` itself is root-owned. The `ucaas` account is not in sudoers,
so ordinary `git commit` and `git merge` FAIL — roughly 1 in 128 objects lands in
a root-owned directory and the operation dies partway through.

There is a working workaround (`scripts/git-commit-nonroot.sh`, which builds the
commit elsewhere and imports it as a packfile), but it is proven for commits
only, **not for merges**. This command removes the need for it.

**Safe:** changes no code, no history, no behaviour. Only who owns the files.

**Also worth deciding:** either agents stop running as root in this project, or
`ucaas` gets sudo. Otherwise this recurs. That is a trust decision for the owner.

Related: `/home/mycountrymobile-web/dist` (the live frontend) is also unreadable
by `ucaas`, which blocks verifying what is actually deployed.

---

## 4. Server 181 has no recovery plan  *(needs a decision, not a command)*

`104.194.8.181` runs FreeSWITCH, the API, and the recording pipeline. **If it is
lost, customer calls stop.** Its switch configuration is not in git at all.

A plan is being drafted (`docs/RECOVERY-PLAN-181.md`). What the developers should
come ready to answer:

- Is there any existing backup of this box? Snapshots, images, anything?
- Where are the databases, and how are they backed up?
- Does Kamailio run on 181, or elsewhere?
- What are the other five GitHub remotes (`uc1`, `uc2`, `uc3`, `ucaas`,
  `ucaas-india`) for? Mirrors, or rival sources of truth?

---

## Context, if useful

The project now runs on seven documents — start at **`docs/README.md`**.

The short version: commit, push, pull request, merge, deploy and live-verified are
six different things, only *deploy* reaches customers, and **nobody marks their
own work confirmed.**
