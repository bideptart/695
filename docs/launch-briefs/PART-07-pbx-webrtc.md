# Part 7 — Cloud PBX and WebRTC calling

**Team profile:** VoIP engineers who know FreeSWITCH and Kamailio, 2 people
**Starts:** Day 1. **Feature freeze:** Day 5.

The nine ground rules in section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to
every item. Read `docs/PLATFORM-MAP.md` before you touch anything on 181.

---

## The goal in one sentence

Every call control a customer can see on a screen is obeyed by the switch — and
where it is not, the screen says so honestly.

---

## Where the phone system actually is

**FreeSWITCH runs on 181**, the same box as the APIs, in Docker as
`mcm-freeswitch`. Confirmed behaviourally: `hostname` = `reliablesite`, container
up 8 days, **16 live channels**, 5,915 `New Channel` log lines.

**Kamailio also runs on 181**, as a native package, not Docker. It is the
**public SIP edge on `0.0.0.0:5060/5061`. FreeSWITCH itself listens only on
`127.0.0.1`.** Six checks each with a control: `which` → `/usr/sbin/kamailio`;
8 dpkg packages (control: 5 for docker); 26 live processes; `kamcmd core.uptime`
3 days; `sl.stats` 14,786 200-responses.

**Anything about calls, queues or recordings is tested on 181.** Never on
`142.93.121.121` — it is retired and five findings evidenced there had to be
thrown away.

---

## What already works — do NOT rebuild any of this

The record on this area has been **wrong more often than right**, and every one
of these was written down as broken before being disproven with a control:

| Feature | The correction |
|---|---|
| **The 8 "dropped" queue settings** | **WRONG.** Queue callback with return call, place-in-line, expected wait and the rest are real. Board P1-1 |
| **Away dates / after-hours action** | **WRONG — a naming false negative.** `closed_hour_action` appeared 0 times in the dialplan because the Go struct renames it `AfterHourAction`. Board P1-2 |
| **Company rules the switch does not read** | **WRONG. All nine settings an admin can see ARE read**, each with a named file and line. Board P1-3 |
| **Country blocking stops no call** | **WRONG, and the strongest correction on the board.** `international_refusal()` is enforced on the outbound path. Board P1-5 — **LIVE VERIFIED** |
| **Agent states are fake** | **Settled: they are real.** A commit titled *"the status is a connection, not a sign-in"* renamed **one of two columns** and has been misread ever since. Board CC-6 |
| **The four dialler timers / hard-coded 30-second waits** | **Real settings, and the hard-coded waits are gone**, with a control. Board CC-7 |
| **Ring group ring strategy** | **Was** genuinely broken — `department_bridge_target()` collapsed five choices into two. **Fixed and DEPLOYED 20 Sep 09:38.** Board CC-8. Needs live verification, not rebuilding |
| **Skills routing using stale ratings** | **WRONG. The write exists end to end.** Board CC-12 |
| **campaign-api at 100% CPU with 260 restarts** | **Not real.** Measured 6.4% CPU and **0 unstable restarts** against 260 total with 3.8 days uptime. Board CC-15 |
| **Recordings not reaching storage** | **Not real.** 666 distinct recordings uploaded and linked in 14 days. Board B-NEW-1 |

**Before you conclude any feature is missing, run a control.** Four separate
"missing feature" findings on this project were someone searching for the wrong
name. Search by behaviour, never by service name.

---

## What is genuinely open

| Board row | The problem | Evidence and control |
|---|---|---|
| **CC-9** | *"The routing WORKS; nothing ever RELEASES it."* A campaign number is routed correctly but `route_number` is absent from `campaign-api`, so the number is never released back | Row corrected 19 Sep — the original "never read" was wrong |
| **CC-10** | **"Hold callers when no one is on duty" does nothing.** Its only consumers feed `mod_callcenter`, which **is not loaded** — `module_exists` → **false** | A patch is written: `backend-patches/freeswitch/patch_lua_hold_when_no_agent.py` |
| **P1-9** | A person's own recording choice was thrown away; `dialplan_service.py:3360-3368` returned the company-wide answer. **Fixed and DEPLOYED 20 Sep 06:10 — not yet LIVE VERIFIED** | This is the owner's own reported bug |
| **P1-11** | **The call screen's Recording badge cannot tell the truth**, which is why the owner believed the P1-9 fix had failed. Two faults stacked: the new console dropped half the logic, and the "correct" control it was compared against is itself wrong — line 240 derives `shouldActivateRecording` from `user.settings.recording.automatic.enabled` **alone** and never reads the company rule. That is the exact mistake the switch made until P1-9 shipped | Read the row before touching either file |
| **B-NEW-6** | **107 recordings under 4,096 bytes (~0.13s of audio) were discarded in 14 days.** This is deliberate and correct behaviour by the uploader — but nobody has told the owner it happens | Needs a decision, not a fix |
| **row 37** | `fs-configuration-manager` **has no concept of a skill.** `skill` appears **0** times in the running binary and **0** times in its source, against a control of `func ` **57**. The caller's `~skill` suffix is dropped here. The source is `fs-configuration-api` on 215 — **not** `-manager`, which is why two earlier searches found nothing | Board Q-7 |
| **UNVERIFIED** | **Nobody knows which command creates callee-leg-named recordings.** `start_record.lua` provably never runs on them (**0 of 232** EXECUTE lines); `dual_leg_record.lua` never invoked; `uuid_record` not logged at the current level | `PLATFORM-MAP.md` |

---

## Items to build

| ID | What to build | Where | The test that proves it |
|---|---|---|---|
| **V1** | **Live-verify CC-8 and P1-9.** Both are deployed and neither has been proven on a real call. This is the cheapest high-value work in the brief | 181 | For CC-8: place a call into a ring group set to each of the five strategies and show five **different** behaviours in `fs_cli`. Control: today three of five behave identically. For P1-9: a user who chose "do not record" is not recorded on a call in a company whose default is record. |
| **V2** | Fix the Recording badge so it reads **both** the user setting and the company rule, matching what the switch now does | the call screen, line ~240 | The badge matches the switch's actual decision in all four combinations of user/company setting. Control: today it is wrong in at least two of them. |
| **V3** | Make "hold callers when no one is on duty" work. Either load `mod_callcenter` or reroute the behaviour. A patch exists — review it, do not assume it is right | `backend-patches/freeswitch/patch_lua_hold_when_no_agent.py` | Call a queue with zero agents on duty: the caller hears hold treatment, not a hangup. Control: `module_exists` now true, or the alternative path named and traced in the log. |
| **V4** | Release campaign numbers after use (CC-9) | `campaign-api` | A campaign number is reusable by the next campaign. Control: today it is not released; show the before state. |
| **V5** | Teach `fs-configuration-api` about skills, so the `~skill` suffix survives | `fs-configuration-api` on 215 | `skill` count in the rebuilt binary is non-zero (control: `func ` 57 unchanged), and a skill-routed call reaches the right agent. |
| **V6** | Settle the callee-leg recording question. Raise the FreeSWITCH log level or trace one live WebRTC call, and **write down which command does it** | 181 | The named command, in the log, for one traced call. Until then this stays UNVERIFIED — say so rather than guessing. |
| **V7** | **Desk phones and WebRTC both work for a new customer.** Provisioning, registration through Kamailio, audio both ways, hold, transfer, DTMF | 181, `sip-user-data-api`, `backend-patches/desk-phones/` | Part 4's manual script (T6) passes on a real handset and in a browser, both recorded with the host named. |
| **V8** | **Emergency calling — find out, but it is no longer a launch blocker.** The owner decided on 21 Sep that an emergency-calling notice is not needed for launch. **The investigation still runs**, because it is an hour of work and you cannot answer a customer's question without it. There is `e911`/`911` code in the frontend whose behaviour has never been audited | dialplan on 181, `src/` | A written answer to three things: where does the call go, what address is presented, and what does the caller hear. Hand it to the owner. **The lawyer engaged for Part 5A item W3 is being asked separately whether an obligation exists** — if they say yes, this reopens as a blocker. |
| **V9** | Report B-NEW-6 to the owner: 107 very short recordings were discarded in 14 days. Ask whether that is wanted | — | An owner decision recorded. |

---

## Must land by Day 5

V1, V2, V3, V7. **V1 is first** — two fixes are already deployed and unproven,
and proving them costs hours, not days.

## Must land by Day 9

V4, V5, V9. V8 is now investigate-and-report, not a blocker. V6 is investigation and can slip.

## Explicitly out of version one

Skills-based routing beyond V5, advanced call flows, and anything requiring a
FreeSWITCH upgrade. Say no and put it in phase two.

---

## What this team must NOT do

- **Do not restore FreeSWITCH without Kamailio.** FreeSWITCH listens only on
  `127.0.0.1`. A rebuild that skips Kamailio produces a switch no phone can
  reach.
- **Do not rebuild anything in the "already works" table.** Read the board row
  first; several were "broken" on paper for weeks while carrying real traffic.
- **Do not deploy.** The owner's developer performs every deploy, with the
  owner's written approval, and never while another team is deploying.
- Do not test anything on `142.93.121.121`.
- **Real calls cost real money and reach real phones.** "No real customers" does
  not mean no real-world effects. DIDs are genuinely billed — 11 nightly. Agree
  a test number and a budget with the owner before load testing.

## What I did not verify

I did not connect to 181, did not run `fs_cli`, and did not place a call. Every
measurement above is quoted from `docs/PLATFORM-MAP.md` and
`docs/PROGRAM-BOARD.md` with its original control and date — the newest is
20 September, the oldest 18 September. Four rows here are **CLAIMED or DEPLOYED
but never independently retested** (CC-8, CC-9, CC-10, P1-9). Re-run each check
with its control before building on it.
