# Call queue failover — read-only investigation, 2026-09-29

All evidence from host **104.131.68.96 ("Unified-Backend", ssh alias `mcm-backend-new`)**.
Nothing was written, deployed, restarted or dialled. No FreeSWITCH config touched.

## Where the machinery actually lives

| Piece | Path / process | Proof it is the running one |
|---|---|---|
| Inbound router | `/opt/fs-xml-api-1.2.5/dialplan_service.py` (pm2, pid 1586336, started 2026-09-29 06:23:41) | file mtime 2026-09-28 17:55 < process start |
| Queue config reader | `/opt/fs-xml-api-1.2.5/queue_media.py` | imported at `dialplan_service.py:24` |
| Queue picker | `/opt/queue-agent-service/queue_agent_service.py` (pid 306478, started 2026-09-25 18:48:48), listening 127.0.0.1:9006 | file mtime 2026-09-25 09:45 < process start |
| Failover field reader | `/opt/queue-agent-service/queue_exit.py` | imported at `queue_agent_service.py:521`; served in the JSON at line 2876 |
| Switch-side executor | `/etc/freeswitch/scripts/callcenter-queue.lua` (mtime 2026-09-25 18:37) | the running code emits a string that exists **only** in the current file — `Queue exit type DEPARTMENT is not handled here` appears in today's `freeswitch.log`. The disk file is the running file. |

The only queue-failover field the product stores is
`settings.ring_strategy.max_wait_time` = `{callers, queue_timeout, after_max_wait_time:{type,value}}`.
There is no separate "destination unreachable" field anywhere in the queue schema
(full key census below).

---

## Findings table

| Failover type | Configured on real queues? | Anything reads it? | Real instance found? | Verdict |
|---|---|---|---|---|
| **Overflow — queue full / caller cap** | YES. 105 of 331 queues have `max_wait_time.callers` (values 1,2,5,6,10). 37 of the 44 queues that took live calls have a cap. | YES, but only since today. `queue_media.py:457` sets `cc_max_callers`; Lua reads it at line 1861 and counts with `limit_usage hash queue_callers`. | **NO.** `sending the caller to the failover` = **0** across all 5 retained FreeSWITCH logs (Sep 26 23:24 → Sep 29 08:13). `cc_max_callers` appears **63×** in today's log and **0×** in all three older logs — the cap only began being sent at 06:23 today. | **Newly wired, never exercised, and would fail anyway.** When it does trip it calls `take_queue_exit()`, which for the destination types actually in use does nothing (rows below). Untested in production. |
| **No-agent handling — nobody on duty / all on a break** | YES. `ring_strategy.leave_room_if_no_agent = true` on 105 of 331 queues, and on **36 of the 44** queues with live traffic. | **NO — this is the dead one.** The dialplan sets `cc_hold_when_no_agent` on *every* queue call (`queue_media.py:369`, `:461-462`). `grep -c cc_hold_when_no_agent /etc/freeswitch/scripts/callcenter-queue.lua` = **0**. Positive controls in the same file: `cc_max_callers` = 1, `cc_announce_position` = 1. The picker also computes and returns `on_duty` (`queue_agent_service.py:2873`) with a comment saying the script uses it for this — `grep -c on_duty` in the Lua = **0** too. | **YES — 71 instances in 3 days.** `No agents immediately available, entering MOH wait loop` = 11+28+16+11+5 = **71** across the five logs. Today the dialplan sent `cc_hold_when_no_agent=0` on **42** calls (and `=1` on 16) — 42 callers whose queue said "don't hold them, divert them" and who were held anyway. | **Saved, transmitted to the switch on every call, read by nothing.** Third confirmed saved-but-never-read field of the day. Caller waits out the full timeout instead of diverting immediately. |
| **After-hours / closed-hours routing for a queue** | YES, but thinly. 16 of 331 queues have `settings.operational_hours.closed_hour_action.enabled = true` with a type+value (14 VOICEMAIL, 1 QUEUE, 1 MESSAGE). Only **3 of the 44** live-traffic queues have it. | YES, in code: `dialplan_service.py:5517` calls `queue_closed_route()` (`queue_media.py:672`). Note it is reached **only** on an inbound DID whose route type is QUEUE — not for an internal dial of the queue extension, and not for a queue reached from a menu. | **NO — and could not be, in the window I have.** `the queue itself is closed, using its own destination` = **0** in `/root/.pm2/logs/fs-xml-api-out.log` (covers 2026-09-25 11:40 → now); positive control `route_type: QUEUE` = **244** in the same file. Of the 3 live queues with the setting, the only calls were on 2026-09-28 (before the Mongo fix, so `queue_record()` returned `None` and the check was silently skipped) and one at 18:06 IST on a Tuesday, inside its own 10:00–23:00 open window. **Zero calls to any of them on 2026-09-29.** | **Cannot be confirmed either way.** The code is present and the data is present; no call has met both conditions since the fix. State as unobserved, not as working. |
| **Timeout forwarding — waited the configured maximum** | YES, most-configured of the family. 204 of 331 queues have `queue_timeout` (10–120 s); **105** have an `after_max_wait_time` destination. **37 of the 44** live-traffic queues have one. | YES. `queue_exit.py` → payload key `exit` (`queue_agent_service.py:2876`) → Lua parses at line 349 → `take_queue_exit()` at 1769, called from 1743 (wait loop) and 2131 (end of ring loop). | **YES — 71 attempts in 3 days, and every single one failed.** `Queue gave up; sending caller to …` = 6+21+16+20+8 = **71**, split **53 VOICEMAIL / 18 DEPARTMENT**. Both halves fail, for two different reasons — see the two rows below. | **The feature fires reliably and delivers nobody.** 71 for 71 failure rate in the retained window. |
| ├ …to **VOICEMAIL** (96 of 105 configured exits; 33 of 37 live-traffic exits) | YES | YES — `take_queue_exit()` handles `VOICEMAIL` at Lua line 1782 | **YES, 53 instances, 53 failures.** `session:execute("lua", "save-voicemail.lua")` passes a **bare filename**, which mod_lua resolves against `/usr/share/freeswitch/scripts/` — that directory is **empty inside the container** (`docker exec mcm-freeswitch ls /usr/share/freeswitch/scripts/` → nothing). The script actually lives at `/etc/freeswitch/scripts/save-voicemail.lua`, which is the path the dialplan itself uses (`FS_SCRIPTS = "/etc/freeswitch/scripts/"`, line 1678). Live error, 2026-09-28 11:39:48: `[ERR] mod_lua.cpp:202 cannot open /usr/share/freeswitch/scripts/save-voicemail.lua: No such file or directory`, followed immediately by `Hangup … [NORMAL_CLEARING]`. Count of that exact error: 0+9+16+20+8 = **53** — exactly the number of VOICEMAIL exits. | **100% broken by a one-word path bug.** The caller is answered, told nothing, and hung up. (If it were fixed, the separately-known `voicemail_actions` gap on 51 of 84 tenant DBs would still bite some tenants — not re-derived here.) |
| ├ …to **DEPARTMENT** (ring group) | YES — 3 of 105 configured, 3 of 37 live-traffic | **NO.** `take_queue_exit()` handles exactly three kinds: `VOICEMAIL` (1782), `EXTENSION` (1792), `IVR` (1801). Everything else hits the warn-and-return-false branch. `DEPARTMENT` is a first-class route type everywhere else — `dialplan_service.py:4591`, `:5655`, `:5729`. | **YES, 18 instances, 18 failures**, all 6 of today's. Log, 2026-09-29 05:35:26: `Queue gave up; sending caller to DEPARTMENT 3ac55995-1545-409c-9b79-5698ed5c4a5c` then `Queue exit type DEPARTMENT is not handled here; ending as before`. | **Destination type the form offers and the switch cannot execute.** |
| ├ …to **MESSAGE** (announcement) | YES — 1 configured, 1 live-traffic (queue `6abb6a11…`, "Inbound - Testqueue") | **NO** — same unhandled branch | Not observed reaching the exit (callers hung up before its 60 s timeout). | Would be dropped the same way DEPARTMENT is. |
| ├ …to another **QUEUE** | YES — 1 of 331 | **NO** — same unhandled branch | Not observed | Would be dropped. |
| ├ …to an external **PHONE** number | YES — 1 of 331 | **NO** — same unhandled branch | Not observed | Would be dropped. |
| ├ …to an **EXTENSION** | YES — 2 of 331, 0 with live traffic | YES — Lua line 1792, `bridge user/<ext>_web@domain,user/<ext>@domain` | Not observed in any retained log | Only handled type with no counter-evidence; **unverified**, no real call. |
| ├ …to an **IVR** menu | YES — 1 of 331, 0 with live traffic | YES in the Lua (line 1801, `session:execute("ivr", value)`) — but **the menu itself cannot exist**. | Not observed | **Dead for a second, independent reason.** `ivr.conf.xml` is not a file; FreeSWITCH fetches it over the `configuration` binding at `http://localhost:9002` (`/etc/freeswitch/autoload_configs/xml_curl.conf.xml:11-14`). Port 9002 is held by `/opt/callcenter-config-shim/callcenter_config_shim.py` (pid 306506), which answers only `callcenter.conf` itself and **proxies everything else — including `ivr.conf` — to `http://localhost:9012`. Nothing is listening on 9012.** Its own comment says an unreachable upstream is answered with FreeSWITCH's "not found". So no IVR menu can be served on this host, which confirms the already-known finding from the switch side. |
| **Failure forwarding — the chosen destination is unreachable** | **Does not exist as a setting.** Full key census of all 331 queue records: `settings` keys = operational_hours, wrapup_time, recording, display_number, transcription, ring_strategy, media, ai_call_monitoring, waiting, after_call, escalation, inbound, routing, member_ring_timeout, no_agent_timeout, screen_capture, customer_wait_seconds. `ring_strategy` keys = value, label, leave_room_if_no_agent, max_wait_time. There is no second-chance destination. | N/A | N/A | **Absent by design.** `take_queue_exit()` is explicitly single-shot (`if queue_exit_taken then return false end`). The EXTENSION branch sets `continue_on_fail=true` but nothing runs after the bridge, so a failed bridge ends the call. A failed exit = a dropped caller, with no retry and no alternative. |
| **Campaign (outbound) abandon path** — adjacent, for contrast | YES — `settings.no_agent_timeout`, `member_ring_timeout`, `customer_wait_seconds` (campaign queues only; `dialplan_service.py:6013, 6041-6051, 6254-6350`) | YES — `cc_no_agent_timeout` / `cc_queue_timeout` are read by the Lua at lines 103, 62 | Not separately traced | This is the *only* part of the family that is fully wired end-to-end, and it is the outbound one. Inbound queues deliberately leave the timeout unset (comment at `dialplan_service.py:5817-5819`). |

### Two things that changed today and that any re-test must account for

1. **The dialplan's queue-record read only started working at 06:23 UTC today.** `cc_max_callers` appears 63× in today's `freeswitch.log` and **0×** in `freeswitch.log.1`, `.2` and `.3`. Everything `queue_media.py` derives — the caller cap, `cc_hold_when_no_agent`, the ring strategy, the queue's own opening hours, the queue greetings — was inert platform-wide before then. That is the downstream half of the Mongo split-brain already fixed today.
2. **`/opt/queue-agent-service/.env` still contains the stale DigitalOcean URI** (`mongodb+srv://…mongo.ondigitalocean.com`, mtime 2026-09-09). The *running* process is safe — `/proc/306478/environ` shows `MONGODB_URI=mongodb://…@127.0.0.1:27017` — but that cluster is unreachable from this host (`MongoServerSelectionError: Server selection timed out after 30000 ms` on a direct read attempt). If queue-agent-service is ever restarted from that file, the picker loses queue records entirely. Flagged as a live hazard, not as today's cause.

### Reads I could not complete, stated plainly

- **No permission check refused anything.** `mongosh` read-only `find`/`aggregate` worked against the local cluster; the DigitalOcean cluster in queue-agent-service's `.env` timed out at the network level, which is a reachability failure, not a refusal.
- **CDR**: a CDR *was* written for the dropped caller — `/opt/call-recordings/cdr/processed/a_ed457cc6-6641-4e71-bf9a-ac4b07eab912.cdr.xml`, in `processed/`, so it was ingested. But I could not read the ingested row: `cdr-ingest.py` writes each tenant's `call_history` table, and `information_schema` on the MySQL host in `/opt/fs-xml-api-1.2.5/.env` returns **no** table named `call_history` and none matching `%cdr%`. So I verified the CDR file, not the CDR row.
- **Log window is only ~3 days** (`freeswitch.log.4` starts 2026-09-26 23:24). Everything counted above is within it.

---

## The one real call, traced end to end

Queue `6aba6c21395e23950cecb32e` — "Inbound - hweeeeeeeeeee", ext 2252, company `33e9281b-…`.
Its saved settings: `ring-all`, `leave_room_if_no_agent: true`, `callers: 5`, `queue_timeout: "10"`,
`after_max_wait_time: {type: "DEPARTMENT", value: "3ac55995-1545-409c-9b79-5698ed5c4a5c", name: "kya hua"}`.

Caller **+18325652209**, call_uuid `ed457cc6-6641-4e71-bf9a-ac4b07eab912`, 2026-09-29 05:35 UTC:

```
05:35:08  Channel answered; queue lookup jitter applied, queue=[6aba6c21395e23950cecb32e]
05:35:14  Querying fs-callcenter API .../agents?strategy=random&call_uuid=ed457cc6…
05:35:14  Event fired to ESL: no-agents-available
05:35:14  No agents immediately available, entering MOH wait loop for [6aba6c21395e23950cecb32e]
          (polls again at :17, :20, :23 — hold music, nothing else)
05:35:26  Queue timeout reached for [6aba6c21395e23950cecb32e] after 12 seconds
05:35:26  Event fired to ESL: member-queue-timeout
05:35:26  Queue gave up; sending caller to DEPARTMENT 3ac55995-1545-409c-9b79-5698ed5c4a5c
05:35:26  Queue exit type DEPARTMENT is not handled here; ending as before
05:35:26  Queue handler completed with result: QUEUE_TIMEOUT
05:35:26  loopback/15165898724-b Standard HANGUP, cause: NORMAL_CLEARING
```

The queue said "don't hold them if nobody is on duty" (ignored), then "send them to the
ring group *kya hua*" (not executable), and the caller was hung up 18 seconds after
being answered.

What the CDR records:

```
sip_h_X-ForwardType = QUEUE
cc_cause            = offered
cc_agent_bridged    = false
cc_route_reason     = "Nobody can take it right now - 1 on a break, 3 signed out."
hangup_cause        = NORMAL_CLEARING
duration = 18   billsec = 18
```

`cc_route_reason` is the picker's own sentence and is the string behind the
"nobody can take it right now" family: **89** such responses in
`/root/.pm2/logs/queue-agent-service-out.log` for 2026-09-29 alone, and **59** CDR files
under `/opt/call-recordings/cdr/processed/` carry it. The hangup cause a supervisor sees
is `NORMAL_CLEARING` — identical to a caller who simply hung up. Nothing in the CDR says a
failover was attempted and refused.

---

## Enterprise comparison (no redesign proposed)

Baseline used: a queue always has a terminal path; no caller is left indefinitely or
silently dropped; overflow and timeout routing are ordinary configuration; a queue with no
configured overflow is a misconfiguration, not a valid state. Where code and traffic
disagree below, **the log wins** — the code reads as if the feature works, and the calls
show it does not.

| Type | Platform behaviour, with evidence | Matches baseline? |
|---|---|---|
| Terminal path guaranteed | No. A queue that gives up calls `take_queue_exit()`; if the type is unhandled or the script is missing, the Lua returns `false` and the session simply ends. **71 of 71** real exits in 3 days ended in hangup. | **No** |
| Silent drop avoided | No. The caller hears hold music, then nothing, then clearing. On the DEPARTMENT path there is not even a "sorry" prompt — `take_queue_exit()` is called *before* the `vm-no_agents.wav` fallback in the wait-loop branch, and the end-of-ring branch (Lua 2131) plays nothing at all. `vm-no_agents` appears only 18× in 3 days against 71 give-ups. | **No** |
| Overflow routing is ordinary configuration | Partly. The field exists, 105 queues use it, and the cap is now enforced (as of 06:23 today) — but the enforcement branch exits through the same broken `take_queue_exit()`, and the branch has never once run in production. | **No** |
| Timeout routing is ordinary configuration | Field: yes, and well adopted (37 of 44 live queues). Delivery: zero successes observed. | **No** |
| No configured overflow treated as misconfiguration | No — it is a supported, silent state. `queue_exit()` returns `None` and the docstring explicitly says today's hangup is "the honest fallback". **7 of the 44** live-traffic queues have no exit at all, and nothing warns the admin. | **No** |
| Full destination set (voicemail / queue / external number / IVR / ring group) | The **form offers** VOICEMAIL, EXTENSION, DEPARTMENT, QUEUE, PHONE, MESSAGE, IVR — all seven appear in saved records. The **switch executes** three (VOICEMAIL, EXTENSION, IVR), of which VOICEMAIL is broken by a path bug and IVR is dead because nothing serves `ivr.conf`. Net: **one** destination type (EXTENSION) is even theoretically working, and it has no real call behind it. | **No** |
| No-agent state distinguished from timeout | The picker distinguishes it precisely — it knows "1 on a break, 3 signed out" — and the queue can be set to divert immediately on it. The switch discards both the flag and the count. | **No** |
| Queue keeps its own hours independent of the company | Code exists and is correctly placed (`dialplan_service.py:5517`). Adoption is 16 of 331 queues. Unobserved in traffic — I cannot claim it either way. | **Undetermined** |
| Failure/second-chance routing | No such concept in the data model or the code. Single-shot by design. | **No** |
| Outcome visible in reporting | No. A dropped-at-failover caller lands in the CDR as `NORMAL_CLEARING`, `cc_cause=offered`, 18 s billed, indistinguishable from an ordinary short call. | **No** |

**Bottom line:** every branch of queue failover on this platform either terminates in a
hangup or has never run. Of the 71 failover attempts in the three days of logs the box
still holds, 71 ended with the caller being hung up, and the call records do not show that
anything was attempted. The configuration screen is not the problem — admins have filled
it in on 37 of the 44 queues that take live calls. The problem is entirely at the switch
layer, and it is three independent faults stacked on the same code path.

---

## "X cannot work because Y is absent" — ordered, most caller-visible first

1. **Voicemail failover cannot work because `save-voicemail.lua` is not on mod_lua's
   script path.** `callcenter-queue.lua:1788` calls `session:execute("lua", "save-voicemail.lua")`
   with a bare name; mod_lua looks in `/usr/share/freeswitch/scripts/`, which is empty in
   the `mcm-freeswitch` container. The file is at `/etc/freeswitch/scripts/save-voicemail.lua`
   and the dialplan reaches it by full path (`FS_SCRIPTS`). **53 callers in 3 days**, the
   single largest group, and it hits the most-configured destination (96 of 105 queues).
2. **Ring-group, announcement, other-queue and external-number failover cannot work because
   `take_queue_exit()` has no branch for DEPARTMENT, MESSAGE, QUEUE or PHONE.** It handles
   VOICEMAIL, EXTENSION, IVR and warns-then-gives-up on everything else
   (`callcenter-queue.lua:1782-1814`). **18 callers in 3 days**, all 6 of today's.
3. **"Send callers away when nobody is on duty" cannot work because nothing in the switch
   reads `cc_hold_when_no_agent`.** The dialplan sets it on every queue call
   (`queue_media.py:461-462`); `grep -c` in the Lua returns 0 against working controls.
   The picker's `on_duty` count is likewise never read. **36 of the 44 live-traffic queues
   have this set**, and 42 calls today carried the flag. Callers wait out the whole timeout
   before reaching a failover that then fails for reason 1 or 2.
4. **IVR failover cannot work because no `ivr.conf` is served.** The `configuration`
   binding points at localhost:9002, which is a shim that forwards everything except
   `callcenter.conf` to localhost:9012, and **nothing is listening on 9012**. Independent
   of the queue layer, and already known — confirmed here from the switch side.
5. **Overflow-when-full cannot be trusted because it has never run.** The cap is genuinely
   enforced now (`cc_max_callers`, `limit_usage hash queue_callers`), but it first appeared
   in the logs at 06:23 today, has fired 0 times, and exits through the same broken
   `take_queue_exit()`.
6. **A failed failover has no second chance, because no "destination unreachable" setting
   exists.** Not in the queue schema, not in the code; `take_queue_exit()` is deliberately
   single-shot.
7. **A queue with no failover at all is silently accepted.** 7 of the 44 live-traffic
   queues have no `after_max_wait_time`; those callers are hung up with no prompt and no
   warning to the admin.
8. **A dropped caller is invisible in reporting**, because the CDR records
   `NORMAL_CLEARING` with no field saying a failover was attempted and refused.
9. **A queue's own closed-hours routing is undetermined.** The code is present and correctly
   placed and 16 queues have it configured, but no call has reached a closed queue with an
   enabled action since the dialplan's queue-record read began working at 06:23 today.
   Not claimed as working, not claimed as broken.

No fixes proposed. Nothing on this host was modified.
