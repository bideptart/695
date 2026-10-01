# Build brief — a complete, competitive outbound campaign

**Written 21 September 2026 for the developer who will build it.**
Companion to `docs/SECTION-08-CONCURRENCY-AND-DIALLER-2026-09-21.md` (the audit
this comes from) and `docs/launch-briefs/PART-08-campaigns-compliance.md` (the
owner's original scope). Read the audit first; this brief does not restate it.

Reference research lives in `docs/genesys-cloud-reference.md` and
`docs/campaign-feature-reference/`. **Rival names appear in those files and in
this one because they are internal study notes. They must never appear in
product UI text, in code comments, or in a branch or migration name.**

Every live fact below was read from **181 (`104.194.8.181`)** on 21 September,
each with a control. Where something was not checked, it says so in §9.

---

## 1. Ground rules — read once, apply to every item

1. **You never mark your own work CONFIRMED.** Report CLAIMED or TESTED. An
   independent auditor confirms, from the real files, the real commit and the
   real call. See `docs/WORKING-AGREEMENT.md`.
2. **Push to a named branch before you test, not after.** Backup comes first.
   One branch per item group, named in the item.
3. **Commit / push / pull request / merge / deploy / live-verified are six
   different things.** Never use one word meaning another.
4. **You do not deploy.** The owner's developer performs every deploy, with the
   owner's explicit approval, and never while another agent is deploying. You
   finish at a pushed branch plus a written handover.
5. **Never ship a control without its consumer.** A setting that saves and
   nothing reads is worse than none — it looks finished. Either ship the
   behaviour in the same batch, or ship the control with the honest label
   pattern this codebase already uses: see the "Coming soon" chip at
   `src/pages/auto-dialer/campaign/add-edit-campaign/settings-and-permission/index.tsx:33`.
   Do not invent a second honesty pattern.
6. **Merge, never replace, on `dialerSetting`.** It is one shared object with
   about thirty keys written by five screens. A screen that reads-modifies-writes
   the whole object deletes what its neighbours own.
7. **campaign-api is Mongoose. There is no migration step**, but existing
   documents will not carry a new key. Always read with a default
   (`Number(x?.key ?? DEFAULT)`), never assume the key is present. `fs-xml-api`
   is Python against MySQL and **does** need an explicit `ALTER TABLE`, applied
   through a `backend-patches/<service>/apply-*.sh` script following the pattern
   of `backend-patches/fs-xml-api/apply-licence-channels.sh` — backup, py_compile,
   md5 comparison, named rollback.
8. **Everything that limits a call must fail open.** A limit that cannot be
   calculated must never become a limit of zero. `channel_limit.py` is the
   worked example: `channel_allowance()` returns `None`, and `None` means "do
   not limit", never "allow none".
9. **A zero from a search proves nothing until the same search finds a control
   you know is there.** Every count you report carries a positive control and an
   invented-string control.
10. **Name the host every piece of evidence came from.**

---

## 2. Where everything lives

| Thing | Path |
|---|---|
| Dialler engine, source mirror | `215:/home/ucaas/UCAAS/mcm-repos/campaign-api`, branch `feat/outbound-dialer` |
| Dialler engine, deployed | `181:/var/www/prod/campaign-api/dist/src/index.js`, pm2 process `campaign-api` |
| Pacing rules (pure functions, unit-testable) | `campaign-api/src/services/dialer/pacing.ts` + `pacing.test.ts` |
| The engine loop | `campaign-api/src/services/dialer/DialerEngine.ts` |
| Per-lead calling window by area code | `campaign-api/src/services/dialer/areaCodeTimezone.ts` |
| Live board | `campaign-api/src/services/dialer/CampaignLiveState.ts` |
| Call brain (dialplan generator), deployed | `181:/opt/fs-xml-api-1.2.5/dialplan_service.py`, `channel_limit.py` |
| Call brain, mirror | `215:/home/ucaas/UCAAS/mcm-repos/fs-xml-api` |
| Switch scripts | container `mcm-freeswitch`, `/etc/freeswitch/scripts/` |
| SMS service | `215:/home/ucaas/UCAAS/mcm-repos/sms-api` |
| Campaign screens | `/home/ucaas/mycountrymobile-web/src/pages/auto-dialer/` |
| Deploy scripts (the pattern to copy) | `backend-patches/<service>/apply-*.sh` |

Engine switches, in `181:/var/www/prod/campaign-api/.env`:
`DIALER_ENGINE_ENABLED=true`, `DIALER_DRY_RUN=false`, `NODE_ENV=development`.

---

## 3. Phase 0 — blockers. Nothing else starts until these are done.

### B1 — Recover the nine days of dialler source that exist only in the running bundle

**GATES EVERY OTHER ITEM IN THIS BRIEF. Do this first, before you write a line.**

**Class:** regression risk, not a feature.

**Today.** The mirror on 215 is at `5ac4734`, **6 September**. The deployed bundle
was built **20 September**. Five features run in production and have **no source
anywhere on 215**:

| Feature | Files in the mirror `src/` | Occurrences in the deployed bundle on 181 |
|---|---|---|
| `retry_ladder` | **0** | 5 |
| `retry_by_outcome` | **0** | 6 |
| `agentOwnedRecords` | **0** | 16 |
| `declineDispositions` | **0** | 15 |
| `preview_timeout_action` | **0** | 3 |
| **Positive control** `max_attempts_per_day` | 6 | 3 |
| **Invented control** `agentOwnedUnicorns` | 0 | 0 |

The positive control proves the search discriminates. **If you build from the
mirror and deploy, you delete five live features.**

There are also **21 uncommitted modified files** in the mirror's working tree
right now. They are on one disk and nowhere else.

**Build.** Three steps, in order:

1. **Commit and push the 21 uncommitted files first**, on a branch named
   `rescue/campaign-api-worktree-20260921`. Do not review, do not tidy, do not
   fix anything. Just stop it being lost. Commit message: what it is and that it
   is unreviewed.
2. **Extract the five missing features from the running bundle.** This is easier
   than it sounds and it is the good news of this brief: the bundle was built
   with `NODE_ENV=development` and webpack's `eval` devtool, so **the original
   source is embedded, comments and all**, across 124 `sourceURL=webpack` modules.
   Verified by reading one back on 181 — the `retry_ladder` schema block came out
   with its original comment intact. Split the modules on their `sourceURL`
   markers, reconcile each against the mirror, and commit what is missing on
   `rescue/campaign-api-from-bundle-20260921`.
3. **Then, and only then,** switch the deploy to a production build. Note the
   irony and do not lose it: `NODE_ENV=development` is the only reason this
   source survived. Recover first, harden second.

**Files.** `215:/home/ucaas/UCAAS/mcm-repos/campaign-api` (all of `src/`);
read-only from `181:/var/www/prod/campaign-api/dist/src/index.js`.

**Data shape.** None.

**Test.** `grep -c` each of the five names in the mirror's `src/` returns
non-zero, against the same positive and invented controls as the table above.
Then `git ls-remote origin` shows both rescue branches at the SHAs you pushed.
**Control:** the invented string still returns 0 in the mirror.

---

### B2 — SMS STOP / START / HELP

**Class:** gap. **This is the only legal blocker on the platform.**

**Today.** The live SMS bundle, dated 13 August, handles none of them:
`isOptedOut` 0, `handleInboundKeyword` 0, `STOP` 0, `optOut` 0. Controls:
`SmsRepository` 6, an invented string 0. In the United States this has been a
requirement since April 2026.

The code exists, rescued on 20 September: branch
`compliance/sms-stop-start-help-20260920`, commit `75c4a6e`, in
`215:/home/ucaas/UCAAS/mcm-repos/sms-api`. It is **untested, unreviewed and
undeployed**, by its own commit message.

**Build.** Review, write tests, and ship **all four files together**:

| File | What it does |
|---|---|
| `src/helpers/optout.ts` | CTIA keyword sets, whole-message matching, `isOptedOut()` / `handleInboundKeyword()`. **Fails closed** — on a lookup error, treat as opted out |
| `src/models/SmsOptoutModel.ts` | The opt-out list, keyed `(our_number, customer_number)` |
| `src/repositories/SmsRepository.ts` | Blocks a send to an opted-out number on **both** send paths, before anything is composed or billed; records the keyword on **both** inbound paths |
| `src/repositories/TendDlcBrandRepository.ts` | Declares `subscriberOptout` / `subscriberHelp` and the keyword lists to the 10DLC registry |

**Never split them.** A partial opt-out implementation is worse than none: the
fourth file tells the carrier registry we support opt-out, and that is only true
once the other three are running.

**Data shape.** `SmsOptoutModel`: `{ our_number, customer_number, opted_out_at,
keyword, opted_in_at | null }`. Unique index on `(our_number, customer_number)`.

**Test.** Send `STOP` from a real handset to a test number agreed with the owner
in advance. The reply is correct, the number is recorded as opted out, and a
later send to it is **refused before billing**. Then `START` re-subscribes and
`HELP` replies. **Controls:** `isOptedOut` in the new bundle is non-zero against
today's 0; `SmsRepository` is still 6.

**Cost warning.** These reach real handsets and cost real money. Only numbers the
owner has named.

---

### B3 — Update the 10DLC registration to declare opt-out true

**Class:** gap. **Blocked by B2. Must not be done before it.**

**Today.** The registration honestly declares opt-out as **false**. That is the
one good thing in this area: the registry was not misled. This is closing a gap,
not correcting a false statement — say so if anyone asks.

**Build.** After B2 is DEPLOYED and live-verified, submit the updated
declaration.

**Test.** The registry shows the updated declaration, **dated after B2's deploy**.

---

## 4. Phase 1 — the guard rails. This is what turns a dialler into a product you can sell.

### G1 — A campaign must not be created without a line ceiling

**Class:** gap.

**Today.** `max_lines` defaults to **0, which means no ceiling**
(`pacing.ts` `DEFAULT_PACING.maxLines = 0`, and the wizard's
`consts.ts` `max_lines: 0`). Two campaigns running at once can take the whole
box. The only thing bounding them is agent count and, on predictive,
`max_calls_per_agent`.

**Build.** Three changes:
1. A **company-level** ceiling, `campaign_max_lines`, on the company settings
   blob. Default it to the company's licence count × 3.
2. The campaign's own `max_lines` is clamped to that company ceiling at read
   time in `settingsFromDialerSetting()` — not at save time, so lowering the
   company ceiling takes effect on running campaigns.
3. The wizard stops offering 0. Minimum 1. Existing campaigns on 0 keep working
   and inherit the company ceiling.

**Files.** `campaign-api/src/services/dialer/pacing.ts` (`settingsFromDialerSetting`,
`DEFAULT_PACING`), `pacing.test.ts`,
`src/pages/auto-dialer/campaign/add-edit-campaign/consts.ts` and `settings/index.tsx`,
plus the company settings screen.

**Data shape.** On the company settings object:
`campaign_max_lines: number` (0 = fall back to licences × 3).

**Test.** Set the company ceiling to 2, start a campaign whose own `max_lines` is
50, with 10 free agents. The live board shows **at most 2** calls open and the
health chip reads `At the line limit`. **Control:** raise the company ceiling to
20 and the same campaign opens more than 2.

---

### G2 — Outbound campaigns must not starve the same company's inbound queue

**Class:** gap. This is the single control the reference product has that we do
not, and it is the difference between a dialler you can sell to a contact centre
and one you cannot.

**Today.** Campaign calls are **deliberately excluded** from the licence channel
limit — the live comment in `dialplan_service.py` says so, and there is exactly
one `limit_actions` call site, inside `build_inbound_dialplan` (line 5361,
control: `build_campaign_dialplan` 1, invented name 0). So a busy campaign and an
inbound rush compete for the same trunk with nothing arbitrating.

**Build.** A company-wide **outbound line utilisation cap**: the most of a
company's total concurrent capacity that campaigns may hold, as a percentage.
Enforced in the engine, not the switch — the engine already knows how many calls
it has open, and a switch-side hang-up would abandon a live customer.

When the cap is reached, the campaign paces down exactly as it does for the
abandon cap. It never hangs up a connected call.

**Files.** `campaign-api/src/services/dialer/DialerEngine.ts` (the tick that
decides how many to place), `pacing.ts` (a new pure function
`linesAvailableForOutbound(licences, capPercent, openCampaignCalls)`),
`pacing.test.ts`.

**Data shape.** Company settings: `outbound_line_utilisation_percent: number`,
1–100, default 70.

**Test.** Company with 5 licences, cap 60 %. Campaign opens at most 3 lines
(5 × 0.6 = 3), health chip reads `At the line limit`, and an inbound call to the
same company still connects. **Control:** set the cap to 100 and the same
campaign opens more lines.

---

### G3 — One person must not be called four times because four campaigns each allowed three

**Class:** gap. **The sharpest legal edge on this page after B2.**

**Today.** Attempt counters live on `CampaignNumberModel` — the **per-campaign**
copy of a lead (`totalCallAttempts` at line 168, `attemptsToday` / `attemptsDayKey`
at line 67, written in `DialerEngine.ts:605–610` under the `MCM_DAY_CAP` marker).
So `max_attempt_per_record: 3` means three attempts **per campaign**. Run one
lead group through four campaigns and the person gets twelve calls, without any
campaign breaching its own cap.

**Build.** A company-level attempt ledger keyed on the **phone number**, not the
campaign, with a timezone-anchored reset period. Every campaign consults it
before dialling, and the engine's existing `DNC_SKIP`-style skip path is where it
belongs — the lead is skipped, not counted as an attempt.

Two new company settings: the cross-campaign attempt cap, and the reset window.

**Files.** New `campaign-api/src/models/ContactAttemptModel.ts`;
`DialerEngine.ts` (the candidate loop at 550–620, beside the consent and DNC
checks); the company settings screen.

**Data shape.**
```
ContactAttempt {
  company_uuid: string
  phone: string              // E.164, normalised the same way the dialler does
  attempts: number
  window_key: string         // e.g. "2026-09-21" in the contact's own timezone
  last_attempt_at: Date
}
unique index (company_uuid, phone, window_key)
```
Company settings: `cross_campaign_attempt_cap: number` (0 = off, default 0 so
nothing changes for existing tenants until a supervisor turns it on) and
`cross_campaign_attempt_window: 'day' | 'week' | 'month'`.

**Test.** One lead group, two campaigns, cap set to 2. Campaign A calls the
number twice. Campaign B, running the same number, **does not dial it** and the
skip reason reads the new cap. **Control:** a different number in the same lead
group, with no attempts, **is** dialled by campaign B.

---

### G4 — A disposition must be able to do something

**Class:** gap. Biggest functional gap against the reference product.

**Today.** `DispositionModel.ts` carries `name`, `description`, `parent` and a
`SYSTEM | AGENT` type. Nothing else. An agent marks "do not call again" and
**nothing happens** — the word is stored, the consequence is not.

**Build.** Add outcome meaning to the disposition, and make the engine act on it
when a disposition is saved. Four behaviours, which is all the reference product
really has:

| Field | Effect when the agent picks this disposition |
|---|---|
| `endsLead` | The lead is finished. No more attempts, in this campaign or any other |
| `addsToDnc` | The number goes on the company do-not-call list |
| `schedulesCallback` | A callback is scheduled; the agent is asked when |
| `retryAfter` | Overrides the retry ladder for this outcome |

**Do not remove `parent`** — it is live and the summary screens read it.

**Files.** `campaign-api/src/models/DispositionModel.ts` and
`src/models/interfaces/IDisposition.ts`; the disposition save path
`src/repositories/CallNotesWithDispositionRepository.ts`;
`DialerEngine.ts` (lead state after a disposition);
`src/pages/auto-dialer/dispositions/add-edit-dispositions/index.tsx`.

**Data shape.** On `disposition`:
```
outcome: {
  endsLead: boolean            default false
  addsToDnc: boolean           default false
  schedulesCallback: boolean   default false
  retryAfter: { period: number, unit: 'min'|'hr'|'day' } | null
}
```
Mongoose: no migration, but every read needs a default — existing dispositions
have no `outcome` key at all.

**Test.** Create a disposition with `addsToDnc: true`. An agent picks it on a
live campaign call. The number appears on the do-not-call list within seconds,
and the same campaign **does not dial it again**. **Control:** a disposition with
all four flags false leaves the lead in the normal retry ladder.

---

### G5 — Outbound calls from a handset have no ceiling at all

**Class:** gap. Security as much as capacity.

**Today.** The licence channel limit guards calls coming **in**. A registered
handset dialling out is counted only if the destination is international, and
then against a separate anti-fraud ceiling (`toll_fraud.py:119
international_limit_actions`). One stolen SIP password opens as many domestic
carrier legs as the box will carry, for as long as nobody notices.

**Build.** Apply the same `mod_hash` limit shape to the outbound path, under its
**own realm** so inbound and outbound do not share a counter, with its own
allowance. Reuse `channel_limit.py` — do not write a second implementation.

**Files.** `181:/opt/fs-xml-api-1.2.5/channel_limit.py` (a second realm constant
and an `outbound_limit_actions()` beside the existing one),
`dialplan_service.py` (the outbound builder, around the existing `fraud_guard`),
and a new `backend-patches/fs-xml-api/apply-outbound-channel-limit.sh` following
the `apply-licence-channels.sh` pattern.

**Data shape.** Company settings: `outbound_channel_allowance: number`
(0 / absent = licences + 1, the same rule as inbound).

**Test.** A company with 1 licence. Place calls from two registered handsets at
once: both connect (allowance 2). The third is refused with `USER_BUSY`.
**Control:** an inbound call to the same company still connects, proving the two
realms are separate and the inbound counter was not consumed.

**Fail-open:** if the allowance cannot be read, apply nothing. Rule 8.

---

### G6 — Put the concurrency number where a human can see it

**Class:** gap. Smallest item on the page; removes a whole class of support ticket.

**Today.** Nothing anywhere in the frontend states a customer's concurrent-call
limit. I searched the whole of `src/`. Support cannot explain a busy tone; sales
cannot quote the number.

**Build.** A read-only line on the plan/billing summary: *"Your plan allows N
calls at the same time (M licences, plus one)."* Plus the same figure on the
campaign board, showing lines used against lines available. State the
60-second delay: a licence bought a moment ago takes up to a minute to count
(`CALLING_RULES_CACHE_SECONDS = 60`, `dialplan_service.py:1656`).

**Files.** `src/pages/admin-settings/billing/summary/index.tsx`;
`src/pages/auto-dialer/campaign/campagin-summary/index.tsx`. A read endpoint on
`default-api` returning `{ licences, inboundAllowance, outboundAllowance,
campaignLinesInUse }`.

**Data shape.** None new — computed from `companies.licenses`.

**Test.** A company with 5 licences shows "6 calls at the same time". Buy a
sixth licence; within 60 seconds it reads 7. **Control:** a company with 1
licence reads 2, not 1.

---

## 5. Phase 2 — the parity items. These are what make it a competitor, not a catch-up.

Ordered by revenue value, most first.

### D1 — Agentless / IVR campaigns

**Class:** gap. **Biggest single revenue mode we do not have**, and the one with
the longest compliance lead time — start the legal question now, not when the
code is ready.

**Today.** Four modes: `PREVIEW`, `NORMAL` (progressive), `PREDICTIVE`,
`INBOUND`. No agent-free mode. A campaign that plays a recorded reminder and
never involves a person cannot be run at all.

**Build.** A fifth mode, `AGENTLESS`. No agent is reserved. Throughput is bounded
by a line count only, not by agents. On answer, play a message or run a menu,
then hang up or transfer. The abandon cap does not apply, because no agent is
promised — but the calling window, the do-not-call list, the attempt caps
(G3) and consent all still do, and must be enforced on exactly the same code path.

**Do not start this until a compliance professional has confirmed the rules for
the markets we actually sell in.** Under the US Telemarketing Sales Rule an
autodialer may only be used where an existing business relationship exists. That
is a product decision with legal consequences, not an engineering one.

**Files.** `pacing.ts` (a fourth branch, and a new `DialMode` value),
`DialerEngine.ts`, `dialplan_service.py` `build_campaign_dialplan` (answer →
media → hang up, no queue), the wizard's mode picker.

**Data shape.** `dialerSetting.outbound_line_count: number` — required for this
mode, and the only pacing control it has. Campaign `greetings.agentless_message`.

**Test.** An agentless campaign with a line count of 2, on three test numbers
agreed with the owner. Exactly two calls open at a time, the message plays in
full, and the call ends cleanly. **Control:** put one of the three numbers on the
do-not-call list first — it is never dialled, and the other two are.

---

### D2 — Power mode, as its own named mode

**Class:** deliberate divergence today; worth changing.

**Today.** The fixed ratio exists as `max_calls_per_agent` (1–15), but only
inside predictive. A customer who wants "three calls per agent, no forecasting"
must turn on predictive and then fight the forecaster.

**Build.** Expose `POWER`: a fixed ratio, set by hand, that does not adapt. The
abandon monitor still throttles it — when the cap is breached it drops to one
call per free agent, exactly as predictive does.

This is small: the pacing maths already exists. It is mostly a mode value, a
wizard branch, and honest copy explaining the trade.

**Files.** `pacing.ts` (`DialMode`, and the branch that skips the adjustment
factor), `pacing.test.ts`, the wizard's mode picker and its description text.

**Data shape.** `dialMethod: 'POWER'`. No new keys — it reuses
`max_calls_per_agent`.

**Test.** A power campaign with the ratio at 3 and 2 free agents places 6 calls.
**Control:** the same campaign with the ratio at 1 places 2.

---

### D3 — Typed disconnect reasons

**Class:** gap. Everything reporting will ever be asked to answer depends on this.

**Today.** Outcomes collapse to a short list (`ANSWERED`, `ABANDONED`, `MACHINE`,
`NO_ANSWER`, `BUSY`, `FAILED`). Reporting cannot answer "why did we lose that
call", because the information was never kept.

**Build.** Store the switch's own hang-up cause and a typed reason alongside the
outcome. About twenty reasons, not six: no answer, busy, rejected, number
unobtainable, carrier failure, media failure, do-not-disturb, transfer failed,
agent gave up, customer gave up, spam-blocked, and so on. Add, do not replace —
the existing outcome field stays and keeps feeding today's reports.

**Files.** `campaign-api/src/models/CampaignCallLogModel.ts`;
`DialerEngine.ts` (the single place outcomes are decided, around line 752 —
the comment there says all outcomes follow one rule, so there is one place to change);
the ESL/event path that reports hang-up causes.

**Data shape.** On the call log: `disconnect_reason: string` (a fixed enum) and
`carrier_cause: string` (the raw SIP/FreeSWITCH cause, kept verbatim).

**Test.** Dial a number that is out of service, one that is busy, and one that
answers and hangs up. Three **different** `disconnect_reason` values are stored.
**Control:** all three still carry the correct legacy outcome, so existing
reports are unchanged.

---

### D4 — Check consent at dial time, not from a stored flag

**Class:** gap.

**Today.** `require_consent` is honoured — `DialerEngine.ts:577` refuses to dial
without `consent.status = GIVEN`, and parks the lead as `NO_CONSENT` without
counting an attempt. That is correct behaviour on a **stored** flag. If the
customer's real system of record says consent was withdrawn yesterday, we do not
know.

**Build.** An optional per-campaign HTTP check, called at dial time, that returns
allow or deny. Cached briefly. **Fails closed** — an unreachable consent service
means do not dial, because a false skip is recoverable and a call to someone who
withdrew consent is not. Note this is the opposite of rule 8, and deliberately
so: rule 8 is about capacity limits, this is about permission.

**Files.** `DialerEngine.ts` (beside the existing consent check),
a new `src/services/dialer/consentCheck.ts`, the campaign settings screen.

**Data shape.** `dialerSetting.consent_check: { enabled, url, timeout_ms,
cache_seconds } | null`.

**Test.** Point it at a stub that denies one number and allows another. The
denied number is skipped with a consent reason; the allowed one is dialled.
**Control:** stop the stub — **every** lead is skipped, not dialled.

---

### D5 — Contact-list filters and penetration

**Class:** partly built. **Check before you build.**

`ContactGroupModel.ts` already carries `filterCriteria`, `groupMode`,
`contactIds` and `contactCount`. Someone has started this. Read it first and
report what it does before adding anything — this brief did not audit it.

---

### D6 — Campaign sequences

**Class:** gap. Small, and the least valuable item here. Run campaigns in a named
order, each starting when the one before finishes. Leave it until last.

---

### D7 — More than one external do-not-call source

**Class:** partly built.

**Today.** One source is wired: `DNC_URL=https://api.ftc.gov` and `DNC_API_KEY`
in the campaign-api environment, referenced 3 times each in the deployed bundle
(control: invented name 0). That is the US national registry, and it is real and
chargeable.

**Build.** Make the source a list, each with its own credentials, consulted in
order at dial time. The reference product supports four named sources; two is
enough to prove the shape.

**Files.** `campaign-api/src/repositories/DncRepository.ts`, the engine's
`DNC_SKIP` path, company settings.

**Test.** Two sources configured, one returning a hit. That number is skipped
with the source named in the skip reason. **Control:** a number on neither list
is dialled.

---

### D8 — Say what "3 %" actually means

**Class:** gap. Cheap, and it prevents an argument with a regulator.

**Today.** `MAX_ABANDON_RATE_PERCENT = 3` is a hard ceiling in `pacing.ts`, and
`settingsFromDialerSetting()` clamps a stored value above it back down to 3 — so
a supervisor may set the cap lower, never higher. That is correct and it is good
work. What is missing is the **denominator and the window**. Two vendors' "3 %"
are not the same 3 %: one fixes a 30-day US window and excludes custom
dispositions, another makes the denominator configurable between all calls and
calls that reached the queue.

**Build.** Record and display, next to every abandon figure, which denominator
and which window produced it. The code comment already says "3 % of live answers
per campaign per 30 days" — put that on the screen, and make the denominator a
setting.

**Files.** `pacing.ts`, `src/pages/auto-dialer/compliance/index.tsx`, the
campaign summary.

**Data shape.** `dialerSetting.abandon_denominator: 'ALL_CALLS' |
'ANSWERED_LIVE'` (default `ANSWERED_LIVE`, which is today's behaviour).

**Test.** The same campaign shows two different percentages under the two
denominators, and both are labelled. **Control:** the default setting reproduces
today's number exactly.

---

## 6. Phase 3 — proof. Without this, none of the above is finished.

### R1 — The three dead reports

Dispositions, wrap-up codes and call-script answers. The last is live in the API
with 16 hits and no gateway line. **Test:** each returns non-zero rows for a
campaign that has run. **Control:** an invented report name still 404s.

### R2 — Wrap-up time must appear somewhere

It is recorded — campaign-api ends wrap-up on the disposition save (`wrapup-end`,
6 hits in the deployed bundle). It is not reported. **Test:** wrap-up time
appears for a real agent on a real call.

### R3 — A compliance report a regulator could read

**None of the three products benchmarked produces one.** All three give deferral
and abandon counts, which evidence the system working; none produces proof that
no call was placed outside a permitted window. This is a genuine differentiator
and it is not hard: we already store the lead's timezone, the window, and the
decision. **Test:** for a named date range, the report lists every call placed,
its local time at the called number, and the window it was inside — and every
call deferred, with the reason.

### R4 — Real calls through every mode

**Nothing in this brief is finished until this is done, by the auditor, not by
you.** Preview, progressive, predictive and (if built) agentless, each placing a
real call to a number the owner has named in advance. Real carriers, real money.

---

## 7. Do not rebuild these. They work.

Named specifically so they do not get "tidied" by someone who did not audit them:

- **The four dialler timers and the pacing engine.** `pacing.ts` is pure,
  tested, and correct. The hard-coded 30-second waits are gone.
- **Answering-machine detection.** It is enforced on the switch, not merely
  saved. `campaign_amd_actions()` in the live `dialplan_service.py` calls
  `campaign-amd.lua`, and that script exists in the running container (11,175
  bytes, 10 Sep); `mod_avmd` reports `true`. **Older notes in this repository
  saying "saved, not enforced" are out of date — do not act on them.**
- **Do-not-call at dial time**, including for preview (lead selection excludes it).
- **Calling windows per lead, by the lead's own area code and timezone.**
- **Retry ladder, per-outcome retries and the daily attempt cap** — subject to B1.
- **Caller-ID rotation, auto-answer, agent-owned records, skip reasons.**
- **The campaign health vocabulary** (`Waiting for agents`, `At the line limit`,
  `Over the abandon cap`, …). It distinguishes a campaign that is *broken* from
  one that is *correctly refusing to dial*, which two of the three benchmarked
  products do not. Protect it.
- **The abandon cap clamp** — lower allowed, higher refused. Correct.
- **Agent states, skills routing and the admin guard on campaign routes.** Live
  since 9 September; there is nothing to deploy.

**One thing to delete, not rebuild:** the dead second agent console at
`/running-campaign` (`src/components/running-campaign-outer/`, about 1,253
lines). Nothing routes to it. The live path is `/my-campaigns` → the dialpad. It
will be mistaken for the real one.

---

## 8. What is NOT in this brief, and why

- **STIR/SHAKEN — answered, and the answer is "we do not do it."** On the live
  switch: `stir` 0, `shaken` 0, `attest` 0, `Identity-Header` 0, `sip_h_Identity`
  0 across every Python file, against a positive control of `outbound_dialstring`
  2. `mod_stirshaken` reports `false` in the running FreeSWITCH. So **no
  attestation is applied by us.** If our outbound traffic is signed at all, the
  carrier signs it. **Ask DIDWW, in writing, what attestation level they sign our
  traffic with.** That is a question for the owner, not a build item.
- **US state-level dialling rules** (per-state night-time and holiday
  restrictions, most-restrictive-wins). The reference product does not have this
  either. Only one benchmarked vendor does. It is a real gap against that vendor
  and a Phase 3 conversation, not a parity item.
- **Per-agent concurrency caps per channel.** Meaningless until chat and email
  exist.

---

## 9. What I did not verify — read this before trusting the brief

Observed fact, read on 181 today, each with a control: the channel-limit
arithmetic and its single call site; the pacing keys and feature markers in the
deployed bundle; the AMD script and `mod_avmd`; the STIR/SHAKEN absence; the
`DNC_URL` host; `companies.licenses` across 83 tenants; the mirror's five missing
features; the eval-devtool source recovery.

**Not verified, and it matters:**

1. **The DIDWW account-level capacity group.** If the carrier's own cap is lower
   than the sum of what we have sold, every limit in this brief is a fiction.
   **Check this before building G1, G2 or G5.** One question to the carrier.
2. **How many live campaigns run with `max_lines` at 0.** Campaign records are in
   MongoDB and it needs credentials I did not read. It changes the urgency of G1,
   not the design.
3. **Whether the FTC do-not-call source is consulted on every dial or only on
   import.** The keys are referenced in the bundle; the call path was not traced.
4. **Nothing in this brief has been proven with a real phone call.** Everything
   marked "works" above is code read on the running system, which is a weaker
   claim than a call.
5. **`ContactGroupModel.filterCriteria`** — someone has started D5 and I did not
   read what it does.

---

## 10. Suggested order and shape

| Order | Items | Branch | Why here |
|---|---|---|---|
| 1 | **B1** | `rescue/campaign-api-*-20260921` | Gates everything. Build from the mirror before this and you delete five live features |
| 2 | **B2, B3** | `compliance/sms-stop-start-help-20260920` | The only legal blocker |
| 3 | **G1, G6** | `feat/campaign-line-ceiling` | Both are small, and G6 removes a whole class of support ticket |
| 4 | **G3, G4** | `feat/campaign-attempt-and-disposition` | The two that make the dialler safe by design instead of by luck |
| 5 | **G2, G5** | `feat/outbound-capacity-guards` | Both touch capacity; do them together |
| 6 | **R4** | — | The auditor, not the builder. Nothing above is finished until this passes |
| 7 | **D1** | `feat/agentless-campaign` | Start the compliance question on day one; it is the long pole |
| 8 | **D2, D3, D8** | `feat/campaign-parity` | Cheap, and D3 unblocks all future reporting |
| 9 | **D4, D7, R1, R2, R3** | — | After launch |
| 10 | **D5, D6** | — | Read D5 before deciding; D6 last |

