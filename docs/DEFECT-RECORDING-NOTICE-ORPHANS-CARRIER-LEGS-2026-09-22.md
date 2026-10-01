# DEFECT — the outbound recording notice orphans carrier legs

**Status: OPEN.** Diagnosed, not fixed. Nothing has been changed on the switch.

| | |
|---|---|
| **Found** | 22 September 2026, during the Section 8 load review |
| **Host** | `104.194.8.181` ("181", hostname `reliablesite`) — FreeSWITCH 1.10.12 in container `mcm-freeswitch` |
| **File** | `/opt/fs-xml-api-1.2.5/dialplan_service.py`, sha256 `b3ecd55ffacfed8a…`, md5 `22be917025c0fb7b`, mtime 2026-09-21 14:02:59 |
| **Running process** | pid 1974744, started 2026-09-22 10:55:09 — newer than the file, so this is the code in service |
| **Severity** | Leaks live carrier legs indefinitely. Currently cosmetic-plus-billing; becomes customer-visible the moment any limiter counts the outbound path |
| **Frequency** | 9 wedged sessions against 22,844 sessions since boot (~0.04%), accumulated over 11 days of uptime |
| **Separate from Section 8** | Yes. This is a recording-and-compliance path and should ship as its own change |

---

## 1. What is wrong

Two lines export a **blocking** `playback` onto the outbound carrier leg, to be run
the instant that leg answers. When the bridge hand-off and that playback race each
other and the playback wins, the bridge never completes. Both legs survive with
nothing owning them, and nothing on the box ever tears them down.

### The two sites

Both are in `company_recording_notice_actions()`, defined at **line 3895**, called
only from `recording_actions()` at **line 3927**, which is called from the outbound
path in `build_user_dialplan()` (line 4263) and from the inbound paths.

**Site A — the company's own recorded notice, line 3919:**

```python
if direction == "outbound":
    return [{"application": "export", "data": "execute_on_answer=playback %s" % path}]
```

**Site B — the stock notice, lines 3930-3933:**

```python
if direction == "outbound":
    notice = [
        {"application": "export",
         "data": "execute_on_answer=playback /etc/freeswitch/sounds/mcm/recording-announcement.wav"},
    ]
```

`export` sets the variable on the A-leg **and pushes it onto every outbound leg
created from it**. So the carrier B-leg carries `execute_on_answer=playback …` and
runs a blocking four-second application on its own thread at the moment it answers.

Both sites are implicated by the evidence: seven of the eight stuck carrier legs
were playing the stock `recording-announcement.wav` (site B) and one was playing a
company greeting `mcm/greetings/d549dcdf-…/b62eceb8-….mp3` (site A). **It is the
mechanism, not the file.**

---

## 2. The proof the playback completed rather than hung

This is the reading that rules out "the file is broken" and "playback is stuck",
which is where anyone will start. Read from three independent stuck legs, created
days apart:

| Variable | `d8aef85d…` | `853a423c…` | `0c1d9eb4…` |
|---|---|---|---|
| `variable_playback_last_offset_pos` | 32044 | 32044 | 32044 |
| `variable_playback_samples` | 32044 | 32044 | 32044 |
| `variable_playback_seconds` | 4 | 4 | 4 |
| `variable_playback_ms` | 4005 | 4005 | 4005 |
| `variable_current_application` | playback | playback | playback |
| `Channel-State` | CS_EXCHANGE_MEDIA | CS_EXCHANGE_MEDIA | CS_EXCHANGE_MEDIA |

`playback_samples`, `playback_seconds` and `playback_ms` are written by
`switch_ivr_play_file` **when the playback finishes**. `playback_samples` equals
`playback_last_offset_pos`, and 32044 samples is the whole file: the WAV is PCM
mono 8000 Hz 16-bit, 64,166 bytes, whose data chunk is 32,044 samples.

**So the announcement played to the end, in 4.005 seconds, and returned.** The leg
is stuck *after* the playback, not in it. `current_application` still reads
`playback` only because nothing has executed since.

Re-read 4 seconds apart, the offset did not move — it is a finished playback's
record, not a stalled one.

---

## 3. Both halves of the deadlock, caught live

Read 2026-09-22 11:47 UTC. These two channels point at each other and have been
wedged for 76 hours.

| | `cee1a0a9-bcb3-4932-85ba-b77d1b9ba270` | `7a0a053f-3385-471d-8be5-aca2b452eac6` |
|---|---|---|
| Role | A-leg (the handset's call) | B-leg (the carrier) |
| `Call-Direction` | inbound | outbound |
| `Channel-State` | `CS_EXECUTE` | `CS_EXCHANGE_MEDIA` |
| `Answer-State` | **early** | **answered** |
| `variable_endpoint_disposition` | `EARLY MEDIA` | `ANSWER` |
| `variable_current_application` | **`bridge`** | **`playback`** (completed) |
| `variable_bridge_uuid` | `7a0a053f…` | `cee1a0a9…` |
| Company | `dce7d7ea-d5d6-4c40-95e0-8cebd8d97081` ("Unified 1") | — |
| Created | 2026-09-19 07:43:58 | 2026-09-19 07:43:58 |
| `uuid_exists` | **true** | **true** |

Read it across the row: **the carrier answered and ran its announcement; the A-leg
never left EARLY MEDIA and is still sitting inside `bridge`.** The bridge never
completed, so the A-leg's `bridge` never returned and the B-leg's playback finished
into nothing. Neither half owns the other.

The other seven wedges are the same failure one step further on — the A-leg
eventually died, leaving the carrier leg orphaned and answered. That is why their
`variable_bridge_uuid` names a session that no longer exists:

| Stuck carrier leg | Age | Partner alive? | Playing |
|---|---|---|---|
| `7a0a053f…` | 75.8 h | **yes** (`cee1a0a9`, itself wedged) | recording-announcement.wav |
| `bf4cd37d…` | 73.3 h | no | company greeting `.mp3` (site A) |
| `d8aef85d…` | 48.2 h | no | recording-announcement.wav |
| `bbde67e2…` | 25.7 h | no | recording-announcement.wav |
| `e2240fa8…` | 24.7 h | no | recording-announcement.wav |
| `f051d1a6…` | 23.0 h | no | recording-announcement.wav |
| `853a423c…` | 21.9 h | no | recording-announcement.wav |
| `0c1d9eb4…` | 6.4 h | no | recording-announcement.wav |

All eight are `sofia/external-carrier/…@38.147.130.91`. All answered. All with a
completed playback.

The live dialplan already sets `sched_hangup +14400 ALLOTTED_TIMEOUT` on this path.
It fired on the oldest of these about 71 hours before the reading and **the channel
survived it**. There is no cron, no watchdog, and no other reaper on the box:
`crontab -l` returns one line and it is not this.

---

## 4. THE CONTROL — why this is a diagnosis and not a theory

**The inbound branch of the same function does the same job by a different
mechanism, and has produced zero wedges.**

Lines 3935-3937 (stock) and 3920-3921 (company's own — the `return` immediately
after site A's outbound branch):

```python
notice = [
    {"application": "pre_answer", "data": ""},
    {"application": "playback", "data": "/etc/freeswitch/sounds/mcm/recording-announcement.wav"},
]
```

The inbound path plays the **same file**, of the same length, for the same
compliance reason. The differences are exactly the ones this diagnosis turns on:

| | Outbound (wedges) | Inbound (control — no wedges) |
|---|---|---|
| How the notice is attached | `export execute_on_answer=…` | ordinary dialplan actions |
| Which leg plays it | the carrier B-leg | the leg's own channel |
| Whose thread runs it | the B-leg's, inside the answer hook | the leg's own dialplan thread |
| Races the bridge hand-off? | **yes** | no |
| Somewhere to continue to afterwards? | **no** — an originated leg has no dialplan | yes, the next dialplan action |
| Wedged sessions observed | **8 of 8 playback wedges** | **0** |

Same file, same duration, same function, same switch, same 11 days. The only
variable is the attachment mechanism. That is what makes this causal rather than
correlational, and it is the single most important paragraph in this document — do
not let it be summarised away.

Two further consistency checks that hold:

- **Every one of the eight is `Call-Direction: outbound`.** Not one inbound leg is
  among them. If the file or the codec were at fault, inbound legs would wedge too.
- **The rarity matches a race.** 9 in 22,844 sessions is 0.04%, which is what a
  four-second window on an otherwise-working path looks like. A broken file would
  wedge every call.

---

## 5. What a fix would touch

**Do not fold this into Section 8.** It is a recording-and-compliance path.

Code:
- `/opt/fs-xml-api-1.2.5/dialplan_service.py:3919` — site A
- `/opt/fs-xml-api-1.2.5/dialplan_service.py:3930-3933` — site B
- both inside `company_recording_notice_actions()` (3895), reached via
  `recording_actions()` (3927)

Also carrying the same construction, and needing the same change:
- `backend-patches/fs-xml-api/apply-recording-announcement-and-coverage.sh`
- `backend-patches/fs-xml-api/README-recording-announcement-and-coverage.md`

Whatever is chosen must preserve the compliance behaviour: **on an outbound call the
notice plays to the called party.** Any fix that moves it to the A-leg changes who
hears it and is a product decision, not an engineering one.

### What was established about the available mechanisms, read-only on 181

All counts below are from `strings /usr/lib/libfreeswitch.so.1.0.0` inside
`mcm-freeswitch`, with a positive control (`hangup_after_bridge` = 1,
`continue_on_fail` = 1) and an invented control (`zzz_not_a_real_var` = 0).
An earlier run of this check used the wrong library path; the positive control
returned 0 and caught it, and the numbers here are from the corrected run.

| Mechanism | Present in this build | Note |
|---|---|---|
| `execute_on_answer` | yes | what is used today, and the cause |
| `api_on_answer` | yes | |
| **`execute_on_orphaned_bleg`** | **yes** | see below |
| **`api_on_orphaned_bleg`** | **yes** | |
| `bridge_answer_timeout` | yes | |
| `execute_on_pre_bridge` / `execute_on_post_bridge` | yes | |
| `bridge_pre_execute_bleg_app` / `_data` | yes | still blocking |
| `uuid_broadcast` | yes — `<uuid> <path> [aleg\|bleg\|holdb\|both]` | usage confirmed from the command's own `-USAGE:` error |
| `media_timeout`, `progress_timeout`, `bgapi_on_answer` | **no** | do not propose these |

**The live dialplan uses none of the orphan or bridge-timeout hooks:** grep for
`execute_on_orphaned_bleg|api_on_orphaned_bleg|bridge_answer_timeout|media_timeout`
returns **0**, against a positive control of 2 for `execute_on_answer` and an
invented control of 0.

**`uuid_broadcast` is probably the wrong fix, for a reason worth recording.** It
needs the B-leg's uuid, and `${uuid}` inside an `export`ed value expands on the
**A-leg**, at the moment `export` runs — so the broadcast would name the wrong
channel. Deferred expansion is possible in principle but fragile, and its behaviour
here was **NOT ESTABLISHED**.

**`execute_on_orphaned_bleg` is the stronger lead.** It is a hook on the B-leg
itself, so it needs no uuid and no variable expansion, and — most importantly on a
compliance path — **it does not touch the announcement at all**. Something of the
shape `export execute_on_orphaned_bleg=hangup ORIGINATOR_CANCEL` would address the
seven orphaned legs. The eighth case (both halves alive, A-leg stuck inside
`bridge`) is not an orphan and would need either the race removed or
`bridge_answer_timeout` to bound it.

### NOT ESTABLISHED — do not ship any of these on this document's authority

Each is one test call away. They are listed so nobody re-derives them and nobody
guesses:

1. **Whether `api_on_answer` actually fires on an originated B-leg mid-bridge in
   1.10.12.** The variable is in the core; that the code path reaches an originated
   leg during bridge was not shown.
2. **The exact trigger for `execute_on_orphaned_bleg`** — whether it fires only when
   originate is abandoned, or also when the A-leg dies after the B-leg answered.
   That decides whether it covers all seven orphans or fewer.
3. **Whether `aleg`/`bleg` in `uuid_broadcast` mean "the named channel" and "its
   bridged partner".** Supported by the help strings and by the `uuid_transfer
   <uuid> [-bleg|-both]` analogy in the same module; the source would settle it.

---

## 6. Relationship to the other open work

- **`patch_outbound_channel_limit.py` (D21) must not deploy before this is fixed or
  the reaper is running.** A wedged leg under a limiter holds its `mod_hash` token
  until the session is destroyed, and a session that never destroys never releases.
  FreeSWITCH offers no per-company release: `limit_reset` takes a whole backend and
  `limit_status hash` returns `-ERR not supported yet (locking problems)`. 63 of 83
  companies have `companies.licenses = 1`, giving a D21 allowance of 4 — so four
  wedges would end that company's ability to dial out until FreeSWITCH restarts.
- **The live inbound limiter has the same exposure**, smaller but already running:
  `channel_limit.LIMIT_REALM = company_channels`, allowance licences + 1, so the
  modal tenant's allowance is 2.
- **`stuck_channel_report.py` / `stuck_channel_reaper.py`** (committed `a2abbec2`)
  clear what is already stuck. Rule one reaches one of the nine; rule two
  (`--also-orphaned-bridge`, off by default) reaches eight. **The reaper is the
  bandage. This defect is the wound.** A reaper run nightly without this fix would
  hide the defect rather than close it.

---

## 7. Before anyone writes CONFIRMED on this

The diagnosis is **CLAIMED**, by the VoIP engineer, from host 181, 22 Sep 2026
11:35–11:55 UTC. Two things are needed and neither has been done:

1. **An independent party reproducing the `playback_samples ==
   playback_last_offset_pos` reading on a stuck leg**, on 181, with its own
   controls. That single reading is what rules out "the file is broken" and "the
   playback is hung", and it should not rest on one person's transcript.
2. **Someone establishing the correct non-blocking form against this build** —
   items 1 to 3 of NOT ESTABLISHED above. The fix goes into the path every recorded
   outbound call takes, and it was reasoned from the mechanism, not tested.

A real-call proof of the fix, when one exists, needs: an outbound call where the
called party hears the notice in full (compliance preserved); a control call where
the A-leg is hung up during the notice, after which **neither** leg survives — with
`uuid_exists` false for both and CDR rows written; and `show channels` filtered
through `uuid_exists` before and after, because the raw count on this box is not
trustworthy (40 rows, 17 real sessions, 23 orphan rows at the time of writing).

---

# CORRECTION AND FIX, 23 September 2026 — settled from the FreeSWITCH source

The three items this document listed as NOT ESTABLISHED are now established, and
**the recommendation above is refuted.** Source read at the exact build running on
181: FreeSWITCH `1.10.12-release`, commit `a88d069d6f`, tag `v1.10.12` from
`github.com/signalwire/freeswitch`. Files downloaded and grepped directly rather
than summarised, with a positive control and an invented control on each file.

*Process note: my first control failed — I searched `switch_channel.h` for
`SWITCH_CHANNEL_EXECUTE_ON_ANSWER_VARIABLE` and got 0. The constant is real and is
used at `switch_channel.c:3895`; I was looking in the wrong file. The control
caught it, which is the whole point of having one.*

## `execute_on_orphaned_bleg` would have made things WORSE. Do not use it.

`switch_ivr_bridge.c:1014` fires it **only for an UNANSWERED leg**, and only as an
**alternative** to hanging up:

```c
if (!switch_channel_test_flag(channel, CF_ANSWERED)) {
    if (switch_channel_execute_on(channel, "execute_on_orphaned_bleg") == SWITCH_STATUS_SUCCESS) x++;
    if (switch_channel_api_on(channel, "api_on_orphaned_bleg") == SWITCH_STATUS_SUCCESS) x++;
    if (!x) switch_channel_hangup(channel, SWITCH_CAUSE_ORIGINATOR_CANCEL);
```

Three consequences, all against the earlier recommendation:

1. **An unanswered orphan is already hung up with `ORIGINATOR_CANCEL` when no hook
   is set.** The proposed `execute_on_orphaned_bleg=hangup ORIGINATOR_CANCEL` buys
   nothing that the switch does not already do.
2. **Setting the hook SUPPRESSES that automatic hangup** (`if (!x)`). Any
   non-hangup value would *create* orphans rather than clear them.
3. **It cannot apply to our eight anyway** — they all answered; they completed a
   playback. The originate-side site (`switch_ivr_originate.c:3847`) fires only
   under `CF_XFER_ZOMBIE`, an attended-transfer case that is not ours either.

`uuid_broadcast` is also not needed, so the `${uuid}`-expansion worry is moot.

## The fix: `playback::<path>` instead of `playback <path>`

`switch_channel_execute_on_value()` (`switch_channel.c:3733`) parses the variable's
value, and a bare `::` sets `bg`, which sends it to the **async** dispatcher:

```c
} else if (*p == ':' && (*(p+1) == ':')) { bg++; break; }
...
if (bg) status = switch_core_session_execute_application_async(channel->session, app, arg);
else    status = switch_core_session_execute_application(channel->session, app, arg);
```

The async form splits app from argument on that same `::` and **queues** the app
instead of running it (`switch_core_session.c`):

```c
if (!arg && strstr(app, "::")) { ... arg = arp + 2; }
...
switch_core_session_queue_private_event(session, &execute_event, SWITCH_FALSE);
```

So the answer hook returns immediately. **The cause is removed, not worked around.**

## Why the notice still plays — the question that had to be settled

A queued event nobody dequeues would be **worse** than a wedge: a silent
compliance failure instead of a visible stuck call. It is dequeued.
`audio_bridge_thread()` parses its own session's private events mid-bridge
(`switch_ivr_bridge.c:558`):

```c
if (read_frame_count > DEFAULT_LEAD_FRAMES && switch_channel_media_ack(chan_a)
    && switch_core_session_private_event_count(session_a)) {
        ... INDICATE_UNBRIDGE; switch_ivr_parse_next_event(session_a); INDICATE_BRIDGE ...
```

and **both legs run that function as their own `session_a`** — the A-leg directly
(`switch_ivr_bridge.c:1794`), the B-leg via `CS_EXCHANGE_MEDIA` →
`audio_bridge_on_exchange_media()` → `audio_bridge_thread(NULL, b_leg)`
(`switch_ivr_bridge.c:979`). That unbridge/parse/bridge cycle is the switch's own
designed way to run an application on a bridged leg — the same machinery
`uuid_broadcast` uses.

`CF_BLOCK_BROADCAST_UNTIL_MEDIA`, which the async path sets, is not a hazard here:
the dequeue condition already requires `switch_channel_media_ack`, and this fires
on answer, when media is up.

## What is built

| File | What |
|---|---|
| `backend-patches/fs-xml-api/patch_recording_notice_async.py` | both sites, anchored, idempotent, `.bak` first, refuses a wrong target, and **warns if pointed at the stale `running/` snapshot** |
| `backend-patches/fs-xml-api/test_recording_notice_async.py` | 14 checks that **run the patched functions** via `ast` and assert the actions list FreeSWITCH receives — plus the control: the same assertions FAIL on the unpatched file |
| `apply-recording-announcement-and-coverage.sh` | fixed — **it would have re-introduced the defect if re-run**, which is the more dangerous half |
| `README-recording-announcement-and-coverage.md` | says the `::` is load-bearing, so nobody tidies it away |

Proven against the live file: `/opt/fs-xml-api-1.2.5/dialplan_service.py`, sha256
`b3ecd55ffacfed8a`, md5 `22be917025c0fb7b`, 310231 bytes, mtime 2026-09-21
14:02:59, path confirmed from the systemd unit's own `ExecStart`.

**Not deployed, and not to be deployed casually.** `fs-xml-api` serves the dialplan
for every call on the platform and was written to three times by other hands
between 21 and 22 September. It also still needs one real outbound call to confirm
the called party hears the notice — the source says it will, and a real call is
what makes it LIVE VERIFIED. Status: **CLAIMED**, tests passing, awaiting an
independent auditor and a real call.

---

# SECOND CORRECTION, 23 September 2026 — it is far worse than eight, and there are TWO defects

Read live from 181 while preparing a real test call. **`show channels` right now:
40 of 42 live channels are wedged.** Not eight. Ages run from 2d 17h to 8d 20h —
14 to 21 September — so they have been accumulating the whole time and nothing
clears them.

| Measure | Value |
|---|---|
| Live channels | 42 |
| Older than one hour | **40** |
| Sitting in `playback` | **29** |
| Of those, playing `/etc/freeswitch/sounds/mcm/recording-announcement.wav` | **28** |
| Sitting in `bridge` | 10 |
| Destination is India (`91…`) | all but one (one NANP) |

The 28 figure is the finding: **the wedged application is the recording notice
itself, named in its own `application_data`.** No inference needed.

## Defect two: the notice fires on the AGENT's leg as well

The state breakdown is what exposes it:

| Count | callstate | application | direction | Which leg |
|---|---|---|---|---|
| 19 | EARLY | `playback` | outbound | the carrier leg |
| **10** | **ACTIVE** | **`playback`** | **inbound** | **the agent's own softphone leg** |
| 10 | EARLY | `bridge` | inbound | the agent's leg, still in bridge |

Those ten `sofia/internal/1000@…` legs are agents' own WebRTC phones, ACTIVE,
stuck in `playback recording-announcement.wav`. **They should never have played it
at all.**

The cause is the verb. `export` sets the variable on the current channel *and*
propagates it, so `execute_on_answer` lands on the A-leg too and fires when the
agent's own leg answers. The installer's docstring says the notice is armed with
`execute_on_answer` precisely so it does not "announce to the agent placing the
call" — and `export` defeats that intent.

So the agent hears the recording notice, and their leg wedges in it. **That
doubles the exposure and it is a product defect independent of the race.**

### The fix for it, established from source

`export nolocal:execute_on_answer=…`. `switch_channel.c:1323` strips `nolocal:`
for the exported copy but **sets the variable locally under the prefixed name**:

```c
if (!strncasecmp(var, "nolocal:", 8)) { var_name = var + 8; local = 0; }
...
switch_channel_set_variable_var_check(channel, var, val, var_check);   /* var, prefix intact */
```

and `switch_channel_execute_on()` matches **from the start of the name**:

```c
if (!strncasecmp(var, variable_prefix, strlen(variable_prefix))) {
```

`nolocal:execute_on_answer` does not begin with `execute_on_answer`, so the
A-leg's hook cannot match it. The carrier leg receives the clean name and fires.
Both halves proven from the source of the running build.

## What this means for the test call

**The number the owner gave me to dial, `917867869278`, already has six wedged
legs from their own account** (`sofia/internal/1000@1788249250757…`, caller ID
`+12135107512`). `917203849278` has four more. They have been testing this exact
call and every attempt stuck.

So a test call placed **before** the fix is deployed is not a test — it is a
thirteenth stuck channel. The order has to be: deploy, then call.

## What changed in the patch

`patch_recording_notice_async.py` now makes **two** changes at each site, not one:
`nolocal:` and `::`. The test gained a check that **nothing exports a bare
`execute_on_answer`**, which is what protects the agent's leg. 15 checks, plus the
control that they fail on the unpatched file.

`apply-recording-announcement-and-coverage.sh` had a **third** variant of the bug:
it used `set`, which is local-only, so in its version the agent would hear the
notice and the customer never would — a compliance failure, not an annoyance. Now
`export nolocal:`.

## Still not established

**Why the India legs sit in EARLY rather than answering**, and whether the carrier
sends 183 with early media where the code expects 200. 19 carrier legs in EARLY
with a playback running is consistent with the notice being played into early
media and never completing, but the earlier reading of this document said the
eight had *completed* their playback (`playback_samples == playback_last_offset_pos`).
**Those two readings do not obviously agree and I am not reconciling them by
assertion.** The `::` fix removes the blocking either way; whether it clears all
40 is a question for the deploy plus one real call, not for this document.

---

# THIRD CORRECTION, 23 Sep 2026 — my "40 of 42" was inflated about 2.4x

**`show channels` does not tell the truth on this box, and I quoted it anyway.**
`stuck_channel_report.py` in this repo says so in its own opening paragraph — it
found 20 A-legs of which only 4 passed `uuid_exists` — and I did not apply that to
my own reading. The orchestrator escalated to the owner on my figure, so this
correction goes out before the deploy, not after.

Re-measured by putting every uuid through `uuid_exists`:

| | |
|---|---|
| Rows in `show channels` | **46** |
| **Real sessions** (`uuid_exists` true) | **17** |
| **Orphan rows** (session already gone) | **29** |

Of the 17 real: **14 in `playback` / EARLY**, 2 `bridge` / EARLY, 1 `bridge` / ACTIVE.

**The controls, done properly the second time.** My first attempt used the first
row's uuid as the positive control; it returned `false`, because that row was
itself an orphan — so the check proved nothing and I ran it again. With a uuid
proven real first: `uuid_exists cee1a0a9…` → **true**, invented uuid → **false**.
Corroborated by a second, independent method: `uuid_dump` on the real one returns
`Channel-State: CS_EXECUTE, Answer-State: early, current_application: bridge`,
while `uuid_dump` on an orphan returns **`-ERR No such channel!`**.

`cee1a0a9` is the same channel this repo's detector named on 22 September, then 75
hours old. It is now four days old and still there — two independent readings,
days apart, of the same stuck session.

## What this changes, and what it does not

**Changed:** the scale. Fourteen real sessions are stuck in the recording notice,
not twenty-eight. The oldest real one is 19 September, not 14 September — the 14
and 16 September entries are all orphan rows.

**Not changed:** the defect, the diagnosis, or the fix. Fourteen real customer
calls stuck in a four-second announcement is still live harm, and both faults
(blocking playback, and `export` arming the agent's own leg) are unaltered.

**And the orphans are a second finding, not noise.** 29 of 46 rows are dead
sessions FreeSWITCH never cleared. Anything that sizes capacity, bills, or shows
"lines in use" from a raw channel count is reading a number roughly **2.7x too
high** — which matters directly to the outbound channel ceiling in `D21`, since it
would count orphans against a company's limit.

## The question the orchestrator asked: does the fix clear the existing ones?

**No. It only stops new ones.** There is already a natural experiment on the box
that settles it:

> `fs-xml-api` was restarted **2026-09-22 10:55:10**. Real wedged sessions created
> **19, 20 and 21 September** are still alive on 23 September.

A restart of the dialplan generator has already happened since those sessions
formed and cleared **none** of them. That is the control, and it is conclusive:
`dialplan_service.py` decides what a dialplan says at call setup, so a change to
it cannot reach a session that is already inside a running application.

FreeSWITCH itself has not restarted (uptime 12d 18h), and restarting it *would*
clear them — by dropping every call on the platform. That is not a fix.

**So clearing the existing 17 needs its own separately-approved step**, and the
owner should know that going in. `stuck_channel_reaper.py` exists for exactly
this, is off by default, needs `--reap`, and shares its `classify()` with the
detector so what is reported and what is acted on cannot drift. **A reaped call
cannot be restored**, so it needs the owner's explicit yes on its own — not as a
rider on the deploy approval.

---

# THE WEDGES ARE GONE — cleared by a restart, 23 Sep 2026 11:42:13 UTC

**Not by this fix, and not by the reaper.** The programme orchestrator restarted
the FreeSWITCH container with the owner's explicit approval, to recover a dead
event socket (port 8021 listening = 0 against a control of SIP 5060 = 1,
`fs_cli` refusing, container `unhealthy` with a failing streak of 466). Restarting
FreeSWITCH destroys every session in it, so the 14 real wedged calls and the 29
orphan rows went with it.

**Post-restart baseline, measured 11:55 UTC:**

| | |
|---|---|
| Rows in `show channels` | **0** |
| Real sessions (`uuid_exists`) | **0** |
| Orphan rows | **0** |
| Anything in `recording-announcement.wav` | **0** |

Controls: an invented uuid returns `false`; `fs_cli` answers with its version
string; the switch reports 12 minutes of uptime. Kamailio was untouched and its
uptime ran continuously, so the public SIP edge never dropped.

## This strengthens the case for the fix; it does not replace it

A restart clears the symptom and changes nothing that causes it. The announcement
still runs inline in the answer hook and still blocks the bridge hand-off, and
`export` still arms the agent's own leg. **Without this patch the channels wedge
again, and the only remedy is once more to drop every live call on the platform.**

That is no longer a prediction. It has now been paid once, and it is the strongest
argument this document has.

The prediction it confirms is the one this document made before the restart: *a
restart clears existing wedges and does nothing about the cause.* It was evidenced
then by the 22 Sep 10:55 `fs-xml-api` restart, which cleared none of them — a
different service. This was FreeSWITCH itself, which owns the sessions, so it did.

## What this changes

- **`stuck_channel_reaper.py` is not needed for this batch and must not be run.**
  It stays written for a future build-up, where it is the non-outage remedy.
- **The deploy's success test is now sharper.** The baseline is zero, so any wedged
  session appearing after the fix means the fix did not work — nothing left over to
  confuse the reading.
- **The orphan-row finding is unaffected.** It is a defect in how `show channels` is
  read, not in the channels, and it still means anything sizing capacity from a raw
  count reads high. `D21`/`S8-3b` stays held for that reason.
- **The deploy target is unchanged**: `dialplan_service.py` still sha256
  `b3ecd55ffacfed8a`, 310231 bytes, mtime 2026-09-21 14:02:59, both anchors once,
  nothing of ours on it, control `company_licence_count` = 2. **`fs-xml-api` itself
  was NOT restarted** (still 22 Sep 10:55:10), so the deploy still needs its own.

## One method note, recorded because it is the recurring error of this programme

The orchestrator spent ten minutes after the restart believing they had caused an
incident, reading `0 sessions since startup` and falling registrations. They were
wrong, and said so unprompted: `FAILED-CALLS-IN` was **0** beside `CALLS-IN` **0**,
which means nothing was being *rejected*, only that nothing had *arrived yet*; and
the registration count was a post-restart burst expiring.

That is the same error as the orphan rows, the piped exit code and the empty
stdout from an exit-128 command — **a zero read without asking what it would take
for that zero to be wrong.** Four instances in one day, across two sessions, on
four different tools. It is not carelessness; it is the default failure mode of
measuring anything, and the only defence is a control that could actually fail.
