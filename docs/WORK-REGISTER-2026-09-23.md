# The work register — who is building what, and where it collides

**23 September 2026** · Measured on 215 · **Give this to every agent before they
start anything.**

The owner asked whether five agents might be doing the same thing. The answer is
that there are not five, and yes they are. This is the evidence and the rule that
stops it.

---

## 1. The scale, measured

| | |
|---|---|
| Sessions attached to this project | **111** |
| Worktrees on 215 | **155** |
| Distinct branches checked out | 138 |
| **Worktrees holding the SAME branch** (`release/customer-account-rc2-20260921`) | **13** |
| Worktrees with uncommitted work | 26 |
| **Uncommitted file changes, nowhere but one disk** | **1,827** |
| Unmerged branches on the two GitHub remotes | 227 |
| `main` last moved | **19 September** |

Two of those numbers matter more than the rest. **Thirteen working copies of one
branch**, and **1,827 changed files that exist on one disk and nowhere else** —
against a project rule that says push to a named branch *before* testing, because
work on one disk is work that can be lost.

---

## 2. The duplication is proven, not suspected

Three independent pieces of evidence.

### 2.1 Two sessions produced byte-identical work

| Worktree | Changed files | Content hash of every changed file |
|---|---|---|
| `agent-aa010eecca7ab4b4a` | 26 | `48ca4ff16d65fa8bff76f08981c115e0` |
| `agent-a47b6f87f387fc523` | 26 | `48ca4ff16d65fa8bff76f08981c115e0` |
| *control:* `agent-a9a6780d7f0e4e1bb` | 10 | `930d2297c60576e56519c7364cb3f850` |

Same files, same contents, two sessions. The control hashes differently, so the
test discriminates.

> **A correction I had to make while doing this.** My first comparison used
> `git diff` and reported all three as identical — including the control. That
> was wrong: these changes are *untracked* files, which `git diff` does not show,
> so I was comparing three empty strings. The control is what caught it. The
> table above hashes the actual file contents.

### 2.2 Two more sessions are diverging on the same 70 files

| Worktree | Changed files | Shared with the other |
|---|---|---|
| `agent-ad868d0c18f90f25c` | 70 | **70** |
| `agent-a30d89d2d53570a41` | 70 | **70** |

Every file touched by one is touched by the other — and their content hashes
differ. That is worse than an exact duplicate: it is two different answers to the
same problem, which will conflict the moment either is merged.

### 2.3 One feature was built twice, three and a half hours apart

`codex/approved-phone-ui` (08:22) and `codex/recent-call-picker-20260922` (11:52)
on 22 September both **created** `add-participant.tsx`, `console-incall.css` and
`transfer-panel.tsx` from scratch — `add/add` conflicts, which only happen when
two people write the same new file. One version of `add-participant.tsx` is 641
lines, the other 405.

---

## 3. Where the collisions are concentrated

### 3.1 The thirteen copies of the release candidate

Ranked by uncommitted changes, with the areas each is touching:

| Uncommitted | Worktree | Top areas |
|---|---|---|
| 380 | `agent-a00e37e6f461948ac` | `live-bytes-181`, `default-api` |
| 348 | `agent-ac920566558547555` | `live-bytes-181`, `default-api` |
| 279 | `agent-abf8bae0f59d7a51e` | `live-bytes-181`, `c1-guard-dist` |
| 190 | `agent-a8b55eb77b61b91a7` | `live-bytes-181`, `default-api`, docs |
| 138 | `agent-a91592a9719ca3925` | `live-bytes-181`, `default-api`, docs |
| 70 | `agent-ad868d0c18f90f25c` | `default-api`, `c2-recordings-scope` |
| 70 | `agent-a30d89d2d53570a41` | `default-api`, `c2-recordings-scope` |
| 57 | `agent-a2431985519f58591` | `default-api`, `c2-recordings-scope` |
| 51 | `agent-a36a8ed83a46c0811` | `default-api`, `c2-recordings-scope` |
| 26 | `agent-aa010eecca7ab4b4a` | `live-bytes-181`, docs |
| 26 | `agent-a47b6f87f387fc523` | `live-bytes-181`, docs |
| 10 | `agent-a9a6780d7f0e4e1bb` | `live-bytes-181`, `c10-voicemail-access` |

**Five are in `live-bytes-181`. Four are in `c2-recordings-scope`.** Those are not
thirteen jobs; they are perhaps four, being done by thirteen.

### 3.2 The session titles overlap by topic

Reading the 111 session names, the clusters are unmistakable:

| Area | Roughly how many sessions | Examples of the titles |
|---|---|---|
| **Campaign / dialler** | ~14 | *outbound campaign sec 8* · *Campaign module audit* · *Campaign functionality and UI analysis* · *Campaign detail real time display* · *Campaign Building all over* · *Campaign working hours enforcement* · *Preview dialer incoming call visibility* · *Unified dialer testing setup* |
| **Phone / call UI / PBX** | ~13 | *Phone System UPDATE* · *Phone UI after calls* · *Call window UI layout* · *Call UI and workflow redesign* · *Genesys Cloud PBX call screens* · *Cloud PBX and Web RTC sec 7* · *Admin settings phone UI improvements* |
| **Company / roles / people** | ~7 | *Section 1 company peole Roles & lcoation UPDATE* — **this exact title appears twice, as two different sessions** · *Section 6: Company and customer sec 6* · *Company structure, roles, permissions SEC 6* · *Roles missing agent name on creation* |
| **Superadmin / admin settings** | ~4 | *Super Admin capping strategy* · *Admin settings audit and comparison with Dialpad* · *Guard the 24 unguarded AI-console admin routes* · *My Account audit and restructure* |
| **Numbers / DID** | ~3 | *Numbers and identity audit* · *DID ownership and vendor control* · *DIDWW services* |
| **Research / reference** | ~6 | *Performance, Reporting & Billing Research* · *UCaaS platform structure reference Research* · *Dialpad pricing structure analysis* · *AI features roadmap vs Dialpad* |

**A session title is not a claim.** Nothing in this system records that a session
has taken an area, so two sessions with the same title is the normal outcome, not
an accident.

---

## 4. The rule, for every agent, starting now

Four steps. They take about two minutes and they are not optional.

### Step 1 — Look before you build

```
git fetch origin && git fetch unified
git branch -r --sort=-committerdate | head -40          # what moved recently
git log --all --since="7 days ago" --name-only --format='%h %cs %s' \
    -- <the files you are about to touch>               # has someone already?
git worktree list                                       # who is checked out where
```

**If any branch from the last seven days touches your files, read it before you
write anything.** That one step would have prevented every collision in section 2.

### Step 2 — Claim the area, in writing, where others can see it

Add one row to `docs/PROGRAM-BOARD.md` before the first edit:

```
| <area> | <branch name> | <session title> | claimed <date> | in progress |
```

A claim is not a lock. It is a way for the next agent to find you.

### Step 3 — One branch per area, pushed on the first commit

**Push before testing, not after.** 1,827 uncommitted changes on one disk is the
measurable cost of not doing this. If a branch for your area already exists,
**work on that branch** rather than starting a parallel one.

### Step 4 — Before you open a pull request, prove you are not a duplicate

```
git merge-tree --write-tree <your branch> <the other candidate>
```

It performs a real merge without touching anything. A conflict — especially an
`add/add` — means somebody has already built what you built. Resolve that with
the other author before merging, not after.

### And the standing rules that already applied

- **Never rebuild a service from source on 181.** Production is reached by
  hand-editing compiled JavaScript — 516 such patches across five services. A
  clean build reverts the security fixes.
- **Never mark your own work CONFIRMED.**
- **Name the host** every piece of evidence came from.
- **A zero proves nothing** until the same test finds a control you know is there
  — see section 2.1 for what happens when you skip that.

---

## 5. What the owner should decide

| # | Decision | Recommendation |
|---|---|---|
| 1 | **Stop opening new sessions on areas that already have one** until the register below is filled in | Approve |
| 2 | **The 1,827 uncommitted changes** — pushed to named branches, or discarded? | Push everything first, decide after. It cannot be reviewed while it only exists on one disk |
| 3 | **The thirteen release-candidate worktrees** — who owns that branch? | One owner, named. The other twelve rebase or stop |
| 4 | **`agent-aa010eec` and `agent-a47b6f87`** hold identical work | Keep one, close the other |
| 5 | **`agent-ad868d0c` and `agent-a30d89d2`** are diverging on the same 70 files | The two authors reconcile before either merges |
| 6 | Who owns **campaign**, **phone UI**, **roles**, **superadmin**? | One session each. The rest read, and report to that one |

---

## 6. What this does not cover

- **Worktree directories cannot be mapped to session titles from the machine.**
  The `agent-<hash>` folders carry no session name, so section 3.1 names the
  worktree and section 3.2 names the sessions, and the two lists cannot yet be
  joined. Somebody with access to the session list can join them by hand.
- Sessions marked *offline* were counted in the 111 but are probably finished.
  The live ones are the interactive and Remote Control sessions still idle or
  running.
- No branch contents were read. Duplication in section 2 is proven by file
  hashes and merge simulation, not by reading code.

**Nothing here is CONFIRMED.** Re-run the commands in section 4 and disagree
where you find cause.

---

## 7. Corrections, later on 23 September

Two measurements from the orchestrator and Section 8, checked and accepted.

- **`main` is no longer stuck.** It moved `abd779b0` → `270ea60e` → `29c62279`
  during the day, all fast-forwards, nothing lost. Section 1's "main last moved
  19 September" is history.
- **The byte-identical finding stands, but be precise about its object.** It
  was two `agent-<hash>` *worktree directories of untracked files*. Section 8
  hashed the eighteen campaign/dialler *branches* and found **18 distinct
  full-tree hashes** — no two branches identical end to end. Both are true; they
  measure different things. The narrow measurement is the damning one:
  `src/pages/auto-dialer/campaign/campagin-summary/index.tsx` has **10 distinct
  versions across 15 branches** (control: `package.json`, 3 versions across the
  same 15). Section 8 now owns that cluster.
- **A push failure mode this register did not name, found by this session on
  itself.** `HEAD` in the shared checkout was switched by another session
  mid-run; seven commits landed on a different branch, and
  `git push origin <intended-branch>` then succeeded while moving nothing.
  Verify with `git branch -r --contains HEAD`, never with push's exit code.
- **Deletions need the same check as pushes.** 117 branches were deleted from
  GitHub between 08:44 and 11:12; 104 were merged, **ten were not**, one of them
  a rescue branch created an hour earlier. All ten survive in
  `refs/archive/github-backup-20260923/*` on 215 only, pending the owner's
  permission to re-push. A deletion pass needs an "is this reachable from
  anywhere else" check in front of it.
