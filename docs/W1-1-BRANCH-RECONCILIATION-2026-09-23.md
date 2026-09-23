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

---

# Part 2 — the non-security clusters, worked through

Added 23 September, after the owner asked to set the security branches aside for
now. Same method, same discipline: every containment test carries a control.

## 7. The browser-phone cluster: seven branches, two decisions

Seven branches dated 21–22 September all touch the same screens. **They are not
a stack.** Each is a parallel head off one shared point, and none contains
another (control: an unrelated branch is correctly reported as not contained).

Their own work is small:

| Branch | Own commits | Own files |
|---|---|---|
| `fix/phone-in-page-no-popup-20260922` | 8 | 10 |
| `feature/phone-window-refresh-20260922` | 4 | 8 |
| `codex/approved-phone-ui` | 3 | 13 |
| `codex/recent-call-picker-20260922` | 1 | 9 |
| `codex/phone-owned-hangup-contract-20260922` | 1 | 3 |
| `codex/phone-window-queue-testplan-20260922` | 1 | 1 |
| `fix/phone-inpage-micro-dialer-20260922` | 1 | 1 |

**Nineteen commits in total.** Not a large body of work — but spread across seven
heads by different sessions.

### The pairwise merge matrix

Every pair was merged with `git merge-tree --write-tree`, which performs a real
merge without touching the working tree. `.` is clean, `X` conflicts.

```
                                         1   2   3   4   5   6   7
1. codex/recent-call-picker            -   X   .   .   .   .   .
2. codex/approved-phone-ui             X   -   X   X   X   X   X
3. codex/phone-owned-hangup-contract   .   X   -   .   .   .   .
4. codex/phone-window-queue-testplan   .   X   .   -   .   .   .
5. fix/phone-inpage-micro-dialer       .   X   .   .   -   .   .
6. feature/phone-window-refresh        .   X   .   .   .   -   X
7. fix/phone-in-page-no-popup          .   X   .   .   .   X   -
```

**Only two conflicts exist in the whole cluster, and they are the whole story.**

### Decision 1 — `codex/approved-phone-ui` conflicts with all six others

It independently **created the same files** the others created — `add/add`
conflicts, which only happen when two people write the same new file:

- `src/pages/phone/console/add-participant.tsx`
- `src/pages/phone/console/console-incall.css`
- `src/pages/phone/console/transfer-panel.tsx`

plus a content conflict in `stage-column.tsx`.

How far apart the two versions are:

| File | `approved-phone-ui` | `recent-call-picker` | Difference |
|---|---|---|---|
| `add-participant.tsx` | 641 lines | 405 lines | 301 added / 65 removed |
| `stage-column.tsx` | 1,382 lines | 1,453 lines | 113 added / 184 removed |
| `transfer-panel.tsx` | 387 lines | 413 lines | 6 added / 32 removed |
| `console-incall.css` | 595 lines | 615 lines | 11 added / 31 removed |

Two of the four are nearly the same; two have genuinely diverged.
`approved-phone-ui` was committed at **08:22** on 22 September, the other at
**11:52** — three and a half hours apart, same day.

**This is one feature built twice.** Somebody who knows the intent has to pick,
file by file, on four files. It cannot be automated and it should not be merged
blind.

### Decision 2 — `phone-window-refresh` × `phone-in-page-no-popup`

The only other conflict, on two files: `src/context/dialpad-context.tsx` and
`src/lib/calling-window.ts`. These two branches share eight files and have the
same purpose — keeping the browser phone in the page instead of a popup. **Two
attempts at the same fix. Pick one.**

### Everything else combines

The remaining five merge cleanly with each other and with either side of
decision 2.

**So: seven branches, two human decisions, nineteen commits.**

## 8. The 36 stale tips are not all rubbish

I said earlier that most of the 36 would be a "no". That was a guess and it is
wrong. Reading their subjects, they fall into four groups — and **four of them
must not be closed.**

### 8.1 Session auto-saves — close (5)

`claude/nostalgic-varahamihira-a7711f`, `claude/portal-random-errors-733bf2`,
`claude/remove-tollfree-numbers-flows-cc56e7`,
`claude/sip-trace-india-us-calls-f33ee9` — all literally titled *"WIP saved
before closing session"* — plus `claude/sip-trace-analysis-5a27e2` (1 file).

### 8.2 The 9–10 September dialler and queue cluster — review as one, then close (18)

`feat/queue-number-pool`, `feat/outbound-dialer-ui`, `feat/outbound-dialer-ui2`,
`feat/campaign-truth`, `feat/duty-gaps`, `feat/in-queue-callback`,
`feat/preview-ui-fixes`, `feat/queue-alerts`, `feat/queue-sla-integration`,
`feat/script-answers-report`, `feat/scripts-p3-p5`,
`feat/scripts-p6-and-metrics`, `feat/sl-series`, `feat/sl-series-flowout`,
`feat/campaign-skill-routing`, `feat/dialer-engine-gating`,
`feat/dialer-web-fixes`, `feat/ring-joined-tab`, plus `test/web-t1-t9` and
`test/web-t5-t8`.

Mostly 1–7 commits each. Two of them — `feat/sl-series` and
`feat/scripts-p6-and-metrics` — carry the **same commit subject** as
`feat/queue-sla-integration`, so there is duplication inside this group too.
Almost certainly superseded by the later campaign work, but that should be
checked once for the group rather than argued 18 times.

### 8.3 Two September integrations — open and read (2)

| Branch | Own commits | Own files |
|---|---|---|
| `integration/dialer-15sep` | 20 | 283 |
| `integration/areas-95` | 19 | 237 |

These are substantial and were integration attempts in their own right. Neither
is inside the release candidate.

### 8.4 **Do not close these four**

| Branch | Why it matters |
|---|---|
| `claude/captcha-numbers-deploy` (18 Sep, 3 files) | *"Sign-up: take up to 5 numbers, pick a state, **fix captcha at payment**"* — this is the **A2 launch blocker**, the stale one-use captcha token at the final step of sign-up. Three files. Read it before building that fix from scratch |
| `deploy/admin-settings-fixes-20260906` (41 files) | *"Admin Settings: 33 fixes across People, Roles, Company, My Account"* — 33 fixes is not something to discard unread |
| `claude/remove-credit-cards-unified-b9f591` (9 files) | *"Refunds and credits: the half that stops chargebacks happening"* — goes straight to the failed-payment problem |
| `feature/ucaas-inr-sign` (40 files) | *"ucaas.in build shows the rupee sign instead of the dollar sign"* — **this is India work sitting in the unified repository.** The owner's standing rule is that India work never edits the unified source. This branch needs checking against that rule before anything else happens to it |

## 9. Where Part 2 leaves the count

| | |
|---|---|
| Unmerged branches | 227 |
| Already absorbed into another branch | 137 |
| Browser-phone cluster | 7 branches → **2 decisions** |
| Stale tips: auto-saves to close | 5 |
| Stale tips: 9–10 Sep cluster, review once | 20 |
| Stale tips: integrations to read | 2 |
| Stale tips: **must not close** | 4 |
| Security branches | **set aside at the owner's request** |
| Remaining live tips not yet grouped | ~38 |

## 10. Still not proven

- No branch has been checked out, built or run. Everything above is containment,
  merge simulation and commit subjects.
- **Nothing has been compared against the running system.** On this platform that
  is the only way to answer "is it already live", and it cannot be answered from
  git.
- A commit subject is its author's claim, not evidence.
