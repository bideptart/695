# -*- coding: utf-8 -*-
SHEET = "03 User calling features"
M = "3. User calling features"
RP = "docs/routing-parity-audit-8sep2026/ours.py (8 Sep)"
S3 = "docs/status-by-feature-2026-09-03.md"

ROWS = [
[M, "Extension dialing", "WORKING",
 "Extensions issued per user/room/shared line; console dials by extension; internal context resolves people, menus, groups, queues.",
 "users.extension; sip_devices logins ext_p1/ext_p2.", "Internal context proven 5 Sep; unknown extension refused (D2 CONFIRMED). Menus match 4-digit only.",
 "Yes.", "Company-wide length setting; dial-by-extension from a menu for 5-digit tenants (ref 3.1).", "—", "—", "—",
 "Routing-parity A 'Extension dialling: proven 5 Sep'; tracker D2 confirmed fixed 1 Sep.", "Live (prior)", 3, RP],

[M, "Hold / resume", "WORKING",
 "Console: Hold / Resume buttons (stage-column.tsx).", "esl-manager.", "hold/resume OK in the 5 Sep single-carrier-call feature test.", "Yes.",
 "Hold music from a main line (no main line) — queue/company hold music exists.", "—", "—", "—",
 "voicemail-pipeline memory: feature test 5 Sep 17:15 'hold/resume OK'.", "Live (prior 5 Sep)", 3, "memory voicemail-pipeline-fixed"],

[M, "Blind transfer", "WORKING",
 "Console: Transfer > 'Transfer now'.", "socket-api transfer-call → esl-manager.",
 "REFER → xfer context → router 'transfer'; transfer fallback lands the caller on the target's after-ring rule (proven 5 Sep).",
 "Yes.", "Transfer to external number scope control on the switch (app-only today).", "—", "—", "—",
 "Proven 5 Sep: blind transfer to offline 5541 → voicemail fallback, no drop.", "Live (prior 5 Sep)", 3, "memory voicemail-pipeline-fixed; " + RP],

[M, "Warm (attended) transfer", "WORKING",
 "Console: Transfer > Ask first (consult), Complete transfer, Cancel back to caller.", "Browser-side SIP: hold → consult call → REFER with Replaces (dialpad-context); router serves the xfer context.",
 "PROVEN ON PRODUCTION 14 Sep 03:25 with three software phones: A calls B; B holds A, calls C, REFERs A to C with Replaces → 202, NOTIFY 200 OK, both of B's legs closed by the switch, A and C bridged (2 channels), clean hang-up. Same run: hold/resume from both sides (re-INVITE 200, far side recvonly) and blind transfer by the called side and by the caller (A/B leg BYE'd, C answered, transferee bridged).",
 "Yes (proven at the SIP level).", "Recording continuity across the transfer (per leg today, same as ref).", "Recording is per leg — a warm transfer produces two files (same as ref). A click-through of the console buttons by a person is the only step not machine-run; they emit the same SIP the test sent.", "—",
 "—", "14 Sep: run.py all on production (hold, blind_callee, attended_callee, blind_caller) — all as expected; D3 closed 10 Sep (att_xfer.lua not needed).", "Live test (14 Sep)", 2, RP + "; docs/admin-audit-tracker.md D3"],

[M, "Transfer to voicemail / personal hold queue", "PARTIAL",
 "Transfer-to-voicemail BUILT (staged, router): feature code *99<ext> drops the caller into that extension's mailbox, reusing the proven greeting + save-voicemail.lua block (backend-patches/switch/patch_transfer_to_voicemail.py). Console 'To voicemail' button BUILT (stage-column.tsx, transfers to *99<ext> for an internal extension). Personal hold queue still missing.", "None (router feature code).", "Router *99<ext> -> voicemail block.", "Built (staged).",
 "Direct-to-voicemail transfer (built); per-user claimable hold queue (still missing) (ref 3.5).", "Star-code reuses the answer+greeting+save-voicemail.lua path.", "Was gap, now partial", "Router + console button done; hold queue separate.",
 "Built 8 Sep: router patch (copy compiles, idempotent, *99 regex verified) + console button; FE tsc clean. Needs router apply + live *99 call.", "Code (today)", 2, RP],

[M, "External / outside transfers", "PARTIAL",
 "Company Rules > Calling: two transfer switches (badged Active).", "company_settings calling section.",
 "BUILT (staged, router): external_transfer_allowed reads company_calling_permissions.transfers.allow_external and the transfer path refuses an outside-number transfer when it is off (backend-patches/switch/patch_external_transfer_guard.py). Fail-open when unset. Was browser-only before.",
 "In this app only.", "Server/switch enforcement; international sub-switch (ref 3.6).",
 "Now enforced on the switch (was Active-but-app-only). International sub-switch (transfers.allow_international) not yet read.", "Was defect, now built", "Router reads the company switch; verify with a desk-phone transfer.",
 "Built 8 Sep: patch applies to a copy, py_compiles, idempotent; reader verified (off->refuse, unset->allow). Needs apply + live test.", "Code (today)", 2, "docs/company-build-list.md"],

[M, "Call park & pickup", "WORKING",
 "Console Park button; *70 parks, *71–*79 picks up; dialling an EMPTY slot now says 'I am sorry, there are no calls waiting' and releases you (15 Sep; before that the switch parked you there); per-tenant lot. The strip above the console controls lists every PARKED call (slot, who, how long, Pick up dials *<slot>) AND every call a colleague has ON HOLD (who waits, who holds, how long) with a Take button — hold is private to the holding phone, so without this a caller on hold was invisible to everyone else (owner's request 14 Sep).",
 "socket-api park-call → esl-manager parkCall; socket-api `park-lots` (tenant from the verified token) → esl-manager callcenter.park.lots → valet_info + uuid_getvar per slot (read-only).",
 "PROVEN END TO END ON PRODUCTION 14 Sep 03:2x with three software phones: A(2002) calls B(2003); B parks A by transfer to *70; valet_info shows slot 71 with A; the feed lists {slot 71, caller 2002, seconds, pickup *71}; C(2004) dials *71 and is bridged to A; lot empty; control (then): B dialling empty *72 was parked in 72; lot empty at the end. EMPTY-SLOT FIX LIVE 15 Sep 16:45 UTC (patch_park_pickup_empty.py, router md5 8c5d0733): the router asks valet_info before every *7N pickup — empty → im_sorry + no_calls_waiting + hangup, occupied → pickup, socket down → as before; proven by a router lookup for 2002 *71 on the empty test lot (plan park-pickup-empty-71) and log 'park pickup: nothing parked on that slot'. Found because 5806 (*71) and 1880 (*72) on 1787400463485 dialled with nothing parked on 14 Sep and got parked themselves (12 s / 0 s, no bridge). Feed bundle v6 (md5 7bda61f6). HELD CALLS proven 14 Sep 04:03 (7/7): A calls the test agent, the agent holds → feed lists holder 4061 / caller 2002 with a climbing time; Take while the agent had RESUMED → refused 'that call is not on hold'; Take while held → the taker's phone rang, answered, bridged to the caller, the holder's leg ended, feed empty. esl-manager bundle b20f534e (require_held guard + held feed), socket-api held-calls relay, site deployed 03:57.",
 "Yes (proven).", "Park timeout ring-back, desk-phone BLF for park (ref 3.7).",
 "Three defects found only by the live runs and fixed the same hour: valet_info puts the slot in the tag TEXT (parser v4); a phone login showed as 2002_p1 (v5); the pick-up code was *771 instead of *71 (v6) — also corrected in the console toast and strip (site deployed 03:2x).", "Was partial, now working", "—",
 "14 Sep: park_e2e.py 6/6 on production (three phones), park_one.py 6/6, source tests 6/6, bundle tests 2/2. Harness /root/mcm-patches-10sep/kamailio-bye/tests (targets 104). 15 Sep: test_park_pickup_empty.py 24/24 on a copy of the live router, no-call router lookup proof; phone retest of the empty-slot prompt owed (park, pick up, dial the code again).", "Live test (14 Sep)", 2, "memory call-park-and-pickup"],

[M, "Call flip / switch between devices", "MISSING", "Not built.", "None.", "None.", "n/a", "Pull an active call to another device (ref 3.8).", "—", "Gap", "esl-manager + console.",
 "Routing-parity G; desk-phone audit E 'Call flip: missing'.", "Prior audit 8 Sep", 3, RP],

[M, "Three-way / conference", "PRESENT",
 "Console: 'Add to call', 'Merge calls', 'Conference members'.", "esl-manager (three-way merge sends SIP Call-ID since 5 Sep fix).",
 "Not exercised with a second person (routing-parity G).", "Unknown.", "Participant limit, per-participant controls.", "—", "—", "Needs two people.",
 "three-way-merge memory 5 Sep (fix); routing-parity 'built, not exercised'.", "Not verified", 3, RP + "; memory three-way-merge-sends-empty-uuids"],

[M, "Call waiting", "WORKING",
 "Call Rules > 'When Already On A Call': off = call waiting (a second call rings the phone/console with its own card); on = 'Second calls sent away' to voicemail / extension / number / queue / menu.",
 "users.call_forwarding.busy_action {enabled,type,value} (lib/busy-action.ts; saved by the Call Rules drawer and My Phone).",
 "PROVEN ON PRODUCTION 14 Sep 03:41-03:43 with software phones against the test agent's desk phone: rule OFF → while on a call the phone received a second INVITE and answered it (two channels up); rule ON (voicemail) → the second caller never rang the phone, was answered by the switch and stayed up; rule restored to its original value afterwards.",
 "Yes (proven).", "Nothing vs reference (ref 3.10).", "Router busy_action_route + call_waiting.py (person_on_call over ESL); screen committed 12 Sep and live.", "Was gap, now working", "—",
 "14 Sep: callwaiting_e2e.py off → 3/3, on → 4/4 (harness /root/mcm-patches-10sep/kamailio-bye/tests).", "Live test (14 Sep)", 3, RP],

[M, "Do Not Disturb", "WORKING",
 "Header presence menu: online / busy / dnd; DND → voicemail inside and outside; busy → voicemail for colleagues only.",
 "call_forwarding.status + call_forwarding.dnd (default-api updateStatus).",
 "Router reads 'dnd' (2) and status; person_call_plan(internal=True) — extension-to-extension calls consult person rules since 7 Sep. DND proven 5 Sep; busy/dnd end-to-end 7 Sep.",
 "Yes. Does NOT stop queue calls (queue duty is separate — by design).",
 "DND timer, Auto-DND from calendar/working hours, remote PIN toggle (ref 3.11). DND on a desk phone and in the portal are separate (desk-phone audit).",
 "Stale finding alert: tracker M3 (DND stops nothing) is fixed. DB today: 17 online / 4 busy / 1 dnd.",
 "Gap (auto-DND)", "—",
 "presence-busy-dnd memory 7 Sep (live /v1/dialplan probe with ext 7242); routing-rules-proven 5 Sep; presence distribution read from production DB today.",
 "Live (prior) + DB (today)", 3, "memory presence-busy-dnd-now-routes-calls; " + RP],

[M, "Call forwarding & simultaneous ring", "PRESENT",
 "Forward all calls (voicemail / extension / number / queue / menu / hang up) proven; per-person device list with switches, order and ring time; browser + desk phone ring together.",
 "users.call_forwarding.forward_calls; device list.",
 "STALE-FINDING CORRECTION: person_endpoints.py (live, imported by the router) HONOURS per-device switches (a row off does not ring), the dragged order, simultaneous vs sequential, per-leg timeouts, AND outside forwarding numbers as a carrier leg with a press-1 guard (render_bridge external=person_external_leg, supplied at both call sites 2712/3358). Only the MOBILE leg is skipped, correctly, because nothing registers as mobile yet.",
 "Forward-all yes; device switches unit-proven.",
 "Verified outside forwarding numbers (up to 5) ringing in parallel with press-1 guard (ref 3.12).",
 "FIXED IN CODE 13 Sep (staged): the API now normalises every outside-number row on save — number stored as digits, a row ON without a dialable number is switched OFF, junk numbers cleared (default-api helpers/outsideNumberRows.ts, wired into the personal save and the admin save; 9/9 unit tests; dist patch backend-patches/default-api/patch_outside_number_rows.py dry-run twice on production copies). The screen already shows the number field with an honest hint (live since 9 Sep). LIVE on production 13 Sep 17:14 UTC (pm2 reload; marker in both controllers; 0 fatal log lines). Live rows saved ON with no number flip OFF on their next save. Real two-device call still owed.", "Was gap, now built (live)",
 "Built and live in person_endpoints.py; verification by call owed.",
 "10 Sep: unit on live person_endpoints.py (32 author tests + own): off desk row absent from the bridge, all-off → empty bridge; pstn row with a number renders the carrier leg with leg_timeout, group_confirm_key=1 press-one file and the company DID as caller ID. No live tenant has data that would show it in a lookup.", "Unit on live copy (10 Sep)", 3, RP + "; docs/desk-phone-audit-8sep2026/ours.py"],

[M, "Find-me / follow-me / sequential ring", "PRESENT",
 "BUILT & LIVE: incoming_calls.type == sequential makes person_endpoints use MODE_ORDER, rendering the bridge with | (one device then the next) and summing leg timeouts to the ceiling; drag order is the row order.", "device_options read by person_endpoints.", "Sequential ring live in the router (render_bridge sep=| for order).", "Yes (built).",
 "Sequential device ring; one next-hop after no-answer exists (ref 3.13).", "Unit-proven 10 Sep. The one live sequential person (ext 5398) is on Busy presence, so a live lookup lands on the busy rule before the bridge — a real call needs them Available.", "Was gap, now built", "Live in person_endpoints.py.", "10 Sep unit on live copy: sequential renders [leg_timeout=10]web | [leg_timeout=15]desk, total 25 s capped at the company ceiling; simultaneous control uses ','.", "Unit on live copy (10 Sep)", 3, RP],

[M, "Executive assistant / delegation", "MISSING", "Not built; no shared line appearance.", "None.", "None.", "n/a", "Pairing, answer-on-behalf, EA caller ID (ref 3.14).", "—", "Gap", "Router + people screen.",
 "Routing-parity F 'Executive assistant: missing'.", "Prior audit 8 Sep", 3, RP],

[M, "Call blocking", "PRESENT",
 "Directory > Blocked: block a number, a prefix, or anonymous callers; scope Calls, faxes and texts / Calls and faxes / Texts; treatment Block everything / Send to voicemail / Mark as spam; line My numbers / Lines I run / Every number the company owns. Contacts > Blocked tag still honoured (older rule). No coming-soon badges left.",
 "Tenant Mongo blocked_numbers (kind, digits, tail, scope, treatment, line, user_uuid, did_digits); read by the router and the SMS gateway.",
 "Router blocked_caller_rule (60 s cache, fail-open) + blocked_caller_actions: Block everything = out-of-service tones (SIT) then 603 Decline, CALL_REJECTED, call_blocked=reject-<kind>; voicemail/spam = straight to the line's mailbox tagged call_blocked=<treatment>-<kind>, falling back to reject when there is no mailbox. Per-person settings.blocked_numbers also honoured (caller_in_blocklist_settings).",
 "Yes (built).", "Nothing vs reference once proven (ref 3.15).", "STALE-FINDING CORRECTION 14 Sep: the out-of-service treatment and the anonymous-caller rule ARE built (10 Sep). Zero block-list entries exist on any tenant today, so nothing has exercised it live since the 6 Sep probe. Per-person list: the 'My numbers' line choice covers it; settings.blocked_numbers has no editor (not needed).", "Was gap, now built", "—",
 "14 Sep: 14/14 unit on the live router's own matcher + treatment code (anonymous/withheld/empty caller; number formatting variants; prefix; texts-only never blocks a call; My numbers only for that person; Lines I run only for the named numbers; reject = SIT + 603; voicemail/spam tagged to the mailbox; no mailbox → reject). Read-only count: 0 entries across tenants. Test 3.15 owed.", "Unit on live copy (14 Sep)", 3, "memory blocked-numbers-live; docs/spam-protection-audit-2026-09-08/README.md"],

[M, "Spam filtering", "MISSING",
 "No spam score, no label in the call log, no anonymous-call rejection, no STIR/SHAKEN signal reaching the platform; carrier can send one.",
 "None.", "None beyond the block list.", "n/a",
 "Automatic score-100 block, per-user treatments incl. name-announce challenge, spam flag in the incoming call (ref 3.16).",
 "Two problems hide in 'spam': inbound screening (B) and our own numbers being labelled spam (A) — we have nothing for A either.",
 "Gap", "Router (Kamailio can pass STIR/SHAKEN verstat) + a reputation lookup for A.",
 "Spam-protection audit 8 Sep.", "Prior audit 8 Sep", 2, "docs/spam-protection-audit-2026-09-08/README.md"],

[M, "Presence & custom status", "PARTIAL",
 "Header avatar menu: Available / Busy / Do not disturb (use-my-presence PRESENCE_STATES). Presence dots in Directory, People and Performance come from ONE helper, performance/agent-rows.ts getAgentLiveState(): Offline unless the live session list says online:true, then the chosen availability; On Call / Ringing / On Hold from live queue calls. socket-presence-api keeps a per-user session (Mongo mycountrymobile_db.user_sessions: online, onCall, status) and broadcasts it (USER_PRESENCE_LIST / _UPDATE).",
 "TWO stores, deliberately different things: users.socket_status is the CHOSEN availability - ENUM('online','holiday','away','busy','dnd'), NOT NULL, DEFAULT 'online', no 'offline' value exists; call_forwarding.status is the copy the router reads for busy/dnd routing; connectivity lives only in user_sessions.online. Reading socket_status as connectivity is the mistake the 3 Sep note made.",
 "busy and dnd honoured by the router (7 Sep).",
 "Yes for routing (busy/dnd honoured by the router since 7 Sep). Dots: VERIFIED 14 Sep - owner domain user_sessions online:true = 12 while fs_cli show registrations = 11 web registrations (the 12th has no _web registration), sessions refreshed within minutes; helper requires online before showing any status.",
 "Custom free-text status with timer; yellow 'in a meeting' from calendar; Auto-DND (ref 3.17).", "RESOLVED 14 Sep: the 3 Sep '2,063 online vs 11 registered' compared the availability ENUM default to registrations; 52 never-logged-in users read 'online' in that column because it cannot hold anything else. No screen that shows a COLLEAGUE'S dot reads that column - all go through getAgentLiveState (Directory people-rows.ts, Performance, People legacy list). Self-presence hooks default to online for the viewer, who is by definition connected. Monitoring > All users' accessorKey 'socket_status' columns show live call info, not the column.", "Gap", "Nothing owed on truthfulness. Remaining are builds vs reference: custom free-text status with a timer (schema: the ENUM has no free text - needs a status_text + until columns or a JSON block, plus the menu), 'In a meeting' from the calendar (calendar-api event -> presence 'busy' with a label), Auto-DND from working hours. socket-presence-api + header; build only if the owner wants it - see the reference product's status model first.",
 "14 Sep: information_schema (ENUM/default), users x last_login_at cross-tab (52 never-logged-in marked online), user_sessions counts vs fs_cli registrations, code read of getAgentLiveState and its three callers. Earlier: DB today: status online 17 / busy 4 / dnd 1 / NULL 38 of 60 active users.", "DB (today) + prior", 3, S3 + "; memory presence-busy-dnd-now-routes-calls"],
]
