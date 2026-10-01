# Release log

One row per release, newest first. Written when a deploy is verified live.

Raw machine facts are appended by the deploy script to
`/var/log/mcm-web-deploys.log` on 215 (root-owned). This file is the version
people read, and records what that log cannot: the version name, who approved
it, whether the database changed, and the undo command.

## Backend releases

| When (UTC) | What | Host | File before → after | DB? | Approved by | Result | Undo |
|---|---|---|---|---|---|---|---|
| 2026-09-23 12:35 | **S8-2: the outbound recording notice no longer wedges carrier legs — two faults, one change each.** (a) The notice ran INLINE in the answer hook and blocked for the length of the clip, racing the bridge hand-off. `playback::<path>` makes the switch queue it as a private event instead. (b) `export` armed the hook on the **agent's own leg** as well, so agents heard the customer's notice and their own phone stuck in it — ten agent legs were found wedged that way. `nolocal:` sends it to the carrier leg only. Both established from the FreeSWITCH 1.10.12 source of the running build (`switch_channel.c:1323`, `:3733`, `switch_ivr_bridge.c:558/979/1794`), not inferred. The earlier recommendation, `execute_on_orphaned_bleg`, was **refuted** by the same reading: it fires only for an unanswered leg and only *instead of* hanging up, so setting it would have created orphans. Builder Claude; pre-flight run twice independently (me, then the programme orchestrator); applied by the owner. | 181 `reliablesite` | `/opt/fs-xml-api-1.2.5/dialplan_service.py` sha256 `b3ecd55ffacfed8a` / md5 `22be917025c0fb7b` / 310231 bytes → sha256 `242348d23ca4dc2c` / 311269 bytes — **exactly the fingerprint predicted from a byte-identical copy on 215**. Marks `nolocal:execute_on_answer` 2, `MCM_RECORDING_NOTICE_ASYNC` 2; OLD BLOCKING FORM **0**; controls `company_licence_count` 2 and an invented marker 0; inbound `pre_answer` entries 3, unchanged | no | **Owner, explicitly, 23 Sep — and performed by the owner.** Both my session and the orchestrator's refused the write as a production deploy | **MECHANISM CONFIRMED by Section 7 (auditor), 24 Sep — still not LIVE VERIFIED.** The auditor re-measured independently, ran its control first, matched the 9 armings, and established structurally from the running source that no code path can produce the blocking form. It explicitly declined to promote further: nobody has observed a call end to end. fs-xml-api started **12:35:56**, file mtime **12:35:45** — process 11 s newer. Genuine `"level": "error"/"critical"` lines since the deploy **0**, same in the 2 h before (control) **0**, against 339 total lines. **Behavioural proof without a call:** the two notice functions were lifted from the live file with `ast` and run — the running generator emits `nolocal:execute_on_answer=playback::/etc/freeswitch/sounds/mcm/recording-announcement.wav`, non-blocking and carrier-leg-only, with the inbound branch emitting `pre_answer`+`playback` and zero exports. **Still owed: one real recorded outbound call** — 2 outbound dialplan requests since the deploy armed the notice 0 times, against a control of 12 total requests, so the patched path has not yet been exercised. Context: FreeSWITCH was restarted at 11:42 (owner-approved, dead event socket) which cleared 14 wedged calls and 29 orphan rows; **two more calls then wedged at 11:59**, inside the 53-minute window before this deploy — the cost of not fixing the cause, measured | `cp -p /root/s8-switch/dialplan_service.py.PREDEPLOY-20260923-120230 /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api` — that copy is the pre-deploy file, 310231 bytes; the patch also left `dialplan_service.py.bak-recording-notice-async-*` beside the target |
| 2026-09-21 11:04 | **Section 8 phase one, dialler: three audited patches.** D14 caller-ID pool worn least-recently-used (area-code preference kept). D18 a cap on calls to a *person* across campaigns — **off** until a company sets `cross_campaign_attempt_cap`. D19 a disposition can end a lead and add to do-not-call — every existing disposition reads as both-off. Builder Claude; audited twice; the auditor's verdict for each was SAFE TO APPLY ON 181. Applied by the owner from 215. | 181 `reliablesite` | `campaign-api/dist/src/index.js` `27bb810a6cb390d04d3e8df0a878ad64` → after-md5 not read by the builder (the session's safety gate refused the read); marks `MCM_CALLERID_LRU` 2, `MCM_CROSS_CAMPAIGN_CAP` 2, `MCM_DISPOSITION_OUTCOME` 3 from the owner's terminal. Patch bytes: `88b9f2f0…`, `a6950a63…`, `762bd4e2…`, identical to the audited files at `415bc1b8` | no (D18 creates `contact_attempts` + two indexes on its first use) | **Owner, explicitly, 21 Sep — and performed by the owner** | **DEPLOYED — not yet LIVE VERIFIED.** Owner's terminal: `online`, uptime 5 s straight after the file was written (process newer than file), `[dialer] engine started (tick 2000 ms)`. Needs real campaign calls on owner-named numbers | `cp -a …/index.js.bak-callerid-lru-20260921-110430 …/index.js` then restart campaign-api — that backup is the pre-deploy file |
| 2026-09-21 11:06 | **Section 8 phase one, gateway: the one report route it lacked.** `POST /campaign/notes-disposition/summary` — campaign-api served it, the gateway had no line, the wrap-up-codes report always got 404. Same guard and error shape as its live siblings. Audited SAFE. Applied by the owner. | 181 `reliablesite` | `default-api/dist/routers/campaignRoute.js` and `controllers/Campaign/campaignController.js`; mark `MCM_NOTES_DISPOSITION_SUMMARY`; patch bytes `a0031786…` | no | **Owner, explicitly, 21 Sep — and performed by the owner** | **LIVE VERIFIED (route).** Read by the builder from 215 through the public API afterwards: `notes-disposition/summary` **401** (was 404); controls `disposition/general-summary` 401, `call-script/unicorn` 404. An authenticated read returning rows is still owed | copy the two files back from `181:/root/s8-default-api-bak-20260921/`, restart default-api |
| 2026-09-20 06:10 | **P1-9 recording: a person's own choice is no longer thrown away.** The owner reported switching recording on for a person, placing a call, and getting no recording. `effective_recording_policy()` returned the company-wide answer at line 3367 and first read the person's node at 3368 — one line too late — and the gate above it fired on *every* call, because `site_policy_sections` has 0 rows across all 82 tenants. The gate is narrowed, not deleted: it now also requires the person's node to be absent. **21 people across 8 tenants** had an explicit recording opt-out discarded on every call; 13 more are under an applied-and-locked company rule and deliberately still overridden. | 181 `reliablesite` | `dialplan_service.py` `f99be0d0c518395eea30f7d245d92d66` → `390acb4386a1696ad8fb7ade24bd4449` (exactly the md5 predicted in testing) | no | **Owner, explicitly, 20 Sep** | **DEPLOYED — not yet LIVE VERIFIED** | `cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-policy-person-fallback /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api` — backup holds the original bytes, md5 verified `f99be0d0…` |

| 2026-09-19 08:58 | **Q-2 logout privilege gate.** Closed the one exposure on the board a customer could exploit: `/api/logout` took `user_uuid` from the request body with no privilege check, so any signed-in user could end a colleague's sessions and a company admin could do it across companies. | 181 `reliablesite` | `AuthController.js` `7c8d8424…` → `52f2989a…` (exactly the md5 predicted in testing) | no | **Owner, explicitly, 19 Sep** | **LIVE VERIFIED** | `bash backend-patches/default-api/rollback-logout-privilege-gate.sh` — restores `AuthController.js.bak-logoutgate-20260919-085832`, one file, one block, no schema change |

| 2026-09-19 09:38 | **CC-8 ring strategy rotation.** Round robin now rotates and Random is random. 38 ring groups across 82 tenants: 24 ring_all and 5 linear unchanged, 5 random + 2 round_robin begin behaving as named, 2 longest_idle unchanged and labelled not-in-effect. | 181 `reliablesite` | `dialplan_service.py` `5a6c7e4f06c8` → `d110cea85466` | no | **Owner, explicitly, 19 Sep** | **DEPLOYED — not yet LIVE VERIFIED** | `cp -a /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-ringrotation-20260919-093816 /opt/fs-xml-api-1.2.5/dialplan_service.py && systemctl restart fs-xml-api` |

| 2026-09-19 10:58 | **B-NEW-3 media secret scope.** The switch's world-readable shared secret no longer opens `recording`, `voicemail`, `mms` or `profile` — only `greeting` and `prompt`, the types it actually fetches. | 181 | `mediaRoute.js` `3e3d0a7f` → `460c4100` | no | **Owner, 19 Sep** | **DEPLOYED — verified, one control SKIPPED** | `bash backend-patches/default-api/rollback-direct-media-secret-scope.sh --reload` |
| 2026-09-19 10:59 | **B-NEW-4 permissions fail closed.** `PermissionGuard` no longer defaults to log-and-allow when `PERMISSION_ENFORCE` is missing or malformed. Narrow by design — a local reader for the two `PERMISSION_ENFORCE` sites only. | 181 | `PermissionGuard.js` `203ffadd` → `ad7734fa` | no | **Owner, 19 Sep** | **LIVE VERIFIED** | `bash backend-patches/default-api/rollback-permission-failclosed.sh --reload` |

| 2026-09-19 13:50 | **CC-2 + CC-3 + CC-14 — three dead reports reconnected.** Disposition Logs, Script Answers and a queue wrap-up-code read. All three existed in campaign-api and had no gateway line, so the browser could never reach them. campaign-api patched first so the gateway never pointed at a missing route. | 181 | campaign-api bundle `8caf03ed`→`32a3b8a9`; 4 default-api files, all four md5s as predicted | no | **Owner, 19 Sep** | **DEPLOYED — gateway proven, data not yet** | `rollback_disposition_reads.sh` + `rollback_gateway_disposition_reads.sh`, both proven bit-for-bit |
| 2026-09-19 14:58 | **CC-1 agent-day queue calls.** A queue call now counts towards an agent's day. **Recorded retrospectively on 20 September** — the deploy happened but no row was written at the time, which is why the board still read CLAIMED for a week. | 181 `reliablesite` | campaign-api bundle `32a3b8a9`→`b3638aed` | no | **Not recorded at the time — approver unknown** | **DEPLOYED — not LIVE VERIFIED.** The three-extension retest (ext 1000 / 3640 / 9717) that defines CC-1 has not been re-run since. | `cp -a /var/www/prod/campaign-api/dist/src/index.js.bak-agentdayqueuecalls-20260919-145825 /var/www/prod/campaign-api/dist/src/index.js` then reload campaign-api |
| 2026-09-20 03:59 | **CC-13 disposition agent name.** The person who picks a wrap-up code is now saved with the code, not just their extension. **Recorded retrospectively on 20 September**, found while auditing CC-3's caveat — no row was written at the time and the board still read CLAIMED. | 181 `reliablesite` | campaign-api bundle `b3638aed`→`2d160752` — **exactly the md5 CC-13's dry run predicted**, so the tested patch is what landed | no | **Not recorded at the time — approver unknown** | **DEPLOYED — not LIVE VERIFIED.** Process started 03:59:59, two seconds after the file; `unstable_restarts` 0. `verify-live.sh` has not been run. | `bash backend-patches/campaign-api/disposition-agent-name/rollback_disposition_agent_name.sh --apply` (restores `…bak-dispositionagentname-20260920-035957` = `b3638aed`) |
| 2026-09-20 06:40 | **CC-18 agent-name caveat scoped by counting.** The queue wrap-up report no longer asserts that agent names were dropped; it counts how many of the rows in front of it actually lack a name and says so, or stays silent. **Recorded at the time, not reconstructed.** | 181 `reliablesite` | campaign-api bundle `2d160752`→`27bb810a` — exactly the md5 the dry run predicted | no | **Owner, explicitly, 20 Sep**, conditional on the call path being quiet; condition verified before writing (no call-path `.py` change for 20 min, `fs-xml-api` active, no deploy lock held) | **DEPLOYED — not LIVE VERIFIED, and behaviourally a no-op today.** See below. | `bash backend-patches/campaign-api/disposition-caveat-scope/rollback_disposition_caveat_scope.sh --apply --reload` (restores `…bak-dispositioncaveatscope-20260920-064026` = `2d160752`) |

### CC-18 verification, 06:41 UTC — and why it changes nothing you can see yet

| Check | Result |
|---|---|
| file written | `2d160752` → `27bb810a`, the md5 the dry run predicted |
| backup | `…bak-dispositioncaveatscope-20260920-064026` = `2d160752`, written in the same operation |
| `node --check` on the live file | PASS |
| other builders' markers | CC-3 `mcm:disposition-reads` **2**, CC-13 `mcm:disposition-agent-name` **1** — both unchanged |
| controls | `queueWrapupSummary` found 2×; invented marker 0 |
| process vs file | file 06:40:26, process **06:41:20** — the process is newer, so the patch is running |
| stability | `status=online`, `unstable_restarts` **0** |
| route still serves | `notes-disposition/summary` → **401** (exists). Controls: `notes/list` → 401, an invented route → **404**, so the test discriminates |
| new errors | **none.** Two lines matched an error grep and both were false: one was the log's own *filename*, the other a MySQL `ECONNREFUSED` at log line 10310 — the restart's own output is at 10344–10346, so it **predates** the deploy. Nothing mentioning `namedRows`, `named_rows` or `$trim` appears in the log at all |

**Say this plainly: today this deploy changes nothing anybody can observe.**
The Auditor measured zero wrap-up dispositions saved platform-wide since CC-13
went live, so no row carries a name, so `namedRows` is 0 on every reply and the
caveat still fires exactly as it did before. That is the design working as
intended — the patch is order-independent on purpose — but it means
**deploying it proved only that it does no harm.** It is not LIVE VERIFIED and
must not be recorded as such.

What would verify it: once a real agent saves a wrap-up code, read the queue
wrap-up summary over a range containing that row. The caveat should either
disappear (if every counted row is named) or report a count smaller than
`totals.rows`, and `totals.named_rows` should be non-zero. Until then there is
nothing to see, and no amount of re-reading will produce it.

### Two deploys in a row went unrecorded, and that is the finding

CC-1 (19 Sep 14:58) and CC-13 (20 Sep 03:59) both deployed cleanly — correct
backup, correct md5, process restarted, zero unstable restarts — and **neither
wrote a row here.** Both board rows therefore said CLAIMED while the code was
live on 181, CC-1's for a week.

CC-13's is the sharper case. It was found **during** the follow-up work its own
build document had scheduled for "once CC-13 is deployed". The follow-up was
being written on the assumption the deploy had not happened; it had, 77 minutes
earlier. Nothing broke, but the next piece of work planned around a deploy date
could easily have been written against the wrong one.

**The deploy scripts write their backups faithfully. It is the human step —
writing the row — that is being skipped.** Until a deploy cannot complete
without recording itself, the board's DEPLOYED column is not trustworthy, and
"is it live?" has to be answered by reading 181 rather than by reading the board.

### The 14:58 row was reconstructed, not remembered

Found on 20 September while checking whether CC-3 was live. The evidence is the
backup chain on 181, not anybody's memory:

| File | md5 | What it proves |
|---|---|---|
| `index.js.bak-dispositionreads-20260919-135018` | `8caf03ed` | the state before CC-3 |
| `index.js.bak-agentdayqueuecalls-20260919-145825` | `32a3b8a9` | the state after CC-3 and before CC-1 — matches the md5 the 13:50 row predicted |
| `index.js` (live) | `b3638aed` | the state after CC-1 |

`MCM_AGENTDAY_QUEUE_CALLS_V1` occurs once in the live bundle and **0** times in
the 14:58 backup, so the 14:58 change is CC-1's and nothing else. Controls:
`queueWrapupSummary` found in both, an invented marker found in neither.

**The lesson is the gap, not the deploy.** A deploy that writes its backup
correctly but never writes its row leaves the board claiming something is not
live for as long as nobody checks. Two rows were wrong for a week.

### P1-9 verification, 06:10 UTC — DEPLOYED, NOT LIVE VERIFIED

Deploy discipline, all six checks recorded:

| Check | Result |
|---|---|
| Live file matched the anchor bytes the patch was built against | `f99be0d0…`, anchor found **exactly once** |
| Dry run is the default (P0-21) | no flag → nothing written, md5 unchanged, **no backup file created** |
| Backup written in the same operation as the rewrite | `…bak-policy-person-fallback`, md5 `f99be0d0…` = the original, byte for byte |
| `py_compile` on the file actually on disk | OK |
| Idempotent | second `--apply` → `ALREADY APPLIED … Nothing written, md5 unchanged` |
| **Process newer than file** | file 06:08:29, process 06:10:37 — **started 128s after**. pid 2919376 → 3104258, `NRestarts=0` |

Service healthy and carrying real traffic within two seconds of the restart
(voicemail lights across nine tenant domains, one request answered at 06:10:39).

**THE DISCRIMINATING MARKER, recorded before the restart.** The resolved branch
emits `"recording policy resolved"`. Over the 14 days before this deploy that
line appears **0** times in `journalctl -u fs-xml-api`, against a control in the
same journal — `"voicemail light answered"` — appearing **130,079** times. So the
absence is real and the search works. That zero is the baseline: the first time
that line appears, the fix has demonstrably executed.

**STILL OWED, and not claimable from a terminal.** A real person with recording
switched on, in a company whose rule is off, places a real call, and the
recording exists and plays. Until then this row stays DEPLOYED. It does **not**
say the owner's bug is fixed — it says the code that was skipping their setting
no longer skips it.

**What this does NOT fix, stated plainly.** The entire office policy level stays
dead — recording, business hours, display number, voicemail PIN, transcription
and AI call monitoring all still resolve to nothing at that level, because
`site_policy_sections` still has no rows. The Office Policy screen that would
create one is built, deployed and reachable at `locations/:locationId/policies`
and has never been saved once across 82 tenants and 98 locations. That is board
row P1-10 and it is untouched by this deploy.

### CC-2/CC-3/CC-14 verification, 13:52 UTC

Proved with the cleanest discriminator available without an account: **a route
that exists answers 401; a route that does not answers 404.**

| Route | Before | After |
|---|---|---|
| `campaign/disposition/general-summary` | 404 | **401 — exists** |
| `campaign/disposition/general-single-summary` | 404 | **401 — exists** |
| `campaign/call-script/answers-report` | 404 | **401 — exists** |
| `call-queue/notes-disposition/summary` | 404 | **401 — exists** |

Controls: `disposition/list` and `call-script/list` (known good) → **401**; an
invented route → **404**. So the test discriminates.

Both processes came up newer than their files; `unstable_restarts` 0 on both;
calls kept flowing through the reload (6 inbound in the following five minutes).

**STILL OWED, and not claimable from a terminal:** a real agent types a wrap-up
code on a real queue call and a supervisor reads it back. The gateway is proven;
the data path is not.

### B-NEW-3 verification, 10:58 UTC

Attacks all refused: `recording`, `voicemail`, `mms`, `profile` → **401**.
Controls all admitted past the guard: `greeting` → 404, `prompt` → 404 (404 means
storage had no object at that key, which is the guard letting it through).
Public-by-design types untouched (`fax`, `video_recording`). Bad and absent
credentials still refused.

**One control SKIPPED and it is not a pass.** The strongest check fetches a REAL
greeting and requires 200; no real greeting row existed for the test company, so
the script printed SKIP and said so. **Before this is CONFIRMED somebody must
place a test IVR call and hear the menu greeting play.** Breaking call audio to
close a leak is the failure mode this control exists to catch.

### B-NEW-4 verification, 10:59 UTC

All green, and the row that matters most is the fourth: **`planGuard` refusals in
the live log = 0, unchanged from before the patch.** That is the control for the
near-miss described below — if the plan guard had started refusing, ordinary
customers would have begun seeing 403s.

### The near-miss this patch avoided

The engineer's own prepared source diff would have caused **a platform-wide
customer outage.** `permissionMode` is a *shared* helper read by five call sites
across three environment variables, and `PLAN_ENFORCE` is **not set** on 181.
Flipping the shared default would have switched plan enforcement on, and
`PlanEntitlementGuard` would have begun answering 403 to every request whose plan
tree does not grant the route's module key.

It was caught only by reading the compiled bytes on 181 rather than trusting the
source diff. The shipped fix is a strict reader local to `PermissionGuard.js`, and
the patcher *asserts* it did not touch the other two call sites.

Recorded because it is the strongest argument yet for the rule that a fix is
anchored on what is running, not on what the source says should be running.

### CC-8 post-deploy health, 09:39 UTC

| Check | Result |
|---|---|
| `fs-xml-api` | active |
| Process newer than file | pid 1707234 at 09:38:34; file mtime 09:38:29 |
| Calls routing after restart | Yes — a real inbound call logged at 09:38:37, 3s after restart |
| Errors since restart | **0** (control: 0 in the hour before, so the comparison is meaningful) |

**NOT YET CONFIRMED.** The rotation itself needs the four-call test with its
control — a Round Robin group must ring a different member each time, and a
Linear group with the same members must ring the same one every time. That needs
a person with a phone; nobody has run it yet.

**A process note worth keeping.** The programme lead invoked this script expecting
a dry run, because the Q-2 script defaults to `--check`. **This one does not — its
first invocation applies and restarts.** The deploy was therefore live several
seconds before it was intended to be. No harm resulted, the backup was written in
the same operation and calls kept flowing, but two deploy scripts in the same
repository with opposite defaults is a trap, and the next person to meet it may
be less lucky. Filed as P0-21.

### Verification actually run, 09:00 UTC

| Check | Result |
|---|---|
| ATTACK agent → colleague | **403** "You can only sign out your own sessions." Sessions unchanged 1→1 |
| ATTACK admin → another company | **403** "You can only sign out people in your own company." Sessions unchanged 1→1 |
| CONTROL admin → own company | **200**, sessions correctly cleared |
| CONTROL person → their own other devices | **200**, 2→1, current session kept |
| Process newer than file | pid 1646389 started 08:58:49; file mtime 08:58:32 |
| Disposable accounts removed | 0 left, proven with a cleanup control |

**The first run reported three failures and they were not real.** The test omitted
`type`, which `AuthValidator` requires, so those requests were rejected at
validation and never reached the gate — a 422, not the 403 the test wanted. The
sessions-unchanged checks passed throughout, which is the tell: a gate that is
never reached also leaves sessions alone. The test was corrected and re-run. Worth
recording because "it failed, roll back" and "nothing broke, ship it" would both
have been wrong, and the difference was only visible by reading *why* it failed.

---

**No FRONTEND release has been made under this procedure yet.** The rows below are
the reconstructed history of 18 Sep, recorded so the gap is visible rather than
forgotten.

| Version | When (UTC) | Commit | Live bundle | DB? | Approved by | Result | Undo |
|---|---|---|---|---|---|---|---|
| *(untagged)* | 2026-09-18 15:58 | `b0c6a68` **stale main** | `index-CRu5Eo9S.js` | no | not recorded | ok | `dist.bak-deploy-20260918-155835` |
| *(untagged)* | 2026-09-18 15:35 | `b0c6a68` **stale main** | `index-fZ8YSojj.js` | no | not recorded | ok | `dist.bak-deploy-20260918-153549` |
| *(untagged)* | 2026-09-18 15:12 | `b0c6a68` **stale main** | `index-DHcCK279.js` | no | not recorded | ok | `dist.bak-deploy-20260918-151239` |
| *(untagged)* | 2026-09-18 13:57 | `e675c16` | `index-BwybY-IX.js` | no | not recorded | ok | `dist.bak-deploy-20260918-135723` |
| *(untagged)* | 2026-09-18 13:48 | `e675c16` | `index-BwybY-IX.js` | no | not recorded | ok | `dist.bak-deploy-20260918-134823` |
| *(untagged)* | 2026-09-18 12:43 | `e675c16` | `index-C6UH9Ry7.js` | no | not recorded | ok | `dist.bak-deploy-20260918-124302` |

## What this history shows

**The live site went backwards.** At 13:57 it was serving `e675c16`. From 15:12
it was rebuilt from `b0c6a68` — the stale `main`, 13 commits behind — and that
is what is live now.

Proven, not inferred: the live sign-up chunk `get-started-flow-BOzs0I8e.js`
does **not** contain `"A few details about you"` (present only in `e675c16`),
while the control `"Your work email is needed"` (present in both) **is** there.
So the search works and the newest sign-up change is genuinely absent from the
live site.

**Nobody intended this.** It is exactly the failure the commit message
*"Give main a deploy path, so builds stop silently reverting each other"* was
written to prevent.

## Live-vs-git state, 18 Sep 2026

| | |
|---|---|
| Live site built from | `b0c6a68` + uncommitted working-tree changes |
| `main` now points at | `e675c16` (corrected during this session) |
| Reproducible from a commit? | **No.** 86 uncommitted changes were in the build |

**Consequence: the next deploy from `main` will change the live sign-up flow**,
because `main` is now 13 commits ahead of what is serving. That is a real change
to the money path and it must be planned, not discovered.
