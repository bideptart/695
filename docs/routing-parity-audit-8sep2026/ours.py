# Our platform's routing and call-handling state, verified 8 Sep 2026.
# state: proven | built | partial | screen-only | missing | unknown
# proven = exercised on the live switch (this session or the 5-6 Sep call tests)
# built = present in switch/API code, not exercised end to end
# partial = present but materially weaker than the reference behaviour
# screen-only = the screen offers it, nothing on the switch reads it
OURS = [
 # A. Entry points
 ("A", "Number to target", "proven", "A number's forward_call_actions routes to PHONE, QUEUE, IVR, EXTENSION (person), DEPARTMENT (group), VOICEMAIL, HANGUP or a played MESSAGE. Number to outside number and number to queue were proven by carrier loop-back on 5 Sep; the rest are read in build_inbound_dialplan."),
 ("A", "Main line object", "missing", "There is no main-line or shared-line object. Each number routes on its own; the company's first number is only used as the outbound caller ID fallback (get_caller_did)."),
 ("A", "Direct number per person", "proven", "Numbers are assigned to a person from People or Numbers; the router resolves the person by extension."),
 ("A", "Extension dialling", "proven", "Internal context resolves people, menus, groups and queues by extension (5 Sep)."),
 ("A", "Several numbers on one target", "built", "Any number of numbers can point at the same target; no per-line limit is enforced or documented."),
 ("A", "Toll-free and international numbers", "unknown", "Numbers come from the wholesale DID service; toll-free and non-US inventory not verified."),
 ("A", "Blocked callers", "built", "caller_is_blocked / blocked_caller_actions in the router read the company block list on inbound. Not exercised by a call."),
 # B. Hours and holidays
 ("B", "Business hours per object", "proven", "Company, number, menu, queue and person each carry operational_hours. Types honoured: weekly (per-day open/close, overnight allowed) and 24_hours. Anything else is treated as open on purpose. Number closed-hours proven 5 Sep."),
 ("B", "Holidays", "proven", "Date ranges with an optional repeat-every-year flag on numbers, queues and company. A holiday beats the weekly table. Proven 5 Sep."),
 ("B", "Closed and holiday actions", "proven", "closed_hour_action / holidays_action per object: voicemail, extension, outside number, queue, menu, hang up. Needs enabled:true and a value."),
 ("B", "Personal working hours", "built", "settings.operational_hours on the person; when closed the person's closed action or voicemail applies before ringing."),
 ("B", "Timezone handling", "built", "Every hours block carries its own regional.timezone; a number in one city closes on its own clock while the company closes on another. A weekly table with an unresolvable zone answers unknown and the call connects (never guessed closed)."),
 ("B", "Precedence open, closed, holiday", "built", "Holiday beats weekly beats 24 hours, per object; number hours are checked before the target's own hours."),
 # C. IVR
 ("C", "Menu with greeting and keys", "proven", "IVR menus built in Phone System, greeting from the media library, keys route to queue, extension, sub-menu, department, voicemail, hang up (config manager). Keys proven 5 Sep."),
 ("C", "Timeout and invalid-input handling", "built", "timeout, timeout_limit, invalid retry counts and timeout_action stored per menu and rendered into the FreeSWITCH menu."),
 ("C", "Dial an extension from the menu", "built", "The menu template accepts any four-digit extension 1000-9999 and transfers to it; star returns to the top. Extensions of other lengths are not matched."),
 ("C", "Dial by name directory", "missing", "No name directory action exists."),
 ("C", "Menu hours", "built", "ivr_operational_hours reads the menu's own hours; a closed menu diverts to its closed action."),
 ("C", "Speech or AI answering", "built", "An AI receptionist product exists separately; not a menu action and not audited here."),
 ("C", "Nested menus and repeat", "built", "Sub-menu targets and menu-top repeat are rendered."),
 # D. Groups
 ("D", "Ring group membership", "proven", "ring_groups table, members list, proven 5 Sep by number to group."),
 ("D", "Group ring strategies", "partial", "Screens offer ring_all, round_robin, longest_idle, sequential. The switch does two things only: ring_all rings every member at once; anything else rings members one after another in stored order. No rotation state, no idle tracking."),
 ("D", "Group ring time and fallback", "built", "timeout and failure/closed/holiday actions from forward_call_actions."),
 ("D", "Group voicemail", "missing", "No shared or group mailbox; unanswered group calls can only go to a person's voicemail, an extension, a number or hang up."),
 ("D", "Group members ring on all devices", "proven", "Each member is dialled as browser plus desk phone."),
 # E. Queues
 ("E", "Agent selection strategies", "built", "queue-agent-service implements ring-all, longest-idle-agent, agent-with-least-talk-time, agent-with-fewest-calls, round-robin, random. Inbound queue call proven 6 Sep."),
 ("E", "Tiers and escalation rings", "built", "Members carry a level 1-3; escalation widens to the next ring after a step in seconds (Round N of M in the log)."),
 ("E", "Last-agent affinity", "built", "queue_last_agents remembers who took a caller last, with a mode and time window per queue."),
 ("E", "Agent duty states", "proven", "available, busy, on-a-call, wrapping-up, off-duty, break; a suspended member keeps the seat but is never rung."),
 ("E", "No-answer protection", "built", "max_no_answer with a freshness window takes an agent out after repeated missed rings."),
 ("E", "Wrap-up time", "built", "wrapup_time per queue; agent is wrapping-up and not rung."),
 ("E", "Ring time per attempt", "partial", "45 seconds per leg fixed in the queue script; the references use 10-12 seconds and the shorter of person and queue."),
 ("E", "Max wait and max callers", "built", "max_wait_time and max_callers read by the switch; overflow goes to the queue's closed route."),
 ("E", "Position and wait announcements", "built", "announce_position, wait-time announcement and repeat interval read by queue_media."),
 ("E", "Hold music and welcome message", "proven", "Queue media from the library; welcome and hold proven 3-6 Sep."),
 ("E", "Queue hours and holidays", "built", "Per queue; a closed queue diverts to its closed route."),
 ("E", "Callback from queue", "screen-only", "The queue screens carry callback settings; the queue script and agent service contain no callback logic."),
 ("E", "Skills-based routing", "missing", "No skill on agents or queues; selection is by strategy and tier only."),
 ("E", "Priority and VIP", "missing", "No call priority; first in, first served within a tier."),
 ("E", "Auto-answer for agents", "partial", "Campaign calls: the browser honours the campaign auto-answer setting (predictive answers after 3 seconds). Inbound queue calls: auto_answer is stored on the queue and nothing reads it."),
 ("E", "Supervisor listen, whisper, barge", "built", "Present in the monitoring screens; untested end to end."),
 ("E", "Desk phones receive queue calls", "proven", "Fixed and proved today: agent endpoints now name browser and desk phone."),
 # F. Person-level
 ("F", "Devices that ring", "partial", "Browser and desk phone always ring together. The per-device switches, drag order and Ring in order are saved and ignored. Mobile app leg never dialled."),
 ("F", "Ring time", "partial", "Longest active device time wins, capped by the company value, 5 to 120 seconds."),
 ("F", "Forward all calls", "proven", "Replaces the ring; to voicemail, extension, number, queue, menu or hang up. Proven 5 Sep."),
 ("F", "Do not disturb", "proven", "Sends to voicemail before ringing. Proven 5 Sep. Does not stop queue calls (queue duty is separate)."),
 ("F", "Busy for colleagues only", "built", "Presence busy diverts colleagues to voicemail and lets outside callers through."),
 ("F", "Missed-call routing", "partial", "After ringing: voicemail, extension or hang up honoured; outside number, queue and menu are saved and skipped."),
 ("F", "Outside forwarding numbers that also ring", "missing", "No forwarding-number concept; forward-all is the only way to reach a mobile number."),
 ("F", "Call screening and spam rules", "missing", "No screening prompt; blocking is company-level only."),
 ("F", "Individual call queue", "missing", "No personal hold queue."),
 ("F", "Caller ID per call", "proven", "Default caller ID picker, site rules (main, custom, blank), campaign override."),
 ("F", "Executive assistant", "missing", "No delegation or shared line appearance."),
 # G. Transfers, park, pickup
 ("G", "Blind transfer", "proven", "Proven 5 Sep; transfer fallback lands the outside caller on the target's after-ring rule."),
 ("G", "Attended transfer and three-way", "built", "Exist in the console; not exercised with a second person."),
 ("G", "Transfer to voicemail", "missing", "No transfer-to-voicemail action in the console or the router; a transfer always rings the target first."),
 ("G", "Call park and pickup", "built", "*70 parks into the company lot, *71-*79 picks up; Park button in the console. Built 5 Sep, not exercised by a real call."),
 ("G", "Directed pickup of a ringing colleague", "missing", "No pickup code or console action for answering a colleague's ringing call; only parked calls can be retrieved."),
 ("G", "Call flip between devices", "missing", "Not built."),
 ("G", "Paging and intercom", "missing", "Not built."),
 # H. Voicemail
 ("H", "Personal voicemail and greetings", "proven", "Leave, greeting, playback proven 5 Sep; stock and custom greetings per person, company and menu."),
 ("H", "Voicemail to email", "built", "Exists, untested."),
 ("H", "Transcription", "screen-only", "No transcription service on this portal."),
 ("H", "Shared or group mailbox", "missing", "Not built."),
 ("H", "Message-waiting light on desk phones", "missing", "The proxy answers a phone's voicemail subscription with 404."),
 # I. Emergency
 ("I", "Emergency address", "screen-only", "Company and location addresses are stored; the router has no special handling for 911 and nothing registers the address with a carrier."),
 ("I", "Per-person and per-phone address", "screen-only", "Person address recorded in call rules; nothing reads it."),
 ("I", "Emergency test number and alerts", "missing", "No 933-style test, no notification on an emergency call."),
 # J. Outbound
 ("J", "Caller ID rules", "proven", "users.caller_id, site rule MAIN/CUSTOM/BLANK, campaign override; site rule proven 3 Sep."),
 ("J", "International calling control", "built", "Company allowed countries and the person's international_calling key enforced in the router (international_refusal)."),
 ("J", "Dialer modes", "built", "Preview, progressive (proven 6 Sep), predictive and manual campaign types; blended inbound campaign. AMD saved but not enforced on the switch."),
 ("J", "Compliance controls", "built", "Abandon-rate clamp, calling windows, consent gating, DNC lists (7 Sep)."),
 ("J", "Outbound as a department line", "missing", "No shared-line identity for outbound."),
 # K. Overflow and failover
 ("K", "Queue overflow", "built", "max_callers and max_wait divert to the queue's closed route or after-ring action."),
 ("K", "Nobody available in a group or queue", "built", "Group: after-ring action. Queue: closed route when no agent is ringable."),
 ("K", "Platform failover", "missing", "One switch, one call manager, no redundancy."),
 # L. Presence
 ("L", "Presence states", "built", "available, busy, do not disturb from the header; switch honours dnd and busy-for-colleagues."),
 ("L", "Queue duty separate from presence", "built", "Queue availability comes from the agent status on the queue, not from presence; DND does not remove an agent from queues."),
 # M. Reporting of routing
 ("M", "Which route answered", "partial", "X-ForwardType and X-ForwardValue headers travel with the leg and reach call records; no report shows which device answered, and call direction in the log is unreliable."),
]
