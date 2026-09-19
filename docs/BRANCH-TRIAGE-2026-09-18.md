# Branch triage — 18 Sep 2026

Covers board items **P0-2** (delete dead `claude/*` refs), **P0-3** (triage the
unmerged branches) and **P0-4** (the signup branch divergence).

Read-only throughout except the eight branch deletions in P0-2. Nothing was
merged, rebased, cherry-picked, stashed, pushed or fetched; no worktree was
touched; no application source was modified. The repository still cannot accept
new git objects (`.git/objects/cc` and `.git/objects/74` are root-owned), so
every check below was chosen to avoid writing objects — `git merge-tree` in its
legacy three-argument form, `git cherry`, `git ls-remote`, blob-hash comparison.

---

## The finding that reframes everything: local `main` is not `origin/main`

`git ls-remote origin` (read-only, no fetch) returns:

| ref | sha |
|---|---|
| `refs/heads/main` (GitHub) | `e675c16` |
| `refs/heads/claude/dialpad-signup-flow-8e4feb` (GitHub) | `ec2ce2d` |
| local `main` | `b0c6a68` |

`e675c16` **is the local tip of `claude/dialpad-signup-flow-8e4feb`.** The whole
signup branch is already published as `origin/main`. Local `main` forked one
commit earlier and went its own way.

Consequence: any "is this already on main?" judgement made against local `main`
alone is unsafe. Every conclusion in this document was therefore re-checked
against `e675c16`, the real `origin/main`, and the table below reports counts
against that.

---

## P0-2 — dead branches deleted

The board says 24 dead `claude/*` refs. **There are not 24.** The repository has
22 local `claude/*` refs in total: 14 at zero commits ahead of `main`, 8 with
commits. (There are 16 `claude/*` refs on `origin` — 22 + 16 = 38, which may be
where "24" came from.)

Each branch was re-verified with `git rev-list --count main..<branch>`
immediately before its own `git branch -d`. No `-D`, no remote deletion, no
push. Eight deleted:

| Branch | Verified `main..branch` | Tip that was deleted |
|---|---|---|
| `claude/agent-deployment-workflow-a4763e` | 0 | `d07ad98` |
| `claude/agent-deployment-workflow-ea743f` | 0 | `d07ad98` |
| `claude/away-dates-retest-d47fc9` | 0 | `e65d852` |
| `claude/contact-center-skills-a4fc44` | 0 | `d07ad98` |
| `claude/great-allen-554420` | 0 | `031a8d7` |
| `claude/optimistic-franklin-c7f408` | 0 | `e81300a` |
| `claude/quizzical-haslett-f25257` | 0 | `3807cfd` |
| `claude/vigilant-heisenberg-91e1dd` | 0 | `30662a5` |

Post-check: all six distinct tips remain reachable from **both** local `main`
and `origin/main` (`git merge-base --is-ancestor <sha> main` and
`… <sha> e675c16` — yes for all twelve pairs). Nothing became unreachable.

### Six refused, and left alone

`git branch -d` refused six more that are also at 0 ahead, because each is
checked out in a worktree. Per the safety rules these were not forced and the
worktrees were not touched:

| Branch | Worktree holding it | Worktree state |
|---|---|---|
| `claude/infrastructure-audit-production-677cad` | `/home/ucaas/mycountrymobile-web/.claude/worktrees/…` | live |
| `claude/portal-random-errors-733bf2` | `/home/ucaas/mycountrymobile-web/.claude/worktrees/…` | live |
| `claude/remove-tollfree-numbers-flows-cc56e7` | `/home/ucaas/mycountrymobile-web/.claude/worktrees/…` | live |
| `claude/sip-trace-india-us-calls-f33ee9` | `/home/ucaas/mycountrymobile-web/.claude/worktrees/…` | live |
| `claude/dashboard-feature-comparison-b70491` | `/root/mycountrymobile-web/.claude/worktrees/…` | prunable (dir gone) |
| `claude/pensive-ptolemy-3f6632` | `/root/mycountrymobile-web/.claude/worktrees/…` | prunable (dir gone) |

The four under `/home/ucaas/…/.claude/worktrees` may have a live session in
them. The two under `/root/…` are prunable — their directories no longer exist —
but clearing that needs `git worktree prune`, which is on the forbidden list.
**Owner decision needed** before these six can go.

---

## P0-3 — the eight branches carrying work

Counts re-verified by me. "Ahead/behind" is against the **real** `origin/main`
(`e675c16`). Conflicts come from read-only `git merge-tree <base> main <branch>`
against local `main`; "already on main" was judged by content grep against
`e675c16` with a positive control on each grep.

| Branch | Ahead / behind | What it actually changes | Already on main? | Conflicts | Recommendation |
|---|---|---|---|---|---|
| `claude/queue-campaign-errors-da8d81` | 5 / 229 | Three separate things: (a) deletes one duplicate `enable:` key from the campaign save payload — the backend's Joi schema rejects unknown keys in that object, so **every campaign save returned 422**; (b) two long HTML write-ups (`docs/five-refused-keys`, `docs/queue-agents-never-rung`); (c) rebuilds the console search to query calls + contacts + People. | **Partly.** The `consts.ts` half landed by another route. **The `campaign-mappers.ts` line 314 `enable:` key is still on `origin/main` today.** | 5 hunks, 4 files | **MERGE the one-line fix only** (cherry-pick `5db7712`'s mappers hunk). 229 behind makes a whole-branch merge unwise; the search rework is 13 days stale and should be redone on top of current main. |
| `claude/genesys-sla-config-analysis-9a8529` | 2 / 158 | Splits the queue answering target into its own `ServiceLevelCard`, adds `src/lib/queue-service-target.ts`, and makes every report measure against the configured target rather than a hard-coded 20 s. | **Yes — fully.** `origin/main` has `queue-service-target.ts` and `service-level-card.tsx` byte-identical, `<ServiceLevelCard />` wired in `ring-strategy/index.tsx`, plus three consumers the branch never had (`queue-series.ts`, `home/attention.ts`, `queues/qp-utils.ts`). Arrived through the bulk commit `4639b5e` "11th sept changes", which is why `git cherry` shows no patch-id match. | 13 hunks, 15 files | **CLOSE AS SUPERSEDED.** Main is a strict superset. |
| `claude/sip-trace-analysis-5a27e2` | 1 / 105 | One file. Introduces `isOwnerRow()` from `OWNER_ROLE_KEY` and hides **Remove** on the account owner's row (also tidies the role-change and suspend gates onto the same predicate). | **No.** `origin/main` still gates Remove on `canDelete && row.uuid !== myUuid` only, so the owner's row shows a trash button that the server always refuses. (Positive control: `canSuspendOf` found on main; target strings not found.) Dependency `OWNER_ROLE_KEY` does exist on main. | 1 hunk, 1 file | **MERGE.** Smallest real fix in the set; one file, one trivial conflict. Cosmetic only — the server already refuses — so no security urgency. |
| `claude/practical-poitras-52091d` | 1 / 29 | Renames the chip tone `crit` → `neg` across campaign words/report panels so severe states render red. | **No** — `origin/main` still emits `tone: 'crit'`. The claim checks out in part: `.tag.neg` is defined in the shared `mcm-page.css`, `.tag.crit` is not; only two campaign-scoped stylesheets define `.crit`, so `crit` chips render unstyled outside those scopes. | 0 | **MERGE**, after confirming no other consumer types against `'crit'` (the commit narrows a TS union, so `tsc -b` will find them). |
| `claude/captcha-numbers-deploy` | 1 / 13 | Mints a **fresh Turnstile token on the signup payment screen**. The token in router state was minted on the account form, is single-use and 5-minute-lived, and on the Google path was never verified — so Cloudflare answers `timeout-or-duplicate` and **sign-up dies at the final step**. Also adds a state/region filter and a features line to the number picker. | **No.** `origin/main` mints Turnstile only in `get-started`, `login`, `forget-password` and `signup/index` — not in `signup/payment.tsx`. The 5-number limit *is* already on main (`maxSelectable = 5`); the state picker is not. | 0 conflicts, no overlapping files | **MERGE — highest value in the set.** Only 13 behind, applies cleanly, and it is a revenue-path defect. Local-only, so it exists on exactly one disk. |
| `claude/remove-credit-cards-unified-b9f591` | 3 / 15 | Frontend trial lock (`use-trial-lock.ts`, `trial-purchase-notice`, changes to add-ons / top-up / manage-cards), a backend `TrialGuard.js` + idempotent Python patch, and two long briefs (dispute management, refunds and credits). | **Half, differently.** `origin/main` already has a trial gate in `manage-cards.tsx` (`isTrial` hides *Add card*), and already ships the "primary card can be deleted" fix that this branch also makes — both arrived via `fecc290` "card issue fixed". The branch instead gates *Delete* on trial, and adds a shared hook, the notice component, the backend guard and 850 lines of docs — **none of which are on main**. | 6 hunks in `manage-cards.tsx` | **NEEDS AUTHOR.** Two implementations of the same idea now exist and they disagree about which button the trial hides. The author must say which is intended before anything is merged. The backend `TrialGuard` and the two docs are unique and worth keeping either way. |
| `claude/plans-pricing-sync-35fa25` | 4 / 15 | `backend-patches/` only: the add-on catalogue patch bundle and the plan-status-active-by-default patch, plus load tests and deployment warnings. No `src/` changes. | **Superseded, but not by main.** Absent from `origin/main`; present in the **`rescue/deployed-source` commit** (P0-1) in a *newer, larger* form — 1,262 lines that the branch lacks, including `test_addon_shipped.cjs`. A third, different copy sits uncommitted in the working tree. | 0 | **CLOSE AS SUPERSEDED** by `rescue/deployed-source`. Flagging that the same patch bundle now exists in three non-identical copies (branch, rescue commit, working tree) — that needs settling as part of P0-1, not here. |
| `claude/dialpad-signup-flow-8e4feb` | 0 / 0 vs `origin/main` | See P0-4. | **It *is* `origin/main`.** | n/a | **CLOSE — already merged**, once local `main` is reconciled. |

---

## P0-4 — the signup branch has not diverged

The board records 13 local vs 9 on origin and calls it divergence. It is not.

```
local  claude/dialpad-signup-flow-8e4feb = e675c16
origin claude/dialpad-signup-flow-8e4feb = ec2ce2d   (ls-remote agrees with the tracking ref)
local ahead of origin : 4
origin ahead of local : 0
merge-base            : ec2ce2d  (= the origin tip itself)
git merge-base --is-ancestor origin local → true
```

**Local is a strict superset of origin.** 13 = the 9 published + 4 on top. There
are no origin-only commits and nothing to reconcile between them. The four
local-only commits are all deploy tooling, not signup logic:

| sha | subject |
|---|---|
| `ab17d2b` | Deploy script: refuse a build that lost its backend origins |
| `edefab7` | Add a root build-and-deploy script, so the env file cannot be missed again |
| `b585810` | Fix the nginx comment that sends people to the wrong repo to build |
| `e675c16` | Refuse to build from a checkout that is behind origin/main |

### The real divergence is local `main` vs `origin/main`

`origin/main` on GitHub is `e675c16` — this branch's tip. So all 13 commits are
already on the published main line. Local `main` (`b0c6a68`) forked at
`b0c6a68^` and added exactly one commit: *"Give main a deploy path, so builds
stop silently reverting each other"*, a single new file `scripts/deploy-frontend.sh`
(243 lines).

That file is **byte-identical** to the one `origin/main` already carries:

```
main:scripts/deploy-frontend.sh                            f184920…
claude/dialpad-signup-flow-8e4feb:scripts/deploy-frontend.sh  f184920…
```

So `b0c6a68` re-adds, as a fresh commit, a file the published main already had —
the same-fix-by-a-different-route pattern again, and the likely origin of the
"13 vs 9" confusion.

### Recommended reconciliation (not performed)

1. Do not merge or rebase. Local `main` carries **no unique content**: its one
   extra commit contributes a blob `origin/main` already has.
2. The cheap, object-free fix is to move the local ref:
   `git branch -f main e675c16` (or, on a worktree with `main` checked out,
   `git reset --hard origin/main`). Neither writes new git objects, so neither
   is blocked by the root-owned `.git/objects` directories. `main` is not
   checked out anywhere right now — this repo's HEAD is `rescue/deployed-source`
   — so `git branch -f` is available today.
3. Then delete `claude/dialpad-signup-flow-8e4feb` locally and on origin; it is
   identical to `origin/main`.
4. Only after step 2 should any of the P0-3 merges be attempted. Merging onto
   today's local `main` would re-diverge from the published line and produce a
   second `scripts/deploy-frontend.sh` history.

Because this branch touches the signup/payment path, note precisely what is and
is not at risk: **the 9 published commits include the signup rework** (email-first
pop-up over the welcome screen, lead-gate anchors, `backend-patches/signup-v2`
docs). Those are live on `origin/main`. The 4 local-only commits touch only
`scripts/` and an nginx comment. **No signup or payment code is stranded.**

---

## Things that surprised me, in order of importance

1. **`origin/main` is 13 commits ahead of local `main`, and local `main` has a
   commit `origin/main` does not.** Anyone judging "already merged?" against
   local `main` is judging against a fork. This should be fixed before any other
   branch work.
2. **A live campaign-save bug is still on `origin/main`.** `campaign-mappers.ts`
   line 314 still sends the duplicate `enable:` key that `claude/queue-campaign-errors-da8d81`
   diagnosed on 3 Sep as making every campaign save fail with a 422. The sibling
   `consts.ts` half of that fix *did* land. One line.
3. **Sign-up can still fail at the last step.** The stale/single-use Turnstile
   token described by `claude/captcha-numbers-deploy` is unfixed on `origin/main`.
4. **The board's "24 dead branches" is wrong** — there are 14 locally at zero
   ahead, of which 8 were deletable and 6 are pinned by worktrees.
5. **The add-on catalogue patch bundle exists in three non-identical copies.**
6. **Two independent implementations of the trial card lock now exist** and they
   hide different buttons.
7. Twenty-odd worktrees are registered as `prunable`, several under `/root`,
   holding branch refs hostage. Cleaning them needs `git worktree prune`, which
   this session was told not to run.

---

## Decisions the owner needs to make

- Reconcile local `main` to `origin/main` (`git branch -f main e675c16`) — blocks everything else.
- The six worktree-pinned dead branches: prune the worktrees, or leave the refs.
- `claude/remove-credit-cards-unified-b9f591`: which trial lock is the intended one?
- Whether the three copies of the add-on catalogue bundle reconcile into `rescue/deployed-source`.
- Whether to cherry-pick the two live bug fixes (campaign 422, signup Turnstile) ahead of the rest.
