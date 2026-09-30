# The ten-section launch plan

**Target: 1 October 2026. Fallback: Wednesday 15 October 2026.**
Assembled 21 September 2026, after the owner's decisions of the same day.

---

## How to use this document

This is the **whole plan in one place**. Ten sections, one per team.

- **Give a team its own section.** Each is written to be acted on without
  reading the other nine.
- **Every team also reads Section 0.** It holds the decisions, the rules and the
  calendar, and none of it is repeated inside the sections.
- **The long version of each section** is a separate brief in
  `docs/launch-briefs/`, with the full evidence, the file paths and the
  measurement behind every claim. When a team wants to argue with a fact, send
  them the brief.

**Two words appear throughout and they are not the same.** *Deployed* means
installed on the live system. *Live verified* means proven through the real
website or a real phone call. Only the second one counts.

---

# SECTION 0 — What every team needs to know

## 0.1 Where things actually are

**Two servers. That is the whole application.**

| | |
|---|---|
| **215** — `134.119.214.215` | **All source code.** This repository, and 29 backend service repos in `/home/ucaas/UCAAS/mcm-repos/` — most on **Bitbucket**, not GitHub |
| **181** — `104.194.8.181` | **Everything that runs.** All 15 APIs, FreeSWITCH, Kamailio, MySQL (87 databases), MongoDB, Redis, and the recordings |

Other hosts appear in the SSH config. **They are not part of this application.**
`142.93.121.121` is **retired** — five findings were once evidenced there and had
to be thrown away. Never test against it.

**Calls, queues and recordings are tested on 181.** Kamailio is the public SIP
edge; FreeSWITCH listens only on `127.0.0.1`.

## 0.2 What you are joining — the honest size of it

| | |
|---|---|
| Front end | ~292,000 lines, 516 page files, 208 routes, 111 admin screens |
| Backend services | 15 running, source for all of them found on 19 Sep |
| Calls placed in 7 days | 12,008 |
| Recordings uploaded in 14 days | 666 |

**This is not a prototype.** It is a large working product with a real switch
behind it. Of 42 feature rows checked on 20 September, **20 were already
working** — several had been written down as broken for weeks while carrying real
traffic.

**Four separate "this feature is missing" findings turned out to be someone
searching for the wrong name.** Before you conclude anything is absent, run a
control: search for something you know is there. If the control also returns
zero, your search is broken, not the feature.

## 0.3 The owner's decisions — settled, do not reopen

| Decision | Answer |
|---|---|
| **Which brand launches** | **MyCountryMobile only.** Acepeak is phase two. Every test runs once, not twice |
| **Stripe key** | **LIVE.** Real cards can be charged. See the warning in 0.4 |
| **Billing** | Starter **$30**, Growth **$40**, Scale **$50** a month. **Anniversary billing** — each customer renews on the date they joined. **No rollover** |
| **Public website** | Owned by the owner. Section 5B |
| **Get Started connected to the website** | **Promoted to Section 5's number-one job** |
| **Terms and privacy policy** | **Need fixing.** Starts Day 1 |
| **Emergency-calling notice** | **Not needed for launch.** Deliberate decision, recorded |
| **Alerts** | Developer primary by phone, owner escalation after 15 minutes |
| **Reseller** | Recommended **out** of version one, pending the owner's word |
| **Main Line** | Recommended **out** of version one, pending the owner's word |

## 0.4 ⚠️ The live Stripe key

Roughly twenty-five people from ten outside companies are about to work on a
system wired to a **live payment account**. The danger is not malice. It is one
tester clicking "buy plan" on the wrong environment.

1. **Nobody tests payments against the live key.** Test-mode keys everywhere else.
2. **The live key does not leave 181.** Not in a laptop `.env`, not in chat, not
   committed. Four of six service repos have already committed `.env` files once.
3. **One real charge, once, deliberately** — small, refunded immediately, with
   the owner present. Section 9, item P0.

## 0.5 The nine rules

1. **Commit, push, pull request, merge, deploy and live-verified are six
   different things.** Say which one you mean.
2. **Push to a named branch on day one.** Backup comes before testing. This
   project has already lost the source of five running services once.
3. **No team marks its own work done.** Your state is CLAIMED. Someone else
   confirms it.
4. **Nobody deploys without the owner's written approval.** The owner's own
   developer performs every deploy, and never while another team is deploying.
5. **One team per feature area.** Do not edit files assigned to another section.
6. **Do not ship a control that does nothing.** A setting that saves and is never
   read is worse than no setting — it looks finished. Ship the behaviour with it,
   or label it honestly as not active yet, **reusing the label pattern already in
   the codebase.** Roughly 25 files already do this. Do not invent a second one.
7. **Never write a competitor's name into the product** — not in screen text,
   not in a comment, not in a branch name.
8. **A zero result proves nothing until a control proves the search works.**
9. **Name the machine every piece of evidence came from.**

## 0.6 The ten-day calendar

| Day | Date | What happens |
|---|---|---|
| 0 | Sun 21 Sep | Sections handed out. Access requested. Teams read |
| 1 | Mon 22 Sep | Every team has repo access and a running local build. Sections 1–4 start |
| 2 | Tue 23 Sep | **Section 1 delivers a tagged build and a working rollback.** Nothing deploys until it does. **Section 6 publishes the role model** |
| 3 | Wed 24 Sep | Feature branches pushed. Backups running nightly |
| 4 | Thu 25 Sep | First deploy to staging through the new pipeline. Smoke suite green. **Sections 9 and 5 deliver their hand-offs** |
| 5 | Fri 26 Sep | **FEATURE FREEZE.** Not in a pushed branch by tonight = not in this launch |
| 6 | Sat 27 Sep | **Integration day. Nobody builds anything new.** Pen test starts |
| 7 | Sun 28 Sep | Bug fixing only. **Restore rehearsal** — a database is deleted and brought back, timed |
| 8 | Mon 29 Sep | Release-candidate deploy. Full manual pass on the twenty journeys |
| 9 | Tue 30 Sep | **Go / no-go.** Pen-test criticals fixed, or launch moves to 15 Oct |
| 10 | Wed 1 Oct | **Launch.** Then live-verify with a real call and a real payment |

**Day 5 is the day that matters.** Teams that build until Day 9 produce ten
working branches and zero working products.

## 0.7 Sequencing — what waits for what

**Almost nothing.** The ten sections touch different parts of the system, which
is why they run together rather than one after another.

**One thing goes first: Section 1, items R2 and R3, Days 1–2.** R2 fixes root
file ownership — until it lands, `git commit` and `git merge` fail intermittently
for **everyone**. R3 pushes 154 commits that exist on one disk only, which
Sections 5 and 10 must wait for before touching the code they own.

**Then four hand-offs, and that is all:**

| What | From | To | By |
|---|---|---|---|
| The role model | Section 6 | Sections 5, 10 | **Day 2** |
| The usage meter | Section 9 | Section 10 | Day 4 |
| Provisioning end to end | Section 5 | Get Started, Section 10 | Day 4 |
| Campaign number release | Section 7 | Section 8 | Day 5 |

## 0.8 Go / no-go — four yes/no questions on Day 9

| # | Question | Section |
|---|---|---|
| 1 | Can we **restore a database** from last night's backup? Timed, on Day 7 | 2 |
| 2 | Can we **roll back** the live site in under ten minutes? | 1 |
| 3 | Does a **new company sign up, pay, get a number and make a call** unaided? | 5 |
| 4 | Any **critical** findings left from the penetration test? | 3 |

**Any "no" in the first three is a no-go.** Those are not features — they are
whether you can sell and whether you can recover. A missing report or a
half-finished screen is **not** a reason to delay.

---

# SECTION 1 — Release safety, environments and rollback

**Team:** DevOps / release engineering, 2–3 people · **Full brief:** `PART-01-release-safety.md`
**This section blocks all nine others. It must finish on Day 2.**

**Goal:** we can say exactly which version is live, put an older one back in ten
minutes, and two people deploying at once cannot corrupt the result.

### What is wrong today

- **The live website matches no commit.** It was built from a working tree with
  86 uncommitted changes. **There is no version to roll back to.**
- **It silently went backwards six times in one day** (18 Sep) — three deploys
  shipped a stale build after two had shipped the correct one.
- **`main` is writable directly**, with no required review and no required check.
- **153 of 1,447 files are owned by root**, including parts of `.git/objects`, so
  roughly 1 in 128 git operations dies partway through.
- **154 commits exist on one disk only**, across 39 unpushed branches.
  `unified3-ai-service` has **no remote at all**.
- **Four of six `/opt` repos have committed their `.env` files.**
- **Two deploy scripts have opposite defaults** — one dry-runs, one applies.

**Already built — do not rebuild:** the `flock` deploy lock
(`scripts/with-deploy-lock.sh`, 23 assertions passing), its `/run/lock` symlink
guard, and CI (`.github/workflows/ci.yml`).

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **R1** | Branch protection on `main`: require a PR, 1 approval, the CI check, **no admin bypass** | A direct push to `main` from an admin is **rejected**. Control: the same push to a feature branch succeeds |
| **R2** | `chown -R ucaas:ucaas` the repo, run by the owner's developer. Then decide: agents stop running as root, or `ucaas` gets sudo | Files not owned by `ucaas` → **0**. Control: 153 before. Then a real `git merge` completes |
| **R3** | Push every unpushed branch. Give `unified3-ai-service` a remote. **Strip committed `.env` files from history first** | Per repo, commits on no remote → **0**. Control: the non-zero count before. And `git log -p --all -- .env` finds nothing |
| **R4** | Stamp the commit SHA into every build and expose it | `build-info.json` on the live site returns a SHA that **exists in `git log`**. Control: an invented SHA is not found |
| **R5** | Deploy **refuses** unless the tree is clean and HEAD is a tag that exists on `origin` | Deploy with one uncommitted file → **exits non-zero, deploys nothing**. Control: from a clean tag it succeeds |
| **R6** | Rollback to any previous tag; keep the last 5 builds on disk | Deploy A, deploy B, roll back to A. **Under 10 minutes, timed and recorded** |
| **R7** | Every script defaults to a dry run. Applying requires `--apply` | Every script with no arguments changes zero files. Control: mtimes identical before and after |
| **R8** | Write down the deploy-verify-rollback loop. **Do not build a second environment in ten days** | A procedure the owner's developer follows without asking a question. Rehearsed Day 8 |

**Day 2:** R1, R2, R3, R5, R6. **Day 9:** R4, R7, R8.

### Do not

- **Do not run `deploy-frontend.sh --apply` on Day 1.** `main` is 13 commits
  ahead of what is live, **including a rewritten sign-up flow**. Sign-up is the
  revenue path — that deploy is the owner's decision, not a side effect. Run the
  script with no arguments (report-only) and send the owner its output.
- Do not remove the `/run/lock` symlink guard, or rewrite the deploy lock.
- **Do not touch application code.** This section changes how code ships, never
  what it does.

---

# SECTION 2 — Backup, redundancy and disaster recovery

**Team:** Infrastructure / SRE, 2 people · **Full brief:** `PART-02-backup-redundancy.md`
**Gates launch sign-off.**

**Goal:** if 181 is lost at 3am on 2 October, we rebuild on a new machine from
things stored elsewhere — and we know how long it takes because we have done it.

### What is wrong today

- **Everything is on one machine.** 181 holds the switch, Kamailio, all 15 APIs,
  **87 MySQL databases**, MongoDB, Redis and the recordings.
- **There is no database backup of any kind.** No cron entry. 15 systemd timers,
  **zero** backup jobs. Control: 2 units match "recording", so the search works.
- **The switch configuration is not in git at all.**
- **The Wasabi credentials live only on the box they protect against.**
- **181 has never been seen to start from cold.** No reboot since 5 September.
- **No tenant database tracks its migrations.** `SequelizeMeta` in **0 of 83**;
  control, `call_history` in **83**. Drift is already measurable.

Three of these were marked WONTFIX while this was staging with no customers.
**Launching reverses that. Confirm with the owner on Day 1.**

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **B1** | Nightly encrypted dump of all 87 MySQL databases and MongoDB, shipped **off 181**, 14-day retention | `systemctl list-timers` shows it. Control: zero backup units today. After one night the file exists off-box |
| **B2** | The backup target uses **separate credentials** from `media-api/.env`, held outside both servers | Reading `media-api/.env` does **not** open the backup bucket. Proven by trying |
| **B3** | **Restore rehearsal, Day 7.** Restore one tenant database and read a known row back. Time it | The named row matches. Control: a row changed after the dump is **absent** from the restore |
| **B4** | Switch config, Kamailio config, dialplan templates and systemd units into git with a remote | A fresh clone contains every file that differs from vendor default, with the exclusion list written down |
| **B5** | **Controlled reboot of 181**, planned with the owner. If refused, record the risk as accepted and unmeasured | After reboot: FreeSWITCH up, Kamailio answering, 15 APIs responding, **a real test call completes** |
| **B6** | A schema-version table in every tenant database, plus a migration runner | `SequelizeMeta` in **83 of 83**. Control: 0 today |
| **B7** | **Do not attempt real high availability in ten days.** Write the rebuild runbook instead | Someone who has never seen the platform follows it without asking. Test that on a person from another team |
| **B8** | Five alerts, **checked from outside 181**, on an **external service** | Stop one API on a scratch port; an alert arrives **on a phone**. Control: no alert in an hour when healthy |
| **B9** | A retired host has held **root SSH into 181 for five days**. **Ask the developer first** — it may be their tooling | The session is gone and whatever it served still works. Control: 3 sessions before, 2 after |

**Day 7:** B1, B2, B3, B4, B8. **Day 9:** B5, B6, B7, B9.

### The alert rota — settled

**The monitor cannot live on the box it watches.** If it runs on 181 and 181
dies, the monitoring dies with it. Use an external service. **Do not build it.**

**Five alerts, and only five.** More alerts mean people stop reading them.

| Alert | Wakes someone? |
|---|---|
| SIP port not answering (from outside) | **Yes** |
| API not returning 200 (from outside) | **Yes** |
| Website not loading | **Yes** |
| Last night's backup did not run (heartbeat, no ping by 06:00) | No — email |
| Disk above 80%, or MySQL not answering | No — email |

**Two people, never one.** Developer primary, by phone, day or night. Owner as
escalation by SMS after 15 minutes unacknowledged. **That is the whole rota for
two weeks** — do not build shift patterns for a handful of customers.

Write **one page per alert before launch**: what it means, the first three things
to check, who to call. Write them while calm. And **"acknowledged" means a person
pressed a button** — an alert that goes quiet by itself usually means the check
stopped running.

### Do not

- **Do not delete anything to prove a point.** A destructive proof needs a
  disposable account named in advance, with the owner's agreement, cleaned up.
- Do not rebuild the recording upload pipeline — it works.
- Do not change application code.

---

# SECTION 3 — Security hardening and external penetration test

**Team:** Application security, 2 people + an independent tester · **Full brief:** `PART-03-security.md`
**Gates launch sign-off. Pen test runs Days 6–8.**

**Goal:** before real customers exist, close every hole we know about, and pay
someone who has never seen this system to try to break in.

### Four alarms that were investigated and are NOT real — do not re-fix these

- **Recording playback is authorised server-side.** The "browser-only" alarm was
  wrong at the `default-api` layer.
- **MFA, IP allowlist and SSO are enforced**, not inert.
- **Country blocking really does stop calls** — live verified.
- **The logout privilege gate is live and running.** The running process is
  **newer than the fixed file**, so the fix is genuinely in effect.

Re-fixing these risks breaking working security.

### The real holes

| ID | The hole |
|---|---|
| **PS-1** | `POST /api/user/info/via/email` has **no authentication** and returns a tenant's `db_name`, payment status, plan and address from an email address. **Closing it breaks nothing: 0 frontend callers, 2 log hits in 8 days** against a control of 201,248 |
| **B-NEW-3** | The `/api/media/direct/` guard **admits the world-readable switch secret** for recordings, voicemail and MMS |
| **B-NEW-4** | **The permission default is fail-OPEN.** Enforcement works only because an `.env` value happens to be set |
| **B-NEW-7** | `media-api` writes **full presigned storage URLs into a world-readable log** |
| **P0-19** | **An internal bearer token is written in plaintext to the FreeSWITCH log**, thousands of times |
| **Q-6** | An **undocumented listener on an ephemeral public port** that no config mentions and no firewall rule covers. **No exploitable route has been found — do not report it as a proven vulnerability** |
| **Q-1** | **Billing has no server-side permission check at all** |
| **PS-3** | Saving a voicemail greeting **deletes the profile photo** (`UserController.js:1479`) |

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **S1** | Authenticate or delete the unauthenticated email endpoint | Returns **401**. Controls: a known route still 401, an invented route still 404, and the 0-callers count re-run before removal |
| **S2** | Stop the media guard accepting the switch secret; give the switch its own scoped credential | The original attack fails. Control: a legitimate request still succeeds |
| **S3** | Invert the permission default to **fail-CLOSED** | Unset the config in a scratch instance → **refused**. Control: set correctly → succeeds |
| **S4** | Redact presigned URLs from logs; `0640` and rotate | `X-Amz-Signature` in new logs → **0**. Control: non-zero in the old ones |
| **S5** | Redact the bearer token at source, then rotate it | New lines carry no token; the old token no longer authenticates anywhere |
| **S6** | Bind the stray service to loopback, and set a **default-DENY firewall** on 181 | The port no longer answers from 215. Control: 443, 5060 and 5061 still answer, and **a real call still connects** |
| **S7** | Server-side permission check on billing | A non-admin requesting another company's invoice gets **403**. Control: their own returns 200 |
| **S8** | Guard the `profile` assignment | Save a voicemail greeting; the photo survives. Control: it does not today |
| **S9** | **Independent penetration test, Days 6–8**, against the release branch | A written report. Every **critical** fixed, or the launch moves to 15 Oct |
| **S10** | Rotate every secret that has been in a log, a committed `.env`, or on the retired host | A list of what was rotated, with dates, given to the owner |

**Day 5:** S1–S5, S8 — so the pen test hits fixed code. **Day 9:** S6, S7, S9, S10.

### Do not

- Do not re-fix the four investigated alarms above.
- **Do not report the open listener as a proven vulnerability.** Say exactly what
  is proven: an undocumented publicly-bound port. Nothing more.
- Do not fire a destructive exploit against a live tenant.
- Do not touch the role model — that is Section 6.

---

# SECTION 4 — Testing and quality assurance

**Team:** QA automation, 2–3 people · **Full brief:** `PART-04-testing-qa.md`
**Starts Day 1. Nothing here can start on Day 8 and be useful.**

**Goal:** before we deploy, one command tells us whether the twenty things a
customer does still work. After we deploy, a second command tells us they still
work on the real website.

### What exists today, honestly

| Gate | State |
|---|---|
| Core regression (`npm run test:core`) | ✅ 9 pass, 0 fail |
| TypeScript (`tsc -b`) | ✅ passes, **slow — 3m46s** |
| Lint | ⚠️ 88 errors — but **82 are a config gap** (test files outside every tsconfig project). **Only 6 are real** |
| Secrets scan in CI | ✅ clean — refuses private keys, committed `.env`, build artifacts |
| Unit tests | **81 `*.test.*` files** in `src/`, plus ~100 hand-rolled `.cjs` harnesses in `tests/`. **No single command runs them all** |
| **Browser / end-to-end** | ❌ **NONE.** No Playwright, no Cypress |

**The `tests/` directory is unusual.** It is ~100 pairs of `.build.cjs` /
`-test.cjs` files that compile a slice of the app and assert against it — 172
assertions for company/locations, 69 for foundations, 56 for integration health,
23 for the deploy lock. **They are real and they work. Wrap them. Do not replace
them with a framework in ten days.**

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **T1** | One runner for all 81 `src` tests **and** every `tests/*-test.cjs` | `npm run test:all` prints a total. **Control: break one assertion deliberately → it exits non-zero.** Run that control; it is the whole point |
| **T2** | Put test and config files in a tsconfig project; fix the 6 real violations; make lint blocking | `eslint .` → **0 errors**. Control: 88 today |
| **T3** | **Playwright**, and the twenty journeys below. Runnable locally **and** against the live site | All twenty pass locally. Control: point one at a wrong URL → it fails rather than silently passing |
| **T4** | End-to-end sign-up. **It has a known failure at the last step from a stale one-use captcha token** — reproduce it first | It fails today naming the captcha. After Section 5 fixes it, it passes |
| **T5** | **Post-deploy smoke suite** — six checks against the real site within two minutes of a deploy | Run it against the live site today and record what fails. That is the baseline |
| **T6** | A written manual script for what a browser cannot do: a real inbound call, a desk-phone registration, a queue with two agents, a campaign call, a recording played back, a voicemail emailed | Run it end to end on Day 8, recording each step, **naming the host and the number used** |
| **T7** | Modest load test: 50 concurrent calls, 200 signed-in users. **Not looking for the ceiling** — only whether ten customers break it | A recorded number for calls in parallel before quality degrades, measured on 181 |
| **T8** | Split the slow type check so a PR gets feedback in under a minute | Median PR feedback under 60s. Control: today's time, measured on a real PR |

**Day 4:** T1, T3 (journeys 1–11), T5. **Day 9:** T2, T4, T6, T8. T7 if there is time.

### The twenty journeys

**Money:** 1 sign up a company · 2 add a card · 3 buy a plan · 4 buy a number ·
5 see an invoice.
**Calling:** 6 register a softphone · 7 outbound call · 8 inbound call ·
9 transfer · 10 voicemail · 11 play a recording.
**Contact centre:** 12 create a queue and add an agent · 13 agent goes on duty,
takes a queue call, wraps up with a disposition · 14 supervisor sees agent status ·
15 run an outbound campaign.
**Administration:** 16 invite a user and assign a role · 17 create a location and
set hours · 18 build an IVR that answers · 19 a report with non-zero numbers ·
**20 change a company setting and prove the switch obeyed it.**

**Journey 20 is the important one.** A setting that saves but nothing acts on is
the failure this project keeps repeating. Every feature team owes one.

### Do not

- **Do not replace the `tests/*.cjs` harnesses.** Hundreds of real assertions
  written by people who understood the features.
- **Do not remove an honesty label** because a test now passes. Labels come off
  only after an independent auditor confirms the behaviour, in a separate change.
- Do not mark another team's work confirmed. You supply evidence; the auditor decides.

---

# SECTION 5 — Superadmin, tenant provisioning and Get Started

**Team:** Full-stack, 2 people · **Full brief:** `PART-05-superadmin.md`
**Get Started is this team's number-one job.**

**Goal:** the business can sign up a customer, put them on a plan, give them
numbers, watch usage, suspend for non-payment and answer their support call —
without anyone opening a database. And a stranger can do the first part alone.

### What exists today

**Superadmin is not missing.** It is a **separate application** on 215 at
`/home/ucaas/UCAAS/mcm-repos/admin-portal` — React + Vite, its own tests, last
commit **18 September**. Its remote is on **Bitbucket**, which is why nobody
found it. It already has **~30 screens**: companies and per-company detail,
billing, plans, add-ons, rates, DID inventory and countries, carriers, call and
SMS history, dashboard, alerts, rules, master OTP, AI management, DNC.

**So this is finish-and-secure, not build.**

Behind it sits a real control plane, deployed in September: `central-identity`
(profile ownership with version, immutable history and a transactional outbox —
**all 146 users synchronised across three consumers**), `central-company-profile`
(409 on a stale write rather than silent overwrite), `central-office-policy`,
`ai-central-consumer`, `propagation-dashboard`, `plans-billing`.

**The risk is that this code was not fully in version control.** Section 1 item
R3 fixes it. **Confirm R3 is done before changing any central service.**

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **A1** | **Day 1, before anything else.** Open all ~30 superadmin screens against 181 and record works / partly / inert / errors | A table, one row per route, each state naming what you clicked and what happened. **This table rewrites the rest of this section** |
| **A2** | Fix sign-up's final-step failure from the stale one-use captcha token | Section 4's test T4 goes red → green. Control: it was red for the captcha reason specifically |
| **A3** | **Do not deploy the rewritten sign-up flow.** Review it and write the owner a one-page summary of what changes for a new customer | The owner has the summary before Day 5 |
| **A4** | Confirm superadmin is unreachable by a customer, and that **every** superadmin API route checks for a global role — not just the screen | A customer calling a superadmin route directly gets **403**. Control: superadmin gets 200, invented route 404 |
| **A5** | Find out whether a suspended or zero-credit company can still place calls, and make the answer **no** | Suspend a **disposable company named in advance**, attempt a call, read the result from the switch log on 181. Control: it succeeds before suspension |
| **A6** | **Provisioning end to end.** Write down every step from "signed up" to "can make a call" and automate or remove each manual one | **A brand-new company created through public sign-up makes a successful call with nobody touching anything.** The most important test in this section |
| **A7** | **Reseller: recommended out of version one.** If it stays, it needs its own brief; if it goes, label the two screens honestly | Either a written deferral with labels, or a separate brief |
| **A8** | Give support enough to answer a call without database access | A support person resolves three scripted scenarios — cannot sign in, call did not connect, invoice query — using only the portal |

**Day 5:** A1, A2, A4, **A6**. **Day 9:** A3, A5, A8.

**A6 is the launch blocker.** If a new customer cannot get to a working phone
without manual work, there is no self-serve product to launch.

### Get Started — run a daily checkpoint

The journey crosses six teams: website → sign-up → payment → number → softphone
→ next month's bill. **Something owned by six teams is owned by none of them.**

**Every day, fifteen minutes, one person from Sections 5, 7 and 9.** Somebody
tries to sign up as a new customer and reports how far they got. *"I reached step
4 of 7"* is the single best measure of whether you launch on 1 October.

### Do not

- **Do not change any `central-*` service until R3 is confirmed.**
- Do not rebuild profile or company-profile ownership. It is deployed, versioned,
  has history and an outbox, and 146 users are synchronised. Extend it.
- Do not deploy the sign-up rewrite. Owner's decision.
- Do not touch roles — Section 6. Do not touch billing screens — Section 9.

---

# SECTION 5B — The public website *(the owner's own, not a dev company)*

**Full brief:** `PART-05A-public-website.md`

`www.mycountrymobile.com` is separate from the product and **not in this
repository**. Give this to whoever already maintains the site.

**Two of its pages are already load-bearing** — the product links to the terms
and privacy pages from the sign-in screen and from Get Started.

| ID | What to do |
|---|---|
| **W1** | Does the site's pricing match the product? $30 / $40 / $50. **The product page reads from plan data and is correct by construction — the site is the one that goes stale** |
| **W2** | Does the sign-up button work, and where does it land? Test from a phone too |
| **W3** | **CONFIRMED WORK. Starts Day 1.** Lawyer rewrites terms and privacy. The brief lists eight things they must be told the product does — the three people forget are **supervisor monitoring of employees**, **campaign dialling of customer-supplied lists**, and **call-record retention** |
| **W4** | Add refund and cancellation policy, acceptable use, contact and support hours, status page link |
| **W5** | **Owner decided: emergency-calling notice not needed for launch.** Ask the lawyer already engaged whether an obligation exists, and write the answer down. Costs one sentence |
| **W6** | ✅ **Answered: MyCountryMobile only.** Check Acepeak is not advertised as launched |
| **W7** | Remove or reword any claim the site makes that version one does not do |

**Day 5:** W1, W2. **Day 8:** W3, W4, W7. **Start W3 on Day 1** — a lawyer's
turnaround is not under your control.

---

# SECTION 6 — Company structure, roles, permissions and the contact centre

**Team:** Full-stack with a security-minded lead, 2–3 people · **Full brief:** `PART-06-structure-roles.md`
**Publish the role model on Day 2 — Sections 5 and 10 are waiting for it.**

**Goal:** a company can describe its real shape — head office, branches,
departments, contact centres — give each person exactly the access their job
needs, and the system actually enforces it.

### The rules, already researched — do not re-derive or re-argue

**R-1. Settings cascade: Company → Office → User. Most specific wins.**

**R-2. Default, Lock and Required-value are three different instructions.**

| Instruction | Means | Does **not** mean |
|---|---|---|
| Default | use this unless an allowed exception exists | anyone is prevented from changing it |
| Lock | the person cannot change this | any particular value is in force |
| Required value | this setting must be ON | exceptions are prevented |

**A lock does not assert a value — it freezes whatever is in force.** An admin who
wants everyone recorded needs **two** instructions: a value, and a lock. **A lock
with no value behind it freezes each person on what they already hold. Model and
test that case explicitly** — it is the one admins are most surprised by.

**R-2b. Precedence is per feature, not global.** Say in your report which
features you **verified** and which you **assumed**.

**R-3. Seven roles.** Company Admin · Regional Admin (multiple offices, not all —
its own access type) · Office Admin · Department Admin · **Contact Center Admin**
· Supervisor · User. *Only a Company Admin may grant Company Admin — **already
enforced** in `decideRoleChange`. Do not rebuild it.*

**R-4. Departments and Contact Centres are different.** Unified already has both
underneath — **ring groups** and **call queues**. Supervisor and Contact Center
Admin hang off the **contact-centre** side.

### What exists today

**The contact-centre structure exists.** It was reported missing and the report
was wrong — the fourth naming false negative on this project. It is not a MySQL
`call_queues` table and not a static config file: it lives in **MongoDB queue
collections** and API models, and the FreeSWITCH config is **generated from a
template**, which is why no static file exists. Queue models and `/call-queue/*`
routes are deployed on 181; `callcenter` appears **57 times** in the running
config binary (control: `ivr.conf` → 2).

**So this is an authorisation and scoping job, not a new data model, and 0 people
need backfilling.**

**The permission data cannot express the role model.** `roles` holds **4 rows,
all `company_uuid = 'PREDEFINED'`** — one shared set every company uses.
**AGENT, MANAGER and SUB-ADMIN are byte-identical**; ADMIN differs from MANAGER
in 2 leaves. Per-company variation lives in `custom_roles` (16 rows) and
`role_features` (51 rows).

**Office Policy has never successfully saved, ever.** The screen is built,
deployed and linked. But a binlog scan on 181 found **zero row events for its
table, ever** — controls: another table shows exactly its three inserts, and a
deliberate proof row appeared as one insert plus one delete. The three ids it
allocated were **three save transactions that rolled back.** And the office
branch has never executed: the resolution log line appears **0** times over
282,749 lines, against a control of 130,192. **A fix was deployed; a successful
save after it has never been tested.**

**A live data-loss bug.** Deleting a person runs an update that nulls a number's
**entire routing record** — hours, holidays, greeting, hold music, voicemail,
recording rules and destination. **35 of 47 live numbers carry a `user_uuid`.**
Four of five companies that declared a main number declared one belonging to a
person. The guard written to prevent this **excludes the very numbers it was
meant to protect**, because it runs after the damage.

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **C1** | **Per-company role trees**, seeded from the predefined set, then make the seven roles distinct. **Gates C2 and C5** | Two companies' role trees can differ. Control: today all 4 rows are `PREDEFINED`. Then AGENT and MANAGER differ in a leaf that changes behaviour |
| **C2** | Attach Supervisor and Contact Center Admin to queue membership, monitoring, analytics, recordings, agent availability and admin controls | A Supervisor of queue A gets **403** on queue B's monitoring, analytics and recordings. Control: queue A returns 200 |
| **C3** | Enforce admin location scope **server-side** — it is stored; enforcement is unproven | A location-scoped admin gets **403** for another location. Control: their own returns 200 |
| **C4** | Test an Office Policy save end to end and fix whatever is still wrong | A row that **survives** (control: binlog shows an insert with no rollback), and the switch log shows the policy resolved **at least once** — 0 today |
| **C5** | Implement default, lock and required-value as three things, per feature, with the cascade. **Include the lock-with-no-value case** | Three tests, three results: value without lock is overridable; lock with value is not; lock with no value freezes each person where they are |
| **C6** | Split Departments (ring groups) from Contact Centres (call queues) in the model and the UI | Supervisor cannot be assigned to a Department. Control: it can be assigned to a Contact Centre |
| **C7** | Guard the delete so it nulls **ownership only**, never routing. Run the protective guard **before** the blanket update | Delete a number-owning user in a **disposable company**; hours, greeting, voicemail and destination survive. Control: they do not today |
| **C8** | **Main Line: recommended out of version one.** C7 removes the data-loss risk that made it urgent. It is half-built — ownership rules and 55 assertions exist; the table, the API, the deletion guard and the screen do not | Either an end-to-end main-line call, or a written deferral **plus proof the branch is not in the release** |
| **C9** | The audit trail records successes only, and has **no outcome column** (control: 13 columns). Add it | A refused action appears with a failure outcome. Control: today it logged **0** rows against 661 redirects |

**Day 5:** C1 first, then C2, C3, **C7** (live data loss, and cheap).
**Day 9:** C4, C5, C6, C9. C8 is a decision.

### Do not

- **Do not rebuild the contact-centre data model.** It exists and is deployed.
  Rebuilding it would consume the whole ten days.
- **Do not rebuild `decideRoleChange`.**
- **Do not change "apply to everyone".** Applying a setting without locking it
  reaches only people who never chose — the owner has confirmed that is correct
  and it matches the reference product. Three tests protect it. **Leave them
  alone.** What is missing is the lock, which is C5.
- Do not touch billing permissions — Section 3, item S7.

---

# SECTION 7 — Cloud PBX and WebRTC calling

**Team:** VoIP engineers who know FreeSWITCH and Kamailio, 2 people · **Full brief:** `PART-07-pbx-webrtc.md`

**Goal:** every call control a customer can see is obeyed by the switch — and
where it is not, the screen says so honestly.

### What already works — do NOT rebuild any of this

The record here has been **wrong more often than right**. Every one of these was
written down as broken and then disproven with a control:

| Reported broken | The correction |
|---|---|
| The 8 "dropped" queue settings | **Wrong.** Callback with return call, place-in-line, expected wait — all real |
| Away dates / after-hours action | **Wrong — a naming false negative.** The Go struct renames the field |
| Nine company rules the switch ignores | **Wrong. All nine ARE read**, each with a named file and line |
| Country blocking stops no call | **Wrong. LIVE VERIFIED** — it is enforced on the outbound path |
| Agent states are fake | **Real.** A commit renamed **one of two columns** and has been misread ever since |
| The four dialler timers; hard-coded 30s waits | **Real settings, and the hard-coded waits are gone** |
| Skills routing uses stale ratings | **Wrong. The write exists end to end** |
| campaign-api at 100% CPU, 260 restarts | **Not real.** 6.4% CPU, **0 unstable restarts** |
| Recordings not reaching storage | **Not real.** 666 uploaded and linked in 14 days |

**Search by behaviour, never by service name.**

### What is genuinely open

| Build | The test that proves it |
|---|---|
| **V1 — live-verify what is already deployed.** Ring strategy (deployed 20 Sep) and the user's own recording choice (deployed 20 Sep) have **never been proven on a real call.** Cheapest high-value work here | Five ring strategies produce **five different behaviours** in `fs_cli` — control: three of five behave identically today. And a user who chose "do not record" is not recorded in a company that records by default |
| **V2 — the Recording badge cannot tell the truth**, which is why the owner believed the recording fix had failed. Two faults stacked: the console dropped half the logic, and the "correct" control it was compared against reads the user setting **alone** and never the company rule | The badge matches the switch in all four combinations. Control: today it is wrong in at least two |
| **V3 — "hold callers when no one is on duty" does nothing.** Its consumers feed a FreeSWITCH module that **is not loaded** (`module_exists` → false). A patch exists — review it, do not assume it is right | Call a queue with zero agents on duty: hold treatment, not a hangup |
| **V4 — campaign numbers are routed but never released.** The routing works; nothing releases it | The number is reusable by the next campaign. Control: show the before state |
| **V5 — the config service has no concept of a skill.** `skill` appears **0** times in the running binary and its source, control `func ` **57**, so the caller's skill suffix is dropped. **The source is `fs-configuration-api`, not `-manager`** — two earlier searches failed on the name | Non-zero `skill` count in the rebuilt binary (control: `func ` unchanged), and a skill-routed call reaches the right agent |
| **V6 — nobody knows which command creates callee-leg-named recordings.** One candidate provably never runs (0 of 232 lines); another is never invoked | The named command, in the log, for one traced call. **Until then it stays UNVERIFIED — say so rather than guessing** |
| **V7 — desk phones and WebRTC both work for a new customer**: provisioning, registration through Kamailio, audio both ways, hold, transfer, DTMF | Section 4's manual script passes on a real handset and in a browser, **host named** |
| **V8 — emergency calling. No longer a launch blocker** (owner's decision), but still an hour's work | A written answer: where does the call go, what address is presented, what does the caller hear |
| **V9 — 107 recordings under 4,096 bytes (~0.13s) were discarded in 14 days.** Deliberate and correct behaviour — but nobody has told the owner | An owner decision recorded |

**Day 5:** V1, V2, V3, V7. **V1 first.** **Day 9:** V4, V5, V8, V9. V6 can slip.

**Out of version one:** skills routing beyond V5, advanced call flows, any
FreeSWITCH upgrade. Say no and put them in phase two.

### Do not

- **Do not restore FreeSWITCH without Kamailio.** FreeSWITCH listens only on
  `127.0.0.1`. A rebuild that skips Kamailio produces a switch no phone can reach.
- **Do not deploy.** The owner's developer performs every deploy.
- **Real calls cost real money and reach real phones.** DIDs are genuinely billed
  — 11 nightly. Agree a test number and a budget with the owner before load testing.

---

# SECTION 8 — Outbound campaigns, the dialler, and compliance

**Team:** VoIP + contact-centre engineers, plus someone who knows telecom compliance, 2–3 people
**Full brief:** `PART-08-campaigns-compliance.md`
**Item M1 is a legal blocker. Start with it.**

**Goal:** a customer can run an outbound campaign that dials, records the
outcome, reports honestly, and does not break the law.

### The one thing that must be fixed before launch

**The live SMS bundle handles no STOP, no START and no HELP.** In the United
States that has been a legal requirement since April 2026.

Evidence with controls: the opt-out functions appear **0** times in the live
bundle; controls, a known repository class appears **6** times and an invented
string **0**. The live bundle is dated **13 August**.

**The code exists.** It was rescued on 20 September to branch
`compliance/sms-stop-start-help-20260920`, plus a verified git bundle handed to
the owner. It is **untested, unreviewed and undeployed.**

**The four files must never ship split.** A partial opt-out implementation is
worse than none — it claims a capability it does not have.

One good thing: the registration honestly declared opt-out as **false**, so **the
registry was not misled.** This is closing a gap, not correcting a false statement.

### What already works — do not rebuild

`campaign-api` is healthy: **6.4% CPU, 0 unstable restarts**. The four dialler
timers are real and the hard-coded 30-second waits are gone. Agent states are
real. Skills routing writes ratings end to end. The admin guard on campaign
routes has been live since **9 September** — there is nothing to deploy for it.

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **M1** | **Deploy SMS STOP / START / HELP.** Review, test, ship — **all four files together** | Send STOP from a real handset: correct reply, number opted out, a later send **refused**. START re-subscribes, HELP replies. Control: the opt-out function count goes from **0** to non-zero; the known class still **6** |
| **M2** | Update the 10DLC registration to declare opt-out **true** — **after M1 is live, not before** | The registry shows the updated declaration, dated after M1's deploy |
| **M3** | **Do-Not-Call enforcement.** 45 files mention DNC; whether it is enforced is unknown | A DNC number in a campaign is **never dialled**. Control: a non-DNC number in the same campaign is |
| **M4** | **Calling windows** — no dialling outside permitted local hours for the called number | A campaign outside the window places **zero** calls and says why. Control: inside the window it dials |
| **M5** | **Abandonment rate** — measure, display, cap | Visible per campaign; a cap slows or stops dialling. Control: raise the cap and the same campaign dials faster |
| **M6** | **Consent evidence** — 29 files mention consent. Prove what is stored and whether it can be produced on demand | For one contact: the record, its source, its timestamp, retrievable through the product |
| **M7** | Two silent data losses in dispositions — one **fixed but not deployed**, one still open | A disposition written today carries both fields. Control: one written before carries neither |
| **M8** | **Wrap-up time is not recorded anywhere on the platform.** Four candidate stores checked, each with a control | Wrap-up time appears for a real agent on a real call |
| **M9** | Three dead reports: dispositions, wrap-up codes, and call-script answers. **The last one is live in the API with 16 hits and no gateway line** — control: an invented route → 0 | Each returns non-zero rows for a campaign that has run. Control: an invented report name still 404s |
| **M10** | **STIR/SHAKEN attestation** — find out what outbound calls carry today. `stir` appears in 3 files, `shaken` in **0**. **That zero may be a naming false negative — run a control** | A written answer naming the attestation level and the carrier, or a written statement that it is not implemented |

**Day 5: M1 first, alone if necessary.** Then M3, M7, M9.
**Day 9:** M2, M4, M5, M8.
**Investigate and report by Day 3, do not build:** M6, M10. Both may be fine;
both may be blockers. The owner needs time to react.

### Do not

- **Do not ship M1's four files separately.**
- **Do not act on the original proposed disposition fix** — uncommenting those
  lines would have broken the API. They are not the routes switched off.
- **Do not rebuild the dialler timers, agent states or skills ratings.**
- **Send SMS and place calls only to numbers agreed with the owner.** They reach
  real handsets and cost real money.
- **Have a compliance professional confirm the requirements for your actual
  markets.** This section is written from the audit record and general US
  requirements. Nobody on this project is a compliance professional.

---

# SECTION 9 — Billing, plans, metering and payments

**Team:** Full-stack with real payments experience, 2–3 people · **Full brief:** `PART-09-billing.md`
**This is the section that decides whether the product earns money.**

**Goal:** a customer picks a plan, pays, uses it, is charged correctly for what
they use beyond it, gets a readable invoice, and cannot run up a bill after
their plan expires.

### Already decided — do not reopen

| | Starter | Growth | Scale |
|---|---|---|---|
| Price / month | **$30** | **$40** | **$50** |
| USA minutes | 5,000 | 5,000 | 5,000 |
| SMS / MMS | 20 | 40 | 80 |
| AI voice minutes / replies | 20 | 40 | 80 |
| Recording storage | 5 GB | 10 GB | 20 GB |

**Anniversary billing** — each customer renews on the date they joined, which is
what the code already does. A fixed monthly date was considered and dropped: no
cron change, no February problem, no pro-rating. **No rollover.**

**"Unlimited" already exists** as a threshold constant, with a meter beside it
distinguishing unknown / unlimited / none / metered — and **"unknown" is
deliberately not "none".** Do not reinvent either.

**The four rules of the meter:**
1. Usage inside the plan's country list draws on the allowance.
2. When exhausted, further usage is charged **per unit from the wallet** and
   writes a deduction row.
3. **Anything outside the country list comes from the wallet from the first
   unit.** International is never covered by an allowance.
4. **When the plan expires, everything stops** — calls in and out, SMS, MMS, AI.

**Rule 3 protects the business.** "5,000 US minutes" becomes "5,000 minutes to
anywhere" the moment the country list is wrong, and that is how a telecom product
loses money overnight.

### What exists today

**The plans are data. The meter is the work.**

| Piece | State |
|---|---|
| **Storage** | ✅ **Complete** — allowance, overage, counter, purchasable extra, renewal, warning. **This is your template** |
| Call minutes | Counted, but **never compared** to the allowance |
| SMS / MMS | ❌ **Not counted at all** |
| AI voice / replies | ❌ **Not counted.** A wallet check exists but reads the wallet, not the allowance |
| Allowance → wallet switch | ❌ **Does not exist** |
| Deduction rows | The type exists in the schema. **Nothing writes one** |
| Expiry stops calls | ❓ Unknown. The rating service's source is now **found** |

**Far more API exists than the screens use:** card list/add/set-default/delete,
charge, invoice list, rate lookup, tax calculation, pro-rated cost, extra storage
— **and almost none of it is on a screen.** Several billing pages can be finished
without waiting for the meter. **Tax is calculated server-side**, not only by the
payment provider.

**Two traps that have already caused bugs.** `card_id` means two different
things: delete and set-default resolve the **column**, every other card endpoint
resolves the **uuid**. And **auto top-up and every renewal require a primary card
and give up silently without one.**

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **P0** | 🔴 **Protect the live Stripe account, then prove one real charge.** (a) every non-production environment uses test keys; (b) the live key never leaves 181; (c) **one** real charge, refunded immediately, owner present | (a) every non-production key starts `pk_test_`, **control: production starts `pk_live_`**; (b) no Stripe key in any repo's `.env` history; (c) the charge **and its refund** both appear, named in the handover |
| **P1** | **Usage counters** — SMS, MMS, AI minutes, AI replies, per company per period. Copy the storage meter | Send one SMS: counter goes *n* → *n+1*. Control: a failed send does not increment |
| **P2** | **The allowance-to-wallet switch** | Exhaust a 20-SMS allowance on a disposable company, send one more: a deduction row appears with the right amount. Control: the 20th writes none |
| **P3** | **Prove rule 3** — international draws from the wallet from the first unit | One SMS to a non-US number with the allowance untouched: a deduction row appears and **the allowance is unchanged.** The most valuable test here |
| **P4** | **Confirm expiry blocks everything** | Expire a **disposable company named in advance**; a call, an SMS and an AI reply all refuse, and the switch log on 181 says why. Control: all three succeed before expiry |
| **P5** | **Credit & payment screen** — the largest gap and the most complete API. The screen a customer needs when their balance is low | List, add, set-default, delete a card; top up. **Mind the `card_id` trap.** Control: a card added here is chargeable by the renewal job |
| **P6** | **Auto top-up fails silently without a primary card.** Make the failure visible | With no primary card the customer is **told**. Control: with one, top-up runs |
| **P7** | **Invoices** with **tax broken out** using the existing tax endpoint | An invoice renders with line items and a tax line matching what the endpoint returns |
| **P8** | **Licences & resources** — seats, numbers, storage, already on the records | The screen matches the database. Control: buy a number and it changes |
| **P9** | **Rate lookup on screen** — it exists and nothing shows it | A customer sees what a destination costs before calling it |
| **P10** | **Dunning** — retry schedule, notification, what stops working when | A deliberately failing card produces a retry, an email and a recorded state. Control: a working card produces none |

**Day 1: P0(a) and P0(b)** — hours, not days, and they protect a live payment
account from twenty-five new people.
**Day 5:** P1, P2, P3, P5. **Without P1–P3 the plans are decoration** — a
customer on a 20-SMS plan could send 20,000 and nothing would notice.
**Day 9:** P4, P6, P7, P10. **Cheap if time allows:** P8, P9.

### Do not

- **Do not charge a real card to test.** The key is **live**. The only real
  charge before 1 October is P0(c), with the owner present.
- Do not change the billing cycle, reinvent the unlimited threshold or the
  allowance meter, or rebuild the storage meter — it is your template.
- **Say in your handover which brand row you tested against.** `website_settings`
  holds one Stripe account per brand; a payment in the wrong one is easy to cause
  and slow to unpick.

### ⚠️ Item zero, before any migration

The billing specification says its column names were verified **on `mcm-new`** —
which is the **retired host**. Five findings evidenced there have already had to
be thrown away on this project. **Re-verify every column name against 181, with a
control, before writing a single migration.** One hour.

---

# SECTION 10 — AI, reporting and CRM integrations

**Team:** Full-stack with data and integration experience, 2–3 people · **Full brief:** `PART-10-ai-reporting-crm.md`

**Goal:** every report shows a real number or honestly says why it cannot, the
chatbot and AI receptionist work for a new customer out of the box, and a
customer's calls appear in their CRM.

### Reporting — one root cause behind most of it

**The call-record ingest throws the queue agent away.** The merge that builds a
call record drops the queue-agent association, so every report asking "which
agent handled this queue call" gets nothing.

**Three separate "broken report" findings are all this one bug:** occupancy is
wrong; the agent report is **blind to queue calls** for the identical reason —
it already reads call history and already fills time-on-call, it simply never
sees queue calls; and wrap-up time is recorded nowhere at all.

**Fix the ingest first.** The agent report may close for free. **Do not build
three workarounds.**

**Two reports refuse for reasons that stopped being true** — they decline on "no
skills model" and "no WFM schedules", and **both now exist and are live.**
Removing the refusals is small — but **prove the underlying data is real first.
A report returning confident zeros is worse than one that refuses.**

### AI — what exists

A real surface, not a stub: knowledge base, AI agents, AI receptionist, chatbot
agents, a playground, AI settings, transcription and voicemail transcription.

**`ai-central-consumer`** verifies an HMAC signature and a consumer header,
validates tenant, aggregate, event and **monotonic version** contracts, reads the
authoritative owner and **rejects an event if the owner is behind or disagrees at
the same version**, and stores only an integrity receipt. **This is careful work
— do not weaken it.**

**Check first: `unified3-ai-service` has no git remote.** 27 TypeScript files on
exactly one disk. Section 1 item R3 pushes it. **Confirm that before changing a
line of it.**

**The AI allowances are not counted.** AI minutes and replies are on every plan
and nothing counts them. Section 9 owns the meter; **you own making the AI
services call it.** Without that, the AI allowances on all three plans are
decoration.

### CRM — more exists than you would expect

A maintained integration API (latest commit **19 September**, restoring Zoho
datacentre support and contact dedupe), a CRM list and configuration screen, a
widget shell with **adapters for Zoho and HubSpot**, and a dedicated **HubSpot
dialler** with its own bridge. **This is finish-and-prove-two, not build.**

**The owner has decided: a colleague may not see or disconnect another person's
CRM integration.** Note the sting — **the real hole was a write, not a read, and
it crossed tenants.** A locked-down read does not mean a locked-down write.

### The work

| ID | Build | The test that proves it |
|---|---|---|
| **X1** | Fix the ingest so it keeps the queue-agent association | A queue call today appears in call history **with its agent**. Control: one from before the fix has none |
| **X2** | Re-test the agent report after X1; close both if they now see queue calls | Non-zero time-on-call for an agent who took only queue calls. Control: zero today while direct calls show correctly |
| **X3** | Remove the two stale refusals — **only after proving the data is real** | Each returns real rows. Control: an agent with no skills still produces an honest empty result, not a fabricated one |
| **X4** | **Audit every report** and label it: real / partly real / refuses honestly / **lies.** The last is the only emergency | A table, one row per report, **published Day 3.** Anything in the "lies" column is fixed or labelled before launch |
| **X5** | Make the AI services call Section 9's meter | One AI reply moves the counter. Control: a failed reply does not |
| **X6** | Prove the AI receptionist and chatbot work for a **brand-new company** with no manual setup | A company created through public sign-up gets a working AI receptionist following only on-screen instructions |
| **X7** | **Two CRMs for version one — recommended HubSpot and Zoho**, because both have adapters and HubSpot has a dialler. Defer the rest and label them honestly | For each: connect, make a call, the call appears against the right contact. Click-to-call from the CRM works. Control: a disconnected integration writes nothing |
| **X8** | **Re-test the CRM write path across tenants** | A user in company A cannot write to, modify or disconnect company B's CRM connection. Control: they can still manage their own |
| **X9** | Label every AI and CRM control that is not active yet, **reusing the existing pattern** | No screen promises something the backend cannot do |

**Day 5:** X1, **X4**, X7. **X4 is the cheapest and most valuable** — knowing
which reports lie is worth more than fixing any one of them.
**Day 9:** X2, X3, X5, X8, X9. X6 waits on Section 5's provisioning.

**Out of version one:** custom report builder, scheduled report delivery, AI
model tuning, any CRM beyond the two chosen.

### Do not

- **Do not touch `unified3-ai-service` until R3 is confirmed.** It is on one disk.
- **Do not weaken `ai-central-consumer`'s checks.**
- **Do not make a report return a confident zero where it currently refuses.** A
  refusal is honest; a fabricated zero is a defect that will be believed.
- Do not build a second honesty-label pattern.

---

# What this plan does not cover, and may get wrong

Stated plainly so nobody treats this document as more certain than it is.

- **Nothing here was re-tested on 21 September.** Every measurement is quoted
  from the programme board, the platform map and the audit documents on 215, with
  its original control and date. The newest are 20 September; some are 18
  September. **Re-run anything you are about to depend on, with a control.**
- **The board's own states are mixed** — 35 rows OPEN, **17 CLAIMED** (a builder
  says done, nobody retested), 14 CONFIRMED. Several items above rest on CLAIMED
  rows and may be incomplete.
- **Nobody has run the application for this plan.** It is read from the
  repository and the records, not from clicking screens.
- **Sections 5 and 10 are the least researched.** Superadmin and the AI/reporting
  surface have had less audit attention, which is why both open with an audit
  item rather than a build item. Expect those audits to change their sections.
- **Team capacity is a guess.** "Six useful days out of ten" is judgement, not
  measurement.
- **Compliance content is not professional advice.** Have a lawyer and a
  compliance professional confirm the requirements for your actual markets.
