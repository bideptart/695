# W1.1 — Branch reconciliation, first cut

**23 September 2026** · Measured on 215 after a fresh fetch of both GitHub
remotes · **Status: CLAIMED, not CONFIRMED**

This is Wave One, item 1 of the handover pack. It does not finish the job — it
makes the job finishable, by showing that 227 branches are not 227 decisions.

---

## 1. The headline

| | |
|---|---|
| Unmerged branches across both remotes | **227** |
| …of which are **already absorbed** into another branch | **137** |
| **True tips** — contained by nothing else | **90** |
| Tips whose last commit is **before 20 September** (stale) | **36** |
| Tips still live (20 Sep or later) | **53** |
| `main` last moved | **19 September** (`46c3aee`) |

**The backlog is growing faster than it is being merged.** On 21 September there
were 144 unmerged branches. Two days later there are 227 — **83 more**, while
`main` has not moved.

## 2. There is a release candidate, and it holds most of the security work

`origin/release/customer-account-rc2-20260921` — **558 commits ahead of main**,
last commit 22 September.

It **contains 22 of the 25 security branches.** Control: an unrelated branch
(`feat/queue-sla-integration`) is correctly reported as *not* contained, so the
test discriminates.

It is also the richest tree in the repository: **2,140 files under
`backend-patches/`, against 1,355 on `main`.**

**So the first question for the vendor is not "what do we do with 227 branches".
It is "do we take this release candidate, and what is left over?"**

## 3. What sits outside the release candidate

### 3.1 Three security branches

| Branch | Its own commit subjects (not in the RC) |
|---|---|
| `security/service-hardening-20260920` | *"tenant-api answers on every interface and asks nobody who they are"* · *"Two role names were mapped to each other's permission tier"* · *"P0-5 is a live no-credential hole for anything on 181"* · *"Numbers audit: Release is not what the screen says, and six write paths ignore the tenant"* · *"The switch throws away a person's recording choice one line too early"* |
| `security/p05-cc5-dist-patches-20260920` | P0-5 and CC-5 rewritten as dist patches; CC-5 found already closed |
| `security/lane-u-did-list-auth-20260920` | The `did/list` authorisation patch, owner-approved |

**147 files are touched by `service-hardening`'s own commits alone.**

> **A correction to my own first reading.** I initially reported these branches
> as carrying files "the RC does not have", from `git diff --name-only RC...branch`.
> That command lists files that **differ**, not files that are **missing** — and
> since the RC is two days newer, many of those differences are the RC's newer
> versions. The RC has *more* patch files, not fewer. The finding survives only
> because their **own commits** were then listed separately, and those are
> genuinely absent from the RC.

> **And a second caution.** "Not in the release candidate" is **not** the same as
> "not live". Several of these commit subjects say **DEPLOYED** — for example
> *"the recording fix the owner reported, on 181 at 06:10 UTC"*. Given that
> production is reached by hand-patching compiled JavaScript, work can be live
> and absent from every branch at the same time.

### 3.2 The live tips, by weight

The 53 tips dated 20 September or later. The largest by their own commit count:

| Own commits | Branch | What it says it is |
|---|---|---|
| 107 | `build/platform-account-20260921` | all ten lanes confirmed on staging |
| 95 | `feat/section8-phase2-settings` | run sheet, job 2 done |
| 86 | `fix/phone-in-page-no-popup-20260922` | keep the browser phone inside the page |
| 85 | `build/section-07-switch-patches-20260921` | upgrade path for the cross-tenant fix |
| 84 | `fix/switch-xfer-outside-caller-20260921` | `cdr-ingest` files a merged call under the wrong number |
| 81 | `feature/phone-window-refresh-20260922` | popup dial and SIP ownership startup races |
| 79 | `fix/phone-inpage-micro-dialer-20260922` | phone stays in the page |
| 78 | `codex/recent-call-picker-20260922` | own recent numbers in live call pickers |
| 78 | `fix/incall-transfer-merge-20260921` | conference row naming |
| 71 | `codex/approved-phone-ui` | resume original caller when add fails |
| 67 | `rescue/campaign-api-20260921` | full git bundle of `default-api` |
| 64 | `docs/section-10-ai-reporting-crm-20260921` | two developer workbooks |
| 60 | `integration/all-lanes-20260920` | eleven branches merged, "and they do combine" |
| 56 | `feature/webrtc-complete-phone-20260920` | switch handoff for call parking |

**Six of the top ten are the same subject** — the browser phone moving in-page,
popup dialling, SIP ownership races. Those are almost certainly one piece of
work split across six branches by different sessions, and should be reconciled
against each other before any of them is merged.

### 3.3 The stale tail

**36 tips have not been touched since 19 September**, most carrying 1–7 commits,
the oldest from **1 September**. Examples: `feat/queue-number-pool`,
`feat/outbound-dialer-ui`, `feat/duty-gaps`, `feat/in-queue-callback`,
`feat/queue-alerts`, `worktree-video-fixes-pr-a`,
`deploy/admin-settings-fixes-20260906`.

These are the cheapest decision in the whole backlog: **each one is a yes or a
no, and most will be a no.** Closing them removes a third of the branch list.

---

## 4. What this changes in the plan

The handover pack's Wave One said "reconcile 144 branches, 59 bundles and 76
staged patches". That framing was too flat. The real shape is:

1. **One release-candidate decision.** Take `release/customer-account-rc2-20260921`
   or reject it. It carries 558 commits and 22 of the 25 security branches.
2. **Three security branches to fold in or dismiss**, each with its own named
   commits, and each needing the "is it already live as a hand-patch?" check
   before anything is merged.
3. **One duplicate-work cluster to untangle** — the six browser-phone branches.
4. **Thirty-six stale tips to close**, quickly.
5. **Everything else** — the remaining live tips — one row each.

That is roughly **a dozen real decisions plus a tidy-up**, not 227.

---

## 5. What is NOT proven here

- **No branch was opened and read.** This is structural: containment, commit
  counts, file counts and commit subjects. A subject is a claim by its author,
  not evidence.
- **Nothing was compared against the running system.** Every "is it already
  live?" question is still open, and on this platform that question cannot be
  answered from git at all — production is hand-patched compiled JavaScript.
- The file counts per branch are inflated by shared ancestry and should not be
  used to size anything.
- `unified` (the second GitHub remote) was fetched and included, but its
  branches were not separately analysed against `origin`.

**Nothing here is CONFIRMED.** A second party should re-run the same commands
and disagree where they find cause.

## 6. How to re-run this

```
git fetch origin && git fetch unified
git rev-list --left-right --count main...<branch>     # ahead / behind
git branch -r --contains <branch>                     # is it absorbed?
git merge-base --is-ancestor <branch> <RC>            # is it inside the RC?
git log --format='' --name-only <RC>..<branch>        # its OWN files
```

Always pair a containment test with a control branch you know is unrelated.
