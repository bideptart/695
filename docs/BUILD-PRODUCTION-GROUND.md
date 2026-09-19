# The production ground

Full-Stack Engineer, 19 September 2026. Board items P0-18, P0-17, P0-16, P0-10,
P0-7, B-NEW-5, B-NEW-2.

**Nothing was deployed. No service was restarted. Every check against 181 was
read-only. No other builder's work was touched, committed, stashed, or had its
branch changed.**

Hosts named throughout. `134.119.214.215` = **215**, source. `104.194.8.181` =
**181**, hostname `reliablesite`, runtime. `142.93.121.121` is **RETIRED** and
was not used for any evidence here.

---

## What changed, and what is waiting on a person

| Item | State now | Who moves it |
|---|---|---|
| **P0-7** deploy lock | **Built and tested.** `scripts/with-deploy-lock.sh`, 23 assertions green in `tests/deploy-lock-test.sh`. Not wired into the deploy script — that file is root-owned | Owner: one root edit, §6 |
| **B-NEW-2** dead upload lead | **Re-confirmed, and the stated reason corrected.** Ready for WONTFIX | Auditor, §8 |
| **B-NEW-5** `cdr-ingest.path` | **Already gone.** Someone unloaded it today; `systemctl --failed` is clean. Root cause diagnosed; the decision it was blocking is still undecided | Owner, §7 |
| **P0-18** `unified3-ai-service` | **No remote exists** to push to (three-way tested). Nothing uncommitted. Options written, nothing invented | Owner, §2 |
| **P0-17** 272 uncommitted files | **Inventoried.** Not touched | Four named builders, §3 |
| **P0-16** source/production drift | **Reconciliation plan written, not executed.** One of its three claims does not survive retest | Owner + builders, §4 |
| **P0-10** live build matches no commit | **Procedure written.** It recurred six more times today | Owner, §5 |

### The two things that were worse than the board said

1. **154 commits across six repos on 215 exist on exactly one disk.** P0-18
   raised one repo with 1 commit. The survey that answers it found `campaign-api`
   with 83 and `default-api` with 62. §3.
2. **P0-10 is not history.** Six more deploys ran on 19 Sep, the last at
   **08:06:46Z**. Two of them recorded the *same* commit and served *different*
   bundles. §5.

### The one thing that was better

**P0-16's campaign-api claim is wrong.** The agent-day and workforce source is
not missing; it is sitting on unpushed local branches. §4.2.

---

## 1. Method, and why the controls matter here

Three findings in this document are absence claims. Each carries a control that
the same search finds, per `docs/DEVELOPMENT-PROCEDURE.md` §5.

One control **failed**, and it changed a conclusion. Searching the FreeSWITCH
container's filesystem for references to `upload.lua` returns 0 — but the same
search returns 0 for `callcenter-queue.lua`, which demonstrably runs 427 times.
The dialplan is served dynamically by `mod_xml_curl` from
`http://localhost:9000/v1/dialplan`, so no lua invocation is ever on disk. A
filesystem search cannot settle that question at all. The behavioural test in
§8 replaced it.

---

## 2. P0-18 — `unified3-ai-service` has no remote

`/home/ucaas/UCAAS/mcm-repos/unified3-ai-service` on **215**.

### What is actually there

| | |
|---|---|
| Working tree | **Clean.** `git status --porcelain --untracked-files=all` → empty |
| Commits | **1** — `91e8c64`, 10 Sep 2026, "bring the source under version control" |
| Tracked files | 36, of which **28 `.ts`** |
| Branch | `master` (every other repo uses `main`) |
| Remote | **none configured** |
| `.git` size | 520 K |

The brief said "get it committed locally first if anything is uncommitted".
Nothing is. No commit was made.

**No secret is committed.** `.env` exists on disk and is gitignored; it is not in
`git ls-files`. A scan of the committed tree for assigned key/secret/token/password
literals of 16+ characters returned nothing.

### Does a remote exist to push to? Three-way test, from 215

| Probe | Result |
|---|---|
| **CONTROL** `bitbucket.org:mycountry/default-api.git` | returns a SHA — the key authenticates and can read this workspace |
| **TEST** `bitbucket.org:mycountry/unified3-ai-service.git` | "You may not have access to this repository or it no longer exists in this workspace" |
| **NEGATIVE CONTROL** `bitbucket.org:mycountry/zzz-does-not-exist-9f2b.git` | byte-identical message |

The test is indistinguishable from the invented name. **There is no
`mycountry/unified3-ai-service` on Bitbucket that this key can see.** Nothing was
pushed and no remote was invented.

### The options — owner picks one

| | Option | What it costs | What it risks |
|---|---|---|---|
| **A** | **Create `mycountry/unified3-ai-service` on Bitbucket and push.** Matches all 26 working repos | One repo creation by whoever owns the Bitbucket workspace, then `git remote add origin … && git push -u origin master` | Nothing new. It is the established pattern |
| **B** | Push to GitHub `bideptart/*` alongside `mycountrymobile-web` | No Bitbucket admin needed | Splits the backend across two providers. `docs/DEVELOPMENT-PROCEDURE.md` §1 already warns that rival mirrors are how this project loses track of truth |
| **C** | Fold it into an existing repo as a subdirectory | No new repo | It is a standalone service with its own `package.json`, `ecosystem.config.cjs` and Drizzle config. Folding it in makes its build ambiguous |
| **D** | Leave it | Nothing | One disk failure destroys 28 TypeScript files. This is the current state |

**Recommendation: A.** It needs someone with Bitbucket workspace rights, which
this account does not have — creating a repository under someone's account is
outward-facing and is not covered by the standing authority in
`docs/BUILD-SCOPE.md` §4a.

**Scope note.** The *feature* is AI and therefore the owner's lane. This row is
not about the feature. Per BUILD-SCOPE §2, a hosting or production problem
affecting the owner's lane is still ours to surface, and "the source exists on
one disk" is exactly that.

### Two smaller things in the same repo

1. **`.env.example` is gitignored too.** `.gitignore` line 4 is `.env.*`, which
   matches `.env.example` as well as `.env`. `git check-ignore -v` confirms it.
   So the file naming the service's required configuration is not in the repo,
   and a fresh clone cannot be configured without the original disk. The fix is
   one line — `!.env.example` after the `.env.*` rule — but it edits a repo in
   the owner's lane, so it is recommended, not done.
2. **`master`, not `main`.** Cosmetic, but rename it before the first push rather
   than after.

---

## 3. P0-17 — inventory of the 272 uncommitted files

`/home/ucaas/UCAAS/mcm-repos/` on **215**. Read with
`git --no-optional-locks status`, which does not rewrite anyone's index.
**Nothing was committed, stashed, checked out, or added.**

### 3.1 The count reconciles exactly

153 + 37 + 34 + 24 + 8 + 7 + 4 + 2 + 2 + 1 = **272**. Seventeen other repos are clean.

### 3.2 Per repo

| Repo | Branch | Files | What it is | Finished or mid-edit |
|---|---|---|---|---|
| **default-api** | `feat/campaign-calling-rules-passthrough` | **153** (34 M, 119 ??) | Auth, DIDs, roles, media, Stripe, plans, campaign gateway, AI recap, plus **18 untracked database migrations** | **Mid-edit.** Newest file 18 Sep 13:32, older ones 15 Sep. No conflict markers |
| **admin-portal** | `main` | **37** (24 M, 8 D, 5 ??) | Plans, company, DID number, login, sidebar/layout, `index.css`. The 8 deletions are the dashboard graph components | **Looks finished.** A coherent set: graphs removed, dashboards rewritten. Branch is level with `origin/main` |
| **tenant-api** | `main` | **34** (11 M, 23 ??) | Call-history reporting, IVR files, audit redaction, call-list filtering | **Mid-edit.** Newest 18 Sep 12:56. Branch is **1 ahead, 4 behind** `origin/main` — rebase before committing |
| **campaign-api** | `feat/outbound-dialer` | **24** (23 M, 1 ??) | Campaign/DNC/lead/queue models and repositories, `DialerEngine`, `CampaignLiveState`, new `RequireSupervisor.ts` | **Mid-edit, and stranded.** See 3.4 |
| **contact-api** | `main` | **8** (4 M, 4 ??) | Blocked-numbers feature: model, repository, request interface, wired into `ContactController` + routes | **Looks finished** — a complete vertical slice. 10 Sep. Branch **5 behind** `origin/main`. **`node_modules` is untracked here** — see 3.5 |
| **esl-manager** | `feat/progressive-dialer` | **7** (2 M, 5 ??) | New Held / Monitor / Park / Registration controllers + `registrationFlush` util | **Looks finished.** All five new controllers landed 14 Sep within nine minutes |
| **sms-api** | `main` | **4** (2 M, 2 ??) | SMS opt-out model and helper, 10DLC brand repository | **Mid-edit.** Three `console.log("DEBUG …")` lines remain in `src/repositories/SmsRepository.ts` (lines 956, 1020, 1086) |
| **socket-api** | `main` | **2** (2 M) | `SocketController`, `server.ts` | Unclear. 10–14 Sep, no new files |
| **notification-api** | `main` | **2** (1 M, 1 ??) | Invite-link and add-member email templates | **Looks finished.** 3 Sep. Branch is **1 ahead** of origin — that commit is also unpushed |
| **fs-callcenter** | `main` | **1** (1 ??) | `go.sum` | Build artifact from 31 Aug, not work |

No merge-conflict markers anywhere in the 272. That is a good sign: nothing is
mid-merge.

### 3.3 The bigger exposure the count hides — 154 single-disk commits

Uncommitted files are only half of it. Committing them changes nothing if the
commit never leaves 215.

| Repo | Local branches | Not on origin | **Commits reachable from no remote ref** |
|---|---|---|---|
| **campaign-api** | 16 | 14 | **83** |
| **default-api** | 22 | 19 | **62** |
| **tenant-api** | 3 | 2 | **6** |
| **esl-manager** | 2 | 1 | **2** |
| **fs-xml-api** | 2 | 1 | **1** |
| **unified3-ai-service** | 1 | 1 (no remote at all) | **1** |
| | | **39 branches** | **154 commits** |

Controls: `ls-remote --heads origin` returned 2 refs for campaign-api, 3 for
default-api, 1 each for esl-manager / fs-xml-api / tenant-api — so the probe
worked and the zeroes are real absences, not connection failures.

The single largest block is `campaign-api`, whose `origin/main` is still
**31 August**. Nineteen commits of server-side outbound dialer, pacing,
compliance and workday work sit above it, pushed nowhere.

**`esl-manager/feat/progressive-dialer` and `campaign-api/feat/outbound-dialer`
are the two branches carrying uncommitted work on top of unpushed commits.** For
those, the work is exposed twice over.

### 3.4 One thing worth knowing before anyone commits campaign-api

`campaign-api` is checked out on `feat/outbound-dialer` (6 Sep), but the repo's
most complete branch is `fix/dialer-work-order` (14 Sep). It was worth asking
whether the "uncommitted changes" were just the newer branch's content stranded
on an older checkout — a `git checkout` carrying dirty files across.

**They are not.** All 23 modified files differ from `fix/dialer-work-order`, and
all 23 differ from the checked-out `feat/outbound-dialer`. `RequireSupervisor.ts`
is on no branch at all. This is genuine in-flight work matching no committed
state anywhere. **Hands off; only its author can say what it is.**

### 3.5 Two traps for whoever commits

1. **`contact-api` has `node_modules` untracked.** A reflexive `git add -A`
   there commits the dependency tree. Commit named paths, or add `node_modules/`
   to `.gitignore` first.
2. **`default-api` has `package.json.bak-samlport-20260909-041714` untracked.**
   A backup file, not work. Do not commit it.

### 3.6 Who should commit what

None of this is ours to commit. Recommended assignment:

| Who | What | Why them |
|---|---|---|
| **The campaign/dialer builder** | `campaign-api` (24 files **+ push 14 branches**), `esl-manager` (7 **+ 1 branch**), `fs-xml-api` (1 branch) | One body of work across three services. Nobody else can say what `RequireSupervisor.ts` was for |
| **The default-api builder** (`bideptart`, last commit 18 Sep) | `default-api` 153 files **+ 19 branches**. **Commit the 18 migrations as their own change** — they alter the database, and `docs/RELEASE-PROCEDURE.md` §7 makes them `+db` | Largest and most entangled set. Touches auth and Stripe |
| **The admin-portal / tenant-api builder** | `admin-portal` 37, `tenant-api` 34 (rebase on `origin/main` first — it is 4 behind) | Both look near-finished; a short review would close them |
| **Whoever owns messaging** | `sms-api` 4 (**strip the three DEBUG logs first**), `notification-api` 2 + its unpushed commit, `socket-api` 2, `contact-api` 8 | Small, independent, quick |
| **Nobody** | `fs-callcenter/go.sum` | Build artifact. Gitignore it |

**Good news on the migrations.** All 18 untracked `default-api` migrations have a
`down` step. Two share the timestamp `20260903150000`
(`create-user-invites-table` and `users-status-suspended`), so their order is
ambiguous — resolve that before they are committed, not after they have run
somewhere.

### 3.7 A separate repo with a dead remote

**`directory-manager` has a configured remote that no longer exists.**
`bitbucket.org:mycountry/directory-manager.git` returns the same message as the
invented-name negative control. A stale `refs/remotes/origin/*` cached on disk
makes it *look* backed up; it is not.

**It carries no risk.** `directory-manager` and `fs-directory-manager` are the
same single commit, `5f5294d`, with identical file lists. `directory-manager` is
a duplicate checkout of a repo that was renamed. **Recommend: delete the
duplicate checkout, or repoint its remote at `fs-directory-manager`.** Do not
treat it as lost source.

So the fleet's remote health is: **25 of 27 repos have a live remote; 1 has a
dead one that is harmless; 1 has none at all** (P0-18).

---

## 4. P0-16 — source and production, and how to get them back in step

Not executed. This is the plan.

### 4.1 default-api — the drift is real, and confirmed from both ends

| Symbol | Deployed `dist` on **181** | `default-api` repo on **215**, all 24 refs | Repo working tree |
|---|---|---|---|
| `validateOfficePolicySettings` | **2 files** | **0** | 0 |
| `recordInitialProfile` | **2 files** | **0** | 0 |
| `writeSelfProfile` *(positive control)* | 5 files | **4** | 2 |
| `zzzInventedMarker9f2b` *(negative control)* | 0 | 0 | 0 |

The control is found on both sides and the invented marker on neither, so the
two zeroes are absences.

**It is running, not just present.** `/var/www/prod/default-api` has a `dist` and
**no `src` and no `.git`**. The patched files are dated 18 Sep 13:27–14:15 UTC;
the pm2 process `default-api` started **19 Sep 07:54:09 UTC**. The process is
newer than the files, so this code is loaded — the mtime-versus-start-time test
from `_SHARED_RULES.md`.

**The twins, named:**

| Live-only symbol | Its twin in this repo | What it is |
|---|---|---|
| `validateOfficePolicySettings` | **`backend-patches/central-office-policy/`** — `default-api/src/services/policyRegistry.ts`, `SitePolicyService.ts`, plus `policy-contract-rollout/dist/` and `bulk-command-rollout/dist/` | Office policy validation |
| `recordInitialProfile` | **`backend-patches/central-identity/`** — `default-api/src/services/ProfileSelfService.ts`, `patch-profile-creation-hook.cjs`, `writer-bridge-rollout/dist/` | Profile-creation hook |

So the source is not lost. It is in the **wrong repository**: TypeScript twins
live in `mycountrymobile-web/backend-patches/`, while the service they belong to
is `bitbucket.org:mycountry/default-api`. Anyone rebuilding `default-api` from
its own repo silently drops both.

### 4.2 campaign-api — this claim does not survive retest

The board says `campaign-api`'s repo "has no agent-day and no workforce code".
**It does.**

| Symbol | Live bundle on **181** | campaign-api repo, all 18 refs | Repo working tree |
|---|---|---|---|
| `agent_day_rollups` | 3 | **24 files** | 0 |
| `agent_status_history` | 6 | **83 files** | 0 |
| `agent_schedule` | 3 | **3 files** | 0 |
| `time_off_request` | 2 | **2 files** | 0 |
| `campaign_preview_events` | 4 | **61 files** | 0 |
| `zzzInventedMarker9f2b` *(control)* | 0 | 0 | 0 |

`fix/dialer-work-order` (14 Sep) carries `src/services/agentDay.ts`,
`src/services/workforce.ts`, `src/services/workforceAdherence.ts`,
`src/controllers/AgentDayController.ts`, `src/controllers/WorkforceController.ts`
and `src/models/AgentScheduleModel.ts`.

**Why the original search said zero.** The worktree column above is also zero.
The repo is checked out on `feat/outbound-dialer` (6 Sep), which predates the
workday work. A search of the working tree finds nothing; a search of the refs
finds it in six branches. This is the project's own named failure — *a claim true
of one moment, read as true of all of them.*

The live bundle `/var/www/prod/campaign-api/dist/src/index.js` is dated
**15 Sep 17:54**, one day after `fix/dialer-work-order`'s last commit, and the
pm2 process started the same minute. The most likely story is that the bundle was
built from that branch.

**So campaign-api's problem is not lost source. It is 83 unpushed commits on a
repo whose `origin/main` is 31 August.** That is a push, not a recovery. It
should move to §3's assignment table, and P0-16's campaign-api sentence should be
struck.

The "six campaign features with zero hits in the mirror" claim could not be
traced to a document that lists the six, so it is neither confirmed nor refuted
here. Given that five of five workforce symbols tested above *do* hit once the
right refs are searched, that claim should be re-derived against refs, not a
working tree, before it is relied on.

### 4.3 The part nobody has raised — three patches with no source at all

`backend-patches/` mostly keeps a TypeScript twin beside each compiled patch.
Three modules do not:

| Module | Target | Patched `.js` | `.ts` twin |
|---|---|---|---|
| `central-hardening` | default-api | 13 | **0** |
| `audit-history-completeness` | tenant-api | 5 | **0** |
| `blocked-numbers` | default-api | 2 | **0** |

**20 compiled files with no source anywhere**, on 215 or Bitbucket. `central-hardening`
is the worst of the three: 13 files across middlewares, services and helpers.
Per `.claude/agents/fullstack-engineer.md`, "a dist patch with no source twin is
how this project lost its source in the first place." These are the ones a
rebuild cannot recover — decompiling the `dist` is the only route back.

One more: `backend-patches/campaign-api/README.md` documents re-running the
bundle extractor with **`scp mcm-new:…`**. `mcm-new` is `142.93.121.121`, RETIRED
since 17 Sep. The recovery procedure points at a dead host. It also says the
bundle is 789 KB; the live one on 181 is **1,722,910 bytes**. The recovered
mirror is stale and its refresh instructions do not work.

### 4.4 The ordered plan

Steps 1–4 are safe and reversible. Step 5 changes what a service is built from
and needs the owner.

| # | Step | Done when | Who |
|---|---|---|---|
| **0** | **Freeze dist-patching of `default-api` and `campaign-api`** until step 4 lands. Every new patch widens the gap | Agreed out loud and on the board | Owner |
| **1** | **Push everything first.** All 39 branches in §3.3. Backup before reconciliation — a merge that goes wrong must be recoverable | `git branch -r --contains <sha>` is non-empty for all 154 commits | The four builders |
| **2** | **Settle campaign-api by pushing, not recovering.** Push `fix/dialer-work-order` and the 13 others; open the PR onto the 31 Aug `origin/main`. Then delete P0-16's campaign-api sentence | `origin/main` contains `agentDay.ts`, `workforce.ts`, `workforceAdherence.ts` | Campaign builder |
| **3** | **Prove each live-only default-api symbol against its twin, per §4.1.** For `validateOfficePolicySettings` and `recordInitialProfile`, diff the deployed `dist/services/*.js` on 181 against the compiled output of the `backend-patches` TypeScript. Where they match, the twin is the source. Where they differ, **the deployed file is authoritative** and the twin is stale | A named diff per symbol, with its verdict | Full-stack |
| **4** | **Move the twins into `default-api` as a branch on Bitbucket.** `feat/absorb-central-command-patches`, off the current `origin/main`. Source only — no deploy, no dist. This is the step that stops a rebuild losing the work | `git grep validateOfficePolicySettings` on that branch is non-zero, invented-marker control zero | Full-stack + default-api builder |
| **5** | **Recover the three source-less modules in §4.3** — `central-hardening` (13), `audit-history-completeness` (5), `blocked-numbers` (2). Rewrite as TypeScript against the deployed `.js` as the specification. Sizeable, and it needs the owner to say it is worth doing now | A `.ts` twin per patched `.js`, compiling to equivalent output | Owner decides; full-stack builds |
| **6** | **Re-point the extractor at 181 and refresh `recovered-src/`**, correcting the `mcm-new` reference and the 789 KB figure | README names 181; `recovered-src/` matches the 1.72 MB bundle | Full-stack |
| **7** | **Then, and only then, re-run the audits.** Every absence claim re-derived across refs, never a working tree | Each row carries its control | Auditor |

**Order matters.** Step 1 before anything else: reconciliation moves commits
around, and doing that to work that exists on one disk is how a day disappears.

**What this does not fix.** Steps 1–6 make source and production *knowable*. They
do not make production *rebuildable from source* — the services still run
hand-patched `dist` with no build pipeline connecting the two. That is a larger
piece of work and should be its own board row, not smuggled into this one.

---

## 5. P0-10 — the live site matches no commit

### 5.1 It is not historical. It happened six more times today

`/var/log/mcm-web-deploys.log` on **215**, read 19 Sep ~08:00 UTC:

```
2026-09-19T05:37:27Z  commit=61bc166 (HEAD)  served=assets/index-DNQhDn7-.js
2026-09-19T06:53:34Z  commit=61bc166 (HEAD)  served=assets/index-CiRnTv4v.js
2026-09-19T07:13:39Z  commit=2893a1f (HEAD)  served=assets/index-DKKa19Rh.js
2026-09-19T07:40:13Z  commit=a30a1a2 (HEAD)  served=assets/index-BdlSSgBz.js
2026-09-19T07:56:05Z  commit=a30a1a2 (HEAD)  served=assets/index-DITJB7EI.js
2026-09-19T08:06:46Z  commit=0b56bad (HEAD)  served=assets/index-BNEO0jiL.js
```

*(The last line landed at 08:06:46 while this document was being written, by
another session. Six today, not five. That is the point, not a footnote: the
deploy path is in constant hand-driven use by more than one operator, which is
also why §6 exists.)*

Two things to read off it.

1. **`61bc166` served two different bundles; `a30a1a2` served two different
   bundles sixteen minutes apart.** Vite hashes the entry bundle by content. One
   commit producing two different hashes means the build did not come from the
   commit — either the tree was dirty, or the build is non-deterministic. Both
   make the live site unreproducible, and the log cannot tell them apart.
2. **Every branch field says `(HEAD)`** — a detached checkout. The log records a
   commit and a branch, and neither identifies what was built.

The one improvement since 18 Sep: `a30a1a2` **is** on `origin/main`, so the
commit is at least off this disk. On 18 Sep, `b0c6a68` was a stale local `main`.

### 5.2 What would have to be committed to make the current live build reproducible

> **Read the timestamps.** This section was observed at **08:00 UTC** and is a
> snapshot of a tree somebody is working in *right now*. By 08:12 it had already
> moved — see 5.2.1. The named files are an illustration of a standing problem,
> not a live to-do list. Re-run `git status` before acting on any of it.

At 08:00 the canonical checkout `/home/ucaas/mycountrymobile-web` on **215** was
on branch `rescue/deployed-source` at `6035c54`, **5 ahead and 21 behind** the
`a30a1a2` lineage, with **14 uncommitted entries**:

```
 M src/components/custom/plan-widget.tsx
 M src/components/custom/sidebar.tsx
 M src/components/mcm/mcm-page.css
 M src/layout/mobile-layout.css
 M src/lib/plan-parity.ts
 M src/lib/pricing-cards.ts
 M src/pages/admin-settings/constants.ts
 M src/pages/admin-settings/people/update-forwarding/index.tsx
 M src/pages/directory/blocked.tsx
 M src/pages/pricing/compare-table.tsx
?? docs/MOBILE-APP-REFERENCE-REVIEW-2026-09-19.md
?? src/pages/admin-settings/people/update-forwarding/profile-fields-tab.tsx
?? tests/pending-number-purchases-test.cjs
?? tests/pending-number-purchases.build.cjs
```

**One of these is the whole problem in miniature.**

`src/pages/admin-settings/people/update-forwarding/index.tsx` is modified and
contains:

```
import ProfileFieldsTab from './profile-fields-tab';
```

`profile-fields-tab.tsx` is **untracked and on no ref in this repo** — checked
across every local and remote head. Meanwhile commit `6035c54` is titled
*"Profile fields: make the screen reachable, and build the save safely"* and
contains five files: `person-profile-fields.ts`, `company-sections.ts`,
`router/index.tsx`, a test, and a test-runner edit. **The component the commit
message is about is not in the commit.** It exists on this disk and nowhere else.

So, to make the current live build reproducible:

| # | What | Why |
|---|---|---|
| 1 | **Commit `profile-fields-tab.tsx` together with the `index.tsx` change that imports it.** Use `scripts/git-commit-nonroot.sh` with both paths named | A tracked file importing an untracked one is a checkout that cannot be reproduced. This is the file that would actually be lost |
| 2 | Commit the 8 other modified `src/` files (plan widget, sidebar, CSS, pricing, blocked directory) as their own change | They are in the live bundle and in no commit |
| 3 | Commit the two `tests/pending-number-purchases*.cjs` files | A test that exists only on one disk proves nothing to anyone else |
| 4 | Commit `docs/MOBILE-APP-REFERENCE-REVIEW-2026-09-19.md` | Someone's research, one disk |
| 5 | **Push `rescue/deployed-source`**, then reconcile it with `origin/main` — it is 21 behind and 5 ahead | Until then the deployable state exists only here |
| 6 | **Tag the next verified deploy.** `git tag` count is still **0** | `docs/RELEASE-PROCEDURE.md` §1: "go back to version 1" has no answer while nothing is called version 1 |

These are this checkout's own files, not another builder's, so they are safe to
commit — but they belong to the person mid-edit in this tree, and committing
someone's half-finished UI under their nose is its own way to lose work.
**Flagged, not committed.**

### 5.2.1 The example above closed itself while this was being written

At **08:03:19 UTC**, commit **`dab9da1`** — *"Profile fields are a real feature
now, not a saved decision"* — committed `profile-fields-tab.tsx` (182 lines)
together with the `index.tsx` change that imports it, and pushed to
`origin/rescue/deployed-source`. Row 1 of the table above is **done**, by the
builder whose work it was, three minutes after it was written down.

That is the right outcome and it is recorded rather than quietly deleted,
because leaving the section as if it were still true would be the exact
reporting failure this project keeps naming: *a claim true of one moment, read
as true of all of them.*

**What is still true at 08:12 UTC:**

- Rows 2–6 stand. Nine modified `src/` files and three untracked
  `docs/`+`tests/` files remain uncommitted, and the tree has since picked up
  more — 19 modified and 6 new untracked `backend-patches/fs-xml-api/patch_*.py`
  files, plus `src/context/socket-events-context.tsx`, all from a different
  builder working in the same checkout while this was being written.
- **`git tag` count is still 0.** Row 6 is untouched.
- The structural finding in §5.1 is unaffected: one commit still served two
  different bundles today, twice.

The useful lesson is not the file. It is that one commit closed the gap in three
minutes once somebody could see it — and that **nothing in the process would
have surfaced it.** That is what §5.3's gates are for.

### 5.3 The procedure that stops it recurring

`docs/RELEASE-PROCEDURE.md` §4 already says "never deploy a working tree" and
lists three checkboxes. It was written on 18 Sep and was violated five times on
19 Sep. **Prose did not hold. This needs to be enforced by the script.**

**The rule.** *What is live must be rebuildable, by anyone, from a clean checkout
of a named commit — and the deploy must be able to prove it, not assert it.*

**Enforced, in this order:**

| # | Gate | How it is enforced | Failure |
|---|---|---|---|
| 1 | **One deploy at a time** | `scripts/with-deploy-lock.sh` — §6. Built and tested | refuse, exit 9 |
| 2 | **The tree is clean** | `git status --porcelain` is empty. Not "mostly clean" — `??` counts, because §5.2's missing file was untracked | refuse, and print what is dirty |
| 3 | **The commit is on a remote** | `git branch -r --contains HEAD` is non-empty. A local commit is not a rollback target | refuse |
| 4 | **Not behind the remote** | already enforced since `e675c16` | refuse |
| 5 | **Build from a fresh clone of that commit, not from the working tree** | `git clone --shared . $TMP && git -C $TMP checkout $SHA` then build there. This is the gate that makes gate 2 impossible to bypass: a clean clone physically cannot contain uncommitted work | refuse if the clone fails to build |
| 6 | **Record what actually shipped** | the log line already carries `commit=`; add the **`dist` tree hash** and the fresh-clone path. Two deploys of one commit must produce one tree hash — §5.1's contradiction becomes visible in the log itself | record only |
| 7 | **Tag after live verification** | `git tag -a vX.Y.Z` once step 9 of the deploy script confirms the served bundle, then push the tag | record only |

Gates 2, 3 and 5 are three defences against one failure, deliberately. Gate 2 is
a check and can be skipped by a different deploy path; gate 5 is structural and
cannot.

**Why this is written and not applied:** `scripts/deploy-frontend.sh` is
`root:root` and this account is not in sudoers. Every gate above is a change to
that file. §6 has the same blocker and the same resolution.

---

## 6. P0-7 — a real deploy lock

**Built, tested in isolation, not wired in, nothing deployed.**

### 6.1 Why the existing preflight is not a lock

`scripts/deploy-frontend.sh` records live `index.html`'s sha at step 4 and
refuses at step 7 if it moved. That is detection and it is worth having. It is
not exclusion:

- Two deploys can both start, both build, both pass step 4. The loser finds out
  only after step 6 has already copied a backup aside.
- **The window between step 7's check and step 8's rename is not covered.** Two
  runs clearing step 7 within the same second both `rsync` into the live tree and
  race on the `index.html` rename.

Four bundles went live in two hours on 18 Sep; five more deploys ran on 19 Sep.
The path is contended, by hand, from more than one session.

### 6.2 `scripts/with-deploy-lock.sh`

A wrapper, deliberately generic — the deploy script's own comments say "several
deploy paths coexist here", and a lock that only guards one of them is not a lock.

```bash
bash scripts/with-deploy-lock.sh -- sudo bash scripts/deploy-frontend.sh --apply
bash scripts/with-deploy-lock.sh --wait 600 -- sudo bash scripts/deploy-frontend.sh --apply
bash scripts/with-deploy-lock.sh --status
```

**It uses `flock`, not a pidfile with a staleness timeout.** The brief allowed
"a lockfile with a stale-lock timeout, or equivalent"; `flock` is the stronger
equivalent:

- acquisition is atomic — no check-then-create race to lose;
- **the lock cannot go stale.** If the holder is killed or its SSH session drops,
  the kernel releases it immediately. There is no timeout to tune and no "is that
  pid still alive?" guesswork. A staleness timeout is only ever an estimate of
  what `flock` knows for certain.

**Where a timeout still earns its place, and what replaces it.** A lock released
by a dead process says nothing about the state that process left behind. A deploy
killed between "rsync assets" and "rename index.html" leaves the live tree
half-published and the lock wide open — the kernel would happily let the next
deploy land on top. So the wrapper drops a breadcrumb naming the running deploy
and clears it on a clean exit. A later run that finds a breadcrumb whose process
is gone **stops with exit 10** and says the live tree may be half-published,
rather than piling a second deploy onto an interrupted one. `--force-clear` is
the deliberate way past, after a human has looked.

Also: the lock path defaults to `/var/lock/mcm-deploy.lock`, and `/run/lock` is
mode 1777. Any local account could put something there first, so the wrapper
**refuses a lock path that is a symlink or not a regular file** — otherwise it
would aim a root deploy's writes wherever the symlink points.

| Exit | Meaning |
|---|---|
| 9 | another deploy holds the lock, or `--wait` timed out |
| 10 | an earlier deploy was interrupted; its breadcrumb is still there |
| 2 | bad usage, or the lock path is unusable |
| otherwise | the child command's own exit code, unchanged |

### 6.3 Tested — `tests/deploy-lock-test.sh`, 23 assertions, 0 failures

Run with a temp lock path and `sleep` as the "deploy". **It deploys nothing and
touches no live tree.**

```
pass=23 fail=0
```

| Test | Asserts |
|---|---|
| 1 | the child's exit code comes back unchanged (0 and 42) |
| 2–3 | with one deploy running, a second exits 9, names the holder's pid/user/time, and the first still finishes |
| 4 | a clean exit leaves no breadcrumb |
| 5–6 | `--wait` queues behind a running deploy and actually waits; `--wait 1` gives up rather than hanging |
| **7** | **a `kill -9`'d deploy frees the lock but leaves the breadcrumb; the next run exits 10 and explains the live tree may be half-published** |
| 8 | `--force-clear` is the only way past, and clears it |
| 9 | a symlinked lock path is refused (exit 2) |
| **10** | **20 deploys started simultaneously: exactly 1 ran, the other 19 exited 9** |
| **11** | **8 deploys with `--wait`: all 8 ran, and no two ever overlapped** |

Tests 10 and 11 are the actual claim. The rest are messages and exit codes.

`bash -n` clean. `shellcheck` is not installed on 215.

### 6.4 The one thing left, and it needs root

`scripts/deploy-frontend.sh` is `-rwxr-xr-x root root`; `ucaas` cannot edit it
and is not in sudoers. The wrapper works today as a prefix, but a wrapper only
helps people who remember to type it.

**The one-line root change that makes it unskippable** — near the top of
`deploy-frontend.sh`, after `APPLY` is set:

```bash
# Re-exec under the deploy lock unless we are already holding it.
if [ "$APPLY" = 1 ] && [ -z "${MCM_DEPLOY_LOCK_HELD:-}" ]; then
  export MCM_DEPLOY_LOCK_HELD=1
  exec "$HERE/scripts/with-deploy-lock.sh" -- "$0" "$@"
fi
```

Report-only runs stay lock-free; `--apply` cannot start without the lock.

**This was not done, because it cannot be done from this account, and because
editing the live deploy script is not a change to make unannounced.** Board item
**P0-8** (root-owned paths) is the blocker for this and for §5.3's gates.

---

## 7. B-NEW-5 — `cdr-ingest.path`

All read-only on **181** (`reliablesite`), 19 Sep ~07:58–08:06 UTC. Checked
`docs/` first: `RECOVERY-PLAN-181.md` and `SERVER-ADMIN-BRIEF.md` record the
failure; **no fix work exists**, so this does not duplicate anything.

### 7.1 It is already gone — someone removed it today

| Check | Result |
|---|---|
| `systemctl --failed` | **0 loaded units** — clean |
| `systemctl status cdr-ingest.path` | **"Unit cdr-ingest.path could not be found"** |
| `ls /etc/systemd/system/cdr-ingest*` | `cdr-ingest.service`, `cdr-ingest.timer`, and **`cdr-ingest.path.bak-2026-09-19`** |
| `cdr-ingest.timer` | `active`, `enabled`, firing every 10 s |

The `.path` unit was renamed to `.bak-2026-09-19`, so systemd no longer loads it.
Its mtime is 17 Sep 14:36 — a rename preserves mtime, so the file is from the
17th and the rename is from today. `.bak-…` is not a unit suffix, so the leftover
file is inert.

**Nothing is lost.** Controls on **181**, 19 Sep:

- `/opt/call-recordings/cdr/processed` holds **18,183** files, **2,274 of them
  written in the last 24 hours**, newest 07:57 — one minute before the check.
- Summed `inserted`/`merged` counters from today's journal: **102,942**.
- No `failed` or `quarantined` directory exists.
- `journalctl -u cdr-ingest.service` shows "Finished … Deactivated successfully"
  on every recent run.

### 7.2 The root cause, since nothing on record named it

```ini
# cdr-ingest.path        PathChanged=/opt/call-recordings/cdr  →  cdr-ingest.service
# cdr-ingest.timer       OnUnitActiveSec=10                    →  cdr-ingest.service
# cdr-ingest.service     Type=oneshot
#   systemctl show → StartLimitIntervalUSec=10s   StartLimitBurst=5
```

Two triggers, one `oneshot` service, and a start-rate limit of **5 starts per
10 seconds**.

The timer alone contributes exactly 1 start per 10 s — comfortably inside the
limit. The path unit adds one start per `PathChanged` event on the CDR directory.
During a call burst FreeSWITCH writes CDRs faster than the 4 remaining starts per
10 s, the limit trips, and systemd fails **the triggering unit**. Hence
`cdr-ingest.path: Failed with result 'unit-start-limit-hit'` at
**18 Sep 05:49:13** — 15 hours after the unit was created on 17 Sep 14:36.

**Not a bug in the ingester.** A design collision: a path unit and a 10-second
timer driving the same rate-limited oneshot. The path unit was always redundant —
the most it could ever save is the up-to-10-second wait the timer already caps.

### 7.3 The fix — and the decision it was blocking

The board's real complaint was never the red unit. It was that *"a covering timer
is now load-bearing without anyone deciding that."* That is now literally true:
the path unit is gone, so **the 10-second timer is the sole trigger for CDR
ingestion**, and no document says so.

**Recommended — option A, accept the timer, on purpose and in writing:**

1. Delete the inert leftover: `rm /etc/systemd/system/cdr-ingest.path.bak-2026-09-19`
2. Record the decision in `docs/PLATFORM-MAP.md`: *CDR ingestion is driven solely
   by `cdr-ingest.timer` every 10 s. Worst-case latency from CDR write to
   `call_history` row is ~10 s plus run time. There is no event-driven path, by
   choice.*
3. Add to `docs/SERVER-ADMIN-BRIEF.md`'s daily list: `systemctl is-active
   cdr-ingest.timer` — because it is now a single point of failure with no
   second trigger behind it.
4. Close B-NEW-5 as **HONEST**: the failing unit is gone, the covering mechanism
   is documented and deliberate.

**Option B — restore the path unit properly** — only if someone can show a
customer notices the 10 s. It needs the start limit lifted on the service:

```ini
[Unit]
StartLimitIntervalSec=0      # note: [Unit], not [Service]
```

Not recommended: it re-adds a second trigger to buy under 10 seconds on a
pipeline where nothing is time-critical, and reintroduces exactly the collision
that produced the red unit.

**Not done, because §7.1 makes this a decision rather than a repair**, and
because writing to `/etc/systemd/system` on 181 is outside "read-only on 181".
Both options are one command each once the owner picks.

---

## 8. B-NEW-2 — `fs_upload_url` / `fs_put_call_logs`: WONTFIX, dead code

Re-confirmed on **181**, container `mcm-freeswitch` (`safarov/freeswitch`,
up 8 days, healthy), 19 Sep. All read-only.

### 8.1 It still holds — but the stated reason needed correcting

**The board's row says "the container has no `curl`". That is not accurate, and
an auditor would have overturned it.** The container has a curl, and uses it
constantly:

| | |
|---|---|
| `/etc/freeswitch/scripts/curl` | **exists** — a 6.5 MB binary placed there 2 Sep |
| lines in 48 h of `freeswitch.log` invoking it | **4,360** |
| `/usr/bin/curl` | **absent** |
| lines invoking `/usr/bin/curl` | **0** |

The accurate statement is narrower and **stronger**: `upload.lua` hard-codes the
**absolute path** `/usr/bin/curl` (lines 28 and 39), and that path does not
exist in the container, while a working curl sits at a different path the script
never names. Fixing the two variables would leave the script calling a missing
binary.

### 8.2 The four legs, each with its control

**1. The variables are undefined.** `config.lua`, both copies:

| Variable | `/etc/freeswitch/config.lua` | `/etc/freeswitch/scripts/config.lua` |
|---|---|---|
| `fs_upload_url` *(test)* | 0 | 0 |
| `fs_put_call_logs` *(test)* | 0 | 0 |
| `fs_media_api_addr` *(control)* | **1** | **1** |
| `fs_internal_key` *(control)* | 0 | **1** |
| `zzzInventedMarker9f2b` *(negative control)* | 0 | 0 |

**2. The binary it calls is absent** — §8.1, with a 4,360-line positive control.

**3. It has not run.** A filesystem search for what invokes `upload.lua` is
worthless here: the dialplan is served dynamically by `mod_xml_curl` from
`http://localhost:9000/v1/dialplan`, so **no lua invocation is ever on disk** —
the control proves it, since `callcenter-queue.lua` also scores 0 on disk. The
behavioural test instead, over `/var/log/freeswitch/freeswitch.log`,
62 MB spanning **17 Sep 08:31 → 19 Sep 08:05**:

| Marker | Lines |
|---|---|
| `callcenter-queue.lua` *(positive control — known to run)* | **427** |
| `/etc/freeswitch/scripts/curl` *(positive control)* | **4,360** |
| `upload.lua` *(test)* | **0** |
| `upload_type` — upload.lua's payload field *(test)* | **0** |
| `recording_filename` — upload.lua's payload field *(test)* | **0** |
| `functions.lua` | 0 |
| `zzz_invented_9f2b.lua` *(negative control)* | 0 |

Two controls found in the thousands; the tests at zero. Over ~48 hours of live
traffic, `upload.lua` never ran.

*(The 8,712 `curlcmd` lines in that log are not upload.lua. They are
`callcenter-queue.lua` at its lines 477/481, calling the bundled
`scripts/curl`. Worth stating, because at first glance they look like evidence
the upload path is alive.)*

**4. The replacement is what actually works, and the retirement date is
provable.** Two mtimes on 181 match to the second:

```
2026-09-13 13:18:56  /opt/recording-upload.sh
2026-09-13 13:18:56  /etc/freeswitch/scripts/config.lua   (in-container)
```

The same change that installed the host-side uploader stripped the two variables
out of `config.lua`. `upload.lua` itself is untouched since 28 Aug.
`recording-upload.timer` is `active` and `enabled`; **1,059** success lines
today, last run 08:06:27 — during this check.

### 8.3 The row to record

> **B-NEW-2 — WONTFIX (dead code).** `fs_upload_url` and `fs_put_call_logs` are
> undefined in both `config.lua` copies in `mcm-freeswitch` on 181 (controls:
> `fs_media_api_addr` and `fs_internal_key` found; invented marker 0). Defining
> them would change nothing, on three independent grounds. (a) `upload.lua`
> shells out to the absolute path `/usr/bin/curl`, which does not exist in the
> container — **correcting the earlier wording, the container does have a curl,
> at `/etc/freeswitch/scripts/curl`, used 4,360 times in 48 h; it is the path
> `upload.lua` names that is missing**. (b) Over 48 h of live log (17 Sep 08:31 –
> 19 Sep 08:05) `upload.lua` produced **0** lines and its payload markers
> `upload_type` / `recording_filename` **0** each, against controls of 427
> (`callcenter-queue.lua`) and 4,360 (`scripts/curl`). A filesystem search cannot
> settle invocation here — the dialplan is served by `mod_xml_curl` from
> `localhost:9000`, so the known-good control also scores 0 on disk. (c) The
> in-container uploader was retired **13 Sep 13:18:56**, the exact mtime shared
> by `/opt/recording-upload.sh` and the stripped `config.lua`. The host-side
> uploader on its 60 s timer is the live path: `active`/`enabled`, 1,059 success
> lines on 19 Sep. **Do not fix. Do not re-enable.** If the in-container uploader
> is ever wanted again it needs a rewrite against `scripts/curl`, not two
> variables.

**Recommended follow-up, separately:** delete `upload.lua` and the unused
`functions.lua` from the container image. Dead code that looks live is what
produced this lead.

---

## 9. What needs a person

| # | Decision | Who | Blocking |
|---|---|---|---|
| 1 | **Create `mycountry/unified3-ai-service` on Bitbucket?** (§2 option A). Needs workspace rights this account does not have, and pushing to someone's account is outward-facing | Owner | P0-18 |
| 2 | **Tell the four builders to push.** 39 branches, **154 commits on one disk**. This is bigger than P0-18 and nothing else in §4 should start first | Owner → builders | P0-17, P0-16 step 1 |
| 3 | **Freeze dist-patching of `default-api` and `campaign-api`** until reconciliation lands (§4.4 step 0) | Owner | P0-16 |
| 4 | **Rewrite the 20 source-less patched files?** (§4.3 — `central-hardening` 13, `audit-history-completeness` 5, `blocked-numbers` 2). Real work, and the only files a rebuild genuinely cannot recover | Owner | P0-16 step 5 |
| 5 | **One root edit to `scripts/deploy-frontend.sh`** to make the lock unskippable (§6.4), and the §5.3 gates. Blocked by P0-8 — the file is root-owned and `ucaas` is not in sudoers | Owner | P0-7, P0-10 |
| 6 | **`cdr-ingest`: accept the 10 s timer as the sole trigger (A), or restore the path unit (B)?** Recommend A | Owner | B-NEW-5 |
| 7 | **Auditor to confirm B-NEW-2 as WONTFIX**, with the corrected reason in §8.3. A builder does not set that state | Auditor | B-NEW-2 |
| 8 | **Strike P0-16's campaign-api sentence.** It does not survive retest (§4.2), and leaving it in makes a push look like a recovery | Auditor | P0-16 |

### Two security notes, in passing, not my lane to fix

1. **An internal bearer token is written in plaintext to
   `/var/log/freeswitch/freeswitch.log` on 181, thousands of times** — every
   `curlcmd` line from `callcenter-queue.lua` includes the `Authorization:
   Bearer` header value. The log is 62 MB and world-readable inside the
   container. The value is deliberately not reproduced here. For the Security
   Engineer.
2. **`/run/lock` is mode 1777** on 215, so any local account can pre-create a
   file at the deploy lock path. `with-deploy-lock.sh` refuses a non-regular file
   or symlink there (§6.2, test 9), but a root-owned lock directory would be
   better. Minor.

---

## Appendix — what was run

All on **215** unless marked **181**. Read-only throughout.

| Claim | Check |
|---|---|
| §2 no remote exists | `git ls-remote` ×3: `default-api` (control, SHA), `unified3-ai-service` (test), `zzz-does-not-exist-9f2b` (negative control) — test identical to negative control |
| §2 nothing uncommitted | `git status --porcelain --untracked-files=all` → empty; `git log` → 1 commit; `git ls-files` → 36 |
| §2 no secret committed | `git ls-files \| grep -c '\.env$'` → 0; `git grep -E '(key\|secret\|password\|token)…'` over `HEAD` → 0 |
| §3 the 272 | `git --no-optional-locks status --porcelain=v1` per repo; per-status counts sum to 272 |
| §3.3 154 single-disk commits | `git rev-list --count <all local heads> --not <all refs/remotes>` per repo; `ls-remote` ref counts as the control that the probe worked |
| §3.4 campaign-api dirt is real | `git show fix/dialer-work-order:$f \| diff -q - $f` for all 23 — all differ; same against `feat/outbound-dialer` — all differ |
| §3.6 migrations have a `down` | grep for `down`/`exports.down`/`async down` across all 18 untracked migration files — all ≥1 |
| §3.7 directory-manager duplicate | identical HEAD `5f5294d`; `git cat-file -e` for every commit against the other repo → 0 missing; identical `ls-tree` |
| §4.1 default-api drift | `git grep <sym>` across all 24 refs + working tree; **181** `grep -rl <sym> dist`; controls `writeSelfProfile` / `zzzInventedMarker9f2b` |
| §4.1 the patch is loaded | **181** `stat` on the 4 dist files (18 Sep 13:27–14:15) vs `pm2 jlist` start time (19 Sep 07:54:09) — process newer |
| §4.2 campaign-api claim refuted | `git grep` across all 18 refs for 5 workforce symbols + invented control; `git ls-tree` on `fix/dialer-work-order` |
| §4.3 source-less modules | `find` for `dist` vs `*/src` under `backend-patches/`; `.ts` count 0 for all three |
| §5.1 five deploys today | `/var/log/mcm-web-deploys.log`, full file |
| §5.2 the orphan import | at 08:00: `git show --stat 6035c54`; `git ls-tree` for `profile-fields-tab` across every head → absent; `grep -rn` finds the import in tracked `index.tsx`. At 08:12, re-run: present on `HEAD` and `origin/rescue/deployed-source` via `dab9da1` — §5.2.1 |
| §6.3 the lock works | `bash tests/deploy-lock-test.sh` → `pass=23 fail=0`; `bash -n` clean |
| §7 cdr-ingest | **181** `systemctl --failed` (0), `status cdr-ingest.path` (not found), `ls /etc/systemd/system/cdr-ingest*`, `systemctl show -p StartLimitBurst -p StartLimitIntervalUSec`, `journalctl -u cdr-ingest.path`, `find … -mtime -1 \| wc -l` (2,274) |
| §8 dead upload path | **181** `docker exec` greps of both `config.lua` copies; `command -v curl` (absent) vs `ls scripts/curl` (present); 48 h log counts with two positive controls and one negative; matching mtimes 13 Sep 13:18:56 |

**Files added by this work:** `scripts/with-deploy-lock.sh`,
`tests/deploy-lock-test.sh`, this document. Nothing else was written, on either
host.
