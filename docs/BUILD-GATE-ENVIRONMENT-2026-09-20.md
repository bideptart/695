# The build gate cannot be met on 215 — two separate faults, 20 September 2026

**Status: CLAIMED. Nothing has been chowned, deployed or merged.**
One of the two fixes needs root and is waiting for the owner. The Auditor
confirms; the builder never does.

| | |
|---|---|
| Builder | Full-Stack Engineer (Claude) |
| Host all evidence came from | **`134.119.214.215` ("215", hostname `host-134-119-214-215`)** — read on the box itself, as `ucaas`, 20 Sep 2026. Nothing here concerns 181, and `142.93.121.121` appears nowhere. |
| Branch | `claude/heuristic-pare-2670e0` |
| Follows | `docs/BUILD-TENANT-SCOPING-2026-09-20.md` (commit `7b1f8ba`), "Build gates" |
| Changes made | Two new scripts (`build-gate.sh`, `build-as-root.sh`) and a hand-back step in `deploy-frontend.sh`. No `src/` change, no chown, no deploy. |

---

## Plain English first

There is a check every agent is supposed to pass before saying a piece of work
is done. It is called the build. Right now **nobody can pass it**, and there are
**two different reasons**, not one.

1. **The output folder belongs to root.** When the build finishes it has to
   empty a folder called `dist` and write the new website into it. That folder
   is owned by the `root` account, and the account we all work as, `ucaas`,
   is not allowed to change it. So the build does all its work, then falls over
   at the last step. Only someone with root can fix this, with one command.

2. **Two files ask for something a third file does not give.** This one is
   ordinary broken code, and it has nothing to do with permissions. It is on
   four branches. It has already been fixed on a fifth branch, but that fix was
   never carried over to the others.

Fault 1 was already written down. **Fault 2 was not, and fixing fault 1 will not
make the build pass.** That is the main thing this document adds.

---

## FAULT 1 — `dist/` is owned by root. **HOLDS.**

### The evidence

```
$ stat -c '%A %U:%G %n  mtime=%y' /home/ucaas/mycountrymobile-web/dist
drwxr-xr-x root:root /home/ucaas/mycountrymobile-web/dist  mtime=2026-09-19 13:52:46
```

The failing step reproduced on its own, with no build around it:

```
$ rmdir /home/ucaas/mycountrymobile-web/dist/assets
rmdir: failed to remove '.../dist/assets': Permission denied
exit 1
```

That is the whole of the fault. Vite's `prepareOutDir` → `emptyDir` must remove
that directory before it writes, and it cannot.

`ucaas` cannot repair it itself:

```
$ sudo -n -v
Sorry, user ucaas may not run sudo on host-134-119-214-215.
$ groups ucaas
ucaas : ucaas
```

Not "needs a password" — **not in sudoers at all**, and in no other group.

### What created it — the mechanism, not a guess

`scripts/deploy-frontend.sh` says it in its own error text, at step 2:

> `vite.config.ts` sets `envDir=/etc/mycountrymobile-web`, which is root-only.
> Build as any other user and Vite silently finds no `VITE_API_BASE_URL` — no
> warning, exit code 0, a perfectly valid bundle — except every API call now
> goes to the page's own origin […]
> **Rebuild AS ROOT and try again:** `sudo -i bash -c 'cd $HERE && npm run build'`

Both halves check out on 215:

```
$ grep -n envDir vite.config.ts
12:  envDir: '/etc/mycountrymobile-web',
$ stat -c '%A %U:%G %n' /etc/mycountrymobile-web
drwx------ root:root /etc/mycountrymobile-web        # ucaas cannot read it
```

**So this is not one agent who happened to run as root once. The documented,
required way to produce a deployable bundle is to run `npm run build` as root,
and root's vite run leaves `dist/` owned by root.** The generated output proves
which user wrote it — `dist/assets/*` and `dist/index.html` are all `root:root`,
timestamped `Sep 19 13:52`.

### Which run, specifically

`dist/index.html` names entry bundle `assets/index-BWi6zxLP.js`. That hash
appears **nowhere** in `/var/log/mcm-web-deploys.log`, whose 38 entries all read
`by=root`. The run that bracketed it deployed at `13:39:42Z` and `14:19:21Z`
with different bundles.

**So the root-owned `dist/` is the leftover of a root build at 13:52 on 19 Sep
that was never deployed.** It has blocked every `ucaas` build since.

### One detail I could not fully explain, stated rather than invented

A handful of files inside `dist/` are `ucaas`-owned (`fav.ico`, `tflite.*`, the
three `recording-*.mp3`) while every generated file and every directory is
`root:root`. Those are all `public/` assets. I did not establish the mechanism
that preserved their ownership through a root build, and I am not going to
guess at one. It does not change the fault or the fix — the blocking entry is
`dist/assets`, which is `root:root`.

### The fix — needs root, not done

```bash
chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web/dist
```

**This is a one-off repair, not a cure.** The next root build recreates the
problem. See "What still needs deciding" below.

---

## FAULT 2 — the build does not compile on four branches. **NEW. Not previously recorded.**

This was found by running the gate in a worktree whose `dist/` is writable, so
fault 1 could not mask it.

`src/lib/pricing-cards.ts:1` and `src/pages/pricing/plan-cards.tsx:36` import
`CURRENCY_SYMBOL` and `MONEY_LOCALE` from `@/lib/billing-money`. On these
branches `src/lib/billing-money.ts` does not export either name:

```
src/lib/pricing-cards.ts(1,10):   error TS2459: Module '"@/lib/billing-money"'
                                  declares 'CURRENCY_SYMBOL' locally, but it is not exported.
src/lib/pricing-cards.ts(1,27):   error TS2305: Module '"@/lib/billing-money"'
                                  has no exported member 'MONEY_LOCALE'.
src/pages/pricing/plan-cards.tsx(36,10): error TS2459: … 'CURRENCY_SYMBOL' …
```

It fails at **stage 1**, `test:core`, long before vite ever reaches `dist/`.

| Branch | imports the names | exports them | builds |
|---|---|---|---|
| `fix/role-alias-tier-reversal` | yes | **2 of 2** | yes |
| `build/company-rules-save-guard-20260920` | yes | 0 of 2 | **no** |
| `claude/happy-neumann-35e85f` | yes | 0 of 2 | **no** |
| `claude/heuristic-pare-2670e0` | yes | 0 of 2 | **no** |
| `claude/upbeat-kare-8509d4` | yes | 0 of 2 | **no** |
| `main`, `origin/main` | — | 0 of 2 | — |

The control that this test can see both answers: the same grep returns **2** on
`fix/role-alias-tier-reversal` and on the main checkout's working file, and
**0** on the other four. A zero that never returns non-zero would prove nothing.

**It is already fixed, on one branch only.** The main checkout sits on
`fix/role-alias-tier-reversal`, whose HEAD is `eb4e620`, titled:

> *"Commit the half of the pricing-cards change that was left on one disk"*

So somebody already hit this and committed the missing exports — but only there.
The other four branches still carry the broken half.

### Why this matters beyond one broken import

Every "`test:core` — 38 passed, 0 failed" recorded from the **main checkout** was
measured on a working tree carrying other builders' uncommitted and
branch-local work. `docs/BUILD-TENANT-SCOPING-2026-09-20.md` was right to say
"what the first two stages exercised was their code, not mine". This is what
that looks like in practice: the gate passes in the main checkout and fails on
the branch, and the difference is invisible unless you build somewhere clean.

---

## The pipe error — audited across `docs/`, and it did not spread

The original mistake: `npm run build 2>&1 | tail -30` reports `tail`'s exit
status, not `npm`'s, so a failing build reads as exit 0.

I searched `docs/` and the root `*.md` for build or test commands written with a
pipe, and for exit-code claims:

```
grep -rnE '(npm run (build|test)|vite build|tsc -b|node .*test).*\|[[:space:]]*(tail|head|grep|sed|tee|awk)' docs/ *.md
  -> no matches
```

A zero from a search proves nothing on its own, so the control: the same sweep
for exit-code and pass claims **does** return rows, and every one I read is
honest —

| Document | What it says | Verdict |
|---|---|---|
| `docs/BUILD-ROLE-NAMING-2026-09-20.md:255` | records `vite build` as **"1 — pre-existing permissions, not this change"**, and adds the control `vite build --outDir <scratch>` → **0** | honest, and it ran the right control |
| `docs/BUILD-CC13-DISPOSITION-NAME.md:456` | *"do not read this as 'the build passes'"* | honest |
| `docs/mobile-responsive-worklog-2026-09-16.md:37` | "Full production Vite build passed from the canonical directory with protected production configuration" | **dated 16 Sep, three days before `dist/` became root-owned, and "protected production configuration" means it was a root build.** Plausible as written; not re-derivable now. Left standing, flagged as not re-tested. |

**Finding: the pipe misreading appears once, in the document that already
corrected itself. It did not propagate.** The one claim I cannot re-derive is
the 16 Sep worklog line, and it predates the fault.

---

## `.git/objects` — the workaround can probably be retired. **Evidence below; not my call to remove it.**

`scripts/git-commit-nonroot.sh` exists because agents running as root left
`.git/objects/cc` and `.git/objects/74` owned by root, so any loose-object write
whose SHA started `cc` or `74` failed.

That is no longer true:

```
$ find /home/ucaas/mycountrymobile-web/.git/objects -printf '%u:%g\n' | sort | uniq -c
    432 ucaas:ucaas          # zero root-owned entries
$ stat -c '%A %U:%G %n' .git/objects/cc
drwxr-xr-x ucaas:ucaas .git/objects/cc      # was root-owned; now is not
                                             # .git/objects/74 no longer exists
```

Control for that search: the identical `find … ! -user ucaas` predicate, pointed
at `dist/`, returns `dist`, `dist/assets`, `dist/scripts`. The test can see
root-owned things; it found none under `.git/objects`.

Ownership is not behaviour, so I tested the behaviour directly:

```
probe: write into the previously-root-owned cc/      -> YES
probe: create a fresh fan-out directory 74/          -> YES
200 real `git hash-object -w` loose-object writes    -> 0 failures
```

All 200 probe objects were removed afterwards by matching their content; 25
loose objects belonging to other sessions were identified and left untouched.

**So the condition the workaround was built for is gone.** I have not deleted
the script — retiring a safety net that three commits depend on is the owner's
decision, and `docs/WORKING-AGREEMENT.md` §9 records that it is "NOT proven for
merges", which is a separate question from whether it is still needed.

---

## What I changed: three files

`npm run build` chains three stages with `&&`, so the first failure hides the
rest and gives one number — `1` — for "cannot write the output folder" and "does
not compile" alike. Those need telling apart, and on 215 right now **both are
true at once**.

The script runs all three stages regardless of each other, captures each real
exit status into a variable the instant the stage exits, pipes nothing, and
prints a table. `--probe` additionally rebuilds into a scratch directory to
classify a vite failure as environment or code — and says plainly that a passing
probe is a diagnosis and **not** a passing gate.

Its preflight also warns that `envDir` is unreadable, because that is the
quieter trap: built as `ucaas`, vite finds no `VITE_API_BASE_URL`, prints no
warning and **exits 0** with a bundle whose every API call goes to the wrong
origin.

Run here, on this branch, it reports:

```
   stage        exit
   test:core    1
   tsc -b       1
   vite build   1
   vite fails into a writable directory too. This is a CODE fault.
   GATE FAILED.
```

Correct on both counts: it caught fault 2, and it did not misattribute it to
fault 1. Its writability check was tested both ways — it reports FAULT against
the real root-owned `dist/` and reports writable against a directory known to be
writable, so it is not stuck on one answer. It left no probe files behind.

---

## The owner's decisions, 20 Sep 2026 — and what I built against them

### 1. The chown. **APPROVED. Still needs root. NOT DONE.**

Agreed scope: `dist` and `backend-patches`, and **not** `.git/objects`, which the
evidence above shows no longer needs it. The exact command, for someone with root:

```bash
chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web/dist \
                     /home/ucaas/mycountrymobile-web/backend-patches
```

I did not attempt to work around the permission, and I have not run this.

#### That scope is too narrow, and I only found out afterwards

The scope was agreed on what was known at the time. Measured properly since,
the checkout holds **2,424 root-owned entries** outside the worktrees:

| Directory | Root-owned entries |
|---|---|
| `backend-patches` | 1,570 |
| `dist` | 552 |
| `src` | 163 |
| `src.bak-reconcile-20260918-045457` | 101 |
| `tests` | 15 |
| `docs` | 15 |
| `public` | 3 |
| `scripts` | **2** |
| `deliverables` | 2 |
| `.claude` | 1 |

Control for that sweep: it returns **0** against `.git/objects`, which is
all-`ucaas`, and non-zero against `dist`, which is not. It can see both answers.

**The two in `scripts/` matter more than their number suggests. One of them is
`scripts/deploy-frontend.sh` itself** — `-rwxr-xr-x root:root` in the main
checkout, which is board **P0-7**'s blocker:

```
$ stat -c '%A %U:%G %n' /home/ucaas/mycountrymobile-web/scripts/deploy-frontend.sh
-rwxr-xr-x root:root /home/ucaas/mycountrymobile-web/scripts/deploy-frontend.sh
```

**So the fix in this branch cannot land in the main checkout under the approved
scope.** Merging this branch requires git to rewrite that file in the working
tree, and `ucaas` cannot. The hand-back would sit in GitHub and never reach the
script that is actually run.

Recommended instead — the whole checkout, which is what
`scripts/git-commit-nonroot.sh` already recommends in its own header:

```bash
chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web
```

**The owner agreed to the wider scope on 20 Sep, after seeing the table above.**
So the command that needs root is the whole-checkout one. It still has not been
run — `ucaas` cannot run it — and it supersedes the narrower command recorded
above, which is left in place so the change of mind is visible rather than
edited out.

One caution for whoever runs it: `chown -R` on the checkout will also touch
`.claude/worktrees`, which holds 54 worktrees. That is fine — they are all
`ucaas` work — but it is a large recursive operation on a shared box and should
not run while another agent is mid-build.

**Also worth the owner's attention: board P0-8 is understated.** It records
"153 of 1,447 files under `src/`". Re-measured today: **156 of 1,453** — it has
not been shrinking. The two examples P0-8 names have since been repaired
(`src/router/index.tsx` is `ucaas`-owned now), so the row is being worked
around file by file rather than fixed.

### 2. The cure. **APPROVED, and widened for a reason found after the decision.**

Approved: `deploy-frontend.sh` hands the build directory back. Done — a new
step 11 chowns `$BUILD` to `${SUDO_USER:-ucaas}` after publishing, and runs
whether the deploy succeeded or not.

**But on its own that would not have prevented the incident this document is
about, and the owner should know that.** The damage is done by the **build**,
not the deploy, and the build that broke the gate was never deployed:

```
dist/index.html names:                          assets/index-BWi6zxLP.js
that hash in /var/log/mcm-web-deploys.log:      0
CONTROL, a hash that WAS deployed (index-CClJm9O2): 1
```

A hand-back that only runs at deploy time never executes for a build nobody
ships. So the same hand-back is also in a new `scripts/build-as-root.sh`, which
is now what `deploy-frontend.sh` tells you to build with. Two places, because
the deploy-time one is a backstop and the build-time one is the actual guard.

This is more than was approved. It is recorded here rather than done quietly,
and it can be dropped if the owner would rather keep the change to one file.

### 3. The broken import. **APPROVED route: land `eb4e620` on `main`, branches rebase.**

Not mine to do — I have not touched `pricing-cards.ts`, `plan-cards.tsx` or
`billing-money.ts`, and `fix/role-alias-tier-reversal` has a builder already.
**One builder per feature.** Raised, and left with its owner.

Until that lands, four branches do not compile, and the chown will not change
that.

---

## Still open, not decided

- **`/home/ucaas/mycountrymobile-web` is `drwxrwxrwx`** — world-writable. Noted
  in passing, not part of this work, and not safe to change without knowing who
  relies on it.
- **Board P0-8** (`/home/mycountrymobile-web/dist`) untouched, and it is not the
  same fix: that path carries an explicit deny ACL, `user:ucaas:---`, so
  ownership alone would not open it.
- **`scripts/git-commit-nonroot.sh`** still in place. The condition it works
  around is gone (evidence above); retiring it is the owner's call.

---

## Honest limits

- Nothing here is CONFIRMED. I am the builder; an Auditor has to re-derive it.
- No chown was run. No deploy. No file under `src/` changed. Two scripts
  added, one deploy script edited and smoke-tested in report-only mode, which
  stops safely before it changes anything.
- `scripts/build-as-root.sh` has **not** been run, because running it needs root.
  Only its non-root guard is tested (it refuses, exit 2). The hand-back inside it
  is unproven until someone with root runs it once.
- The new step 11 in `deploy-frontend.sh` is likewise unproven in a real deploy;
  its owner-resolution logic was unit-tested on a scratch directory.
- I did not run a full build against the root-owned `dist/`. The exact failing
  syscall was reproduced on its own instead, which is the same evidence without
  pointing a bundler at a directory it cannot empty.
- Board **P0-8** (`/home/mycountrymobile-web/dist` unreadable) is related but
  separate, and I did not touch it. For the record, its cause is not only
  ownership: `/home/mycountrymobile-web` carries an explicit deny ACL,
  `user:ucaas:---`, so group membership cannot help there.
