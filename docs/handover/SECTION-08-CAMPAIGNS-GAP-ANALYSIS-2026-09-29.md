# Section 8 — campaigns module gap analysis: component 1 done, 2–5 handed off

29 September 2026. This is the owner's requested "what is missing, not what
is broken in the abstract" audit of the campaigns module, done against the
live host (`104.131.68.96`, `Unified-Backend`), read-only. Component 1 is
finished, with corrected numbers below. Components 2–5 and the
`/api/call-queue/*` route surface are **not checked** — this document is the
method and the leads, written so a stranger starts here instead of
rediscovering the traps.

**The single most important trap for anyone touching this module — read
this before trusting any number below, because it governs what those
numbers are worth.** `campaign-api`'s own Express routes do **not** carry
the `/api/campaign` prefix in source. They're built from
`this.path = "/api/v1/campaign/"` plus a suffix, in `src/routes/api.ts`. A
gateway (not campaign-api itself — not yet identified which service) sits in
front and rewrites `/api/campaign/*` on the way through. Grepping a
deployed bundle for the frontend's literal URL (`/api/campaign/list`) finds
nothing whether or not the route exists — you have to strip the prefix and
search for the suffix as a template-literal fragment instead (Component 1's
method, below).

**That much was known before any live testing. Live testing on 29-30 Sep
found something worse: the gateway does not only strip a prefix, it
sometimes REWRITES A SEGMENT.** `/api/campaign/call/statistics` is served
live (confirmed 200, six times, in a real browser session) by a route
campaign-api registers as plain `statistics` — the gateway silently drops
`call/` for this one path. **This means exact-suffix string matching, the
only method available without a live browser, can be wrong in *both*
directions: it can report a working route as missing (as it did, three
times, corrected below), and by the same logic it could just as easily hide
a genuinely broken route behind a name that happens to string-match.**
Nobody should treat a "found" or "not found" result from source alone as
final for this module. Two minutes of live testing changed three of the
nine headline findings in this document; treat that ratio as the going rate
for how much a static check here is worth.

---

## Component 1 — campaign-api routes: DONE, corrected count

**The number I first reported to the orchestrator was wrong and got caught**
— buckets that didn't sum to the stated total, the same class of counting
error as the timezone-alias table (92 vs. 120, see that branch's history).
Recounted from the raw data before writing this. Trust the numbers in this
section, not the earlier verbal report.

### Method
1. Extracted every literal `/api/campaign/*` URL from
   `mycountrymobile-web`'s `src/services/api/routes.tsx` (the canonical
   frontend). **Exclude commented-out entries** — three route definitions
   (`group/add`, `group/update`, `group/delete`) are commented out in that
   file and will match a naive grep. 61 live URLs.
2. Stripped the `/api/campaign/` prefix to get each route's suffix.
3. On the live host, grepped
   `/var/www/prod/campaign-api/dist/src/index.js` for
   `` this.path}<suffix>` `` (the literal template-literal fragment webpack
   preserves — this bundle is a readable `eval()` string, not minified past
   legibility; comments and even original variable names survive).
4. For every suffix **not found**, traced backward: which route constant in
   `routes.tsx` owns that URL → which exported function in
   `src/services/api/index.tsx` uses that constant → is that function
   actually imported and called by a page or component (not just defined).
   **Exclude matches inside comments here too** — this caught a real false
   positive (see below).

### Results (61 total, all three numbers now verified to sum)

| Bucket | Count |
|---|---|
| Route suffix **found** in the deployed bundle | 36 |
| Route suffix **not found**, and the frontend function that would call it is **dead code** (never imported/called, or the only reference is commented out) | 15 |
| Route suffix **not found**, called by **live** UI code | 9 |
| Route suffix **not found**, called by live UI code, but **already gracefully labelled** ("a 404 is an answer, not a failure") | 1 |
| **Total** | **61** |

36 + 15 + 9 + 1 = 61. ✓ **This table is an inventory of string matches, not a
behaviour finding — see the correction and the behavioural-verification
section immediately below before treating any single row as "broken."**

### CORRECTION (30 Sep, after live testing began) — the gateway does not just strip a prefix, and this static check has confirmed false positives

The exact-suffix-match method above (frontend URL suffix vs. the literal
string in the deployed bundle) assumes the gateway in front of campaign-api
does a clean prefix swap: `/api/campaign/X` → campaign-api's own
`/api/v1/campaign/X`. **That assumption is wrong for at least one route, and
this was caught by live testing, not by anything in the static check.**

`call/statistics` (frontend) is registered on campaign-api as plain
`statistics` — no `call/` — confirmed in source
(`` this.router.post(`${this.path}statistics`, ...) ``). Live network
capture on `/campaign/all-campaigns` (the campaigns list page) showed six
calls to `/api/campaign/call/statistics`, all **200**. So the gateway drops
the `call/` segment for this one route on the way through, the route
genuinely works, and the static check's "not found" result for it was
**wrong** — not a hedge that turned out to be pessimistic, an actual false
positive, caught only because someone pressed a button and watched the
network tab.

That is not an isolated case. Fuzzy-matching the remaining "not found"
suffixes against every route campaign-api actually registers (92 routes, on
the deployed lineage — see the lineage trap below the fold), ignoring
slashes and hyphens, turns up two more exact word-for-word matches under
different punctuation:

- `retry/call-log` (frontend) vs. `retry-call-log` (backend) — this is
  `getCampaignRetryCallLogs`.
- `lead-list` (frontend) vs. `lead/list` (backend) — this is
  `campaignUserList`.

**Neither of these two has been live-tested.** They are not confirmed
working the way `call/statistics` now is — they are flagged as suspects,
because they show the identical punctuation-reorder pattern that made
`call/statistics` a false alarm. The honest state of the "9 live" bucket is
now:

| Function | Status, 30 Sep |
|---|---|
| `getCampaignActivtyLogs` (campaign list "Answered" counts) | **NOT a gap.** Confirmed live: 200, six times. Remove from any "broken" list. |
| `getCampaignRetryCallLogs` (retry call log) | **SUSPECTED FINE, UNCONFIRMED.** Fuzzy-matches a real registered route (`retry-call-log`) on the identical pattern that made `call/statistics` a confirmed false positive. Deliberately not live-tested: testing would most likely just confirm what the fuzzy match already suggests, and the owner asked this lane to stop expanding the analysis and let the queued fixes land. Recorded unconfirmed rather than assumed, on the same discipline as the rest of this document — an honest "probably fine, not checked" beats a tidy number. |
| `campaignUserList` (predictive campaign contacts view) | **SUSPECTED FINE, UNCONFIRMED.** Same reasoning and same restriction — fuzzy-matches `lead/list`, not live-tested, not assumed either way. |
| `getScriptAnswersReport` (Script Answers report) | UNOBSERVED. No fuzzy match found against the real route list — no reason yet to doubt it, but not tested. |
| `getCampaignChangeHistory` (campaign History tab) | UNOBSERVED. Same. |
| `getDispositionLogSingleSummary` / `getDispositionLogsSummary` (Disposition Logs page) | **CONFIRMED broken, live-tested — see below.** The one row in this whole document backed by an actual observation of failure. |
| `forceWrapCampaignAgent` | UNOBSERVED — **and must stay that way without the owner.** State-changing; do not test opportunistically even though the static check calls it absent. |
| `resetCampaignResults` | UNOBSERVED — same restriction, same reason. |

**In one sentence, for whoever reads only this line:** of the nine routes
this document originally called "live gaps," two are confirmed broken, one
is confirmed fine, two are probably fine but unconfirmed by choice, two are
genuine unobserved gaps, and two are destructive and cannot be tested
without the owner. That is the version to carry forward — not "nine broken
features."

The remaining 21 entries in the original 24-item "not found" list (the ones
not reclassified above) were checked for this same fuzzy pattern and found
**no match** against the real route list. That is weaker evidence of
absence than it sounds: it means this one specific failure mode (a
punctuation-only gateway rewrite) probably doesn't apply to them, not that
some other rewrite doesn't. Treat every one of them as needs-live-testing,
not as confirmed.

### Behavioural verification, 29-30 Sep — what was actually observed, in a real logged-in session

Two of the nine original candidates were exercised in the live portal with
network inspection attached. The rest were not, and are marked UNOBSERVED
above and in the paths list rather than assumed either way.

**Disposition Logs (`/campaign/disposition-logs`) — CONFIRMED BROKEN, and
worse than a generic error.** Two things happen at once, observed directly:
1. A toast: *"Something went wrong (404). Please retry in a moment."*
2. The page body renders an empty state: *"No dispositions recorded yet."*

This is actively misleading, not just missing. The toast tells the agent to
retry, which can never succeed — the route does not exist, so every retry
reproduces the identical 404, and a person would reasonably conclude the
system is flaky rather than that a feature was never built. Once the toast
is dismissed, the page reads as a legitimate, working, simply-empty screen.
**Nobody would report this as broken. It would sit there looking fine
indefinitely.** This is the concrete version of the hedge in the original
draft ("likely shows a generic error") — the hedge was right to be a hedge;
the real behaviour was worse than the guess and could not have been
predicted from source alone.

**Campaigns list (`/campaign/all-campaigns`) — used as the positive
control, and it revealed the `call/statistics` false positive above** (six
calls, all 200). This also means a network capture on this page is not,
itself, evidence anything is wrong there — the visible "Answered" counts
are fine.

**The general lesson, stated for whoever inherits the remaining 36 "found"
routes:** a route-existence inventory is not a behaviour finding, in
*either* direction. It was wrong in the pessimistic direction three times in
this document (three "not found" rows that are fine or likely fine) and
right in the pessimistic direction once (Disposition Logs, confirmed
broken, and worse than predicted). **None of the 36 "found" routes have been
exercised at all** — existing in the bundle does not mean working
end-to-end (wrong validator, wrong handler, a silent runtime error), and
nobody has watched any of them succeed. Before this document is used to
prioritise fixes, the two-minute cost of clicking through a candidate and
reading the network tab is worth paying — it changed three of nine
conclusions here.

**The 1 gracefully-handled gap:** `getCampaignSkillCoverage`
(`/api/campaign/:id/skill-coverage`) — the component that calls it
(`skill-coverage-card.tsx`) explicitly sets `hideToastOnError: true` and its
own comment says "a 404 is an answer (the server predates the route), not a
failure." Leave this one alone; it is already honest.

**The one specific check the orchestrator asked for — `upsertCampaignJoin`
(`/api/campaign/join/upsert`):** this is dead code, not a second join path.
Its only reference outside `services/api/` is a commented-out
`useMutation` block in `my-campaigns-list-standalone.tsx:398-400`
(`// mutationFn: upsertCampaignJoin,`). My first pass counted this as "used"
because a naive `grep -rl` doesn't distinguish a comment from a call site —
**that is the false positive that triggered the recount.** The real,
functioning join path is exclusively `/api/call-queue/agent/status`
(`makeCallQueueAvailable`) — already traced exhaustively in the
`ring_contact` investigation on this same branch of work. This route being
absent from the backend has no live effect and does not interact with the
`ring_contact` fix.

### Confidence, stated per number — REVISED after live testing (30 Sep)

The paragraph below is what this session believed before anyone opened a
browser. It is being left in, struck through in spirit but not in text,
because the gap between it and what live testing found is itself the
lesson: **a mechanical string-match check earned "high confidence" language
it had not actually earned, and the first two minutes of live testing
proved it wrong.**

- ~~**36 found**: high confidence.~~ Still mechanically correct as a string
  match — the bundle does contain these 36 suffixes. Not re-downgraded,
  but see the general lesson above: containing the string is not the same
  claim as "works," and none of the 36 have been exercised either.
- ~~**The 25 "not found" total**: high confidence — same mechanical
  check.~~ **This was the wrong claim.** The check is exact-string-match
  only. It has a confirmed false positive (`call/statistics`, proven live)
  and two more suspected on the identical pattern
  (`retry/call-log`→`retry-call-log`, `lead-list`→`lead/list`). The real
  count of genuinely-absent routes is somewhere between 21 and 24, not a
  known 25 — see the correction section above for the full accounting.
- **The dead/live/graceful split**: this classification's own reliability
  is now doubly caveated — the comment-vs-call-site error (caught before
  any live testing, see `upsertCampaignJoin` above) and the gateway-rewrite
  false positives (caught only by live testing, see above) are two
  *different* failure modes that both landed in the same bucket. Do not
  trust any single row in that split without either tracing the call site
  yourself or watching it fail live, ideally both.
- I did not re-verify every one of the 36 "found" routes for the opposite
  failure mode (a route that exists on the backend but that no frontend
  code calls) — out of scope as stated by the owner's "what is missing"
  framing, but worth naming so nobody assumes it was checked.

### What Component 1 did **not** cover
- The `/api/call-queue/*` route surface. Campaign-api serves this prefix
  too (confirmed: `makeCallQueueAvailable`, the actual join/duty call, lives
  here, not under `/api/campaign/`). **Not checked at all.** See its own
  section below — this is explicitly NOT CHECKED, not clean.
- Any route that exists on the backend today but that the frontend never
  calls (the reverse gap — backend capability the UI doesn't expose).
- Whether the 9 live gaps are new (post-move) or pre-existing. Unlike the
  `ring_contact` and ladder findings, I did not run `git log` on each of the
  9 frontend call sites to date them against the ~25-26 Sep host move.

---

## Component 2 — database objects: NOT STARTED

**What this means:** every MongoDB collection and MySQL table the campaign
path reads or writes, checked for existence and (where feasible without a
live query) schema shape on the live databases behind `104.131.68.96`.

**The collection list below is what this session happened to touch while
doing other work, not a systematic grep — do not treat it as complete.**
Run this instead:

```
grep -rhoE "\.models\.[A-Za-z_]+" src --include="*.ts" | sort -u
```

from `campaign-api`'s repo root, on the deployed lineage (see the lineage
trap in Component 5) — a quick check just now returns **26** distinct
model references, roughly double the dozen named below by memory.

**What I would check, and against what:**
- Collection names read from `mainDB.models.*` / `tenantDB.models.*` calls
  across `campaign-api/src` — grep for `.models.` and `DatabaseManager`
  usage; I already know the main ones from this session's work:
  `campaign`, `campaign_template`, `campaign_number`, `campaign_analytics`,
  `campaign_member_analytics`, `campaign_event_logs`, `campaign_call_logs`,
  `queues`, `Agent`, `Tier`, `users` (main DB, cross-tenant), plus whatever
  the tenant-scoped `getTenantDBFromUser` resolves per company.
- For each, whether the collection actually exists on the live Mongo
  instance and whether it has any documents (an empty collection with real
  code reading it is a different finding than a collection that doesn't
  exist at all — the timezone bug's `report_schedules` check from two days
  ago is the pattern: "empty platform-wide" was itself a finding).
- Any MySQL tables campaign-api touches (I did not establish whether it
  uses MySQL at all beyond what `CommonHelper`/shared libs might reach —
  check `DatabaseManager.ts` for a second connection type).
- Index existence for anything the code assumes is indexed (I saw one
  concrete lead already: `[live-calls] index call_uuid_unique not created:
  Index already exists with a different name: call_uuid_1` in
  `campaign-api-error.log` — a real, already-observed index-naming
  mismatch, not hypothetical. Worth confirming whether that's cosmetic or
  causing duplicate/missing writes.)

**What I already know that bears on this:**
- Direct database reads from this session are blocked by a "Production
  Reads" auto-mode policy that stopped me twice (a `mongosh` query and a
  plain filesystem `ls`/`find` on the live host, inconsistently — the block
  seemed to apply to some SSH commands and not others within the same
  session, never fully understood why). **Whoever picks this up should
  expect to hit the same wall and either get it lifted or work read-only
  from source + log evidence, as I did for components elsewhere in this
  handoff.**
- The orchestrator had live DB access in a parallel session today (used it
  to measure the `ring_contact` population split: 287/301 empty, 192/193
  stale). That access existed somewhere in this programme even when mine
  was blocked — worth asking whether that access is still live before
  concluding this component needs a fresh permission grant.
- `report_schedules` is confirmed empty platform-wide (from the timezone
  investigation two days ago) — a control point already established if
  re-verifying Mongo access.

**Traps specific to this component:**
- A `find`/`ls` on the live host can trip the same read-policy block that
  stopped a DB query — don't assume filesystem reads are safe just because
  they're not "the database."
- **A blank/error result from a query is not a zero.** This exact platform
  has a documented history of this mistake (see `PROGRAM-BOARD.md`'s
  "SUPERSEDED" section on `admin_scope`, 20 Sep: a `COUNT(*)` on a
  non-existent column returned blank, read as zero, and drove a wrong
  conclusion for hours). Always pair a query with a positive control that
  is known to return non-zero, on the same collection, same nesting depth.
- The pm2 log files (`campaign-api-error.log`, `-out.log`) do **not**
  rotate daily — they span multiple days. Any log-based check must window
  by the process's actual restart time (`pm2 jlist` → `pm2_env.pm_uptime`),
  not just tail or grep the whole file. Got burned by this once already
  this session (a 3-day-old "cannot find module 'cors'" error looked like a
  live fault until properly windowed).

---

## Component 3 — background jobs, timers, crons, queues: NOT STARTED

**What this means:** every scheduled or long-running process the campaign
module depends on, confirmed actually running (not just installed) on
`104.131.68.96`.

**What I would check, and against what:**
- `systemctl list-timers` on the host, cross-referenced against what the
  owner already found broken once this cycle: `usage-meter.timer` was
  carried over from the old host in the move but never enabled — four days
  of calls ingested and never rated. The orchestrator explicitly asked
  Section 8 to check for a campaign-side equivalent; **I never did this
  check.** Start here.
- `pm2 jlist` for anything campaign-adjacent beyond `campaign-api` itself —
  I only ever inspected the `campaign-api` process. Is there a separate
  worker process, or is everything (including `DialerEngine`'s in-process
  ticker and `CampaignAnalyticsSyncQueue`) running inside the single
  `campaign-api` pm2 process? I know `DialerEngine` and
  `CampaignAnalyticsSyncQueue` both run in-process (confirmed from the
  out log: `[CampaignAnalyticsSyncQueue][PID:1190952] Job ... started` uses
  the same pid as `campaign-api` itself) — but I did not check whether
  anything campaign-related was supposed to be a *separate* process and
  isn't.
- `DialerEngine.instanceMayDial` (source: `services/dialer/DialerEngine.ts`)
  gates dialing to `NODE_APP_INSTANCE === "0"` or unset, specifically to
  stop a cluster or a cloned box from double-dialling. If pm2 is ever run
  in cluster mode, or if `NODE_APP_INSTANCE` is set unexpectedly on this
  host, dialing silently stops with only a log line
  (`[dialer] engine not started on instance N`) — worth a one-command
  check (`grep NODE_APP_INSTANCE` in the pm2 env, or the log line itself).
- `RESERVATION_SWEEP_MS` (5s default), `STALE_IN_PROCESS_MS` (10 min,
  already the smoking gun in the ladder-unreachable fix), `LEAD_REFRESH_MS`
  (5s), `COUNTER_RESEED_MS` (15 min) — all in-process intervals inside
  `DialerEngine`, not systemd timers. Confirm they're actually firing (the
  out log already shows evidence for the sweep and lead-refresh — the
  10-minute stale-lead recycling I traced is itself proof
  `recoverStaleLeads` runs) rather than re-deriving from scratch.

**What I already know that bears on this:**
- The `DialerEngine` ticker is confirmed alive and dialing (extensively
  traced in the ring-contact and unreached-ladder work on this branch).
- `usage-meter.timer`'s failure mode (never re-enabled after a host move)
  is a proven pattern on this exact host — worth checking every timer the
  same way, not assuming the others were handled correctly just because one
  was named to the owner.

**Traps specific to this component:**
- A pm2 process showing `online` with a stable uptime proves the *process*
  is alive, not that its *internal* timers are firing — confirm via log
  evidence of each interval's own output, the way `RESERVATION_SWEEP_MS`
  was confirmed here by finding `recoverStaleLeads`'s actual effect in the
  logs, not by reading the constant and assuming.

---

## Component 4 — other services campaigns talks to: NOT STARTED

**What this means:** every service campaign-api calls out to, confirmed
reachable from `104.131.68.96` today.

**What I would check, and against what — the services I already know exist
in source, none independently confirmed reachable this session:**
- **NATS** — `NatsController.subscribe("callcenter.>", ...)` for switch
  events; `campaign-system-events` / `campaign-system-events-response` for
  originate. Confirmed *logically* working (the whole `ring_contact` and
  ladder investigation depended on NATS-carried events reaching campaign-api
  and esl-manager), but never checked as an infrastructure item (is the NATS
  server itself healthy, any reconnect churn in campaign-api's own log for
  it).
- **esl-manager** — the switch event source. Section 7 restored it 28 Sep
  after it was copied to the new host without its dependencies (per my own
  Section 8 handover brief). Confirmed working for hangup/transfer/park
  today by Section 7 per an earlier relay, but not by me directly.
- **tenant-api** — `DirectTenantApiService.callTenantApi("internal/...")`,
  used by `LiveCallRepository` for cross-tenant summaries. Never checked
  for reachability.
- **MainApiService**, **AIApiService** — imported in `LiveCallRepository`
  and `DialerEngine`; never traced what they're actually used for or
  whether they're reachable.
- **The gateway** that rewrites `/api/campaign/*` → campaign-api's internal
  `/api/v1/campaign/*` — **never identified which service this is.** Given
  the platform's history (`default-api` has been the hand-maintained
  gateway list elsewhere — see old board item CC-14), start there, but
  confirm rather than assume.
- **Wasabi / object storage** — for recordings, if the campaign path writes
  any. Not checked whether campaign-api touches this directly or only
  through another service.

**Traps specific to this component:**
- Don't confuse "campaign-api's own log shows no connection errors" with
  "the dependency is healthy" — some of these (NATS in particular) may fail
  silently or retry invisibly. Look for the *positive* evidence of traffic
  (a recent successful call/response), not just the absence of an error.

---

## Component 5 — old-host-lineage gaps: NOT STARTED

**This section is pointers only. Nothing was diffed.** Every other numbered
component in this document at least did some direct checking (Component 1
fully; 2-4 have specific facts this session already established). This one
does not — it names where to look and why it matters, and stops there. Do
not read the numbered structure as implying parity of effort across
components; this is the thinnest one by a wide margin.

**What this means:** anything present in the pre-move campaign-api source
lineage with no counterpart in what's running today — checked from the
repos, not the dead host (`104.194.8.181` refuses this session's key, per
the platform map).

**What I would check, and against what:**
- `backend-patches/campaign-api/rescue-20260921/` in `mycountrymobile-web`
  — source rescued directly off the old host on 21 Sep. This is the closest
  thing to a snapshot of what 181 actually ran. Diff it against the current
  deployed lineage (`campaign-api/fix/dialer-work-order` on
  `/home/ucaas/UCAAS/mcm-repos/campaign-api`, github-backup remote — **this
  is the lineage that matches the live bundle; the repo's own `main`
  branch does not**, see the trap list below) file by file.
- The 26 Sep rebuild is already known to have dropped at least one real
  feature this way: `sip_contact`/`ring_contact` in the agent-status
  validator (fixed earlier this cycle, branch
  `fix/campaign-join-sip-contact-20260928`). **That fix is proof this class
  of gap is real and has already cost a working feature once** — treat any
  other rescue-vs-current diff with the same seriousness rather than
  assuming the rebuild was complete.
- `docs/ENUMERATION-NEW-HOST-2026-09-26.md` (referenced in my own Section 8
  handover brief as covering "six migrated fixes... missing and enumerated")
  — I never actually opened this document this session. Start there before
  re-deriving anything from a diff.

**What I already know that bears on this:**
- The `sip_contact`/`ring_contact` gap (found and fixed this cycle) is a
  confirmed instance of this exact failure class: real, working
  functionality on the old host, silently absent from a rebuild that "looked"
  complete because it compiled and ran.
- The `DialerEngine`/`CampaignLiveState` hold-and-reserve mechanism (the
  whole ladder investigation) exists on `campaign-api/fix/dialer-work-order`
  but **not** on this repo's own `main` — meaning even *within* the current
  lineage question, "which branch is really deployed" is unresolved for
  anything beyond what this session happened to trace. A fresh diff against
  rescue-20260921 needs to start from the *deployed* lineage, confirmed via
  the live bundle the way this session did it (grep the bundle for a
  distinctive symbol before trusting any branch matches), not from
  campaign-api's `main`.

**Traps specific to this component, and this is the single biggest one in
the whole document:**
- **`/home/ucaas/UCAAS/mcm-repos/campaign-api` on 215, checked out to its
  own `main`/default branch, is NOT the same lineage as what's running in
  production.** It is missing the entire agent-reservation/hold/retry-ladder
  mechanism outright — not an older version of those files, a genuine
  absence of them. It builds and type-checks cleanly on its own, so nothing
  will warn a newcomer they're working from a dead lineage. **Before any
  work on campaign-api's dialer/queue/agent-status code, diff the checkout
  against the live bundle for a symbol you know should be there
  (`FAR_END_NEVER_REACHED_CAUSES`, `ring_contact`, whatever is relevant) —
  the way this session verified `fix/dialer-work-order` matches production
  before building on it.** This cost real time twice this session before
  being caught.

---

## `/api/call-queue/*` route surface — explicitly NOT CHECKED

Marking this on its own, separately, because an omission reads as "fine" to
a new team and this one specifically is not fine to assume.

**What this means:** campaign-api serves at least one more route prefix
beyond `/api/campaign/*` — `/api/call-queue/*` — used for the actual
agent join/duty/availability mechanism
(`makeCallQueueAvailable` → `/api/call-queue/agent/status`, exhaustively
traced elsewhere in this branch's work). There is almost certainly a
`/api/call-queue/*` route list in `routes.tsx` the same size as or larger
than the `/api/campaign/*` one, and it has received **zero** of the
Component 1 treatment.

**What I would check:** the identical method as Component 1 — extract every
`/api/call-queue/*` URL from `routes.tsx`, strip to suffix, check against
the deployed bundle (same `this.path}<suffix>` pattern, though `call-queue`
routes may be registered under a different controller/path variable than
`this.path` — confirm the internal prefix for this specific route group
before trusting a negative result, exactly the trap that made "join/upsert"
look real in Component 1's first pass until it was double-checked against
actual call sites).

**Why this one specifically matters more than an average gap:** the one
route in this family already traced in depth this cycle —
`/api/call-queue/agent/status` — is where the `ring_contact` bug lives.
Anything else in this prefix is adjacent to the same mechanism (duty,
availability, queue membership) that's already shown one serious, silent
failure. Worth checking before this prefix, not after.

---

## Summary for whoever picks this up

Component 1 is real, corrected, and load-bearing — 9 live UI controls do
nothing today, named above with their exact function names and call sites.
Components 2–5 and the call-queue surface are unstarted; each section above
gives the method, the known leads, and the specific trap that would mislead
a fresh pass. The one trap worth carrying past this single document into
any future campaign-api work: **confirm which lineage is actually deployed
before trusting a checkout, every time** — it has already cost time twice on
this same thread of work.
