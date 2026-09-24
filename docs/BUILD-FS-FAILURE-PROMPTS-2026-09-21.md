# FP-1 — the "why did my call fail" messages on the phone switch

**Status: TESTED (offline, on 215). Not confirmed, not merged, not deployed,
never run on a live switch.** Builder: Claude, 21 September 2026.
Nothing on 181 was written, reloaded, restarted or dialled. Every command run
there was a read.

Files: `patches/fs-failure-prompts-20260921/`

---

## 1. In plain English

When a call cannot go through, the phone system is supposed to say why —
"not enough credit", "that number does not exist". It has a list of 22
recordings to play. **None of the 22 exists.** So callers hear nothing.

There is a second, bigger problem. **Nothing asks for those messages any
more.** The program that decides where calls go was replaced by a new one. The
new one never calls the message script. It simply ends the call. So adding the
recordings alone would change nothing a caller can hear.

Both have to be fixed for a caller to hear a message. This document fixes the
first and names the second.

---

## 2. Evidence — all from host 181 (`104.194.8.181`, `reliablesite`), 21 Sep 2026, 10:11–10:14 UTC

| # | What was measured | Result |
|---|---|---|
| E1 | Live script, container `mcm-freeswitch`, `/etc/freeswitch/scripts/outbound_call_failure_handler.lua` | 4,474 bytes, mtime 28 Aug 2026, CRLF line endings. Copy saved as `live_handler_181_20260921.lua`. A byte-identical second copy sits at `/etc/freeswitch/outbound_call_failure_handler.lua` (same md5 `b9e95997…`) |
| E2 | Names in it | 25 keys (14 DIALSTATUS, 11 SIP) → **22 distinct .mp3 names** |
| E3 | Each of the 22 searched by stem, any extension, whole container (not `/proc`, `/sys`, recordings) and host `/etc/freeswitch /opt /usr/share/freeswitch /home /root /var/lib` | **22 of 22: NONE** |
| E3c | Control, same loop, same command | `ivr-call_cannot_be_completed_as_dialed` → found at `/etc/freeswitch/sounds/en/us/callie/ivr/8000/…wav` |
| E4 | `/usr/share/freeswitch/sounds/custom` | No such directory. Its parent `/usr/share/freeswitch/sounds` exists, dated May 2025, so it is part of the image, not of the host |
| E5 | The 165 .mp3 files that do exist | All under `/etc/freeswitch/sounds/ivr/<company>/` and `/sounds/mcm/greetings/<company>/` — customers' own menus and greetings. Not platform prompts |
| E6 | Container mounts (`docker inspect`) | Only two binds: `/etc/freeswitch` and `/opt/call-recordings`. Image `safarov/freeswitch`, created 10 Sep 2026 14:49 UTC |
| E7 | Proof the bind mount survives a recreate | `/etc/freeswitch/sounds/mcm/recording-announcement.wav` is dated 1 Sep — older than the 10 Sep recreate — and is still there |
| E8 | mp3 playback possible? | `module_exists mod_shout` → true; `mod_sndfile` → true; `mod_lua` → true |
| E9 | Who answers the switch's "where does this call go?" | `xml_curl` → `localhost:9000` → `python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`, pid 3104258, started 20 Sep 06:10. File mtime 20 Sep 06:08, so the process is newer than the file |
| E10 | Does that Python file call the script? | `grep outbound_call_failure_handler` → **0 matches** in `dialplan_service.py`. Control: the same grep finds it in the two Lua copies and in the old Go binary `/opt/fs-xml-api-1.2.5/fs-xml-api`, which is **not running** |
| E11 | Has the script run at all? | `freeswitch.log` (17–21 Sep) and `freeswitch.log.1` (10–17 Sep): `CALL_FAILURE` → **0 and 0**. Control: `.lua` appears 4,720 and 3,790 times in the same files, so Lua logging works and the zero is real |
| E12 | Static dialplan | `grep -r call_failure /etc/freeswitch/dialplan /etc/freeswitch/autoload_configs` → 0 |

One search of mine was wrong and the control caught it. My first container
search used `-xdev`, which skips the `/etc/freeswitch` mount, and it could not
find the control file either. I reran it without that flag (E3). The first run
is not used as evidence.

**Not measured:** how long this has been true. The logs only go back to the
10 Sep recreate. "Since at least 10 September" is all that can be said.

---

## 3. Each prompt: stock stand-in, or a new recording?

Stock prompts are the American "Callie" voice, 8 kHz. They are very short.
**There is no transcript on the host.** The wording below is read from the
file name and the length. *Somebody must listen to each one before the owner
approves it* — copy them off 181 and play them on a laptop; do not play them
through the switch.

Rule used: a stock prompt is fine when the reason is ordinary telephony (busy,
no answer, wrong number). A new recording is needed when **our platform made
the decision** — money, plan, blocked, suspended — because the caller needs to
know it was a decision, and what to do next.

| Name in the script | Used for | Verdict | Stand-in until then (length) |
|---|---|---|---|
| `ivr-busy_here` | BUSY, 486 | **Stock is enough** | `ivr-user_busy.wav` (0.8 s) |
| `ivr-no_answer` | NO_ANSWER, NOANSWER | **Stock is enough** | `ivr-no_user_response.wav` (1.3 s) |
| `ivr-number_not_found` | 404 | **Stock is enough** | `ivr-unallocated_number.wav` (1.3 s) |
| `ivr-does_not_exist` | 604 | **Stock is enough** | `ivr-unallocated_number.wav` |
| `ivr-invalid_input` | INVALID_INPUT | **Stock is enough** | `ivr-call_cannot_be_completed_as_dialed.wav` (2.1 s) |
| `ivr-bad_request` | 400, UNKNOWN_ERR | **Stock is enough** | same |
| `ivr-not_acceptable` | 488 | **Stock is enough** | same |
| `ivr-call_declined` | 603 | **Stock is enough** | `ivr-call_rejected.wav` (0.9 s) |
| `ivr-call_cancelled` | CANCEL | **No prompt at all** — the caller hung up; nobody is listening | — |
| `ivr-request_terminated` | 487 | **No prompt at all** — same reason | — |
| `ivr-not_available` | NOT_AVAILABLE | New recording R9 | `ivr-no_user_response.wav` |
| `ivr-temporarily_unavailable` | 480 | Shares R9 | same |
| `ivr-server_error` | 500 and the default | New recording R10 | `ivr-please_try_again.wav` (0.9 s) |
| `ivr-bad_gateway` | 502 | Shares R10 | same |
| `ivr-service_unavailable` | 503 | Shares R10 | same |
| `ivr-congestion` | CONGESTION | Shares R10 | same |
| `ivr-channel_unavailable` | CHANUNAVAIL | Shares R10 | same |
| `ivr-low_balance` | LOW_BALANCE, INSUFFICIENT_BALANCE | **New recording R1** | `ivr-call_rejected.wav` |
| `ivr-no_package` | NO_PACKAGE_FOUND | **New recording R2** | `ivr-call_rejected.wav` |
| `ivr-no_rate` | NO_RATE | **New recording R3** | `ivr-no_route_destination.wav` (1.5 s) |
| `ivr-blocked_destination` | BLOCKED_DESTINATION | **New recording R4** | `ivr-call_rejected.wav` |
| `ivr-inactive_destination` | IN_ACTIVE_DESTINATION | **New recording R5** | `ivr-no_route_destination.wav` |
| `ivr-account_suspended` (PA-3) | ACCOUNT_SUSPENDED | **New recording R6** | `ivr-call_rejected.wav` |
| `ivr-account_restricted` (PA-3) | ACCOUNT_RESTRICTED | **New recording R7** | `ivr-call_rejected.wav` |
| `ivr-emergency_not_available` (PA-3) | EMERGENCY_UNROUTABLE | **New recording R8 — most important** | `ivr-call_cannot_be_completed_as_dialed.wav` — see warning |

Why the platform faults do **not** borrow "cannot be completed as dialed":
that sentence blames the number the caller typed. When the fault is ours or
the carrier's, that is untrue. "Please try again" is short but true.

**Warning on R8.** The stand-in tells a person in an emergency that they
misdialled. Nothing in the stock set is better. R8 should be recorded first.
It is never to be tested by dialling an emergency number.

### Scripts for the owner to approve

Ten recordings. Format: WAV, 8 kHz, mono, 16-bit — the same as the platform's
existing `recording-announcement.wav`, and no mp3 module needed.

| # | File | Words |
|---|---|---|
| R1 | `ivr-low_balance.wav` | "There is not enough credit on this account to make this call. Please add credit, or contact your administrator." |
| R2 | `ivr-no_package.wav` | "This account does not have a calling plan that covers this call. Please contact your administrator." |
| R3 | `ivr-no_rate.wav` | "Calls to this destination are not available on your plan. Please contact your administrator." |
| R4 | `ivr-blocked_destination.wav` | "Calls to this destination are blocked on your account. Please contact your administrator." |
| R5 | `ivr-inactive_destination.wav` | "Calls to this destination are switched off at the moment. Please contact your administrator." |
| R6 | `ivr-account_suspended.wav` | "This account has been suspended. Please contact your administrator." *(PA-3's wording, unchanged)* |
| R7 | `ivr-account_restricted.wav` | "This account cannot make this type of call. Please contact your administrator." *(PA-3's wording, unchanged)* |
| R8 | `ivr-emergency_not_available.wav` | "This phone service cannot connect your emergency call. Hang up now, and call from a mobile phone or a landline." |
| R9 | `ivr-not_available.wav` | "The person you are calling is not available right now. Please try again later." |
| R10 | `ivr-server_error.wav` | "Sorry, we could not connect your call. Please try again in a few minutes." |

R8 is a safety message. The owner may want a lawyer or the carrier to read it
before it is recorded. Questions for the owner are in section 7.

---

## 4. Where the files live, and how they survive a recreate

The mod_audio_stream lesson (10 Sep): anything that lives only inside the
container is lost when the container is recreated. The script's present folder,
`/usr/share/freeswitch/sounds/custom/en/ivr/`, is inside the container. Making
it there would work until the next recreate and then silently stop.

**Proposal: `/etc/freeswitch/sounds/mcm/failure/`.**

- `/etc/freeswitch` is a bind mount from the host (E6). Files there are on the
  host's disk, not in the container.
- It is already proven to survive: the platform's own `sounds/mcm/*.wav`
  predate the 10 Sep recreate and are still there (E7).
- It needs **no change to how the container is started**, no restart and no
  reload. A Lua script is read fresh on each call.
- `/etc/freeswitch` is already in the nightly backup path? **Not checked.** To
  confirm before deploy.

Three layers, so one failure is not fatal:

1. **Git is the source of truth.** The recordings, the Lua and a sha256 list go
   in the `fs-xml-api` repository beside PA-3's `delivery/lua/`. Today the
   live Lua is in no repository at all.
2. **The bind-mounted folder** holds the deployed copy.
3. **The stock fallback in the Lua** means that even if the folder vanishes,
   the caller still hears something true, and the log says which recording was
   missing.

Plus `check_prompts.sh` — read-only, has its own control, lists which names
resolve. To be run after every recreate, next to the
`module_exists mod_audio_stream` check.

---

## 5. The code change — a patch on PA-3's file, not a second script

`/home/ucaas/wt-fs-xml-api-enforcement/delivery/lua/outbound_call_failure_handler.lua`
(branch `build/service-state-enforcement-20260921`, commit `125c516`, md5
`1512a371…`) already has the fallback resolver. That file belongs to the PA-3
builder. **I have not edited it.** `handler-FP1.patch` applies cleanly on top
of it (checked with `patch` + `cmp`) and is offered to that builder.

What the patch changes, all marked `FP-1`:

1. `AUDIO_BASE_PATH` → `/etc/freeswitch/sounds/mcm/failure/`.
2. The fallback table covers **every** name. The reference covered 7 of 26; the
   other 19 would still have been silent.
3. CANCEL and 487 play nothing, on purpose.
4. Five fault codes share `ivr-server_error`; 480 shares `ivr-not_available`.
5. A `.wav` recording is preferred; the `.mp3` name still works.
6. **A bug in the reference:** it sets `call_failure_message_played=true` even
   when no file was found and nothing played. The patch reports what happened.
7. `ivr-server_error` and `ivr-no_rate` stand-ins changed, for the reason in
   section 3.

### Test result (215, `lua5.3`, no switch involved)

`test_handler.lua` stubs the switch. Its "disk" is the real listing of 315
stock prompts taken from 181 (`stock_ivr_181_20260921.txt`). 190 checks: every
code with stock only, with a bespoke file, with an empty disk, plus four
behaviours that must not change.

| Script under test | Failed checks |
|---|---|
| Live script from 181 (control — must fail) | **97 of 190** |
| PA-3 reference, unpatched | **54 of 190** |
| Reference + `handler-FP1.patch` | **0 of 190** |

Honest note: 2 of the reference's 54 failures exist only because the test looks
in the new folder. The other 52 are real: 19 silent codes, 2 prompts played to
a caller who has gone, 31 false "played" flags.

```
cd patches/fs-failure-prompts-20260921
lua5.3 test_handler.lua <handler.lua> stock_ivr_181_20260921.txt
```

**What this test does not prove:** that FreeSWITCH plays the file, that early
media reaches a web-phone caller, or that any live call reaches the script.

---

## 6. The blocker this work found — not fixed here

**The live router never calls the script (E9–E11).** `dialplan_service.py`
ends refused calls with `hangup CALL_REJECTED` and says why in its own comment.
Until it runs the script before hanging up, FP-1 is recordings nobody hears.

That is a change to the live call router. It belongs to the switch builder
(PA-3 lane / voip-engineer), needs its own Change Card, and is **OPEN**.
DEPLOY.md on the PA-3 branch already knows the Python router is the live one.
It does not say that the router never invokes the Lua. It should.

Order by dependency:

1. **P0** — owner approves wording R1–R10 (R8 first).
2. **P0** — PA-3 builder takes or rejects `handler-FP1.patch`.
3. **P1** — record R1–R10; commit with sha256 list.
4. **P1** — router change so refusals run the script (separate lane, OPEN).
5. **P1** — deploy files + Lua to 181: owner approval, auditor watching, no
   other deploy running. Copy only; no restart.
6. **P2** — live verify from a test extension to a safe non-emergency number
   that is known to fail (for example a blocked test destination).
7. **P2** — remove the stray duplicate Lua at `/etc/freeswitch/` root, once it
   is confirmed nothing points at it.

## 7. Change Card

> **What:** give the phone switch real "why your call failed" messages, in a
> folder that is not lost when the container is rebuilt.
> **Why:** today all 22 are missing and failed calls are silent.
> **Where:** host 181, container `mcm-freeswitch`; code on branch
> `build/service-state-enforcement-20260921` (fs-xml-api) and this repo's
> `patches/fs-failure-prompts-20260921/`.
> **Customer effect:** none until the router change also lands. Then: a short
> spoken reason instead of silence.
> **Risk:** low for the files and Lua (nothing calls them yet). Medium for the
> router change, which is separate.
> **Testing:** 190 offline checks pass. Live test only after deploy, never to
> an emergency number.
> **Saving:** GitHub `bideptart/Unified`, branch `build/fs-failure-prompts-20260921`.
> **Release:** saved only.

### Questions for the owner

1. Are the words in R1–R10 right? Should R8 be checked by a lawyer or the
   carrier first?
2. "Contact your administrator" — or should it name a support number?
3. One English voice for now, or other languages too (India)?
4. Who records them — a person, or a text-to-speech voice?
5. May the switch builder be asked to make the router call the script?
