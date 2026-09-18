# Unified — Program Board

**One board. One row per item. The durable record.**

Opened 18 September 2026. Owner: the account holder. Programme lead: Claude (boss).
Canonical source: `/home/ucaas/mycountrymobile-web` on server 215.

Supersedes the per-area trackers in `docs/` for *state*. Those remain valid as
research and evidence; they no longer carry authoritative status.

---

## Owner decisions on record (18 Sep 2026)

| Decision | Answer |
|---|---|
| What "100% ready" means | **Expand existing customers.** The 71 companies already on the platform get more working features. Inert-control enforcement leads. Onboarding polish is secondary. |
| Convergence freeze | **Yes — freeze first.** No new feature work until Phase 0 closes. |
| Urgent security | **Recording playback ACL only.** Billing server-side permission check and the five `default-api` holes stay on the board at high priority, queued. They are *not* closed. |

---

## The rules this board enforces

1. A row moves to **CONFIRMED** only on the Auditor's own retest, against the
   live target, with a control. Never on a commit message, a passing test suite,
   a file's presence, or a builder's report.
2. **A row with a blank Evidence cell is OPEN**, whatever the State cell says.
3. There is no state for "mostly". A partial fix is OPEN.
4. Builders never promote their own rows. The Auditor never fixes what it audits.
5. Evidence names *what was run or read* — a command, a trace, a grep with its
   control, an mtime comparison — not a description of the fix.

| State | Meaning | Set by |
|---|---|---|
| OPEN | Found, not fixed | Auditor |
| CLAIMED | Builder reports it fixed, not yet retested | Builder |
| CONFIRMED | Auditor retested, with a control, it holds | Auditor only |
| HONEST | Doesn't work, but the screen says so truthfully | Either |
| WONTFIX | Deliberately left, reason in the row | Whoever decided |

---

## PHASE 0 — Convergence freeze

**Nothing else starts until every row here is CONFIRMED or WONTFIX.**

Measured 18 Sep 2026: 38 `claude/*` branch refs, 22 worktrees, 222 uncommitted
files (119 modified, 103 untracked).

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| **P0-1** | **Deployed production source is not in version control.** `ai-central-consumer` (running, :3035), `central-identity`, `central-company-profile`, `central-office-policy`, `propagation-dashboard`, `plans-billing` — ~50 untracked files plus 23 modified, certified deployed by `CENTRAL_COMMAND_COMPLETION_2026-09-18.md`. If 215 is lost, the source of running services is lost. | fullstack | CLAIMED | Commit `30b6d2a` on branch `rescue/deployed-source`: 200 files / 32,252 lines. Verified by the *builder*, not an auditor — `git cat-file -p HEAD:<f> | diff - <f>` byte-matched 3 ai-central-consumer files; control: `web-dist/index.html` absent from the commit while `ai-central-consumer/package.json` is present (proves the check discriminates); `git fsck` 0 real errors; the 119 modified files verifiably untouched (`comm -12` of modified-list vs commit-list = 0). **Now off-box:** pushed to `origin` 18 Sep; `git ls-remote origin rescue/deployed-source` returns `30b6d2a2ee07faad6dd4e28b443928e766f14b85`, matching local HEAD — a second copy exists outside server 215. **Still needs the Auditor's independent retest before CONFIRMED.** |
| **P0-2** | Delete the 24 merged/empty `claude/*` refs (0 commits ahead of main). Low risk, removes most of the noise. | fullstack | **DISPATCHED** 18 Sep | Safe-delete only (`git branch -d`); each count re-verified per branch before deletion. |
| **P0-3** | Triage 8 unmerged branches. **Merging is blocked** — see P0-8: this repo cannot accept new git objects from the `ucaas` account. Triage and recommend only. | fullstack | **DISPATCHED** 18 Sep |  |
| **P0-4** | `claude/dialpad-signup-flow-8e4feb` has diverged: 13 commits local vs 9 on origin. Reconcile before anything else touches signup. | fullstack | OPEN | |
| **P0-5** | **Recording playback ACL.** Enforced in the browser only; any signed-in user can fetch any recording via the API. Owner-designated urgent. Needs attack + control proof. | security | OPEN | |
| **P0-6** | Retest the CLAIMED rows in `admin-audit-tracker.md` that were never retested — **F3, F5, F6, F7, F11**. An earlier "7" in this file was a crude word count that included the legend row; the real figure is 5 rows. The Auditor is establishing the true list itself. | auditor | **DISPATCHED** 18 Sep | Auditor running; read-only, no live calls, no customer mutations. |
| **P0-7** | Establish the deploy path so builds stop silently reverting each other (started in `b0c6a68`; verify it actually holds under two concurrent publishers). | fullstack | OPEN | |
| **P0-8** | **Agents have been running as root inside the repo.** `backend-patches/` and `.git/config` plus two `.git/objects/` dirs are root-owned; the `ucaas` account is not in sudoers, so it cannot write there. P0-1 had to be committed via a scratch clone and a packfile fetch to work around it. Root-created files will keep breaking normal-account builds until ownership is settled. | fullstack | OPEN | |

### P0-3 branch triage

| Branch | Last commit | Ahead | Likely area |
|---|---|---|---|
| `claude/queue-campaign-errors-da8d81` | 2026-09-05 | 5 | Queues + campaigns — 13 days stale, highest merge risk |
| `claude/genesys-sla-config-analysis-9a8529` | 2026-09-09 | 2 (origin 1) | Research; may be docs-only |
| `claude/sip-trace-analysis-5a27e2` | 2026-09-11 | 1 | VoIP research |
| `claude/practical-poitras-52091d` | 2026-09-15 | 1 | Unknown — inspect |
| `claude/dialpad-signup-flow-8e4feb` | 2026-09-18 | 13 (origin 9) | Signup — diverged, see P0-4 |
| `claude/captcha-numbers-deploy` | 2026-09-18 | 1 | Local only, no origin |
| `claude/remove-credit-cards-unified-b9f591` | 2026-09-18 | 3 | Local only, billing |
| `claude/plans-pricing-sync-35fa25` | 2026-09-18 | 4 | Billing/plans |

---

## PHASE 1 — Bank the inert controls

Per the owner's goal: **existing customers get more working features.** Every row
here is a control that is already drawn, already saves, already loads — and that
nothing acts on. The build cost is spent; the value is not banked.

Ordered by what the 71 existing companies would notice.

| # | Area | What is inert | Owner | State |
|---|---|---|---|---|
| **P1-1** | Call queues | 8 settings dropped before the request is even sent: callback, place in line, expected wait, repeating greeting, wrap-up rule, last-agent routing, service level, tiered ringing | voip + fullstack | OPEN |
| **P1-2** | Away dates | `closed_hour_action` appears **zero times** in the live dialplan. Only closed-hours check is company-wide at line 1609. An away person's calls divert nowhere. Screen is honestly labelled today. | voip | HONEST |
| **P1-3** | Company rules | Several settings the switch does not read | voip | OPEN |
| **P1-4** | Admin scope | Scoping an administrator to one location — saved, never enforced | security | OPEN |
| **P1-5** | Calling country list | "no call is stopped by it yet" | voip | HONEST |
| **P1-6** | Company security | MFA, IP allowlist, SAML SSO written to a JSON blob nothing reads. Idle sign-out is the only live one. | security | HONEST |
| **P1-7** | Profile fields | "don't appear on anyone's profile yet" | fullstack | HONEST |
| **P1-8** | Billing allowances | SMS/MMS/AI allowance counting — partly landed via `plans-billing` fixes 1–3. Needs an audit pass to separate what is real from what is still a label. | ai + fullstack | OPEN |

**Rule for Phase 1:** a row leaves HONEST only when the Auditor confirms the
behaviour. The UI Engineer removes the on-screen label in a *separate* change,
*after* that confirmation — never in the same commit as the fix.

---

## QUEUED — high priority, not started (owner's explicit deferral)

| # | Item | Owner | Note |
|---|---|---|---|
| **Q-1** | Billing has no server-side permission check at all | security | Same shape as P0-5. Deferred by owner, not closed. |
| **Q-2** | Five known `default-api` holes, incl. any signed-in user ending a colleague's sessions. Patch written, never applied. | security | Deferred by owner, not closed. |
| **Q-3** | Get Started / onboarding polish | ui | Secondary under "expand existing customers" |
| **Q-4** | Mobile app | — | Not yet scoped. Web app is the current product. |

---

## Freshness

**Cutoff: 18 September 2026.** Nothing on this board has been retested by the
Auditor since it was opened. Every row above is therefore stated at its
*reported* state, and Phase 0 row P0-6 exists precisely to fix that for the
inherited rows. Treat anything without an Evidence cell as OPEN.
