# Live in-call test plan — board rows 5–8, 29 September 2026

**Written for a competent phone tester with no knowledge of this codebase.**
Read the "before you dial anything" section first — one of the four tests
cannot be run today, for a reason that has nothing to do with the phone call.

**Cost so far: $0.** Everything in this document was checked without placing a
real call — either by reading the running code directly, or by sending a
harmless request that touches no real telephone line. Nothing here has spent
any of the $5 budget.

**Authorised numbers, and only these two:**
- India: `918149461034`
- US: `+12135103420`

Do not dial any other number. If a step below seems to need a third number,
stop and ask before improvising.

---

## Before you dial anything: test 4 (supervisor whisper) cannot run today

This is not a "let's see if it works" item — it is confirmed absent, three
separate ways, with nobody on a call:

1. **The code that would answer a whisper/listen request does not exist in
   the program that is currently running.** Searched the exact running file
   (`/opt/esl-manager/lib/index.js` on `104.131.68.96`) for the string
   `callcenter.monitor` — zero matches.
2. **A working version of it exists, but only in an unused backup.** A file
   named `index.js.bak-monitorv2-20260910-170305` sitting next to the live
   one contains a complete, real implementation — it subscribes to
   `callcenter.monitor` and answers with a real result. It was never carried
   forward into what's running now (there are five other monitor-related
   backups from the same day, suggesting several attempts before the current,
   monitor-less build became the one that stuck).
3. **Live-tested it anyway, with a fake call ID, zero cost:** sent the
   platform's own internal request for a supervisor listen and timed it —
   it took exactly 10.018 seconds and came back
   `{"ok":false,"error":"call manager did not answer"}`. Ten seconds is the
   code's own timeout for "nobody picked this up" — an actual, silent
   confirmation that nothing is listening, not a fluke.

**What this means:** no phone call, however carefully run, will make test 4
pass right now. The feature has to be restored first — that is a separate,
real decision (bringing back code that already worked once), and it is
explicitly out of scope for "test the system as it currently runs." Flag it
to the owner as its own item; do not spend any of the budget trying to work
around it.

Tests 1–3 do not have this problem — the code that would carry them out is
confirmed present and reachable in the currently running program (checked the
same way, see "Mechanism check" below).

---

## Mechanism check — done with $0 spent, no real call

Two of the four actions can be triggered by this session directly, through
the platform's own internal server-to-server door (not the browser). Proven
safe and live, with a fake call ID that touches no real phone line:

| Action | Result |
|---|---|
| Blind transfer | Sent instantly, accepted (`HTTP 200`). The platform's own log shows it reached the real call-control code, which then correctly told FreeSWITCH to transfer a call ID that doesn't exist — FreeSWITCH answered `-ERR No such channel!`, exactly as it should for a fake ID. The pipe from "browser button" to "real switch command" is alive end to end. |
| Supervisor whisper | Sent, waited 10 seconds, refused — see above. The mechanism itself works (it asked, and got a clean "nobody answered" back); what's missing is the code that would have answered. |

Park and "add a third person" have **no such internal door** — only a real
person logged into the app can trigger them, because they are sent from the
browser itself, not from a server-to-server call. This session cannot
generate a real one of those without either a real login (which it will not
attempt to obtain for someone else's account) or a real human doing it.

---

## Roles used throughout this plan

- **[SWITCH]** — something this session can read directly from the phone
  system's own logs: a call ID, a channel state, "the switch says the
  transfer completed," a timestamp. Objective. Does not require anyone to
  say what they heard.
- **[HUMAN]** — something only a person on that specific call leg can
  report: "I heard hold music," "I could hear the supervisor but the
  customer couldn't," "the call went quiet for a second." No log line
  substitutes for this. Keep these two kinds of evidence in separate columns
  in whatever report comes out of running this — that separation is the
  thing most likely to get blurred later if it isn't written down now.

**Minimum people needed:** one person acting as the agent (logged into the
console/app), reachable at whichever of the two authorised numbers is *not*
being used as "the customer" for that test, so they can answer as a second
party when a test needs one (attended transfer, the third person in a
conference). If only one person is available, tests 1 (attended half) and 3
cannot be completed — say so rather than skipping the check silently.

**Coordination:** this session has no phone and no ears. Every [HUMAN] line
below must be told to this session (or to whoever is relaying) as it happens,
in real time — "answered," "transfer done," "I heard the hold tone" — not
reconstructed afterward from memory.

---

## Pre-flight, once, before any test

1. Confirm who is the agent (logged into the console, e.g. `/phone`) and
   which of the two authorised numbers they can be reached at for the tests
   that need a second/third party.
2. This session opens a live tail of `/root/.pm2/logs/esl-manager-out.log`
   on `104.131.68.96` and has `fs_cli` ready, so every step below is captured
   as it happens rather than reconstructed after.
3. Agree the order: **1 (blind), 1 (attended), 2 (park), 3 (conference)** —
   skip 4, per above. Confirm again out loud that only the two authorised
   numbers will be dialled.

---

## Test 1a — Blind transfer

**Setup:** Agent calls one authorised number (acting as "the customer").
Customer answers.

| Step | Who | What happens | Evidence |
|---|---|---|---|
| 1 | Agent | Places the call to the authorised number | [SWITCH] channel created, logged with a sip_call_id and timestamp |
| 2 | Human at that number | Answers | [HUMAN] confirms "answered", time noted |
| 3 | Agent | Presses **Transfer**, chooses "Transfer now" (blind), targets a second internal extension | [SWITCH] the transfer command and FreeSWITCH's reply, by sip_call_id |
| 4 | The second extension | Should now ring / the original caller should now be connected there | [HUMAN] the person at the authorised number confirms whether the call reached the new destination cleanly, and whether there was any gap or dead air |

**Pass condition:** [SWITCH] shows a transfer command issued and accepted by
FreeSWITCH for the real sip_call_id, AND [HUMAN] confirms the call actually
landed somewhere sensible with no dropped audio.

---

## Test 1b — Attended (warm) transfer

**Setup:** same starting call as 1a, freshly re-established (a completed
blind transfer ends the original call, so start this one clean).

| Step | Who | What happens | Evidence |
|---|---|---|---|
| 1–2 | Agent / Human | Same as 1a steps 1–2 | Same as above |
| 3 | Agent | Presses **Transfer**, chooses "Ask first" and picks a second party (an internal extension a second person can answer, or the *other* authorised number if that's the only second line available) | [SWITCH] a consult leg originated, its own sip_call_id |
| 4 | Second party | Answers the consult leg | [HUMAN] **the second party** confirms they can hear the agent, and — this is the point of the test — **the original caller confirms they do NOT hear this conversation** (they should be on hold/hearing hold music) |
| 5 | Agent | Presses **Complete transfer** | [SWITCH] the original leg is bridged to the second party's leg; the agent's own leg drops |
| 6 | Original caller | Confirms who they're now speaking to | [HUMAN] must be the second party, not the agent, and audio must be clean |

**Pass condition:** both [HUMAN] confirmations in steps 4 and 6, plus
[SWITCH] showing the leg changes matching that story. If the original caller
ever hears the consult conversation, that is a real defect, not a maybe —
say so immediately, don't average it away as "mostly worked."

---

## Test 2 — Park and retrieve

**Setup:** Agent has a live call with one authorised number, same as test 1's
setup.

| Step | Who | What happens | Evidence |
|---|---|---|---|
| 1–2 | Agent / Human | Establish the call | [SWITCH] + [HUMAN] "answered" |
| 3 | Agent | Presses **Park** | [SWITCH] a park command issued; the channel's state should change to parked, not hung up |
| 4 | Person on hold | Reports what they hear | [HUMAN] **must specifically say whether they hear hold music/silence/a park announcement**, and whether the line stays open (not dropped) |
| 5 | A *different* handset/browser tab, logged in as an agent | Retrieves the parked call (the park slot/orbit number, or the console's park strip) | [SWITCH] the retrieving leg bridges to the parked call's leg |
| 6 | Person who was on hold | Confirms audio resumed and who they're talking to | [HUMAN] time noted, any gap reported |

**Pass condition:** [HUMAN] confirms real hold treatment (not dead air, not a
hangup) and that a genuinely different handset retrieved it and audio
resumed cleanly. [SWITCH] evidence alone is not enough here — a channel that
"looks parked" in the logs but plays nothing or drops audio is exactly the
kind of gap only a human catches.

---

## Test 3 — Add a third party / three-way

**Setup:** Agent has a live call with one authorised number.

| Step | Who | What happens | Evidence |
|---|---|---|---|
| 1–2 | Agent / Human | Establish the call | [SWITCH] + [HUMAN] |
| 3 | Agent | Presses **Add**, brings in a third party (a second internal extension, or the other authorised number) | [SWITCH] a new leg originated and joined into a conference; look specifically for the participant count and each leg's state |
| 4 | All three parties | Each confirms they can hear **both** of the other two | [HUMAN] — get this from each of the three separately, don't accept "sounds fine" from just the agent |
| 5 | Agent | Drops (mutes/removes) one participant | [SWITCH] that leg leaves the conference |
| 6 | Remaining two | Confirm they can still hear each other and the removed person is gone | [HUMAN] |

**Pass condition:** all three confirm mutual audio in step 4, and the
remaining two confirm continuity in step 6. If any one of the three reports
one-way audio (can hear but not be heard, or vice versa), that is the
specific, real failure mode to capture precisely — which direction, for
which party.

---

## After each test, capture (per test, not just at the end)

- The real sip_call_id(s) involved and the exact times of each step.
- The [SWITCH] log lines from `esl-manager-out.log` for that window.
- The [HUMAN] statements, quoted close to verbatim ("I heard hold music and
  then it went quiet for about 2 seconds before the retrieval" is useful;
  "worked" is not).
- Running cost so far, checked against the $5 ceiling before starting the
  next test.

**Identifiers (sip_call_ids, exact log lines) belong in the branch report
this plan's results get written up into — not pasted into a message to the
orchestrator.** Report pass/fail and the [HUMAN] statements there; keep the
raw identifiers in the durable written record.

---

## What this plan deliberately does not attempt

- Test 4 (supervisor whisper), for the reasons above — a deploy decision, not
  a testing one.
- Any number other than the two authorised ones.
- Minting or obtaining a login for anyone else's account, for park/add-party
  or anything else. Those two need a real person genuinely logged in; there
  is no shortcut in this plan that avoids that, and none should be added
  later without asking first.
