# Platform account — what was built, and what you decide now

**22 September 2026.** Plain English. For the owner. Everything below is built
and tested on server 215. **Nothing is deployed, and nothing has reached
customers.** The independent audit is running; its result goes in
`docs/PA-AUDIT-2026-09-22.md` and on the board.

## What you asked for, and what exists now

You gave me the platform-account pack and said: build all of it, audit it, then
deploy only with your approval. Ten lanes were built, one builder each, each in
its own repo or branch, and every one is backed up on GitHub
(`build/platform-account-20260921`, folder `backend-patches/platform-account/`).

| # | In plain words | Builder's status | Backed up |
|---|---|---|---|
| PA-1 | A new staff service: who works for us, what each may do, where, with a tamper-evident record of everything they did, second-approver rules and governed "log in as the customer" | TESTED, 204 tests | yes |
| PA-2 | The gate in front of the existing admin API (127 routes) that asks the new staff service before every action; the open route closed; the double-charging refill fixed | TESTED, 75 tests | yes |
| PA-3 | The phone switch refuses calls from suspended, restricted or empty-wallet companies, and treats emergency numbers first and never refuses them | TESTED, 151 tests | yes |
| PA-4 | The two metering scripts that price every call are now in a real repository (first commit identical to the live files), and keep the carrier, meter inbound calls and messages, record cost, and can charge a wallet — all switched off | TESTED, 33 tests | yes |
| PA-5 | The reconciliation table: 633 items of unfinished work, each marked live / not live / unknown | CLAIMED | yes |
| PA-6 | Rate cards and plans with dated, unchangeable versions; bulk rate import with a dry-run; buy-side cards; the AI price book; margin that admits when it cannot be known | TESTED, 141 tests | yes |
| PA-7 | Real invoices, a payment ladder for customers who do not pay, credits with approval, and revenue figures with the formulas written down | TESTED, 74 tests | yes |
| PA-8 | Reports built from rolled-up facts (never a live sweep of 83 databases), a support console, toll-fraud alerts, compliance records, and a provisioning state machine | TESTED, 227 tests | yes |
| PA-9 | 26 new console screens plus the three console defects fixed | TESTED, 531 checks, **not seen in a browser yet** | yes |
| PA-10 | The security, load and stress harness, run on 215 | TESTED; findings below | yes |

Together: 714 tests on the merged staff service, 9 proof scripts with controls
all passing, plus 75 + 151 + 33 + 531 in the other repos.

## Four things I found that you should know regardless of this build

1. **This platform cannot route a real emergency call today.** Five separate
   blockers; two are fixed in code, one needs a carrier contract and registered
   addresses and cannot be fixed by software. Detail in
   `backend-patches/platform-account/pa3-delivery/OUTSTANDING.md`.
2. **The call router that actually runs is a Python script, not the Go service in
   the repo.** It is now under version control (`dialplan-router`). Ordinary
   handset calls never ask about plan, rate or balance today.
3. **43 backup copies of `.env` files on 181 are readable by any user on that
   machine**, including carrier-key backups. Contents were never opened.
4. **A managed-database admin password is committed in the GitHub repos** on 563
   branches. The repos are private. That database host no longer resolves, so
   it was probably deleted; please confirm in your hosting console, and change
   the password if the cluster still exists.

## Decisions — please answer each with a yes, a no, or a value

**A. On the live server (181). Nothing here has been done.**

| # | What | Recommendation |
|---|---|---|
| A1 | Make the 43 `.env` backup files readable by root only. Permissions only. | **Yes, now.** |
| A2 | Confirm the managed MongoDB cluster is deleted; if not, change its password. | Yes |
| A3 | All other 181 changes (new database, new columns, new service, the gate, the router, the console) wait for the audit and come back to you one at a time. | Yes |

**B. How the platform behaves**

| # | Decision | Recommendation |
|---|---|---|
| B1 | A company's status is the most severe of the holds standing (dunning, fraud, human) so lifting one never lifts another | **Accept** |
| B2 | Rounding: bill per whole minute, rounded up (a 62-second call = 2 minutes) | Accept as the default; printed on every invoice |
| B3 | Is metered voice part of the revenue model? Seven weeks produced $27.16 | Decide after buy rates exist; nothing depends on it yet |
| B4 | Who supplies the carrier buy rates, and when | You name the person; no margin exists until then |
| B5 | Invoice numbers `INV-<org>-<year>-<counter>`, gapless, due 14 days after issue | Accept |
| B6 | Dunning steps: remind +3 days, warn +7, restrict outbound +14, suspend +21; stays in watch-only mode | Accept the steps; keep watch-only until a month of watch logs is read |
| B7 | A single approver may issue a credit up to $50; above that, two people | Accept |
| B8 | Tax: invoices reuse the last recorded rate; with none, the invoice says "tax not configured" | Accept until a tax source is chosen |
| B9 | Automatic restriction of a company on a toll-fraud burst — off everywhere | Keep off for one month of alerts, then switch on `burst_high_cost` only |
| B10 | An internal call counts as one call, not two | Accept |
| B11 | The "change plan" route in the old console now always needs a second approver, even for you, because it cannot tell if the price rises. The new console's migration tool does this properly | Accept; retire the old route when the new console is deployed |
| B12 | The open route `get-meta-data` stays public (the customer app needs it before login) with two sensitive fields removed | Accept; this deviates from the pack's wording |

**C. Data**

| # | Decision | Recommendation |
|---|---|---|
| C1 | The 11 leftover databases from companies deleted on 8 September | List kept; drop only after a backup is taken and you say so |
| C2 | One live customer's database (`mcm_1789647117826`, signed up 17 September) is missing two settings tables, because that migration exists on 215 and not on 181 | Apply the migration to that one database at deploy time, after backup |
| C3 | The named disposable company for the real-call proof: "Unified Testing 345" (1 user, 0 numbers) | Confirm |
| C4 | Break-glass holders: two named people, you alerted on every use | Name them |

**D. Things that stay switched off until you say otherwise**

Charging wallets · the dunning ladder acting · fraud auto-restrict · company
purge and data erasure (dry-run only) · the provisioning executor · every new
timer · any email or payment-provider call.

## Update, 22 September afternoon — the audit and the fix round

The independent audit confirmed four lanes on staging (PA-1, PA-5, PA-6, PA-8)
and sent six back with reproduced defects. Every defect was fixed by the lane
that owned the file, with a regression test each, and a re-audit is running.
Three things the fix round established:

- **The metering leak is smaller than it first looked.** The live meter on 181
  has **0 unmetered billable calls** since 3 August (control: 6,107 correctly
  metered). The mirror problem is real but harmless to money: **113 ledger rows
  across 11 companies** price calls that were later hidden as child legs or
  voicemail; their total is **$0.00** and none was ever charged. They inflated
  call counts and consumed allowance. The meter now voids such rows, never
  deletes them, and restores them if the call becomes billable again.
- **Your developer deployed the customer-account release to 181 today** (default-api
  reloaded 14:15:56). The three files our admin gate anchors on are unchanged
  after it, re-measured. Our patcher refuses to run on an unexpected file, so a
  later change cannot be overwritten silently. We stay off 181 until you say go.
- **The switch enforcement now really has a watch-only mode in all three
  components** (the first version only had it in the router). Default is
  watch-only: it logs what it would refuse and refuses nothing. Emergency
  handling is outside that switch and always on.

## Re-audit result, 22 September evening

**Eight of ten lanes are CONFIRMED on staging** (PA-1, PA-3, PA-5, PA-6, PA-7,
PA-8, PA-9, PA-10). Two stay open — not because their fixes failed (the auditor
reproduced every fix with a control) but because retesting found one new
defect in each:

- **PA-2 (admin gate):** the live admin API mounts the site routes twice, so the
  gate refuses to start against the real router. Being fixed now.
- **PA-4 (metering):** the meter skips companies that were deleted, so 35 real
  calls from 4 companies deleted on 8 September were never priced. Being fixed
  now: a deleted company's calls are metered like anyone else's.

Two more secrets were found in this repository's own history (since 3 Sep):
the Kamailio database password in `backend-patches/switch-live/etc/kamailio/kamailio.cfg`
and the managed-MongoDB URL already listed under A2. **Add A4: change the
Kamailio database password on 181** (it runs the public SIP edge). The five
build repos are clean over their full history.

Still true: emergency calling does not work on 181 today; nothing is deployed;
the three new repositories exist only on 215 plus the bundles on GitHub.

## Final audit result, 22 September night

**All ten lanes are CONFIRMED on staging (server 215).** PA-2 and PA-4 cleared
their re-audits with the auditor's own fixtures and controls. Full evidence:
`docs/PA-AUDIT-2026-09-22.md`; states and evidence on `docs/PROGRAM-BOARD.md`.

"Confirmed on staging" means: an independent auditor reproduced every proof,
with its control, from the real files at the real commit, on throwaway
databases on 215. It does **not** mean deployed, and it does not mean proven on
the live system. That comes only after your approvals, one step at a time.

What is ready for you now: **A1** — the script is written, its check has run on
181 (43 files found, control passed, nothing changed). Say yes and I run it.

## 23 September — brought level with `main`; still all ten confirmed

The shared code branch `main` had moved on, so `main` was merged **into** the
platform-account branch (no history rewriting, so every audited commit keeps
its identity). Three pricing files conflicted; none belonged to this programme;
all now match `main`, and the branch builds cleanly. The auditor re-ran the two
lanes that live in this repository after the merge: **PA-5 and PA-10 stay
CONFIRMED**, no new harness failure. The other eight lanes live in other
repositories whose confirmed commits did not change.

Three housekeeping facts: (1) a programme orchestrator session now sequences
Sections 5–8 and routes deploy approvals — your answers to A1–C4 go through it;
(2) a different session added three "charge-ledger option A" commits to the
metering repository this morning, after the confirmed commit — they are
**unaudited** and not part of this plan; (3) the exact deploy commands are now
written out, one host and one rollback per line, none run:
`backend-patches/platform-account/deploy-steps/DEPLOY-COMMANDS.md`.

## 23 September, later — the branch to hand over

The branch this programme was built on turned out to carry other work from the
branch it was cut from on 21 September, including one commit that deletes 176
files the shared code still has. So the handover is now a **clean branch**,
`build/platform-account-clean-20260923`: the shared code plus only this
programme's own files. The shared code's own quality gate passes on it. The
older branch stays on GitHub as the audit trail and must not be merged.

## 23 September, evening — final audit state

**All ten lanes are CONFIRMED on staging, on the clean branch.** Two rows were
sent back once more during the day (a rollback edge case, a hard-coded path),
fixed at source, and re-confirmed by the auditor with full reproductions.

One live fact to know: the admin API on 181 was hand-patched again at 07:47
today (new SMS/SMPP routes). Our gate patcher refuses to run on a file it was
not proven on, so before its deploy step it must be re-proven against that
day's live file; that is now step D0 in the deploy commands, and it means the
gate's route list needs those new routes given permission keys first.

## 23 September, night — paused on your instruction

The programme is paused on budget, not cancelled. Everything is pushed; nothing of
it exists only on one disk. **A1 is done**: the orchestrator ran it with your
approval and I re-checked read-only — zero readable backup files remain.

Your answers were recorded from the orchestrator's relay: the recommended block
accepted, B3 deferred, A4 to be done alone after the switch is healthy, the eleven
leftover databases dumped and verified before any drop. Still owed by you: B4
(who supplies buy rates), C4 (two break-glass holders), A2 (hosting console
check), C3 (confirm the disposable company).

One correction to the deploy plan from the charging audit: the metering step now
installs exactly the confirmed commit, and "charging is off" is spelled out as three
conditions (no timer, no two-person charge row, nobody running the script with
`--apply`) — the off setting on its own is not enough.

## 24 September — where it stands after the deploy rehearsal

The rehearsal of the deploy steps on a throwaway copy found the most important
defect of the whole programme: under the exact database permissions the deploy
prescribes, the staff service's audit log wrote nothing, silently, and its own
checker said "intact" over an empty table. That is fixed: a request whose audit
row cannot be written is now refused, and the tests run as the real service
user. An independent auditor reproduced the original failure and the fix
(PA-1 is confirmed again). The same care was applied to the admin gate, where
two smaller defects of the same kind were found and fixed (a swallowed audit
failure; a permission list silently truncated for large roles such as yours).

What is still owed before D1: an independent run of those two gate fixes. The
only model tier left under the account's budget verified them by reading the
code, twice, which is not the standard this programme holds; the rows are
marked CLAIMED, not CONFIRMED, and the orchestrator has been asked whether to
wait for the 27 September reset or accept the builder's own test runs.

Nothing is deployed beyond A1. Still owed from you: B4, C4, A2, C3.

## 24 September, evening

A third gate fix is built: the gate now reaches its own control database through
a restricted login of its own, so its audit records really are append-only,
not just designed to be. It waits for the same independent audit as the other
two gate fixes, after the 27 September budget reset. One backup caveat, stated
plainly: the gate branch's full history has grown too large for GitHub, so
GitHub holds an exact snapshot of its current code, and the commit-by-commit
history is on 215 only until it can be pushed to Bitbucket from a machine that
has the keys.

## 28 September — the live server moved

The platform moved to a new machine on 25 September (104.131.68.96). Every live
check in this programme up to 24 September was made on the old machine, which no
longer serves anything. I re-checked the new one today, read-only:

- **Still true there:** the metering scripts are exactly the ones in our repository;
  the database moved with its data; nothing of this programme is deployed.
- **Not true any more:** two of the three files our admin-gate patch pins were
  changed today by other work, and the call router changed again. Our patchers
  refuse to run on files they were not proven against, which is the point of the
  pins; both re-anchors must be redone against the new machine before any deploy.
- **A1 has to be done again:** the secret-backup permissions fix was applied to the
  old machine; the new one has 42 readable backup files. Same script, one more yes.

The deploy plan now names the new machine everywhere. Nothing is deployed.

### The one thing to do first on the new server

Since the move on 25 September, calls are being recorded but **not priced**: the
rating meter's timer was never switched on on the new machine, so the last priced
call is from 24 September at 14:35. The scripts are in place and correct; the fix
is one command by your developer to enable the timer, and the meter will catch up
from where it stopped. I have not done it: it is a change to the live machine and
that is your call. It matters because the pack's rule for ever switching charging
on is "a week of the ledger read against real calls", and that week has a gap now.

Two other things seen on the new machine, for your developer: the rates service
now listens on every network interface instead of only locally; and the platform
map in the repository has been updated with today's checks so nobody measures the
old machine again. The permissions fix (A1) also needs re-applying here: 42 files.

### Two things I owe you from today, 28 September

**A mistake of mine.** While reading configuration names on the new server, one of
my commands printed most of the value of an internal password-like token (the one
the main API uses to talk to the security service) into my session transcript. My
masking was too narrow. Please have your developer rotate that token on the new
server, in both services, together with the other server changes. While there:
that token was made with an online tool in April 2025, contains a plain-text
password inside it, and passed its own expiry date in April 2026; the security
service does not check the expiry, so it still works, but it should be replaced.

**A correction.** Earlier today the message reached you that sign-up had been dead
for four days. The evidence does not support that. All 26 sign-up refusals fall in
one two-hour window on 25 September, a few hours after the new server started, and
9 more (a Redis connection error) in one hour on 26 September. Nothing since. The
accurate statement is: sign-up failed in two windows around the move, and no one has
tried since. Whether it works today can only be proved by one real sign-up, which is
a change and needs your yes.

**What I need from you:** your own words confirming the server moved on 25 September
(the auditor will not take my word for it, correctly); the token rotation above; A1
again on the new server; the metering timer and its cadence as one decision; and the
still-owed B4, C4, A2, C3.

### Later on 28 September

The inventory of what would break if the services were spread across several
machines is written (about 28 couplings; most break). Two things from it need you:
a second masking mistake, this time by the inventory worker, briefly showed a live
MySQL password and a MongoDB Atlas password in its own output; neither is in any
document, but please rotate both along with the token above. And two switch
services on the new machine connect to a remote managed database, which contradicts
what was measured on the old machine; please say which databases are the real ones.

### The admin gate, re-proven against the new server

The gate's remaining defect (a database lookup that failed under its own restricted
connection) is fixed with a test that proves the difference, and the gate is
re-anchored to the new server's files. One consequence for you: the double-charging
fix in the refill code (D-4) has been done independently by another team directly on
the new server, so ours is withdrawn from the patch. I had it read before asking you: it is
sound and does the same job as ours, so keep what is running. It has one weak
spot worth a follow-up (its lock and unlock can land on different database
connections, and a stuck lock would quietly stop all automatic top-ups until
that connection is recycled). The final gate audit came back with one more thing to fix: the shipped patch
scripts still named the file the other team had rewritten, so the check step
stops before writing anything (safe, but not deployable). I had repeated the
builder's claim that this was already handled; it was not. It is being fixed and
will be audited once more before I ask for your yes on D1.

### The admin gate is confirmed against the new server

The final audit passed, using exactly the scripts that would be run on the day:
the two-file patch applies, is repeat-safe, rolls back exactly, recovers from a
half-finished apply, and starts the admin API with all 160 routes guarded. The
gate is now ready for its deploy steps, which in the written order come after
your server queue (the three credential rotations, the metering timer and cadence,
A1 on the new server) and after the staff service and its database are installed
(sections B and C), since the gate cannot recognise anyone without them. Each of
those steps still needs your own typed yes here, one at a time.

## 29 September — what is actually dead on the new server

Three things, all read-only, all for your developer:

1. **The call-centre queues are empty because one service was never started** after the
   move (`fs-configuration-manager`). Everything else the configuration expects is running.
2. **The rates service is reachable from another server** on port 9004 with no firewall
   rule on the host, where the old server kept it local-only. Whether it is reachable
   from the whole internet depends on the hosting provider's own firewall, which
   nobody here can see; treat it as exposed until shown otherwise. One line fixes it.
3. **Four services still point at the old managed database**, which no longer exists
   (it does not resolve from the new server either). They should be repointed or the
   references removed. This also answers A2: that cluster is gone.

The move lost four things — a service's libraries, the metering timer, a database
address, and this unstarted service — and all four have now been found, so this is a
bounded list, not an open one. Open questions for the external team, not for now:
three services have restarted many times since the move (788, 314 and 48 times).

### Later on 29 September — the phone and campaign chains, file by file

I was wrong yesterday that the old cluster was the only outside database: the SMS service
also uses a managed MySQL at the hosting provider, and since the move it cannot reach it
(44 errors); the likely fix is adding the new server's address to that database's allowed
list in the provider console. Three services have a configuration file that disagrees with
what the running program is actually using — harmless until a restart re-reads the file, and
then a live fault; one of them would put the retired server's address into phone-call
headers. The unstarted queue service must have its database address fixed before anyone
starts it. Full table: `docs/CHAIN-TARGETS-2026-09-29.md`. Nothing changed by me.

## What happens next

1. The audit finishes and marks each row CONFIRMED (staging) or sends it back.
2. Anything sent back is fixed and re-audited.
3. You answer the decisions above.
4. Deployment, one approved step at a time, in the order already written in
   `pa3-delivery/DEPLOY-ORDER.md` and `platform-api/HANDOVER.md`, by your
   developer, with a rollback for each step.
5. The real-call proof on the disposable company, and the console checked in a
   real browser, before anything is called LIVE VERIFIED.
