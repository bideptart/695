# Build plan — Company, People and My Account, to 100% working

**Date:** 21 September 2026 · **For:** the development team · **From:** the programme lead
**Scope:** three sections and thirteen screens. Nothing else.
**The owner's instruction:** the developers do everything. The owner signs one approval list
(Part 8) and is not asked again unless something changes.

---

## Part 0 — Read this before you touch anything

### 0.1 What "100% working" means on this project

It does **not** mean the code is written. It does not mean tests pass, the branch is pushed, or the
screen looks right. A screen in these three sections is finished when **all six** of these are true:

| # | Gate | Who proves it | What counts as proof |
|---|---|---|---|
| 1 | **Built** | Builder | The code exists on a named branch, pushed to GitHub |
| 2 | **Tested** | Builder | `npm run test:core` green, and `tsc -b --force` green (see 0.4) |
| 3 | **Reviewed** | Reviewer | A second person read the diff, commit by commit |
| 4 | **Confirmed** | Auditor | Retested independently against the real system, **with a control** |
| 5 | **Deployed** | Release engineer | Installed on the live host, with the running process proven newer than the file |
| 6 | **Live verified** | Auditor | Proven through the real website or a real phone call |

**A screen that stops at gate 5 is not finished.** Most of this project's past failures happened
between gates 4 and 6.

### 0.2 The six words, which are not the same thing

**Commit** (saved on your disk) · **Push** (backed up on GitHub) · **Pull request** (asked for
review) · **Merge** (accepted into `main`) · **Deploy** (installed on a live machine) ·
**Live verified** (proven through the real product). Only *deploy* reaches customers. Never write
one when you mean another. This is not pedantry — five tracker rows on this project had to be
thrown away because of exactly this confusion.

### 0.3 The rule about zeros

**A zero proves nothing until the same search finds a control of the same shape** — same column,
same nesting depth, same table, same host.

This project has produced **six withdrawn findings** from well-formed searches aimed at the wrong
shape, and one more on 21 September (a `grep -E` alternation written as `\|`, which returned five
false zeros). Every zero you report must carry its control beside it. A blank is never a zero.

### 0.4 Three traps that have each bitten this project

1. **`tsc -b` can lie.** Worktrees share `node_modules`, so `tsbuildinfo` is shared while several
   builds run at once. A green incremental typecheck is weak evidence. **Use `tsc -b --force`.**
2. **Never read an exit code through a pipe.** `npm run build | tail` reports *tail's* success.
3. **`node --check` picks the module format from the file extension**, so checking a backup named
   `something.js.bak-20260920` fails with `ERR_UNKNOWN_FILE_EXTENSION` and looks like a corrupt
   backup. It has bitten three separate pieces of work. Copy to a `.js` name first.

### 0.5 The team

Three people, and the third one is not optional.

| Role | Does | Never does |
|---|---|---|
| **Builder A — backend** | `default-api`, `tenant-api`, `campaign-api`, `socket-api`, migrations, the switch side | Audits their own work |
| **Builder B — frontend** | The thirteen screens, routing, guards, honesty labels | Audits their own work |
| **Reviewer / Auditor** | Reads every diff. Retests every claim against the live system with a control. **The only person who may write CONFIRMED** | Fixes what they audit |

One builder per screen. If Builder A is changing a file, Builder B does not touch it.

### 0.6 The hosts, named once

| Host | What it is | Used for |
|---|---|---|
| **215** | The source machine, `/home/ucaas/mycountrymobile-web` and `/home/ucaas/UCAAS/mcm-repos` | Writing code, building |
| **181** (`104.194.8.181`, hostname `reliablesite`) | The API box and the switch | Deploying, and every piece of live evidence |
| `142.93.121.121` | A retired machine | **Nothing.** Five tracker rows were evidenced here and had to be discarded |

**Name the host in every piece of evidence you record.** Evidence with no host is not evidence.

**181 is staging, not production. There are no real paying customers on it.** Test there freely.
The one exception is real card charges — anything touching payments uses test keys.

---

## Part 1 — Where this actually stands, in one page

### 1.1 The three sections are thirteen screens

| Section | Screens |
|---|---|
| **Company** | `/company` · `/company/phone-rules` · `/company/voicemail-pin-rollout` (plus the eleven other company sections listed in Part 4.1) |
| **People** | `/people` · `/roles` · `/admin-scope` · `/authentication` |
| **My Account** | `/account/profile` · `/account/preferences` · `/account/phone` · `/account/notifications` · `/account/greetings` · `/account/security` |

### 1.2 The single most important fact in this plan

**Every one of those thirteen screens already has work built for it.** It sits on **28 branches**,
recorded in `docs/HANDOVER-REGISTER-2026-09-20.md`. Of those:

- **22 are TESTED** — built, unit-tested, pushed.
- **3 are PARTIAL** — Main Line, `/account/notifications`, `/account/greetings`.
- **1 is CLAIMED only** — lane G, whose migration SQL **has never met a MySQL server**.
- **1 must never be merged** — `integration/all-lanes-20260920`, which combines only part of the
  programme and can hide dependencies.

**None is CONFIRMED. None is merged. Exactly one commit is deployed** (`790e397`, the policy-gate
person fallback), and even that is DEPLOYED, not LIVE VERIFIED.

### 1.3 What that means for how you spend the next four weeks

**The critical path is not writing code.** It is:

```
    make the work safe  →  audit it  →  merge it  →  deploy it  →  prove it live
         Stage 0              Stage 1                                Stage 4
                                          then close what is left
                                             Stages 2 and 3
```

A team that starts by writing new features will produce a 29th unmerged branch. Do not do that.

### 1.4 The five stages

| Stage | What | Weight | People |
|---|---|---|---|
| **0** | Make the work safe — it is currently losable | Small, and it blocks everything | Builder A + one owner action |
| **1** | Audit, merge and deploy the 28 branches | **The largest single stage** | All three |
| **2** | Close what is left on the thirteen screens | Medium | Both builders |
| **3** | The structural work (the C-items, from the Section 6 spec) | Large | Both builders |
| **4** | Prove all thirteen live, and lock it with tests | Small | Auditor |

**This plan deliberately carries no dates and no day estimates.** It carries *order* and
*dependencies*, which is what a builder needs and what cannot be argued with. The team sizes the
work themselves once Stage 0 is open and they can see the branches; sizing handed down from outside
the work is how a schedule stops being believed.

What the plan does fix is **sequence**: Stage 0 before anything, Stage 1 before new code, and the
dependency chains in Parts 3.1 and 5. Those are not preferences — breaking them causes an outage or
wasted work, and each one says why.

---

## Part 2 — Stage 0 · Make the work safe

**Nothing else starts until this stage closes.** Right now a large part of this programme exists on
one disk and cannot be pushed. That is the same failure that nearly lost the source of five running
production services on 18 September.

| ID | Problem | Action | Done when |
|---|---|---|---|
| **S0-1** | **Agents have been running as root**, leaving root-owned objects inside `.git` and `backend-patches/`. Commits and pushes fail. This is actively blocking work | The owner runs one command: `su -c 'chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web/.git /home/ucaas/mycountrymobile-web/backend-patches'`. **This is the one thing the owner must physically do.** Nobody on the team has sudo on 215 | `git status` runs clean as `ucaas`, and a test commit succeeds |
| **S0-2** | **154 commits exist on one disk only**, across 39 unpushed branches | Push every branch by name. Never `git add -A` — that is how a guard was lost on 31 August. Push by file name | `git log --branches --not --remotes` returns empty. **Control:** the same command showed 154 before |
| **S0-3** | **`unified3-ai-service` has no git remote at all.** 27 TypeScript files, git initialised, never pushed anywhere | Create the remote, push it | The remote SHA matches local |
| **S0-4** | **Four `/opt` repos have committed their `.env` files**, and `fs-xml-api` has none at all | Do **not** push them as-is. Strip the secrets, rotate anything exposed, then push | No `.env` in any pushed tree. **Control:** grep for a key you know was there |
| **S0-5** | **An internal bearer token is written in plaintext to the FreeSWITCH log, thousands of times** | Stop logging it. Rotate the token | The token appears 0 times in a fresh log window. **Control:** a marker you know is logged still appears |
| **S0-6** | **Two deploy scripts in this repo have opposite defaults** — one defaults to a dry run, one defaults to applying | Make `--check` the default everywhere, with no exceptions | Every script in `backend-patches/*/apply*.sh` dry-runs with no flag |
| **S0-7** | **The live site matches no commit**, and it recurred six times in one day | Find what is publishing, and make the deploy lock the only path | The deployed bundle hash matches a commit on `main` |
| **S0-8** | The deploy lock is built but not confirmed (`scripts/with-deploy-lock.sh`, 23 assertions passing) | Auditor retests it, then it becomes mandatory for every deploy | Two simultaneous deploys: one proceeds, one is refused |

**Stage 0 exit test.** Clone the repository fresh onto a different machine, build it, and get a
bundle identical to what 215 produces. If that fails, Stage 0 is not finished.

---

## Part 3 — Stage 1 · Land what is already built

Twenty-eight branches. The work is done; the value is not banked. This stage banks it.

### 3.1 The order, and why it is not negotiable

```
  security first  →  foundations  →  the three sections  →  integration
     S-1 S-2 S-3      hardening         A C D E F I K M N O R S T U
```

**Three dependencies are hard, and breaking any of them causes an outage:**

1. **`service-hardening` order is not optional.** `default-api` must send the new header **before**
   `tenant-api` starts requiring it. Reverse that order and **every tenant-api call returns 401 for
   82 tenants.**
2. **S-3 cannot be reviewed alone.** Live-call monitoring authorisation depends on lane G
   (`438fa93`, `8fce287`, `0ef1695`, `70d7483`) and lane C (`ae29c53`, `f01817c`).
3. **Lane R is one change, not three.** Its two role rows and `queue_uuids` land together or not
   at all.

**Review order for the three security items: S-1 → S-2 → S-3.** Do not reorder.

### 3.2 The three security items, in detail

| ID | What | Commit | Files | How to verify |
|---|---|---|---|---|
| **S-1** | **An unauthenticated endpoint leaks a company's details.** `POST /api/user/info/via/email` has no auth middleware. One email address returns that company's database name, payment status, plan, address and seat count | `f01817c` on `security/lane-c-people-access-20260920` | 7 | `npm run test:core` · `python3 backend-patches/default-api/patch_people_access_holes.py` (`--check` is the default) · `bash backend-patches/default-api/tests/verify-people-access-holes.sh`. **Evidence to reproduce:** 422 from inside the handler with no token, against `user/list` → 401 and an invented route → 404. Safe to close: 0 frontend callers, 2 log hits in 8 days against a control of 201,248 |
| **S-2** | **Cross-tenant CRM overwrite.** Reads are private, but the *write* matches on `_id` and `type` alone — so any caller holding an integration id can overwrite it **in any company**, and the frontend hands that id back | `a5d8440` on `build/lane-h-apply-and-crm-20260920` | 15 | `npm run test:core` · `python3 backend-patches/crm-integration-api/patch_crm_owner_scope.py` · `bash backend-patches/crm-integration-api/tests/verify-crm-owner-scope.sh`. **Reviewer warning:** this commit also carries `company-apply-push.ts`, an overwrite planner that is unwired, unmerged and undeployed. **The CRM fix is the patch and its tests only.** Do not ship the planner by accident |
| **S-3** | **Live-call monitoring has no server-side role check.** Listen, whisper, barge and hang-up. It is not an HTTP route — browser → socket `call-monitor` → NATS → esl-manager — which is why every route audit missed it. The permission tree actively **grants** AGENT `barge`, `hangup`, `listen` and `wishper` over `ALL_CALLS` | `2a5a7e4` on `security/lane-l-roles-contact-center-20260920`, connection layer `e28df08e` on lane R | 6 | `npm run test:core` (458 + 361 assertions). **Not proved behaviourally** — proving it means joining a real call on a real handset, which is on the owner's approval list (Part 8, item 4). **Scope:** within a company, not across companies |

### 3.3 The audit queue — how the Auditor works through 28 branches

For each branch, in the order of 3.1:

1. **Read the diff commit by commit.** `git diff main..branch` returns 7,040 / 25,162 / 17,186
   insertions on three of these branches, because they were cut from points already carrying other
   work. **The reviewable unit is a single commit, not the branch diff.**
2. **Run the tests.** `npm run test:core` and `tsc -b --force`.
3. **Retest the claim independently, against 181, with a control.** Not the builder's test — your
   own, aimed at the same shape.
4. **Write the row.** State, host, the command you ran, and the control. A row with a blank
   evidence cell is OPEN whatever the state cell says.
5. **Only then** does the branch become CONFIRMED and eligible to merge.

**Expect to bounce work back.** One item in this programme was bounced once already and was right
to be: the first attempt saved only half the files, and for six production files it stored the
*superseded* version while the running copy sat uncommitted — a restore would have returned older
code than production was running.

### 3.4 Merge

- Merge only CONFIRMED commits.
- **Do not merge `integration/all-lanes-20260920`.** Build a fresh integration candidate from the
  reviewed commits only.
- **The one merge conflict you will hit on every lane:** the three lists in
  `scripts/test-core-regressions.mjs`. **Resolve as the union**, every time.

### 3.5 Deploy

- Every deploy goes through `scripts/with-deploy-lock.sh`. No exceptions, no "just this once".
- Every dist patch defaults to `--check`, writes its backup in the same operation, and ships a
  rollback that asserts the restored md5 against the backup's own filename. **None of these has
  been run anywhere yet.**
- **After every deploy, prove the running process is newer than the file:**
  `ls -l --time-style=full-iso <file>` against `ps -eo pid,lstart,cmd`. The process must be the
  newer of the two. A patch on disk is not a patch in the running process.
- **A deploy can succeed completely and change nothing** if it reached the wrong host. Confirm
  behaviourally, on 181, by name.

### 3.6 The migrations — these need the owner's approval once (Part 8)

**None has been run anywhere.** Each ships a proven reverse.

| Migration | What it does | Risk |
|---|---|---|
| Greetings backfill | Repairs 9 broken greeting slots across 6 people | Low. Bounded, reversible, tiny |
| Lane G permission migration | The role tree | **Medium — and its SQL has never met a MySQL server.** Run it against a sandbox database first. If no sandbox exists, create one. Do not let it touch 181 until it has run somewhere else successfully |
| Lane Q `main_lines` table | Creates the Main Line table | See Part 5, item C8 — my recommendation is to defer Main Line entirely, which makes this migration unnecessary for version one |

---

## Part 4 — Stage 2 · The three sections, screen by screen

What is left **after** Stage 1 lands. Each row names the test that closes it.

### 4.1 Company

The section has **fourteen visible pages** and **two that exist but cannot be reached**.

Visible: Phone rules · Greetings · Emergency address · Holidays · Messaging · Policies ·
Break reasons · Duty policy · Campaign timers · Alerts · Security · Profile fields · Change log ·
Desk phones.

| ID | What is wrong | Fix | Test, with its control |
|---|---|---|---|
| **CO-1** | **Two pages are routed but not in the menu.** Ringing & voicemail (`router/index.tsx:763`) and Calling (`:766`) are both built and both missing from `company-sections.ts`. They open only if somebody types the URL. **Calling is the only place in the whole product that can change which countries a company may dial**, and the switch reads that on every outbound call | Add the two rows back to `company-sections.ts`. That is the entire change — the routes and pages are untouched | Sign in as a company admin and reach both **by clicking only**. *Control: today, clicking reaches neither and typing reaches both.* Then change the country list and watch the outbound path honour it |
| **CO-2** | **Profile fields — extra details on a person's record — genuinely does not work.** `company_profile_fields` returns 0. This is the one company row that survived the September re-check | Make the screen write, and make the person record read it | An admin adds "Employee ID", fills it on a person, reloads, and it is still there. *Control: a field that was never added does not appear* |
| **CO-3** | **Office Policy has never saved successfully, ever.** `site_policy_sections` holds 0 rows and a binlog scan on 181 found zero row events for it in the table's entire history. The three ids it allocated were three transactions that rolled back. A fix was deployed; a successful save after it has never been tested | Test a save end to end. Fix what is still wrong. Expect the fault in the write path, not the screen | A row in `site_policy_sections` **that survives** — *control: the binlog shows an INSERT with no rollback* — **and** `operational-hours policy resolved` appears at least once in the 181 switch log. *Control: it is 0 today over 282,749 lines, while `voicemail light answered` is 130,018* |
| **CO-4** | **The company lock leaks on two personal screens.** An admin sets business hours, voicemail or recording to Locked, and the person changes it anyway from `settings/phone` and `settings/greetings` | Wire both to `useCompanyPolicy`, the way `settings/general` already does. A locked control must be **visible but not editable, and must say who locked it** | Lock a setting, sign in as an ordinary person, and fail to change it on both screens. *Control: an unlocked setting is still changeable* |
| **CO-5** | Company voicemail retention is a single company-wide value with nothing beneath it | Give it the cascade: company → office → department/contact centre → person, with a legal hold beating every level | 30 days at company, 365 at one contact centre: a message there survives day 31. *Control: a personal mailbox message does not* |

**Do not re-audit the rest of Company.** Nine of the settings an admin can see were once reported as
"the switch does not read them"; **that report was wrong and has been withdrawn.** All nine are
read, each with a named file and line. Re-deriving it will cost you real time and find nothing.

### 4.2 People

Four screens: `/people` · `/roles` · `/admin-scope` · `/authentication`.

| ID | What is wrong | Fix | Test, with its control |
|---|---|---|---|
| **PE-1** | **`/admin-settings/users/role` has no guard.** `ProtectedRoute` only gates when a `guard` object is passed; with it undefined the element is returned unchanged. **Any signed-in person can open the page where roles and permissions are defined** | `adminOnly: true` until a real permission string exists. Same fix already applied to `/campaign/:type?` | An ordinary person gets refused. *Control: an admin gets in* |
| **PE-2** | **`/admin-settings/numbers/coverage` has no `ProtectedRoute` at all**, while every sibling under `numbers` carries `virtual_numbers.action.view` | Add the sibling permission | Same shape as PE-1 |
| **PE-3** | **Admin scope is stored and enforcement has never been proven.** It lives at `users.settings.admin_scope`. **0 of 4,166 users have one set**, so no refusal has ever fired in anger | Exercise a refusal. If it does not hold, enforce it **in the API, not the screen** | An office-scoped admin calling for another office gets **403**. *Control: their own office returns 200.* Include: a target with no office is refused, and an empty office list covers nobody |
| **PE-4** | **Invited people show as Active.** Every invite in the sample was created ACTIVE with a password, never accepted, never logged in — and the badge says Active | PENDING when the link is sent, ACTIVE on first accepted sign-in, no role change while PENDING, and the label reads "Invited" | Send an invite, do not accept it, and see "Invited". *Control: an accepted invite reads Active* |
| **PE-5** | **Supervisor duty powers are company-wide.** `duty.others` is on for every Location admin and Group admin with **no scope check** — zero references to scope in `WorkdayPermissionGuard` | Check the target's scope before the duty write. Add a per-contact-centre switch, shipped **off** | A supervisor cannot change the duty of somebody outside their contact centre. *Control: inside it, they can, once the switch is on* |
| **PE-6** | **Group admin has identity powers.** Ours can delete, re-role and suspend members of their group. Every reference platform limits a group-level admin to membership and duty | Narrow the group scope to membership and duty verbs | A group admin cannot delete a member. *Control: they can still add and remove membership* |
| **PE-7** | **Three screens say the opposite of what the server does.** Admin scope says "coming soon, report mode" while the server enforces; Roles and People say the server checks only for the account owner, when it now reads the permission tree; Invite says "send it again from the People list" and there is no such button | Correct all three. **Never remove an honesty label in the same change as the fix** | Read each screen against the server's actual behaviour |
| **PE-8** | **"ACD skills" shows queues.** The real Skills feature — ratings per person — exists and is hidden in a drawer | Rename the column now. Surface Skills next | The column says what it shows |

### 4.3 My Account

Six screens. **One is already whole end to end** (`/account/security`). Two are PARTIAL.

| ID | What is wrong | Fix | Test, with its control |
|---|---|---|---|
| **MA-1** | **`/account/notifications` is PARTIAL.** The isolation helper is built and **not wired** | Wire it | One person's notification preference does not reach another's. *Control: their own does* |
| **MA-2** | **`/account/greetings` is PARTIAL.** A backfill is prepared and **has not been run** — 9 broken greeting slots across 6 people, three of whom have two broken each | Run the backfill (Part 8, approval 3) | The 9 slots play. *Control: a slot that was never broken still plays* |
| **MA-3** | **Two URL trees serve the same screens.** `/admin-settings/account/*` and `/settings/*` both work. The sidebar points at the first. **Video exists only under `/settings/video`**, so one screen is unreachable from the navigation | Keep one tree, redirect the other. Give Video a home in the tree that survives | Every account screen is reachable by clicking. *Control: the redirected tree still lands somewhere sensible* |
| **MA-4** | **The server takes the sign-out target from the request and never checks it is you.** Left open by an earlier defect pass | Check it server-side | Signing out somebody else is refused. *Control: signing yourself out works* |
| **MA-5** | **The stale save.** Every builder starts from a record read minutes ago, and nothing is deleted, so **no erasure guard fires**. `rebaseOwnedKeys` is built and tested; **no screen re-reads before sending** | Make each screen re-read before it sends | Two tabs edit different fields of one person; both survive. *Control: today the second overwrites the first* |
| **MA-6** | Pronouns are not on the profile | Add the field. We already use they/them elsewhere in the product | It saves and displays |

---

## Part 5 — Stage 3 · The structural work

These are the twelve items specified in full — problem, build, location and acceptance test — in
**`docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md`**. That document is the specification; this is the
schedule. Do not re-derive its research.

| Order | ID | One line | Blocks |
|---|---|---|---|
| **1st** | **C7** | Stop deleting a person from wiping a number's entire routing record. **35 of 47 live numbers carry a user id.** Live data loss, today. Cheap, and it depends on nothing | — |
| **1st** | **C11** | The two unreachable company screens (same as CO-1). Two rows in one file | — |
| **2nd** | **C1** | Per-company role trees, then seven genuinely distinct roles. Today all 4 role rows are shared, and three of them are byte-identical | **C2 and C5** |
| **2nd** | **C4** | Make an office policy save, end to end (same as CO-3 above) | **C10** |
| **3rd** | **C2** | Attach Supervisor and Contact Centre Admin to queue membership, monitoring, analytics, recordings and agent availability | — |
| **3rd** | **C3** | Enforce admin office scope server-side | — |
| **3rd** | **C5** | Default, Lock and Required-value as three separate instructions, per feature, with the cascade | **C10** |
| **3rd** | **C6** | Split Departments (ring groups) from Contact Centres (call queues) in the model and the language | — |
| **3rd** | **C9** | Record failures in the audit trail, not only successes | — |
| **4th** | **C10** | Voicemail setup at every level it belongs at | needs C4 **and** C5 |
| **4th** | **C12** | The three missing setups worth building: extension pool, manager field, company caller-ID name | — |
| — | **C8** | Main Line. **Recommendation: leave it out of version one** | A decision, not a build |

"1st" and "2nd" are not weeks. They mean *nothing in the next group starts until this group is
landing*, because of the dependencies below.

**The chain that decides the schedule:** `C1 → C5 → C10`, and `C4 → C10`. Everything else is
parallel. **C7 and C11 depend on nothing at all** and should be the first two things anybody picks
up in this stage — C7 because it is losing data now, C11 because it is two rows in one file.

---

## Part 6 — Stage 4 · Prove it

A section is not finished because its tasks are ticked. It is finished when somebody signs in and
uses it.

### 6.1 The thirteen-screen live check

The Auditor, signed in on the real site against 181, walks every screen and records for each:

- it opens by **clicking**, not by typing a URL;
- every control on it either **works**, or **says honestly that it does not**;
- a setting changed here **reaches the thing it claims to govern** — the switch, the person's phone,
  the other screen — and the evidence names the host;
- a person **without** the right role is **refused by the server**, not merely shown fewer buttons.

The last one is the one this project keeps skipping. **No refusal has ever been exercised live** —
not the role guard, not the scope guard. Exercising them is the single most valuable hour in Stage 4.

### 6.2 Lock it down so it cannot regress

There are **no GitHub Actions on this project and no browser tests.** That is why work keeps coming
undone. Before Stage 4 closes, add:

1. **A build-and-test action** on every pull request: `npm run test:core`, `tsc -b --force`, lint.
2. **Browser tests for the six journeys that matter**: sign in · add a person · change their role ·
   set a company rule and see a person blocked by it · set your own voicemail · sign out.
3. **A deploy action** that refuses to run without the deploy lock.

### 6.3 The definition-of-done sheet

One row per screen, thirteen rows, six columns — the six gates from 0.1. The section is finished
when every cell is filled and names its host. Nothing else counts as finished, including a green
test suite and including my own opinion.

---

## Part 7 — Ownership, and what ships first

### 7.1 Who does what

| Stage | Builder A (backend) | Builder B (frontend) | Reviewer / Auditor |
|---|---|---|---|
| **0** | All of it | Helps with S0-7 | Confirms the deploy lock |
| **1** | Deploys, migrations, backend review | Frontend lane review | **Full time. This stage is mostly audit** |
| **2** | PE-3, PE-5, PE-6, MA-4, MA-5, CO-2, CO-3 | CO-1, CO-4, PE-1, PE-2, PE-4, PE-7, PE-8, MA-1, MA-3, MA-6 | Confirms each as it lands |
| **3** | C1, C2, C3, C4, C7, C9, C12 | C5, C6, C10, C11 | Confirms each as it lands |
| **4** | Supports | Supports | **Owns it** |

### 7.2 The rules of engagement

- **One builder per screen.** Never both in the same file.
- **Push to a named branch the moment there is anything worth not losing.** Backup comes *before*
  testing, not after. Work on one disk is work that can be lost, and this project has already
  proved that twice.
- **No builder marks their own work CONFIRMED.** Ever.
- **Report failures honestly instead of marking them done.** A partial fix is OPEN. There is no
  state for "mostly".

### 7.3 What lands by 1 October, and what does not

**The full scope will not all be finished before 1 October.** Saying so now is worth more than
discovering it on the morning. What follows is the cut I would make — not a forecast, a choice about
what matters most if something has to wait.

| By 1 October | Not by 1 October |
|---|---|
| **Stage 0** — the work is safe and backed up | Stage 3 in full — it is the largest body of work here |
| **Stage 1** — the three security fixes audited, merged, deployed | C1, C5 and C10 — the role trees, the lock model, the voicemail cascade |
| **C7** — the delete data-loss bug | C12 — the missing setups |
| **C11 / CO-1** — the two unreachable company screens | The browser tests |
| **Most of Stage 2** — the guards, the honesty labels, the PARTIAL screens finished | Full live verification of all thirteen |

**My recommendation:** ship on 1 October with Stage 0, Stage 1 and Stage 2 complete, plus C7 and
C11. That is a product whose security holes are closed, whose screens tell the truth, and which is
no longer losing routing data. Stage 3 lands in the two weeks after. Nothing in Stage 3 is visible
to a customer on day one; everything in Stages 0–2 is.

---

## Part 8 — The approvals the owner gives, once

The owner signs this list and is not asked again. Anything **not** on it comes back as a fresh
question.

| # | Approval | Why it needs saying out loud | My recommendation |
|---|---|---|---|
| **1** | **The one command on 215**: `su -c 'chown -R ucaas:ucaas …/.git …/backend-patches'` | Nobody on the team has sudo on 215. Until this runs, commits and pushes fail and Stage 0 cannot start | **Do it first.** It is the only physical action asked of the owner |
| **2** | **Merge to `main`**, for any commit the Auditor has marked CONFIRMED | Merging is not deploying. Nothing reaches a customer | **Approve as a standing rule.** Requiring a separate yes for 28 branches would stall the team for a week |
| **3** | **Run the greetings backfill** — 9 broken greeting slots across 6 people | It changes stored data. Small, bounded, reversible | **Approve.** It repairs something already broken |
| **4** | **Deploy to 181**, for anything CONFIRMED, one deploy at a time, through the lock | **181 is staging. There are no real paying customers on it.** The risk is to the team's own testing, not to anybody's business | **Approve as a standing rule for 181.** Any future production host comes back for its own approval |
| **5** | **Two destructive tests, in a disposable company named in advance:** delete a number-owning person (proves C7), and join a real call from two handsets (proves the monitoring hole) | Both touch real behaviour. Both are how those two items get proved rather than claimed | **Approve, with the test company named in writing beforehand** |
| **6** | **Run lane G's permission migration against a sandbox database first** | Its SQL **has never met a MySQL server**. There is no sandbox today; one must be created | **Approve creating the sandbox. Do not approve running it on 181 until it has run somewhere else** |
| **7** | **Main Line: defer out of version one** | It is half-built — the table, the API, the deletion guard and the screen are all missing. C7 removes the data-loss risk that made it urgent | **Defer.** Then say so in writing and keep the branch out of the release |
| **8** | **The two hidden company screens: put them back in the menu** | They were removed twice at a customer's request. But Calling is the only writer of a live routing rule, so with it hidden nobody can change which countries a company may dial | **Put both back.** If they stay out, the routes must go too and the settings must move somewhere reachable. Half-hidden is the one option that must not stand |

---

## Part 9 — What the team must not do

- **Do not start by writing features.** Twenty-eight branches are waiting. A 29th helps nobody.
- **Do not merge `integration/all-lanes-20260920`.** It combines only part of the programme and
  hides dependencies.
- **Do not rebuild the contact-centre data model.** It exists, in MongoDB and the API models, and is
  deployed on both hosts. Rebuilding it would consume the whole schedule.
- **Do not rebuild `decideRoleChange`.** "Only a Company Admin may grant Company Admin" is already
  enforced there.
- **Do not change "apply to everyone."** Applying a setting without locking it reaches only the
  people who never chose for themselves. The owner has confirmed this is correct. Three tests
  protect it. Leave them alone. What is missing is the *lock*.
- **Do not re-audit the nine company settings** that were reported as unread by the switch. That
  report was withdrawn. All nine are read, each with a named file and line.
- **Do not remove an honesty label** before the Auditor confirms the behaviour, and never in the
  same change as the fix.
- **Do not touch billing permissions.** Different section, different team.
- **Do not `git add -A`.** Commit by file name. That is how a guard was lost on 31 August.
- **Do not write a competitor's name** into the product, a comment, a branch or a commit message.

---

## Part 10 — What this plan is built on, and what I did not check

**Written from documents, not from a fresh audit.** Specifically:

- `docs/HANDOVER-REGISTER-2026-09-20.md` — the 28 branches, the three security items, the thirteen
  URLs, the dependencies and the six lists. Dated 20 September, by the builders.
- `docs/PROGRAM-BOARD.md` — the board rows and their states, 20 September.
- `docs/AUDIT-POLICY-GATE-2026-09-20.md` — the office-policy evidence, measured on 181.
- `docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md` — Stage 3, written yesterday and today.
- `docs/company-structure-reference/` and `docs/people-roles-audit-2026-09-09/` — the target model.

**What I verified myself, on 21 September, from this repository on 215:** the fourteen company
sections and the two that are routed but not in the menu (`company-sections.ts` against
`router/index.tsx:763` and `:766`); the account and people route trees; the six office-policy
sections; the eight company lock fields; the separate Departments and Call-queue screens.

**What I did not verify and am quoting from others:** every count and state read from 181 — the
branch states, the 154 unpushed commits, `site_policy_sections` at 0 rows, the binlog scan, the
282,749 switch log lines, 35 of 47 numbers, 0 of 4,166 users with a scope, the 9 broken greeting
slots. Those were read on 19 and 20 September by other people.

**Two things in this plan are stale by design and should be re-read before acting:**

1. **`docs/company-build-list.md` (16 September) is largely superseded.** Most of its "the switch
   does not read this" findings were **naming false negatives and have been withdrawn.** Do not
   work from it.
2. **`docs/where-the-project-stands.md` (2 September) says 12 of 15 backend services have no
   source.** That is **no longer true** — the source was found and recovered on 18 September.

**Nothing in this plan is CONFIRMED.** The stage weights in 1.4 are my judgement of relative size,
not measurements — the team sizes the work once it can see the branches.

**The one thing I would not let anybody compress is Stage 1.** Twenty-eight branches is a real body
of review, and shortening it does not save effort — it moves the effort to the point where an
unreviewed security fix is already deployed. If something has to give, take it out of Stage 3, not
out of the audit.
