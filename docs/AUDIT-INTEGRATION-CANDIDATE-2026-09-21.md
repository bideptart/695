# Independent audit — integration candidate, 21 September 2026

**Audited:** `origin/integration/customer-account-20260921` at `c310d42d`
(the builder's own record `docs/INTEGRATION-CANDIDATE-2026-09-21.md` names its
tip as `5870d1c7`, which is `c310d42d^` — the record predates the commit that
added it. Same content, one commit apart.)

**Auditor's worktree:** `/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-a4119e5d6260cae55`,
detached at `origin/integration/customer-account-20260921`, `node_modules`
symlinked read-only to the main checkout. No `npm ci`.

**Freshness cutoff: 2026-09-21 09:10 UTC.** Nothing here was rechecked after
that. Every git and build fact is from **215** (`host-134-119-214-215`). Every
live fact is from **181** (`reliablesite`, `104.194.8.181`, confirmed by
`hostname -I` and 30 pm2 processes online), read-only: no writes, no restarts,
no files left behind. Three probes hit the public API `api2.mycountrymobile.com`
unauthenticated, read-only.

**I built nothing and changed no product code.** The only files I wrote are this
one and scratch files outside the repository. The `node_modules` symlink in the
worktree is untracked and is not committed.

## The one sentence worth reading first

The merge itself is clean and the provenance is honest — but **six dist patchers
this candidate carries write by default**, which is the exact opposite of what
the builder's §8, the frozen register's §5 and `COMMON-RULES.md` all say about
them, and on 181 a bare `python3 patch_site_tenant_scope.py` would rewrite the
live default-api bundle. That is not a merge defect; it is a defect the merge
faithfully carried forward from the lanes, and it is the one item that must not
reach a deploy window unfixed.

---

## 1. Claim-by-claim

| # | Builder's claim | State | Evidence (command · exit/output · control · host) |
|---|---|---|---|
| 1 | 97 commits over `origin/main` `ce734c30` | **OPEN** | `git rev-list --count origin/main..c310d42d` → **89**; `--no-merges` → **75**. Neither is 97. Control: `git rev-parse origin/main` = `ce734c3089b1…`, the stated base. 215 |
| 2 | Security group first: lanes C, G, L, R + S-3 via one `--no-ff` merge `44599c42`; S-1+S-2 via `5cfbbc4b` | **CONFIRMED** | All 18 register security SHAs are ancestors of the tip (`git merge-base --is-ancestor`, 18/18 "ancestor"). Positive control `0b47e62b` = ancestor; negative controls below. 215 |
| 3 | Every lane's own commits are present | **CONFIRMED** | Per-lane sweep of `origin/main..<lane tip>`, each commit matched by SHA, by `cherry picked from commit` line, or by `git patch-id --stable`. 25 register lanes + 6 correction/merge branches: **0 own commits absent**. Everything absent is either the 27-commit shared tail, or one of the 24 docs-only commits the builder lists in §5. Script: `provenance.sh` / `prov2.sh` / `prov3.sh`. 215 |
| 4 | `integration/all-lanes-20260920`, lanes J and Q, `section-07-incall`, `fix/roles-one-vocabulary` are NOT ancestors | **CONFIRMED** | `git merge-base --is-ancestor` → absent for `eed8a61e`, `ab152614`, `6a6edb63`, `8b042a93`, `aa2da209`. Positive control: same command, `0b47e62b` (roles-one-vocabulary-**clean**) → ancestor. 215 |
| 5 | No leak of the excluded branches' distinctive content | **CONFIRMED** | Lane Q's 26 distinctive `main-line` paths: **0 present** at the tip; control `src/lib/settings-lock.ts` → 1 present. `main_lines` / `MainLine` / `mainLine` each match **1 tracked file**, `docs/mcm-gap-audit-2026-09-08/P1-BUILD-BRIEFS.md`, which is **already in `origin/main`** (same count there). `main-line` 48 files vs 46 in main; the 2 extra are prose (`INTEGRATION-CANDIDATE`, `LANE-U-REMAINING-ROWS`). `company-apply-push` → 2 files, both docs, 0 code. Controls: `settings-lock` 12, `companySaveGate` 20, `RequireWorkdayPermission` 18, `queue_uuids` 26. 215 |
| 6 | Lane H reduced as `eb52beab`, planner and its two tests removed | **CONFIRMED** | `git ls-files src/lib/company-apply-push.ts tests/company-apply-push-test.cjs tests/company-apply-push.build.cjs` → empty; control `git ls-files src/lib/settings-lock.ts` → 1 line. 215 |
| 7 | `scripts/test-core-regressions.mjs` resolved as the union | **CONFIRMED** | Union of all five name lists reconstructed from 31 contributing tips + `origin/main` and diffed against the candidate: **0 extra**, and the only missing entries are `company-apply-push` (esbuild list) and `company-apply-push-test.cjs` (copy + run lists) — exactly the documented deletion. `union-run.mjs`. 215 |
| 8 | Every registered test file exists and runs; no skipped block | **CONFIRMED** | Instrumented **copy** of the gate (written to scratch; the repo file untouched) run from the worktree: exit **0**, **36** esbuild bundles, **38** copies, **39** node executions — 34 list tests + 2 audit-outcome dist suites + 2 patch-side suites + `pricing-page-test.cjs`. All 39 named in the run output. Registered-file existence: 0 missing; control `tests/pricing-page-test.cjs` exists, `tests/zzz-not-real.cjs` does not. `instrument.sh`. 215 |
| 9 | `test:core` 0 | **CONFIRMED** | `npm run test:core > testcore.log 2>&1; echo $? > testcore.exit` → **0**. 180 assertions across 8 TAP blocks, `# fail 0`, `# skipped 0`, `# todo 0`. 215 |
| 10 | `tsc -b --force` 0 | **CONFIRMED** | `npx tsc -b --force` → **0**, log 0 bytes. 215 |
| 11 | `npm run build` 0 | **CONFIRMED (equivalent)** | `npx vite build --mode unified --outDir <scratch>` → **0**, "✓ built in 51.95s". 215 |
| 12 | `npx eslint` 0 | **OPEN — as stated.** The builder ran eslint on six files, not the project | `npx eslint .` at the tip → **1**, `✖ 190 problems (89 errors, 101 warnings)`. **Control: the same command on a fresh `origin/main` worktree → exit 1, `✖ 190 problems (89 errors, 101 warnings)` — byte-identical totals.** 86 of the 88 error-bearing files are unchanged from main. So the candidate adds **no** lint regression; the claim is just narrower than it reads. 215 |
| 13 | Zero conflict markers | **CONFIRMED** | `git grep -lI -e '^<<<<<<< '` → 0 files; `'^>>>>>>> '` → 0; `'^=======$'` → 0. Control `'^import '` → **1,759 files**. 215 |
| 14 | Board docs left at `origin/main`'s version | **OPEN (partial)** | `docs/RELEASE-LOG.md` and `docs/PLATFORM-MAP.md`: blob SHAs identical to main. **`docs/PROGRAM-BOARD.md` differs** — +10 lines, a LANE F section added by `a0cb5b4b` inside the audit-outcome merge. Control: `scripts/test-core-regressions.mjs` correctly reports DIFFERS. 215 |
| 15 | S-1: `company_uuid` in the where clause, identical 403 both ways | **CONFIRMED in source. NOT DEPLOYED.** | `backend-patches/default-api/patch_info_via_email_tenant_scope.py:140-156` — `__callerCompanyUuid` guard → 403, `company_uuid: __callerCompanyUuid` inside the `where`, `if (!user)` → the *same* 403 literal. Live: `verify-people-access-holes.sh` on 215 against `api2.mycountrymobile.com` → exit **1**, `ATTACK info/via/email, no token, unknown address — got 422, wanted 401`. The hole is still open live. 215 + public API |
| 16 | S-2: `companyId` + `createdById` in BOTH filters | **CONFIRMED in the patch. NOT DEPLOYED.** | `s2-crm-owner-scope.patch:123,124` (the `findOne`) and `:141,142` (the `findOneAndUpdate`). Live, read-only on **181** via `ssh … 'bash -s' < verify-crm-owner-scope.sh` → exit **0**: marker `MCM_CRM_OWNER_SCOPE_V1` **0**, control `is_integrated` **1**, invented marker **0**; `companyId` 23 / `createdById` 6 — exactly the script's own predicted pre-patch counts; file mtime 2026-09-08 09:18, process 258894 started 2026-09-18 11:30, so the running process **is** these unpatched bytes. 181 |
| 17 | S-3: queue ids are 24-hex ObjectIds; guard keys exist in the deployed constants | **CONFIRMED** | Regex at `patch_queue_scope_guard.py:119` accepts `[0-9a-f]{24}` and the dashed form, mirroring `QUEUE_ID_LIKE` in `src/lib/contact-center-roles.ts`. On **181**: `dist/constants/workdayPermissions.js` declares exactly the nine keys the patch names; `queue.view` **0**, `queue.configure` **0**, `workforce.decide` **0**; positive controls `duty.own` **5**, `reports.agents.view` **3**, `duty.lock` **4**; negative control `zzz.not.a.key` **0**. The throw is real: `dist/middlewares/WorkdayPermissionGuard.js:57-59`, `throw new Error(\`RequireWorkdayPermission: "${key}" is not an agent-workday permission key\`)`. The patcher's `main()` runs step 0 (keys) before step 1 (middleware) before step 2 (routes) — `patch_queue_scope_guard.py:808-824`. 181 |
| 18 | Every dist patcher defaults to `--check`; each has a rollback | **OPEN — the core defect. See D-1 and D-2.** | Six write by default; one has no rollback at all. 215 |
| 19 | Deploy order recorded: default-api header before tenant-api requirer | **CONFIRMED** | `patch_tenant_client_auth_header.py:15` "Deploying step 2 first 401s every tenant-api call"; `patch_tenant_internal_auth.py:47,196,206` "step 1 live on default-api, verified" / "REMINDER: default-api must already be sending the header (step 1)". 215 |
| 20 | Role migration never touches a database | **CONFIRMED — stronger than claimed** | `migrate-contact-centre-roles.cjs:68` "There is no --apply. On purpose."; `:278` "There is no --apply, and there will not be one." It emits SQL and never executes. 215 |
| 21 | No competitor names added | **OPEN. See D-4.** | 49 added code lines name the reference platform. 215 |
| 22 | No secrets added | **CONFIRMED** | AWS/Stripe/SendGrid/Slack/GitHub/Google key shapes and `BEGIN … PRIVATE KEY` over all 70,725 added lines → **0**. Controls through the same regex engine: 32-hex strings **151**, `password` **36**; negative control <provider key-prefix example> → **0**. 215 |
| 23 | Semantic merge: no lost hunks | **CONFIRMED** | 125 files touched by 2+ lanes' own commits; of those, only `scripts/test-core-regressions.mjs` was also changed by `origin/main` since a lane base (the other 6 are the pricing/get-started shared tail, deliberately excluded). Line-level superset check across all 31 tips for `company-rules-form.tsx`, `role-model.ts`, `contact-center-roles.ts`, `custom-role-ceiling.ts`, `recording-policy.ts`, `company-settings-save.ts`, `role-permission-defaults.ts`, `audit-outcome.ts`, `rollout-registry.ts`, `save-confirmed*.ts`, `effective-policy.ts`, `settings-lock.ts`, `company-policy.ts`, `stage-column.tsx`: **0 lost lines**. The single hit — 14 of lane R's 1,594 added lines in `contact-center-roles.ts` — is reformatting and reworded comments; the behaviour is all present (`cleanQueueUuids` 9, `location_uuids` 12, `group_uuids` 12, `not-attached-to-queue` 8, `wrong-tenant` 4, `role-may-not` 5; control `zzz_nope` 0), and the candidate carries the S-3 correction, which supersedes lane R for that file. `src/router/index.tsx` is touched by **no** lane's own commit. 215 |

---

## 2. Defects

### D-1 · Six dist patchers write by default (P0 before any deploy window)

`backend-patches/default-api/patch_site_tenant_scope.py:190-192,260`
```
args = [a for a in sys.argv[1:] if not a.startswith("--")]
check_only = "--check" in sys.argv
path = os.path.join(args[0] if args else DIST_DEFAULT, TARGET_REL)
...
if check_only:  print("--check: the patch fits. NOTHING WRITTEN…"); return 0
```
`check_only` is **false** unless `--check` is typed, and `DIST_DEFAULT` at `:94`
is `/var/www/prod/default-api/dist`. A bare `python3 patch_site_tenant_scope.py`
on 181 targets the live bundle and falls through to the write.

Same shape, same line pattern:

| File | arg line | write gate | default target |
|---|---|---|---|
| `default-api/patch_company_settings_read_guard.py` | `:277-279` | `:363` | `:114` |
| `default-api/patch_site_admin_role.py` | `:95-97` | `:139` | `:71` |
| `default-api/patch_site_tenant_scope.py` | `:190-192` | `:260` | `:94` |
| `default-api/patch_tenant_scope_did_and_card.py` | `:419-422` | `:460` | `:161` |
| `tenant-api/patch_tenant_bind_loopback.py` | `:162-163` | `:204` | — (needs a path, so a bare run aborts) |
| `tenant-api/patch_tenant_internal_auth.py` | `:155-156` | `:194` | — (same) |

**Reproduction, run on 215 where the live path does not exist:**
```
python3 backend-patches/default-api/patch_site_tenant_scope.py   # no arguments
→ exit 1  "ABORT: missing file: /var/www/prod/default-api/dist/controllers/SiteController.js"
python3 backend-patches/default-api/patch_site_admin_role.py     # no arguments
→ exit 1  "ABORT: missing file: /var/www/prod/default-api/dist/routers/siteRoute.js"
```
They abort **only** because 215 has no `/var/www/prod`. On 181 that path exists
(`ls -d` on 181 → present), so the same command proceeds.

**Control — the safe family, same probe:**
```
python3 backend-patches/crm-integration-api/patch_crm_owner_scope.py  → exit 2 "MISSING: …"
python3 backend-patches/default-api/patch_people_access_holes.py      → exit 2 "no such file: …"
```
These take `--apply` (`patch_crm_owner_scope.py:136-139`, `patch_people_access_holes.py:216`),
as do the three `fs-xml-api` patchers ("dry run. THE DEFAULT.") and
`contact-center-authz/patch_queue_scope_guard.py:777`. So the control works and
the finding is real: two conventions were merged without being reconciled, and
the documentation describes only one of them.

Contradicts: `docs/INTEGRATION-CANDIDATE-2026-09-21.md` §8 ("Every dist patcher
in these packages defaults to `--check`"), `docs/HANDOVER-REGISTER-2026-09-20.md`
§5 ("every dist patch defaults to `--check`"), and the shared `COMMON-RULES.md`.

Fix belongs to a builder, not to me.

### D-2 · One patcher ships no rollback

`backend-patches/default-api/audit-outcome/patch_audit_outcome.py` — no
`--rollback` flag in the file and no `rollback*` script in
`backend-patches/default-api/audit-outcome/`. Every other `patch_*.py` this
candidate adds has one or the other (that sweep is the control: 31 checked, 1
listed).

### D-3 · A shipped regression test that the gate never runs

`tests/company-voicemail-rules-test.cjs` exists at the tip, passes when run by
hand (`node tests/company-voicemail-rules-test.cjs` → exit **0**, "19 passed, 0
failed"), and is in **neither** the copy list nor the run list of
`scripts/test-core-regressions.mjs`.

Attribution: not a merge loss. Its own lane never registered it either —
`git show origin/build/company-voicemail-rules-20260920:scripts/test-core-regressions.mjs | grep -c company-voicemail-rules` → **0**, against control
`grep -c company-phone-rules` → **3** in the same file. The union was faithful
to a lane that was already short.

It is the only such case: of the 31 `.cjs` test files any contributing lane adds
over `origin/main`, 25 are registered, 1 is the deliberately-removed
`company-apply-push-test.cjs`, and the rest are generated `*.build.cjs`.

### D-4 · The reference platform is named in 49 added code lines

`COMMON-RULES.md`: *"never write a competitor's name in code, comments, UI text,
branch names or commit messages ('the reference platform' is the phrase)."*

| File | added lines naming it |
|---|---|
| `src/lib/contact-center-roles.ts` | 29 |
| `tests/contact-center-roles-test.cjs` | 8 |
| `src/lib/role-model.ts` | 5 |
| `src/lib/person-transfer.ts` | 4 |
| `src/lib/voicemail-pin-policy.ts` | 2 |
| `tests/role-model-test.cjs` | 1 |

Worst of it is an **exported identifier and a type literal**, not just prose:
```
src/lib/contact-center-roles.ts:91    | 'verified-dialpad'
src/lib/contact-center-roles.ts:117   export const DIALPAD_SOURCES = {
src/lib/contact-center-roles.ts:118     adminPermissions: 'help.dialpad.com/docs/admin-permissions-in-dialpad …',
src/lib/role-model.ts:215             * Dialpad ships five fixed admin access types: Company, Regional, Office,
src/lib/person-transfer.ts:289        /* [verified] Dialpad refuses a cross-border move between offices on
```
Controls: through the identical pipeline, `company` matches **4,717** added code
lines and `zzqqxx` matches **0**; the sanctioned phrase "the reference platform"
appears in **0** added lines (`reference product` appears in 37, elsewhere).
All six files are new — none exists in `origin/main`.

**Mitigation, measured:** none of it reaches the shipped bundle. In the
`vite build --mode unified` output I produced, `DIALPAD_SOURCES` → **0** asset
files and `verified-dialpad` → **0**; control `contact centre` → **7** asset
files, negative control `zzqqxx` → **0**. (`Dialpad` matches 10 asset files, but
that is the product's own on-screen keypad, which `origin/main` already ships.)
So this is a source-hygiene defect, not a customer-visible one.

### D-5 · The canonical S-2 test fails at HEAD, and its failure reads like a live breach

```
node backend-patches/crm-integration-api/tests/crm-owner-scope-test.cjs
→ exit 1   "passed 8, failed 12"
     FAIL 2  company A writing company B's integration is refused
             -> {"…","settings":{"apiKey":"PWNED-BY-ALPHA"}}
```
Cause, not a lost hunk: `tests/crm-owner-scope-test.cjs:37-38` resolves
`REPO = process.env.CRM_API_REPO || path.resolve(__dirname, "..")`, so with no
env var it drives
`backend-patches/crm-integration-api/src/repositories/CRMRepository.ts` — which
is the **pre-fix twin** shipped as the patch's input. Confirmed by reading it:
`:317-331`, both `findOne` and `findOneAndUpdate` filter on `_id` and `type`
only. The fix is in `s2-crm-owner-scope.patch:123-124,141-142`, as claim 16 says.

I could not run the intended control: `s2-crm-owner-scope.bundle` is a **thin**
bundle — `git bundle verify` → "Repository lacks these prerequisite commits:
76ddf9c5c52f57faeee62be6c44b306bcdf82320", and `git clone` of it fails. The
prerequisite lives in `/home/ucaas/UCAAS/mcm-repos/crm-integration-api`, whose
working tree the rules forbid me to touch. So the bundle is **unverified here**,
by design of the delivery route rather than by fault.

Defect as filed: a shipped test that exits 1 with the word PWNED at the
candidate tip, with nothing beside it saying to set `CRM_API_REPO` first.

### D-6 · The commit count in the handover does not match

Claim 1. 89, not 97. Recorded because an integration branch's size is the first
thing the next reader checks.

---

## 3. Shipped verification scripts — every real exit code

Run from 215. Nothing was written to any host. `verify-crm-owner-scope.sh` was
piped to 181 over stdin (`ssh … 'bash -s' < script`) so no file was left there.

| Script | exit | reading |
|---|---|---|
| `contact-center-authz/tests/verify-queue-scope-guard.sh` | **0** | static, passes |
| `contact-center-authz/tests/verify-monitor-queue-chain.sh` | **0** | static, passes |
| `tenant-api/tests/verify-greeting-in-use-guard.sh` | **0** | 15 checks, nothing live touched |
| `fs-xml-api/tests/verify-site-timezone-available.sh` | **0** | 11 checks |
| `crm-integration-api/tests/verify-crm-owner-scope.sh` (**on 181**) | **0** | not deployed; controls good |
| `default-api/tests/company-settings-redaction-test.cjs` | **0** | all assertions |
| `contact-center-authz/tests/verify-contact-centre-authz.sh` | **2** | **deliberately unfired** — refuses without `$ATTACK_TOKEN` |
| `default-api/tests/verify-info-via-email-scope.sh` | **2** | **deliberately unfired** — refuses without `$A_TOKEN` |
| `role-model/tests/verify-role-model.sh` | **2** | **deliberately unfired** — needs a disposable agent token |
| `crm-integration-api/tests/verify-integration-health.sh` | **2** | artefact absent on 215 (right answer on the wrong host) |
| `tests-live/people-lifecycle-unfired-test.sh` | **3** | **deliberately unfired** — "Nothing has been done." |
| `default-api/tests/verify-people-access-holes.sh` | **1** | 1 pass / 1 fail / 3 skip — **the failure is the undeployed S-1 hole**: 422, not 401 |
| `default-api/tests/verify-did-list-auth.sh` | **1** | 6 pass / 2 fail — `did/list` and `did/owned-list` answer **200 without a token**, live now |
| `verify-site-tenant-scope.sh`, `verify-tenant-scope-did.sh`, `verify-company-settings-read-guard.sh` | **1** | refuse: required tokens unset |
| `crm-owner-scope-test.cjs` | **1** | D-5 |
| `tenant-scope-info-via-email-test.cjs`, `tenant-scope-did.table.test.cjs`, `harness/drive.cjs`, `behaviour-greeting-in-use.cjs` | **2** | need a dist path argument; usage printed |
| `role-model/tests/rehearse-role-model.cjs` | **3** | needs an esbuild step first |

The two exit-1 live probes are the most useful lines in this table: **S-1 and the
DID list hole are still open on production right now.** That is expected —
nothing is deployed — but it should be said plainly rather than left implied.

---

## 4. What cannot be proved without a deploy

- **Nothing on this branch runs anywhere.** Every "CONFIRMED" above is about
  files, exit codes and read-only reads. None is a live proof.
- S-1, S-2, S-3, the DID list auth, the tenant scope patches, the audit-outcome
  columns, the greetings backfill, the role migration: **not applied, not
  restarted, not migrated.** For S-2 I measured this on 181 directly (claim 16).
- The S-3 monitoring exposure cannot be proved either way from a terminal:
  firing it joins a real call on a real handset. `verify-contact-centre-authz.sh`
  says so itself and exits 2.
- Lane G's migration SQL has still never met a MySQL server.
- The thin bundles (`s2-crm-owner-scope.bundle` at minimum) cannot be verified
  from this repository — D-5.
- `/account/notifications` (helper unwired) and `/account/greetings` (backfill
  not run, 9 slots / 6 people) remain **PARTIAL**, as the builder says.

**The live test an auditor should run after any deploy**, with its control, per
item: for S-1, `TOKEN` and a second company's token against
`POST /api/user/info/via/email` — the cross-company read must return **403** and
the caller's own company must still return **200**; a 403 alone proves nothing.
For S-2, `verify-crm-owner-scope.sh` on 181 must show the marker **1** with
`companyId` **25** and `createdById` **8** (23/6 + 2 each), plus
`show-settings-filter.cjs` beside it so section 5 is not skipped as it was for
me. For S-3, the queue-scope pair on a disposable tenant with two handsets, or
not at all.

---

## 5. Verdict

The branch is a **faithful, well-evidenced integration**: provenance holds under
patch-id and cherry-pick tracing, the exclusions hold with controls, the union of
the test lists is exact, and `test:core` / `tsc -b --force` / `vite build` are
genuinely 0 on a clean detached checkout with no `npm ci`.

It is **not ready for a deploy window** until D-1 is fixed, and it should not be
merged with D-3 and D-4 unrecorded. D-6 and claims 12 and 14 are handover
inaccuracies, not code defects, but they should be corrected in the builder's
record rather than quietly inherited.

*Auditor's record. I fixed nothing. The next word belongs to a builder.*
