# Integration candidate — customer account programme, 21 September 2026

**Branch:** `integration/customer-account-20260921`
**Base:** `origin/main` at `ce734c30` (fetched 21 Sep 2026)
**Size at the tip the auditor read, `c310d42d`: 89 commits, 75 of them
non-merge.** An earlier draft of this document said 97. That was wrong, and the
audit was right to reject it — §10 records the correction and the six defect
fixes that followed.
**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED. Nothing on this
branch has been installed, restarted, migrated or backfilled on any host.

`integration/all-lanes-20260920` was **not** merged and is not an ancestor. Nor
are lanes J and Q, nor `build/section-07-incall-20260921`. Proved below.

---

## 1. How the branch was built

Several lane branches read "ahead 30–56 / behind 108" because they were cut from
a shared point, `9aafb9f3`, that already carried 30 commits of other programmes'
work — CC rows, fs-xml-api routing, pricing — none of which is in `main`. A plain
merge of any one of them would have dragged all 30 in.

So each branch was reduced to the commits that are genuinely its own:

* **Merged with `--no-ff`** where the merge provably brings only that lane. Every
  branch whose merge-base is `e7723f07` is in this class: its `main..branch` list
  *is* its own work, so the merge cannot smuggle anything.
* **Cherry-picked with `-x`**, oldest first, for every branch cut from
  `9aafb9f3`. Only the commits above the shared tail were taken.

Nothing was skipped as already-in-`main` by patch-id: `git cherry origin/main
<branch>` returned **0 `-` lines for all 31 branches examined**, so no lane's work
had reached `main` ahead of this candidate. One duplicate was found *between*
lanes and is recorded in §4.

---

## 2. Group 1 — security first

| Lane | Brought | Original → new | Method |
|---|---|---|---|
| C — people access | `f01817c2`, `ae29c539` | unchanged | merge of correction-s3 |
| G — role model | `70d7483a`, `0ef1695a`, `8fce2875`, `438fa939` | unchanged | merge of correction-s3 |
| L — S-3 contact-centre authz | `2a5a7e4b` | unchanged | merge of correction-s3 |
| R — contact-centre connection | `e28df08e`, `27165344`, `204d0f60` | unchanged | merge of correction-s3 |
| S-3 correction | `70f77d4a`, `466ab0ce`, `d97eccc4`, `f4d9fa8d`, `b631ff37`, `6e1150c4` | unchanged | `git merge --no-ff origin/security/correction-s3-queue-authz-20260920` → merge commit `44599c42` |
| S-1 + S-2 correction | `4e7ed10d`, `534c3e3c` | unchanged | `git merge --no-ff origin/security/correction-s1-s2-20260920` → merge commit `5cfbbc4b` |

`security/correction-s3-queue-authz-20260920` is linear and already carries lanes
C, G, L and R in order, so one merge brought all sixteen commits with their
original SHAs and their dependency order intact. Lane G before lane L before lane
R is preserved, which is what S-3 depends on.

S-2's canonical fix is `backend-patches/crm-integration-api/s2-crm-owner-scope.{bundle,patch}`
plus `tests/crm-owner-scope-test.cjs`, carried by the correction branch. Lane H's
own commit was therefore **not** merged as a lane — see §4.

## 3. Group 2 — foundations

| Lane / fix | Original → new | Notes |
|---|---|---|
| `security/service-hardening-20260920` | `7bef6197` → `d51238b9` | cherry-pick; the other 30 commits on that branch are the shared tail |
| `lane-f-foundations-20260920` | `5071c01f`, `3854c9ca` unchanged | arrived inside the audit-outcome merge, which is a superset |
| `build/audit-outcome-20260920` (C9) | `6fd057e5`, `a0cb5b4b` unchanged | `git merge --no-ff` → merge commit `84f6efbf` |
| `security/lane-k-tenant-isolation-20260920` | `11ad2592`, `35e20a26` unchanged | merge commit `234669d7` |
| `fix/tenant-scoping-site-and-company-settings` | `9052a97e` → `d3f217ff`, `3cccb7dc` → `f3c93939`, `ebc2fec9` → `0af0f402`, `7b1f8bab` → `cdb1a0f9` | cherry-pick, 4 of 34 |
| `build/company-rules-save-guard-20260920` | `34209c6e` → `a1d75111`, `14aab8e2` → `e6790ad6` | cherry-pick, 2 of 32 |
| `fix/role-alias-tier-reversal` | `13041cb6` → `95f64b1f` | the fix only; 13 board-doc commits left out, see §4 |
| `fix/roles-one-vocabulary-clean` | `0b47e62b` unchanged | merge commit `520235e4` |
| `fix/recording-badge-truth` | `68150124` → `f4d65d3c` | cherry-pick |
| `fix/policy-gate-person-fallback` | `57c4be80` → `1f77d130` | the patcher, tests and audit. `790e3973` itself is a docs-only "DEPLOYED" note; left out, see §4 |

## 4. Group 3 — the sections

| Lane | Original → new | Method |
|---|---|---|
| A — identity rows 10–18 | `fd8e23e0` unchanged | merge `ef60a259` |
| B — company locations | `f389fbe4` → `7b65c1ac`, `fc565329` → `2ce420d8` | cherry-pick, 2 of 34 |
| D — routing rows | `562c4d37` unchanged | merge `be4ef188` |
| E — channels | `0cfbf662`, `2819dcf6` unchanged | merge `dcc5e59e` |
| H — **reduced** | `a5d8440d` → `eb52beab` | cherry-pick less the unwired planner, see below |
| I — location tier | `83badf8a` unchanged | merge `a24f5bcb` |
| M — people lifecycle | `bdf60fe6`, `584a9aa4`, `276d0e48` unchanged | merge `94c7e7e8` |
| N — auth and account | `7922abe7`, `d0a8e3bc`, `321318b8` unchanged | arrived inside the lane S merge |
| O — company rules | `caea2e08` → `63004dd1`, `c272e622` → `9cbd6bba`, `7ea133be` → `856eec1a`, `9a72ce60` → `c1289a3a`, `67c16b5e` → `3d15ad08`, `f8076a13` → `fef5a336` | cherry-pick, 6 of 51 |
| P — transfer and greetings | `72b2ee87`, `e3deb574`, `a0bc4c3d`, `c825b657`, `9ab11dfa`, `6f391528`, `66d35df0` unchanged | merge `c5de8eea` |
| S — build gate and isolation | `5ecb21d7`, `28cef361`, `d848749d` unchanged | merge `b2e90ef3` (carries lane N) |
| T — PIN and phone rules | `16231fb6`, `e4a3a5a4` unchanged | arrived inside the voicemail-rules merge |
| U — remaining rows | `0572eb4c`, `1c13c88b`, `5fd5bcf5`, `58610d23` unchanged | merge `5a558850` |
| `build/company-voicemail-rules-20260920` | `e064e307` unchanged | merge `9c1b1a05` (carries lane T) |
| `security/lane-u-did-list-auth-20260920` | `25724434` → `0dc2bc3e`, `41f472e1` → `5870d1c7` | cherry-pick, 2 of 56 |

### Lane H, and why it could not simply be left out

The brief says to take only the CRM owner-scope patch from `a5d8440d` and never
`src/lib/company-apply-push.ts`, the unwired overwrite planner. But **lane O
depends on `src/lib/settings-lock.ts`, which lives in the same commit** — lane O's
gate list names it, and `caea2e08`'s own message builds on it.

So `a5d8440d` was cherry-picked with the planner removed: `src/lib/company-apply-push.ts`,
`tests/company-apply-push-test.cjs` and `tests/company-apply-push.build.cjs` are
deleted from the pick, and `company-apply-push` is dropped from the three gate
lists. Nothing else in the commit imports it — checked before removing, and the
build and typecheck pass after. Result: `eb52beab`.

Proof it is gone, with a control of the same shape:

```
git ls-files src/lib/company-apply-push.ts   ->  (nothing)
git ls-files src/lib/settings-lock.ts        ->  src/lib/settings-lock.ts   <- control
```

## 5. Lanes and commits deliberately left out

| Left out | Why |
|---|---|
| `integration/all-lanes-20260920` (`eed8a61e`) | The frozen register forbids merging it. Not an ancestor of this tip |
| Lane J `build/lane-j-main-line-20260920` (`ab152614`) | Main Line — the owner decided to drop it |
| Lane Q `build/lane-q-main-line-20260920` (`6a6edb63`) | Same decision |
| `build/section-07-incall-20260921` (`8b042a93`) | Different programme |
| `src/lib/company-apply-push.ts` and its two tests | The unwired overwrite planner, per §4 |
| `fix/roles-one-vocabulary` (`aa2da209`) | Superseded by `fix/roles-one-vocabulary-clean` (`0b47e62b`), which is what was taken. `aa2da209` sits underneath the DID-auth lane, so that lane was cherry-picked above it rather than merged |
| The 30-commit shared tail under `9aafb9f3` | Other programmes' work (CC rows, fs-xml-api routing, pricing, board notes). Not this programme's, and not requested |
| 13 board-doc commits on `fix/role-alias-tier-reversal`: `8e724da6`, `ddbbdcf6`, `e0c80215`, `6ec0de42`, `fc49df70`, `e31fe387`, `23894a94`, `78f9f3f2`, `93f3d36b`, `9c87fef6`, `27fc9333`, `31f3571f`, `c9637d3c` | All edit `docs/PROGRAM-BOARD.md` (one also `docs/PLATFORM-MAP.md`) on top of tail edits this candidate does not carry, so every one conflicts. `origin/main`'s board is newer in other respects, so **main's version was kept**. Their substance is superseded by `docs/HANDOVER-REGISTER-2026-09-20.md` and `docs/CORRECTION-PACKAGE-S1-S2-S3.md`. The lane's real fix, `13041cb6`, **is** carried |
| `790e3973` and its twin `ba64640e` | Docs-only "DEPLOYED" notes for the recording fix; both conflict in `docs/PROGRAM-BOARD.md` and `docs/RELEASE-LOG.md` against main's newer text. Main's version kept. The lane's code — `57c4be80` — **is** carried |
| Lane H's other 10 tail commits | Board rows and other programmes' work |

`0572eb4c` (lane U's copy of lane F's foundations commit) is a rebased duplicate
of `5071c01f`, already present. Its tree is byte-identical; it rides along inside
the lane U merge and adds nothing.

## 6. Conflicts, and how each was resolved

| Where | Times | Resolution |
|---|---|---|
| `scripts/test-core-regressions.mjs` — the three name lists | 9 | **UNION**, every time. Nothing was dropped except `company-apply-push`, per §4. Positional union of the Nth array in ours with the Nth in theirs; a helper refused any hunk that was not a pure list conflict, so the structural ones below were caught rather than swallowed |
| `scripts/test-core-regressions.mjs` — extra runner blocks alongside the lists | 5 | Structural, resolved by hand as the union of blocks: the audit-outcome dist suites, lane S's `[name, entry]` esbuild loop and lane P's two patch-side suites are all kept, with `tests/pricing-page-test.cjs` left last. The lists in the same hunks were still unioned |
| `src/pages/admin-settings/company/company-rules-form.tsx` | 1 | Import block only. Union: lane O's `companySaveGate` / `summariseInstructions` **and** lane T's `company-phone-rules` imports |
| `src/components/common-settings/index.tsx`, `src/lib/company-policy.ts` | 1 each | Arose only when lane O was tried before lane H. Once lane H (reduced) was placed first, both merged clean |
| `src/lib/audit-outcome.ts`, `src/lib/rollout-registry.ts`, `tests/audit-outcome-test.cjs`, `tests/rollout-registry-test.cjs` | 4 | Add/add from the lane U merge. Ours was empty in every hunk and lane U's side was a pure appended section, so the addition was kept. A helper refused any hunk with content on both sides |
| `docs/PROGRAM-BOARD.md`, `docs/RELEASE-LOG.md` | 2 attempts | Docs. The role-alias board sequence conflicted on its first commit and the "DEPLOYED" note conflicted in both files. Both attempts were aborted and **`origin/main`'s version kept**, with every skipped SHA recorded in §5, rather than letting a docs conflict block the candidate |

**Correction to "board docs left at `origin/main`'s version", after the audit.**
True of `docs/RELEASE-LOG.md` and `docs/PLATFORM-MAP.md` — both blob SHAs are
identical to main's, checked. **Not true of `docs/PROGRAM-BOARD.md`**, which is
**+10 lines** over main: a LANE F section added by `a0cb5b4b`, which arrived
inside the audit-outcome merge rather than through the role-alias sequence this
section is about. The sentence meant "none of the 14 skipped board commits was
applied", and that still holds; as written it claimed more than that.

No real code conflict had to be resolved against newer `main` behaviour. Nothing
was left out for being unsafe to resolve.

## 7. Test exit codes

Each command's exit code was read from `echo $?` after redirecting to a file,
never through a pipe. Run on **215** (this machine), in the worktree
`/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-af030bc718d46b209`.

| After | `npm run test:core` | `npx tsc -b --force` |
|---|---|---|
| Group 1 — security | **0** | **0** |
| Group 2 — foundations | **0** | **0** |
| Group 3 — sections | **0** | **0** |

At the tip, the whole gate as the project defines it:

| Command | Exit |
|---|---|
| `npm run build` (test:core → `tsc -b` → `vite build`) | **0** |
| `npx vite build` alone | **0** |
| `npx eslint` on the six files resolved by hand | **0** |
| `node --check scripts/test-core-regressions.mjs` | **0** |

**Correction to the eslint line, after the audit.** Six files is not the
project. `npx eslint .` at this tip exits **1**, `✖ 190 problems (89 errors,
101 warnings)`. The control is the same command on `origin/main`: also exit
**1**, also **190 problems (89 errors, 101 warnings)** — byte-identical totals.
So this candidate adds **no lint regression**, which is what the narrower claim
was reaching for; but the claim as written read as "the project lints clean",
and it does not.

`--force` was used on every typecheck: worktrees share `node_modules` and the
`tsbuildinfo` with it, so an incremental green is weak evidence.

Note on `cdb1a0f9`, cherry-picked from the tenant-scoping lane: its message says
`npm run build` cannot pass here. On this candidate it does, exit **0**. The lane's
sentence is left as written rather than edited, because it was true of that lane.

### Controls

* Conflict markers left in tracked files: `^<<<<<<< ` **0 files**, `^>>>>>>> `
  **0 files**. Control of the same shape: `^import ` matches **1,759 files**;
  negative control `zzzz_not_a_real_token` matches **0**. A zero from the same
  search that finds 1,759 is a real zero.
* Exclusions: `git merge-base --is-ancestor` says **absent** for
  `integration/all-lanes-20260920`, lanes J and Q, `section-07-incall` and
  `fix/roles-one-vocabulary`. Same command says **ancestor** for
  `security/correction-s3-queue-authz-20260920`, which is the positive control.
* All 18 named security commits from the frozen register were confirmed
  ancestors of the tip by the same command.

**Not tested here:** nothing was run against 181. Every backend patcher below is
still unfired, and every verification script that would need a live account or a
real call still exits non-zero rather than passing vacuously.

## 8. Backend patch packages this candidate carries

Seven packages under `backend-patches/` gain files over `origin/main`.

| Package | What it carries | Deploy-order constraint |
|---|---|---|
| `default-api` | S-1 tenant scope on `info/via/email` (bundle, patch, patcher, tests); people-access holes; site and company-settings tenant scope; DID and card tenant scope; DID list auth; audit-outcome columns, middleware and migration; person office transfer; the greetings backfill; `patch_tenant_client_auth_header.py` | **Header before requirement.** `patch_tenant_client_auth_header.py` must be applied to default-api **before** `tenant-api`'s `patch_tenant_internal_auth.py`, or every tenant-api call 401s for 82 tenants |
| `tenant-api` | internal auth, loopback bind, greeting-in-use guard | **Second**, after default-api sends the header. The loopback bind and the auth patch are one hardening step |
| `crm-integration-api` | S-2 owner scope (bundle, patch, dist patcher, rollback, tests); integration health | None. Does not touch `isConnected` |
| `contact-center-authz` | S-3 queue scope guard, socket monitor authz, esl monitor queue, tenant queue series scope, the role migration and three verification scripts | **One change, not three.** Lane R's two role rows and the `queue_uuids` scope field ship together with the queue guard. `migrate-contact-centre-roles.cjs` is sandbox-only; **never on 181** |
| `role-model` | the five-role migration, rehearsal and verification | Migration **has never met a MySQL server**. Sandbox database only |
| `fs-xml-api` | person recording-policy fallback, holiday attribution, office-tier safe activation, site timezone | Switch-side. Apply after the API patches that write what they read |
| `tests-live` | the unfired people-lifecycle attack script | Needs a disposable tenant; exits non-zero until then |

Every dist patcher in these packages defaults to `--check`, writes its backup in
the same operation and ships a rollback that asserts the restored md5 against the
backup's own name. **None has been run anywhere.**

## 9. What is still open on this candidate

* `/account/notifications` — the isolation helper is built and **not wired**.
* `/account/greetings` — the backfill is prepared and **NOT RUN**; 9 slots across
  6 people.
* Lane G's migration SQL has still never met a MySQL server.
* Lane G's contact-centre comments are known stale; lane R's §8 note is the
  correction and was deliberately not applied.
* None of the 14 skipped board commits was applied, so the board documents do
  not carry the role-alias lane's corrections. `docs/RELEASE-LOG.md` and
  `docs/PLATFORM-MAP.md` are byte-identical to `origin/main`;
  `docs/PROGRAM-BOARD.md` is main's plus 10 lines from `a0cb5b4b`. Anyone
  reading them should read `docs/HANDOVER-REGISTER-2026-09-20.md` and
  `docs/CORRECTION-PACKAGE-S1-S2-S3.md` instead.
* No live proof of anything. Every claim here is about files and exit codes on
  215.

---

## 10. What the audit found, and what was done about it

The independent audit of this branch at `c310d42d`
(`docs/AUDIT-INTEGRATION-CANDIDATE-2026-09-21.md` on
`origin/audit/integration-candidate-20260921` at `0e5b0ffa`) **CONFIRMED the
merge** — provenance, exclusions, the union of the test lists, and the three
green gates — and bounced **six defects the lanes carried in**. All six are
fixed as separate commits on top of `c310d42d`; nothing was rewritten, because
other branches are already built on it.

| # | What was wrong | Fixed by | Commit |
|---|---|---|---|
| D-1 (P0) | Six dist patchers **wrote by default**: `check_only = "--check" in sys.argv`. Four default their target to the live `/var/www/prod/default-api/dist`, so a bare run on 181 would have rewritten the live bundle | The gate is now `"--apply" not in sys.argv`. `--check` still accepted, unchanged in meaning. A **seventh** the audit missed, `patch_tenant_client_auth_header.py`, fixed with them. Five wrapper scripts now pass `--apply` on their apply path. `tests/patchers-default-dry-run-test.cjs` sweeps all 355 patchers and fails on any new offender | `1507de7f` |
| D-2 | `patch_audit_outcome.py` shipped no rollback | `--rollback` / `--rollback --apply`, md5-verified on both sides of the restore, then `node --check`. Refuses a backup it did not write (13), a file it was not written for (11), a patched file with no backup (12), an edited helper (14) | `3955e540` |
| D-3 | `tests/company-voicemail-rules-test.cjs` shipped and was registered by nobody | Registered. Its "19 passed, 0 failed" is now in the gate log | `e5c68b0c` |
| D-4 | 49 added code lines named the reference platform, including exported `DIALPAD_SOURCES` and the literal `'verified-dialpad'` | `REFERENCE_SOURCES`, `'verified-reference'`, "the reference platform". Six files and every importer. `tests/reference-platform-naming-test.cjs` sweeps 2,786 files | `d7686b20` |
| D-5 | The S-2 test defaulted to the **pre-fix** twin, exiting 1 with "PWNED-BY-ALPHA". Both delivered bundles were **thin** | The default drives the fixed file, shipped beside the patch; the pre-fix twin is now case 9's named control and must still show the attack succeeding. Both bundles rebuilt self-contained and verified by cloning them in a repository that holds none of their history | `8eebae05` |
| D-6 + claims 12, 14 | 97 commits (it is 89 / 75), eslint "0" (six files, not the project), "board docs left at main's version" (true of two of three) | Corrected in place, above | this commit |

### Two things the fixes turned up that are NOT this lane's to fix

1. **43 patchers already on `origin/main` write by default**, the same defect as
   D-1. They belong to `build/ci-and-browser-tests-20260921` — one builder per
   file — so `patchers-default-dry-run-test.cjs` carries them as a named
   backlog that may shrink and never grow. Any *new* offender fails the gate.
2. **`origin/main` names the reference platform in two customer-visible UI
   strings**, in `src/pages/admin-settings/company/company-policies.tsx:91` and
   `:866` — "Keep indefinitely (Dialpad default)" and "Like Dialpad, content is
   kept indefinitely by default". That is worse than anything D-4 found, since
   D-4's 49 lines never reached the shipped bundle. Not edited here: this lane
   did not write them and they are in `main`. **Reported to the coordinator.**

### Exit codes after the six fixes

| Command | Exit |
|---|---|
| `npm run test:core` | **0** |
| `npx tsc -b --force` | **0** |
| `npx eslint .` | **1** — `190 problems (89 errors, 101 warnings)`, identical to `origin/main`'s 190, so no regression |
| `node backend-patches/crm-integration-api/tests/crm-owner-scope-test.cjs` | **0** — 23 passed, was 1 |
| `git bundle verify` on both delivered bundles | **0** — "records a complete history", was "lacks these prerequisite commits" |

Still true after the fixes: **nothing has been applied, restarted, migrated or
backfilled on any host.** The D-1 and D-2 behavioural proofs were run against
scratch files in a temp directory, never against 181.

---

*Builder's record. Status ends at TESTED. The next word belongs to an auditor.*
