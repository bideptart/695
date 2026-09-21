# Part 8 — Outbound campaigns, the dialler, and telecom / messaging compliance

**Team profile:** VoIP + contact-centre engineers, plus someone who knows US
telecom compliance, 2–3 people
**Starts:** Day 1. **Feature freeze:** Day 5.
**Item M1 is a legal blocker for launch. Start with it.**

The nine ground rules in section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to
every item. Read `docs/compliance-plan.md`,
`docs/campaigns-working-and-not-working.pdf` and
`docs/queue-vs-genesys-sheet.md` first.

---

## The goal in one sentence

A customer can run an outbound campaign that dials, records the outcome, reports
honestly, and does not break the law.

---

## The one thing that must be fixed before launch

**The live SMS bundle handles no STOP, no START and no HELP.** In the United
States that has been a legal requirement since April 2026.

Evidence, with controls: `isOptedOut` **0**, `handleInboundKeyword` **0**,
`STOP` **0**, `optOut` **0** in the live bundle. Controls: `SmsRepository` **6**,
an invented string **0**. The live bundle is dated **13 August**.

**The code exists** — it was rescued on 20 September as commit `75c4a6e` on
branch `compliance/sms-stop-start-help-20260920`, plus a verified git bundle
handed to the owner. It is **untested, unreviewed and undeployed**.

**The four files must never ship split.** Partial deployment is worse than none.

One piece of good news: the registration honestly declared
`subscriberOptout: false`, so **the registry was not misled**. Fixing this is
closing a gap, not correcting a false statement.

Board row **PS-2**.

---

## What exists today — measured, not assumed

The campaign side is substantial and mostly real. `campaign-api` is healthy —
**6.4% CPU and 0 unstable restarts** against 260 total with 3.8 days uptime; the
"100% CPU" alarm was not real (CC-15).

**Working, do not rebuild:**

- The **four dialler timers** (preview, wrap-up, wait, retry) are real settings,
  and the hard-coded 30-second waits are **gone**, proven with a control (CC-7)
- **Agent states are real** (CC-6)
- **Skills routing writes ratings end to end** (CC-12)
- The 8 queue settings once thought dropped are real (P1-1)
- Frontend surfaces exist for DNC (45 files mention it), 10DLC brands and
  campaigns, consent (29 files) and abandonment (69 files)
- `RequireAdmin` on campaign routes has been **live since 9 September** — there
  is nothing to deploy for CC-5

**Open, with evidence:**

| Row | Problem | Evidence |
|---|---|---|
| **CC-9** | The routing works; **nothing ever releases the campaign number.** `route_number` is absent from `campaign-api` | Row corrected 19 Sep. Shared with Part 7 — **Part 7 owns the fix, you own the test** |
| **CC-2** | Disposition Logs are real, **but the lead's proposed fix would have broken the API.** The commented-out lines are not these routes switched off | Read the row before touching it |
| **CC-3** | Wrap-up codes are real and **"no read route exists anywhere" was wrong** — `POST /api/call-queue/notes/list` is live on 181. It simply cannot answer the question being asked of it | |
| **CC-11** | Wrap-up: the skip half is **fixed**. `endWrapup` cleared the browser session and told nobody | CLAIMED, not retested |
| **CC-13** | **Two silent data losses.** (a) The disposition subschema declares `fullName`/`user_uuid` and they are not written — **fixed, not deployed**. (b) A second loss, still **OPEN** | |
| **CC-16** | **Wrap-up time is not recorded anywhere on the platform.** Four candidate stores checked, each with a control | |
| **CC-14** | `call-script/answers-report` is live in `campaign-api` (16 hits) with **no gateway line** — a third dead report, same cause. Control: an invented route → 0 | |

---

## Items to build

| ID | What to build | Where | The test that proves it |
|---|---|---|---|
| **M1** | **Deploy SMS STOP / START / HELP.** Review, test and ship branch `compliance/sms-stop-start-help-20260920` (`75c4a6e`). **All four files together, never split** | `sms-api` | Send STOP from a real handset to a test number: the reply is correct, the number is opted out, and a subsequent send to it is **refused**. Then START re-subscribes, and HELP replies. Controls: `isOptedOut` count in the new bundle is non-zero against today's **0**; `SmsRepository` still **6**. |
| **M2** | Update the 10DLC registration to declare `subscriberOptout: true` once M1 is live — **and not before** | `src/pages/admin-settings/compliance/10DLC-brands/` and the registry | The registry shows the updated declaration, dated after M1's deploy. |
| **M3** | **Do-Not-Call enforcement.** 45 files mention DNC. Prove whether a number on a DNC list is actually skipped by the dialler, and make it so if not | `campaign-api` | Put a number on the DNC list, run a campaign containing it, and show the switch never dialled it. Control: the same campaign dials a number **not** on the list. |
| **M4** | **Calling-window rules.** A campaign must not dial outside permitted local hours for the called number's area | `campaign-api` | A campaign scheduled outside the window places **zero** calls, and says why. Control: the same campaign inside the window dials. |
| **M5** | **Abandonment rate.** Measure it, display it, and cap it. 69 files mention abandonment; whether any of it is enforced is unknown | `campaign-api`, reporting | The rate is visible per campaign and a configured cap slows or stops dialling. Control: with the cap raised, the same campaign dials faster. |
| **M6** | **Consent capture and evidence.** 29 files mention consent. Prove what is stored and whether it can be produced on demand | `campaign-api`, contacts | For one contact: the consent record, its source and its timestamp, retrievable through the product. |
| **M7** | Fix CC-13(a) — deploy the disposition `fullName`/`user_uuid` fix — and find and fix CC-13(b) | `campaign-api` | A disposition written today carries both fields. Control: one written before the fix carries neither. |
| **M8** | Record wrap-up time (CC-16) and surface it | `campaign-api`, `agent_status_history` or a new store | Wrap-up time appears for a real agent on a real call. Control: today four candidate stores hold nothing. |
| **M9** | Make the three dead reports answer: dispositions (CC-2), wrap-up codes (CC-3) and `call-script/answers-report` (CC-14). **CC-14's cause is a missing gateway line, not missing code** | gateway config, `campaign-api` | Each report returns non-zero rows for a campaign that has run. Control: an invented report name still 404s. |
| **M10** | **STIR/SHAKEN attestation.** Find out what attestation level outbound calls carry today. `stir` appears in 3 files and `shaken` in **0** — that zero may be a naming false negative, so **run a control before concluding anything** | dialplan, carrier config | A written answer naming the attestation level and the carrier, or a written statement that it is not implemented. |

---

## Must land by Day 5

**M1 first, and alone if necessary.** Then M3, M7, M9.

## Must land by Day 9

M2 (after M1), M4, M5, M8.

## Investigate and report, do not build

M6, M10. Both may turn out to be fine; both may turn out to be launch blockers.
**Report by Day 3 so the owner has time to react.**

---

## What this team must NOT do

- **Do not ship M1's four files separately.** A partial opt-out implementation
  is worse than none — it claims a capability it does not have.
- **Do not act on CC-2's original proposed fix.** Uncommenting those lines would
  have broken the API. The commented lines are not the routes switched off.
- **Do not rebuild the dialler timers, agent states or skills rating writes.**
  All three were reported broken and all three are real (CC-6, CC-7, CC-12).
- **Do not deploy CC-5.** `RequireAdmin` has been live on campaign routes since
  9 September. There is nothing to deploy; treat it as a regression risk only.
- **Send SMS and place calls only to numbers agreed with the owner.** They reach
  real handsets and cost real money.
- Never write the reference product's name into the product.

## What I did not verify

Nothing was re-tested by me today. Every count is quoted from
`docs/PROGRAM-BOARD.md` with its original control, newest 20 September. The
frontend file counts for DNC, consent and abandonment are mine, counted today —
but **a file mentioning a word is not a feature**, which is exactly why M3, M5
and M6 are written as "prove it, then build what is missing" rather than as
builds. The compliance items are written from the board and from general US
telecom requirements; **have a compliance professional confirm the requirements
for your actual markets before 1 October.** I am not one.
