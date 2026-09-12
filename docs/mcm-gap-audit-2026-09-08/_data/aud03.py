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

[M, "Warm (attended) transfer", "PRESENT",
 "Console: Transfer (ask first) exists.", "esl-manager.",
 "D3 CLOSED 10 Sep: att_xfer.lua is absent on host and in the container AND is not needed — the console does the warm transfer in SIP (hold → consult call → REFER with Replaces, dialpad-context); force_transfer_context=xfer is set and the router serves the xfer context (xfer lookup 1000→9088 returns the user bridge; unknown user → not found). Only the two-person call itself is unproven.",
 "Unknown.", "Consult lifecycle, recording continuity across the transfer.", "Recording is per leg — a warm transfer will produce two files (same as ref).", "—",
 "Needs two people + one outside caller (script in PRESENT-TO-WORKING-TESTS.md).", "10 Sep read-only: path proven (SIP consult+REFER in the console, xfer context served); routing-parity G 'built, not exercised'.", "Path proven (10 Sep); call owed", 2, RP + "; docs/admin-audit-tracker.md D3"],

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

[M, "Call park & pickup", "PRESENT",
 "Console Park button (replaced Transcribe); *70 parks, *71–*79 picks up; per-tenant lot.",
 "socket-api park-call → esl-manager parkCall (valet_park on the parker's own leg).",
 "Router *70/*7N branch (valet_park=2 today; mod_valet_parking loaded=2). Pickup proven by loopback 5 Sep 19:35; owner's 7 Sep *71 retest inconclusive (far leg silent).",
 "Yes (loopback-proven).", "Parked-calls panel, slot shown on screen, park timeout ring-back, desk-phone BLF for park (ref 3.7).",
 "Slot-rotation patch staged (owner runs). Real outside-call pickup proof still owed.", "—", "esl-manager (valet_parking::info relay) + console panel.",
 "10 Sep live lookups: *70 → park-auto (valet_park <tenant lot> auto in 71 79), *71 → park-pickup-71; mod_valet_parking loaded; valet_info already shows a lot for one tenant. Outside-call pickup script in PRESENT-TO-WORKING-TESTS.md.", "Dialplan proven (10 Sep); call owed", 2, "memory call-park-and-pickup"],

[M, "Call flip / switch between devices", "MISSING", "Not built.", "None.", "None.", "n/a", "Pull an active call to another device (ref 3.8).", "—", "Gap", "esl-manager + console.",
 "Routing-parity G; desk-phone audit E 'Call flip: missing'.", "Prior audit 8 Sep", 3, RP],

[M, "Three-way / conference", "PRESENT",
 "Console: 'Add to call', 'Merge calls', 'Conference members'.", "esl-manager (three-way merge sends SIP Call-ID since 5 Sep fix).",
 "Not exercised with a second person (routing-parity G).", "Unknown.", "Participant limit, per-participant controls.", "—", "—", "Needs two people.",
 "three-way-merge memory 5 Sep (fix); routing-parity 'built, not exercised'.", "Not verified", 3, RP + "; memory three-way-merge-sends-empty-uuids"],

[M, "Call waiting", "MISSING",
 "No call-waiting control in console; desk phones handle a second call natively.", "None.",
 "3 Sep: 'Attended transfer, park, conference, DND, call waiting, pickup — zero references in the switch' (park/DND since built; call waiting not).",
 "n/a", "Second-call handling for the browser softphone; department call-waiting toggle (ref 3.10).", "—", "Gap", "Console + router.",
 "3 Sep control-checked zero; not re-grepped today (no distinctive key).", "Prior audit (3 Sep)", 3, S3],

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
 "DATA BUG (10 Sep): every live user's outside-number (pstn) device row is saved switched ON with NO number — the screen lets the row save without a number, so the router skips it (skipped=pstn (no number)) on every tenant; the outside leg can never render today. Also no live user has any device switched off (60/60 carry the default 3 rows on). Fix: require a number when the pstn row is on.", "Was gap, now built (live)",
 "Built and live in person_endpoints.py; verification by call owed.",
 "10 Sep: unit on live person_endpoints.py (32 author tests + own): off desk row absent from the bridge, all-off → empty bridge; pstn row with a number renders the carrier leg with leg_timeout, group_confirm_key=1 press-one file and the company DID as caller ID. No live tenant has data that would show it in a lookup.", "Unit on live copy (10 Sep)", 3, RP + "; docs/desk-phone-audit-8sep2026/ours.py"],

[M, "Find-me / follow-me / sequential ring", "PRESENT",
 "BUILT & LIVE: incoming_calls.type == sequential makes person_endpoints use MODE_ORDER, rendering the bridge with | (one device then the next) and summing leg timeouts to the ceiling; drag order is the row order.", "device_options read by person_endpoints.", "Sequential ring live in the router (render_bridge sep=| for order).", "Yes (built).",
 "Sequential device ring; one next-hop after no-answer exists (ref 3.13).", "Unit-proven 10 Sep. The one live sequential person (ext 5398) is on Busy presence, so a live lookup lands on the busy rule before the bridge — a real call needs them Available.", "Was gap, now built", "Live in person_endpoints.py.", "10 Sep unit on live copy: sequential renders [leg_timeout=10]web | [leg_timeout=15]desk, total 25 s capped at the company ceiling; simultaneous control uses ','.", "Unit on live copy (10 Sep)", 3, RP],

[M, "Executive assistant / delegation", "MISSING", "Not built; no shared line appearance.", "None.", "None.", "n/a", "Pairing, answer-on-behalf, EA caller ID (ref 3.14).", "—", "Gap", "Router + people screen.",
 "Routing-parity F 'Executive assistant: missing'.", "Prior audit 8 Sep", 3, RP],

[M, "Call blocking", "PARTIAL",
 "Contacts > Blocked tag (per contact, company-wide); Directory > Blocked screen offers scope / treatment / line choices — non-default choices badged coming-soon.",
 "contact-api tag; number tags do_not_call/do_not_text? (not verified).",
 "Router caller_is_blocked (2) reads the company block list via pymongo, 60 s cache, fail-open; proven by probe 6 Sep (blocked caller → blocked-caller extension; unknown caller unaffected).",
 "Yes — company list.", "Per-user block list; block-and-send-to-voicemail vs out-of-service treatments; anonymous-caller rule (ref 3.15).",
 "PER-USER BLOCK LIST now BUILT (staged, router): person_call_plan gets a rule (after presence, before forward-all) that sends a caller on the person's own settings.blocked_numbers to their voicemail; matcher verified. Needs a per-user block-list editor in the People/personal screen. Company 60s cache unchanged. Block-and-send-to-voicemail is the behaviour; out-of-service treatment + anonymous-caller rule still to do.", "Was gap, now partial", "Router done (patch_user_call_blocking.py); FE editor + treatments remain.",
 "Built 8 Sep: patch applies to a copy (3 anchors), py_compiles, idempotent; blocklist matcher behaviourally verified (formatting variants match, non-members + empty list fall through). Needs FE + live call.", "Code (today)", 3, "memory contacts-everywhere-plan; docs/spam-protection-audit-2026-09-08/README.md"],

[M, "Spam filtering", "MISSING",
 "No spam score, no label in the call log, no anonymous-call rejection, no STIR/SHAKEN signal reaching the platform; carrier can send one.",
 "None.", "None beyond the block list.", "n/a",
 "Automatic score-100 block, per-user treatments incl. name-announce challenge, spam flag in the incoming call (ref 3.16).",
 "Two problems hide in 'spam': inbound screening (B) and our own numbers being labelled spam (A) — we have nothing for A either.",
 "Gap", "Router (Kamailio can pass STIR/SHAKEN verstat) + a reputation lookup for A.",
 "Spam-protection audit 8 Sep.", "Prior audit 8 Sep", 2, "docs/spam-protection-audit-2026-09-08/README.md"],

[M, "Presence & custom status", "PARTIAL",
 "Header: online / busy / dnd. Presence dots in directory; socket-presence-api.",
 "call_forwarding.status; socket-presence-api /user-activity-list.",
 "busy and dnd honoured by the router (7 Sep).",
 "Yes for routing; dots: 3 Sep found no 'offline' value (2,063 'online' vs 11 registered) — not re-checked.",
 "Custom free-text status with timer; yellow 'in a meeting' from calendar; Auto-DND (ref 3.17).", "Presence dot truthfulness unverified since 3 Sep.", "Gap", "socket-presence-api + header.",
 "DB today: status online 17 / busy 4 / dnd 1 / NULL 38 of 60 active users.", "DB (today) + prior", 3, S3 + "; memory presence-busy-dnd-now-routes-calls"],
]
