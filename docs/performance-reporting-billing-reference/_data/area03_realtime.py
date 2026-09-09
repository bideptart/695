# -*- coding: utf-8 -*-
"""Area 3 - Real-time performance monitoring.

Source keys as in Areas 1-2, plus:
  GEN-ALERTS  help.mypurecloud.com/articles/alerts/ and .../create-alert-rule/
  GEN-WALL    help.mypurecloud.com/articles/add-a-wallboard-account-to-your-
              subscription/
  GEN-MON     help.mypurecloud.com/articles/monitor-in-progress-voice-
              interactions/
  GEN-SCREEN  help.mypurecloud.com/articles/live-screen-monitoring-overview/
  DP-ALERTS   help.dialpad.com/docs/manage-contact-center-alerts
  DP-DASH     help.dialpad.com/docs/contact-center-dashboards
  DP-MULTI    help.dialpad.com/docs/multiple-contact-centers-live-dashboard
  DP-MON      help.dialpad.com/docs/call-monitoring-features
  F9-SUP      documentation.five9.com/bundle/supervisor-plus/...
  F9-SNAP     .../supervisor-plus/queue-perf/snapshot-stat.htm
  F9-INTERVAL .../supervisor-plus/queue-perf/time-interval-stat.htm
  F9-KPI      .../basic-admin/domain-settings/setting-key-performance-
              indicators-kpi.htm
"""

SHEET = "3 Real-time monitoring"

A = "3 Real-time monitoring"

ROWS = [
    [
        A,
        "Live supervisor dashboard",
        "The screen a supervisor keeps open all shift: what is happening right "
        "now across their queues and agents.",
        "real-time",
        "Composed of widgets fed by the near-real-time aggregation layer. "
        "Layout is customisable on all three; the metric set behind each tile "
        "is not.",
        "Not a formula. Refresh: Genesys \"always update in real time except "
        "when you select a historical date range\"; Five9 splits Snapshot "
        "(instantaneous) from Time Interval (windowed) statistics; Dialpad "
        "publishes no refresh interval - NOT DOCUMENTED.",
        "Per queue, per agent, per contact centre. Sub-minute on all three; "
        "only Genesys publishes a figure.",
        "Live state, not retained. Historical equivalents are separate views.",
        "queue / contact centre / division / team; Dialpad supports selecting "
        "multiple contact centres at once but warns \"If you are filtering for "
        "multiple Contact Centers in the Live Dashboard, the Agent Status "
        "details will not populate.\"",
        "Genesys: view-specific permissions plus Analytics read. Dialpad: "
        "\"Contact Center Admins, Supervisors, and Coaches can access the "
        "Supervisor Dashboard\". Five9: supervisor role with permissions "
        "assigned by an administrator.",
        "Dialpad: \"Contact Center Dashboards are available to Dialpad Support "
        "and Dialpad Sell users\" - i.e. it needs a contact-centre or sales "
        "seat ($80-$150 or $39-$150 per user per month annual, 2026-09-08), not "
        "a Connect seat. Five9: Supervisor Plus is included in the VCC seat per "
        "the pricing footnote. Genesys: NOT PUBLISHED.",
        "Shows live customer numbers and agent states; scope it to the "
        "supervisor's own teams rather than org-wide by default.",
        "Consumes the aggregation layer and the agent state machine. Feeds "
        "supervisor intervention (monitor/coach/barge) and alert triggers.",
        "Performance dashboards with configurable widgets, dark/light theme, "
        "ownership and sharing, and an explicit refresh-rate definition. \"The "
        "Performance dashboards always update in real time except when you "
        "select a historical date range such as Yesterday, Last Week, and Last "
        "Month in your widget. At midnight, the date interval adjusts to the "
        "new version.\" [GEN-PDASH]",
        "Live Contact Center Dashboard: \"monitor metrics, such as ongoing "
        "calls, average speed to answer, agent availability\", plus a "
        "leaderboard \"that tracks call volume, moments, and sentiment\". A "
        "separate Multiple Contact Centers Dashboard offers two tabs - "
        "\"Dashboard: Visualizes 10 key call metrics\" and \"Contact Centers: "
        "Provides call statistics for each Contact Center in a customizable "
        "table\" - with saved searches and fullscreen. Widgets adjust to the "
        "channel mix of the selected contact centres. [DP-DASH; DP-MULTI]",
        "Supervisor Plus is a separate installed application: \"supervisors "
        "monitor agents and campaigns. Depending on your role, you can monitor "
        "and control activities within the application, view statistics, "
        "generate reports, listen to calls, and communicate with other "
        "users.\" Tabs cover ACD Queue, Agents, Campaigns and Queue "
        "Performance. [F9-SUP]",
        "Genesys and Dialpad are browser dashboards; Five9's Supervisor Plus is "
        "an installed desktop application with its own login, station "
        "selection, MFA and software updates - a materially heavier "
        "deployment. Dialpad's warning that agent status stops populating when "
        "you select multiple contact centres is the kind of limit that only "
        "appears in practice, and is worth designing around. Only Genesys "
        "publishes what 'real time' means on the screen.",
        "One live dashboard, browser-based, with a visible 'data as of' stamp "
        "and per-widget configuration. Do not require a separate installed app. "
        "Keep agent-status widgets working across multi-queue selections - the "
        "Dialpad limitation is a data-model shortcut, not an inherent one.",
        "GEN-PDASH; DP-DASH; DP-MULTI; F9-SUP",
        "High.",
    ],
    [
        A,
        "Wallboard (big-screen view)",
        "The screen on the wall of the contact centre floor that everyone can "
        "see, with no-one logged in to it.",
        "real-time",
        "Distinguished from a supervisor dashboard by needing a cheap, "
        "restricted, always-on login. Genesys makes this a distinct licence "
        "class, which is the design insight.",
        "Not a formula. Genesys sells wallboard accounts \"at reduced prices "
        "compared to the use of a full Genesys Cloud license\". Rate NOT "
        "PUBLISHED.",
        "Per queue / per contact centre; same refresh as the live dashboard.",
        "Not retained.",
        "queue / contact centre / site.",
        "Genesys: adding a wallboard account needs Billing > All, or Billing > "
        "Subscription > Add and View - a BILLING permission, not a reporting "
        "one, because it changes the subscription.",
        "Genesys: a chargeable subscription line item added via AppFoundry, "
        "priced below a full licence; exact price NOT PUBLISHED. Dialpad: "
        "fullscreen mode on the existing dashboard, no separate licence "
        "documented. Five9: NOT DOCUMENTED as a distinct wallboard licence.",
        "A wall screen is visible to everyone on the floor and often to "
        "visitors - it should carry no customer identifiers. None of the three "
        "documents a PII-suppression mode for wallboards.",
        "Consumes the same aggregation layer as the dashboard.",
        "A distinct, separately purchased account type: \"If your Genesys Cloud "
        "subscription does not already include a wallboard account, you can add "
        "wallboard accounts to your subscription to access wallboard reports at "
        "reduced prices compared to the use of a full Genesys Cloud license\", "
        "added through AppFoundry with billing permissions. [GEN-WALL; Genesys "
        "'Create a Wallboard Account']",
        "No separate wallboard product; the Live Dashboard has a Fullscreen "
        "option. \"To view your Live Dashboard in fullscreen, select "
        "Fullscreen.\" [DP-MULTI]",
        "Wallboard functionality is delivered through Supervisor Plus views and "
        "third-party analytics add-ons (Aceyus Vue Dashboards - \"Custom "
        "dashboards built on industry best practices\"). No distinct wallboard "
        "licence documented. NOT DOCUMENTED. [F9-SUP; Five9 pricing page "
        "add-ons]",
        "Genesys is the only one to recognise that a wall screen is a different "
        "commercial object from a supervisor seat, and prices it accordingly. "
        "That is the right model: charging a full seat for a screen nobody logs "
        "into is how customers end up photographing a laptop. Neither Dialpad "
        "nor Five9 solves it; both expect you to burn a real login.",
        "A read-only wallboard account type with no interaction rights, no "
        "customer identifiers on screen, and a price well below a supervisor "
        "seat. Treat it as a licence class, not a display mode.",
        "GEN-WALL; DP-MULTI; F9-SUP; Five9 pricing page (2026-09-08)",
        "High on the mechanism. Prices NOT PUBLISHED for all three.",
    ],
    [
        A,
        "Instantaneous vs interval statistics",
        "Two different kinds of 'now': how many calls are waiting this second, "
        "versus how the last 30 minutes went.",
        "real-time",
        "Live views mix both and rarely label which is which, which is why a "
        "wallboard and a report can both be right and still disagree.",
        "Instance metrics: a count or duration at this moment (calls in queue, "
        "longest waiting, agents on queue). Interval metrics: an aggregate over "
        "a window that is still open. Genesys types alert predicates explicitly "
        "as metricType Interval|Instance with metricValueType Count, Min, "
        "Timer, Max, Percentage, Average, Observation.",
        "Instance: sub-second truth, refreshed on the view's cycle. Interval: "
        "the current partial bucket.",
        "Neither is retained as such; the interval version lands in the "
        "aggregate store when the bucket closes.",
        "queue / agent / campaign.",
        "Same as the containing view.",
        "Not separately charged.",
        "None.",
        "Instance metrics drive the urgent alerts (queue size, longest wait); "
        "interval metrics drive the trend alerts (service level).",
        "Formalised in the alerting model: CommonRulePredicate carries "
        "metricType (Interval, Instance) and metricValueType (Count, Min, "
        "Timer, Max, Percentage, Average, Observation), so a rule declares "
        "which kind of number it is testing. Observation metrics (oWaiting, "
        "oInteracting, oUserRoutingStatuses, oUserPresences) are the instance "
        "family. [GEN-API CommonRulePredicate]",
        "Not distinguished in the documentation. The Live Dashboard shows both "
        "ongoing calls (instance) and average speed to answer (interval) "
        "without labelling the difference. NOT DOCUMENTED. [DP-DASH]",
        "Explicitly split into two tables on the Queue Performance tab. "
        "\"Snapshot Statistics... provides a real-time summary of queue-level "
        "performance indicators across all current queues\" with columns Active "
        "Calls, Calls In Queue, Calls On Hold. \"Time Interval Statistics... "
        "provides a comprehensive snapshot of queue-level metrics over a "
        "selected time interval\". [F9-SNAP; F9-INTERVAL]",
        "Five9 gets this right in the interface by putting the two kinds in "
        "separate tables; Genesys gets it right in the data model by typing "
        "them; Dialpad does neither, so its live dashboard silently mixes them. "
        "The practical rule: an instance metric cannot be averaged over a "
        "period and an interval metric cannot be alerted on instantly, and any "
        "screen that does not say which it is showing will eventually be "
        "misread.",
        "Label every live tile as 'now' or 'last N minutes', and type the metric "
        "in the model as instance or interval so an alert rule cannot be built "
        "against the wrong kind. Copy Five9's two-table layout for the queue "
        "view.",
        "GEN-API CommonRulePredicate; DP-DASH; F9-SNAP; F9-INTERVAL",
        "High.",
    ],
    [
        A,
        "Real-time queue view",
        "Per queue, right now: how many are waiting, how long the longest has "
        "waited, how many agents are on.",
        "real-time",
        "The most-watched screen in any contact centre. Built from observation "
        "queries against live queue state rather than from the aggregate store.",
        "Genesys observation metrics: oWaiting, oInteracting, oAlerting, "
        "oLongestWaiting, oLongestInteracting, oOnQueueUsers, oOffQueueUsers, "
        "oActiveUsers, oMemberUsers, oUserPresences, oUserRoutingStatuses. "
        "Five9 snapshot columns: Active Calls, Calls In Queue, Calls On Hold. "
        "Dialpad: ongoing calls, queue size, wait time.",
        "Per queue, live. Genesys campaign-adjacent views refresh every 10 "
        "seconds.",
        "Live only.",
        "queue / division / team; Genesys observation predicates support "
        "queueId, teamId, userId, routingStatus, systemPresence, "
        "queueMembershipStatus.",
        "Analytics read plus the specific view permission.",
        "Not separately charged.",
        "Waiting-caller identifiers appear on the interaction list, not on the "
        "counts.",
        "Feeds queue-size and wait-time alerts, and the supervisor's decision "
        "to move agents between queues.",
        "QueueObservationQuery exposes oActiveUsers, oAlerting, oInteracting, "
        "oLongestInteracting, oLongestWaiting, oMemberUsers, oOffQueueUsers, "
        "oOnQueueUsers, oUserPresences, oUserRoutingStatuses, oWaiting, with "
        "detailMetrics for drill-down. Surfaced on Queues Activity Summary/"
        "Detail and Queues Agents Detail views. [GEN-API; GEN-COLS]",
        "Live Dashboard shows ongoing calls and speed to answer; queue size and "
        "longest wait exist as ALERT parameters (\"Call queue size\", \"Wait "
        "time... the current longest hold time\") so the underlying live "
        "metrics exist. Tile-level metric list not fully published - PARTIALLY "
        "DOCUMENTED. [DP-DASH; DP-ALERTS]",
        "\"Snapshot Statistics table within the Queue Performance tab of "
        "Supervisor Desktop Plus provides a real-time summary of queue-level "
        "performance indicators across all current queues, enabling contact "
        "center stakeholders to monitor call traffic, agent availability, and "
        "customer wait times\", with Search, Sort A-Z and Settings controls per "
        "widget. [F9-SNAP]",
        "Genesys publishes the exact observation vocabulary and makes it "
        "queryable through an API, so a custom wallboard is buildable. Five9 "
        "publishes the table but the API path is the tighter-limited one (5 "
        "rps). Dialpad publishes neither the tile list nor an API, so its live "
        "view is take-it-or-leave-it. Longest-waiting is the single most "
        "valuable live metric and all three have it.",
        "Live queue tiles: waiting, longest waiting, interacting, alerting, on "
        "queue, off queue, and agents available. Expose them through an "
        "observation API so a customer can build their own wallboard - "
        "Genesys's model.",
        "GEN-API QueueObservationQuery; GEN-COLS; DP-DASH; DP-ALERTS; F9-SNAP",
        "High for Genesys/Five9. Medium for Dialpad - tile list not fully "
        "published.",
    ],
    [
        A,
        "Agent state model",
        "The list of states an agent can be in, and which of them the agent "
        "chooses versus which the system decides.",
        "real-time",
        "The single most important design decision in real-time monitoring. A "
        "two-layer model (chosen presence + derived routing status) is what "
        "makes occupancy, adherence and not-ready reporting possible at all.",
        "Genesys, two layers. User-chosen presence: Available, Busy, Away, "
        "Break, Meal, Meeting, Training, Out of Office, Offline. "
        "System-derived routing status: Off Queue, Idle, Interacting, "
        "Communicating, Not Responding - \"A routing status is set by the "
        "system when an agent is on queue... Users cannot directly change "
        "routing statuses.\" Five9: Ready, Not Ready, Ringing, On Call, After "
        "Call Work, On Voicemail, plus Login/Logout. Dialpad: On Duty / Off "
        "Duty, Available / Not available / Occupied / Occupied by other CC, "
        "plus custom off-duty statuses.",
        "Per agent, live, with a state timeline retained historically.",
        "The timeline is the basis of Agent Daily State Summary (Five9), Agents "
        "Status Detail/Summary and Agent Timeline Detail (Genesys), and the "
        "Agent Productivity Report (Dialpad).",
        "agent / team / queue membership / site.",
        "Supervisors can normally force an agent's state (Dialpad: \"agents can "
        "switch themselves to off-duty or be moved off-duty if a supervisor "
        "sets the agent to unavailable\"). That is a supervision right, not an "
        "admin one.",
        "Not separately charged.",
        "State history is individual-performance data and, where custom "
        "not-ready reasons name a medical or personal reason, potentially "
        "special-category data. None of the three warns about this.",
        "Feeds occupancy, adherence, not-responding %, real-time agent tiles "
        "and routing eligibility.",
        "Two clearly separated layers with a published vocabulary for each. "
        "Agent status: \"On Queue... Interacting... Not Responding: The agent "
        "was On Queue or Interacting and did not answer an offered "
        "interaction... Communicating: The agent is on a non-ACD call... "
        "Available, Busy, Away, Break, Meal, Meeting, Training, or Out of "
        "Office: The agent is not On Queue and has chosen the user status... "
        "Offline: The agent is logged off.\" Routing status is system-set and "
        "\"Users cannot directly change routing statuses.\" [GEN-GLOS "
        "agent-status; GEN-GLOS routing-status]",
        "\"Agent states - Available - Not available - Occupied - Occupied by "
        "other CC\", layered on a separate On Duty / Off Duty concept recorded "
        "in OnDutyRecords. Contact centres record duty state; DEPARTMENTS DO "
        "NOT - \"There are no OnDutyRecords for department operators, and "
        "operators do not have an associated on duty/off duty status.\" That "
        "one line is why departments get no service level, no occupancy and no "
        "adherence. \"Unavailable Time = Busy Time + Breaks + Missed Calls\". "
        "[DP-APR; DP-KEY]",
        "Agent states appear in the Agent Daily State Summary Percent data "
        "sources as Login time, Not ready time, On ACW time, On call time, On "
        "voicemail time, Ready time, Ringing time. Wait time \"calculates the "
        "same amount of time the agent is in READY TIME\". [F9-KB000020525; "
        "F9-DS WAIT TIME]",
        "Genesys's split of chosen presence from derived routing status is the "
        "cleanest and is what every advanced metric hangs off. Dialpad's "
        "equivalent dividing line is the OnDutyRecord: an object that records "
        "duty state gets a contact centre's full metric set, one that does not "
        "gets a department's thin one. Five9's model is flat and state-oriented "
        "with no presence/routing distinction, which is why its occupancy has "
        "to be expressed as arithmetic on durations rather than as a "
        "percentage. Design rule worth taking: decide first whether the object "
        "records agent duty state - everything else follows.",
        "Two layers: a user-chosen presence (Available, Break, Meal, Meeting, "
        "Training, Busy, Offline) and a system-derived routing status (Off "
        "Queue, Idle, Interacting, Not Responding), with configurable "
        "not-ready reasons under Busy. Record the timeline from day one - "
        "occupancy, adherence and not-responding cannot be backfilled.",
        "GEN-GLOS agent-status; GEN-GLOS routing-status; DP-APR; DP-KEY; "
        "F9-KB000020525; F9-DS",
        "High.",
    ],
    [
        A,
        "Not-ready / unavailable reasons",
        "Why an agent is unavailable - break, lunch, training, admin - rather "
        "than just that they are.",
        "real-time",
        "A configurable list attached to the unavailable state. Without it, "
        "shrinkage cannot be explained and adherence cannot be scored.",
        "Not a formula. Genesys ships fixed secondary statuses (Break, Meal, "
        "Meeting, Training, Busy, Away, Out of Office). Dialpad supports custom "
        "off-duty statuses (\"This includes agents that are off-duty with a "
        "custom status\"). Five9: Not Ready with reason codes configured per "
        "domain.",
        "Per agent, live and historical.",
        "Retained on the state timeline; exported with agent state reports.",
        "agent / team / reason code.",
        "Reason list is admin-configured; selection is the agent's.",
        "Not separately charged.",
        "A free-text or over-specific reason list can capture health or "
        "personal data. Keep the list fixed and neutral.",
        "Feeds shrinkage, adherence exceptions and the 'no agents on duty' "
        "alerts.",
        "Secondary statuses under the user-chosen presence layer, listed as "
        "Available, Busy, Away, Break, Meal, Meeting, Training, Out of Office. "
        "Custom secondary statuses are configurable at organisation level. "
        "[GEN-GLOS agent-status; Genesys 'Manage organization settings']",
        "Custom off-duty statuses are supported and are surfaced in reporting: "
        "the Unavailable Count and Total Unavailable Time metrics both note "
        "\"This includes agents that are off-duty with a custom status\", and "
        "the 'No agents on duty' email \"mentions who the last agent on duty "
        "was, and the reason they went off duty.\" [DP-APR; DP-ALERTS]",
        "Not Ready is a first-class state with reason codes; Not ready time is "
        "a reportable data source and a KPI-tab threshold "
        "(\"Long/Short ACW Time\", \"Long Hold Duration\"). Reason-code "
        "configuration is per domain. [F9-KB000020525; F9-KPI]",
        "All three have it; the difference is whether the reason reaches "
        "reporting and alerting. Dialpad's touch of including the reason in the "
        "'no agents on duty' email is small and genuinely useful - the "
        "supervisor gets the answer and the cause in one message. Genesys's "
        "fixed vocabulary is easier to report against; Dialpad's custom list is "
        "easier for customers to adopt and harder to benchmark.",
        "A fixed base vocabulary (Break, Meal, Meeting, Training, Admin, "
        "Other) with customer-added reasons underneath, always reported as "
        "reason + duration, and always included in the 'nobody is on duty' "
        "notification.",
        "GEN-GLOS agent-status; Genesys 'Manage organization settings'; DP-APR; "
        "DP-ALERTS; F9-KB000020525; F9-KPI",
        "High.",
    ],
    [
        A,
        "Real-time interaction list",
        "The live list of calls in progress, with the ability to act on one.",
        "real-time",
        "Bridges monitoring and intervention: it is the list you pick from "
        "before you listen, transfer or terminate.",
        "Not a formula. Genesys campaign interactions tab \"shows the live and "
        "historical interactions for the campaign, updated every 10 seconds. "
        "You can pause and resume the 10-second auto-refresh in both tabs.\"",
        "Per interaction, live, 10-second refresh on Genesys.",
        "Not retained as a view; the interactions themselves are.",
        "queue / campaign / agent.",
        "Genesys hides the tab entirely without interaction-query permission: "
        "\"If the user does not have permissions to query interactions, Genesys "
        "Cloud hides the interactions tab.\" That is structural rather than a "
        "greyed-out control.",
        "Not separately charged.",
        "This is the live PII surface - caller numbers of people currently on "
        "the phone.",
        "Feeds monitor/coach/barge and transfer actions.",
        "Live interactions with per-row actions: Cancel (\"Click Terminate "
        "interaction\"), Monitor (\"Click Monitor this call\" then select a "
        "participant), Transfer (to a user or queue, or Transfer to Me), and "
        "wrap-up. [GEN-OCD]",
        "\"Select View Call beside the call you'd like to listen in on\" - the "
        "live call list is the entry point to all four monitoring actions. "
        "\"Call monitoring features are not available on Mainline calls.\" "
        "[DP-MON]",
        "ACD Queue monitoring tab with customisable display fields for calls, "
        "and Agents tab with active interactions per agent. [F9-SUP; F9 "
        "'Customizing Display Fields for Calls']",
        "Functionally equivalent on all three. The Genesys detail worth copying "
        "is hiding the tab rather than showing an unusable one - a supervisor "
        "who can see live customer numbers is a deliberate grant, and making "
        "the absence invisible avoids the 'why is this greyed out' support "
        "ticket. Dialpad's exclusion of Mainline calls from monitoring is an "
        "arbitrary-looking gap worth avoiding.",
        "A live interaction list with per-row actions, hidden entirely without "
        "the interaction-query permission, and available on every line type "
        "including the main line.",
        "GEN-OCD; DP-MON; F9-SUP",
        "High.",
    ],
    [
        A,
        "Real-time campaign view",
        "The live state of an outbound campaign: pacing, progress, abandonment "
        "and who is idle.",
        "real-time",
        "The one live view where the metrics feed back into the system's own "
        "behaviour - the abandon rate throttles the dialer while you watch it.",
        "Tiles: Connect Rate, Idle Agents, Effective Idle Agents, Adjusted "
        "Calls/Agent, Outstanding Calls, Scheduled Calls, Compliance Abandon "
        "Rate, True Abandon Rate, Outbound Lines, Business Categories, plus a "
        "campaign progress percentage. See Area 1 for each formula.",
        "Per campaign; \"updated in real time as the campaign progresses, "
        "whenever a value changes\"; wrap-up graph and interactions tab every "
        "10 seconds.",
        "Live; the underlying attempts persist to the interaction store.",
        "campaign / contact list / agent.",
        "Genesys: Outbound > Contact List > View, Outbound > Campaign > View, "
        "Routing > Wrap-up Code > View, Analytics > conversationAggregate > "
        "View - four permissions for one screen.",
        "The dialer is the chargeable thing. Dialpad Sell $39/$95/$150 per user "
        "per month annual (2026-09-08). Five9 includes the dialer in the VCC "
        "seat. Genesys NOT PUBLISHED.",
        "Live contact identifiers and DNC state.",
        "Consumes dial/connect/abandon events. Feeds pacing and the compliance "
        "clamp.",
        "Campaign overview with the tile set above, a colour-coded progress "
        "indicator (green running, yellow stopping), a wrap-up outcome graph "
        "over a configurable window defaulting to 24 hours, and live/historical "
        "interaction tabs. [GEN-OCD]",
        "Power Dialer report with filters (date range, contact centre/group, "
        "campaign, agent, disposition) described as updating \"in real time\" "
        "when a filter is selected. It is a report with live filters rather "
        "than a live campaign console - no pacing, abandonment or idle-agent "
        "tiles. [DP-DIALER]",
        "Supervisor Plus Campaigns tab with customisable campaign statistics "
        "fields and campaign management actions (start/stop/reset). "
        "[F9-SUP 'Managing Campaigns'; 'Campaign Statistics Fields']",
        "Genesys's campaign console is the most complete of the three and the "
        "only one that puts pacing and compliance abandonment on the same "
        "screen, which is exactly where a supervisor needs to see the "
        "trade-off. Five9 gives control actions; Dialpad gives a filtered "
        "report and calls it real time. For a regulated dialer, Genesys's "
        "layout is the one to copy.",
        "A campaign console showing, together: pacing ratio, effective idle "
        "agents, compliance abandon rate against its ceiling, list penetration, "
        "and a live wrap-up outcome breakdown. Our 3% clamp already exists; the "
        "console that makes it legible does not.",
        "GEN-OCD; DP-DIALER; F9-SUP",
        "High.",
    ],
    [
        A,
        "Historical look-back on a real-time view",
        "Using the live screen to look at yesterday - and the traps that "
        "creates when some columns quietly stay live.",
        "real-time",
        "Live views usually accept a date filter. The trap is that a few "
        "columns cannot be historical because they describe a current state, "
        "and they keep showing 'now' regardless.",
        "Not a formula. Genesys documents the trap explicitly and repeatedly.",
        "Mixed - and that is the point.",
        "n/a.",
        "Same as the view.",
        "Same as the view.",
        "Not separately charged.",
        "None beyond the view's own.",
        "Affects every screenshot anyone takes as evidence.",
        "Documented per column. On Queues Agents Detail, Adherence, Scheduled "
        "Activity, Adherence Duration, Interactions, Duration and the user's "
        "phone number all carry the same warning: \"In the Queues Agents Detail "
        "view, this column is a real-time status column and always shows "
        "current, real-time data, even if you use the date filter to show "
        "historical data.\" Performance dashboards \"always update in real time "
        "except when you select a historical date range such as Yesterday, Last "
        "Week, and Last Month\". [GEN-COLS; GEN-PDASH]",
        "Live Dashboard \"can be filtered by date and specific Contact "
        "Center(s)\". No warning about columns that stay live - NOT "
        "DOCUMENTED. [DP-DASH]",
        "Time Interval Statistics accepts a selected interval; Snapshot "
        "Statistics is by definition current. The separation into two tables "
        "means the trap cannot arise. [F9-SNAP; F9-INTERVAL]",
        "Five9 designs the problem away by separating the tables. Genesys "
        "documents it column by column, which is honest but puts the burden on "
        "the reader. Dialpad neither separates nor warns, which is the worst of "
        "the three - a supervisor filtering to yesterday and reading agent "
        "status has no way to know the column is lying to them.",
        "Never mix instantaneous and historical columns in one table. If a view "
        "must contain both, mark the live columns visibly in the header rather "
        "than in a help article.",
        "GEN-COLS; GEN-PDASH; DP-DASH; F9-SNAP; F9-INTERVAL",
        "High.",
    ],
    [
        A,
        "Supervisor intervention - monitor, whisper/coach, barge, takeover",
        "Listening in silently, talking to the agent only, joining the call, or "
        "taking it over.",
        "real-time",
        "Four escalating levels of intrusion, each normally a separate "
        "permission. All are recorded on the interaction record, which is what "
        "makes them auditable.",
        "Not a formula. Genesys: Monitor, Coach, Barge - \"Monitoring allows "
        "you to listen to an interaction without disturbing the conversation... "
        "The customer and the agent are not aware that you are monitoring... "
        "Coaching allows you to drive improvements by offering comments and "
        "advice to the agent during the interaction. Customers are not aware of "
        "the coaching session and cannot hear your conversation with the "
        "agent.\" Dialpad adds a fourth: Takeover. Metrics: tMonitoring, "
        "tCoaching, tBarging, tScreenMonitoring.",
        "Per interaction, live. Duration recorded as a metric.",
        "Recorded on the interaction record: monitoredParticipantId, "
        "coachedParticipantId, bargedParticipantId (Genesys). Retained with the "
        "interaction.",
        "interaction / agent / supervisor.",
        "Genesys: four separate permissions - Conversation > Call > Monitor, "
        "Add, Coach, Barge - plus a view permission and a selected phone. "
        "Dialpad: \"Contact Center Admins, Supervisors, and Coaches on a "
        "Dialpad Support or Dialpad Sell plan. Department Admins must be on a "
        "Dialpad Sell or Dialpad Support license\"; \"Call monitoring "
        "capabilities are enabled by default; however, Office Admins can "
        "disable the ability for Admins and Supervisors to listen in on "
        "calls.\" Five9: supervisor permissions assigned per role.",
        "Requires a contact-centre or sales seat on Dialpad. Included in the "
        "VCC seat on Five9 (\"Silent Monitoring, Whisper Coaching, Barge-in\" "
        "shown as included on Essentials, Advanced and Premium). Genesys NOT "
        "PUBLISHED.",
        "A supervisor silently listening to a customer is a consent and "
        "employment-law question in several jurisdictions, and the fact that "
        "\"the customer and the agent are not aware\" is the exposure. The "
        "participant IDs recorded on the interaction are the audit trail that "
        "makes it defensible - keep them.",
        "Consumes the live interaction list. Feeds QM (a monitored call is "
        "often the one evaluated) and the audit log.",
        "Three levels with four permissions and a hard rule: \"You cannot "
        "monitor or coach an interaction and participate in the call at the "
        "same time.\" Behaviour differs by phone type - a supported SIP phone "
        "auto-answers, a remote number rings. Available from Interactions, "
        "Agents Interactions Detail and Queues Activity Detail views. "
        "[GEN-MON]",
        "Four levels: \"Call listening - Allows Supervisors to listen in on a "
        "live call... Call barging - Allows Supervisors to join live calls "
        "directly as a third party... Call whisper - Allows Supervisors to talk "
        "directly to an Agent during a call, without the customer hearing "
        "anything... Call takeover - Allows Supervisors to take control of the "
        "call and removes the Agent from the call.\" Escalation is in-flow: "
        "listen, then whisper, then barge. While listening the supervisor \"can "
        "start or pause the call recording, hold, or hang up, as well as view "
        "the live transcript\". Not available on Mainline calls. [DP-MON]",
        "Barge In is a documented call event: \"A Supervisor barged in to "
        "become an active participant during call monitoring\", and supervisor "
        "permissions govern it. Included in every published bundle per the "
        "pricing page. [F9-SEG; F9 supervisor permissions; Five9 pricing page]",
        "Dialpad's Takeover is the only capability of the four that none of the "
        "others has, and it is genuinely useful for escalations - it removes "
        "the agent rather than adding a third voice. Genesys's separation into "
        "four independent permissions is the right granularity: listening and "
        "joining are different trust levels. Dialpad bundles all four behind "
        "one on/off switch at office level, which means you cannot grant listen "
        "without granting barge. Five9 records barge as an event on the call, "
        "which is the cleanest audit position.",
        "Four capabilities, four permissions, every use written to the "
        "interaction record and to the audit log with who did it to whom and "
        "for how long. Add Takeover. Do not let one switch grant all four.",
        "GEN-MON; GEN-API; DP-MON; F9-SEG; Five9 supervisor permissions; Five9 "
        "pricing page (2026-09-08)",
        "High.",
    ],
    [
        A,
        "Live screen monitoring",
        "Watching what is on the agent's screen while they work, as opposed to "
        "recording it for later.",
        "real-time",
        "Distinct from screen RECORDING (Area 6). Live viewing has no artefact "
        "and therefore different consent and retention questions.",
        "Not a formula. Genesys metric tScreenMonitoring; session field "
        "screenMonitoredUserId identifies who was watched.",
        "Per agent, live.",
        "Nothing retained from the live view itself; the fact of it is on the "
        "interaction record.",
        "agent / team.",
        "Separate permission from call monitoring on Genesys.",
        "Screen recording is listed as included on all three Dialpad Support "
        "tiers; live screen monitoring specifically is not separately priced by "
        "any of the three. NOT PUBLISHED.",
        "The most invasive capability in the platform - it can capture "
        "anything on the agent's desktop including their own personal data. "
        "Agent notification is an employment-law requirement in several "
        "jurisdictions and none of the three documents a mandatory notice.",
        "Consumes the agent's desktop session. Feeds coaching.",
        "A documented capability with its own articles: \"Live screen "
        "monitoring overview\", \"Monitor an agent's screen during an "
        "interaction\", \"Monitor an agent's screens across interactions\", "
        "\"Screen monitoring viewer experience\", plus multi-monitor support. "
        "Session field screenMonitoredUserId and metric tScreenMonitoring. "
        "[GEN-SCREEN; GEN-API]",
        "Screen recording exists (\"Screen Recording\" included on Essentials, "
        "Advanced and Premium; agent screen captures retained one year). LIVE "
        "screen monitoring is not documented as a separate capability. NOT "
        "DOCUMENTED. [Dialpad pricing matrix 2026-09-08; DP-RET]",
        "Screen recording is delivered through Five9 QM / Verint with "
        "multi-monitor screen capture support. Live screen monitoring is not "
        "documented in the core VCC material. NOT DOCUMENTED. [Five9 QM/Verint "
        "articles]",
        "Only Genesys documents live screen monitoring as a first-class "
        "capability with its own permission and its own metric. The other two "
        "do screen RECORDING, which is a different thing with different "
        "consent implications: a recording can be reviewed and disputed, a live "
        "watch cannot. If we build it, the metric and the audit entry matter "
        "more than the feature.",
        "If built: a separate permission from call monitoring, a visible "
        "indicator on the agent's own screen while it is active, and an audit "
        "entry per session. Do not ship live screen viewing without the agent "
        "indicator.",
        "GEN-SCREEN; GEN-API; Dialpad pricing matrix; DP-RET; Five9 QM articles",
        "High for Genesys. High that the other two do not document a live "
        "variant.",
    ],
    [
        A,
        "Threshold rules and alert configuration",
        "Telling the system to shout when a number goes past a line you drew.",
        "real-time",
        "A rule is a metric + an entity + a comparison + a value + a "
        "notification. How many of those five you can vary is what separates "
        "the three.",
        "Genesys CommonRule: conditions on a metric (28 alertable metrics), "
        "metricType Interval|Instance, metricValueType Count/Min/Timer/Max/"
        "Percentage/Average/Observation, comparisonOperator Gt/Gte/Lt/Lte/Eq/Ne, "
        "a value, an entity (user, group, queue or team), a mediaType (Voice, "
        "Chat, Email, Callback, Message), plus waitBetweenNotificationMs and "
        "sendExitingAlarmNotifications. Rule types: ConversationMetrics, "
        "UserPresence, WorkforceManagement, OperationalConsole, Anomaly.",
        "Evaluated continuously for instance metrics; per interval for interval "
        "metrics. Dialpad's service-level alert is evaluated hourly, on the "
        "hour.",
        "Rules are configuration; fired alerts land in an inbox (Genesys).",
        "Genesys: per user, group, queue or team. Dialpad: per contact centre. "
        "Five9: per domain / per skill.",
        "Genesys: alert rule create/edit permissions. Dialpad: \"Admins can set "
        "alerts\"; supervisors set the service-level and short-abandon "
        "thresholds. Five9: VCC admin for the KPI tab.",
        "Not separately charged on any of the three.",
        "Alert recipients receive operational data by SMS and email - both "
        "leave the platform's control. Keep customer identifiers out of alert "
        "bodies.",
        "Consumes the live and interval metrics. Feeds notification delivery "
        "and the alerts inbox.",
        "The richest model of the three. 28 alertable metrics: nAbandon, "
        "nConnected, nInteractions, nOffered, nOutbound, nTransferred, "
        "serviceLevel, oServiceLevel, oWaiting, tAbandon, tAcw, tAlert, "
        "tAnswered, tHandle, tHeldComplete, tTalkComplete, tWait, tTalk, "
        "tHeld, tOrganizationPresence, tSystemPresence, tAgentRoutingStatus, "
        "oUserRoutingStatuses, oUserPresences, oInteracting, tFlowOut, "
        "tAdherenceStatus, nEvents. Includes an Anomaly rule type with a "
        "characteristic of Deviation or Score - i.e. alerting without a fixed "
        "threshold. [GEN-API CommonRule/CommonRulePredicate; GEN-ALERTS]",
        "Four alert families, fixed rather than composable: Service level "
        "(\"The time inbound calls should be answered (in seconds)\" and "
        "\"Threshold for the % of calls to meet the set time above\"), Agent "
        "duty status (No agents on-duty, Agents off-duty, plus a 'no agents on "
        "duty' email naming the last agent and their reason), Call queue size "
        "(\"when their hold queue limit is reached... also triggered if the "
        "hold queue size decreases from the threshold and then hits the limit "
        "again\"), and Wait time (\"when the current longest hold time reaches "
        "a certain length\"). Service-level alerts \"are triggered during open "
        "hours, on the hour, and are calculated over the preceding hour\". "
        "Short-abandon threshold is settable 0-60 s but explicitly has no alert "
        "of its own. [DP-ALERTS]",
        "Thresholds are report-time exception flags rather than push alerts. "
        "The KPI tab sets Speed of Answer Threshold (default 20 s), Speed of "
        "Answer Minimum Time (default 5 s), queue-callback inclusion, and Agent "
        "Productivity Exceptions: Long Call Duration, Short Call Duration, Long "
        "ACW Time, Short ACW Time, Long Hold Duration, Long Park Duration. "
        "Skill-level SLA thresholds can override the global ones. A push-alert "
        "rule engine is NOT DOCUMENTED. [F9-KPI; F9 'Setting Custom Service "
        "Level Agreement Thresholds']",
        "Three completely different philosophies. Genesys ships a rule engine "
        "over 28 metrics with anomaly detection and no fixed alert list. "
        "Dialpad ships four hard-coded alerts you configure but cannot extend - "
        "and its service-level alert fires hourly on the hour over the "
        "preceding hour, which is a trailing report, not an alert; by the time "
        "it fires the hour is gone. Five9 ships thresholds that colour reports "
        "rather than notify anyone. Only Genesys's model lets a supervisor be "
        "told about a problem while they can still fix it.",
        "A rule engine, not a fixed alert list: metric + entity (queue, team, "
        "agent) + operator + value + notification channel, with a re-notify "
        "interval and an all-clear message. Evaluate instance metrics "
        "continuously - an hourly service-level alert is not an alert. Start "
        "with queue waiting, longest waiting, service level, abandon rate, "
        "agents on queue and compliance abandon rate.",
        "GEN-API CommonRule/CommonRulePredicate; GEN-ALERTS; DP-ALERTS; F9-KPI",
        "High.",
    ],
    [
        A,
        "Alert delivery channels",
        "How the shout reaches someone: on the screen, by email, by text, or "
        "into a chat tool.",
        "real-time",
        "Channel choice decides whether an alert is actionable out of hours. "
        "Chat delivery is the one that gets read.",
        "Genesys AlertNotification.notificationTypes: Sms, Device, Email, Push - "
        "per recipient, with a locale for the alert language. Dialpad: email, "
        "text message, or Slack, plus the dashboard, with a custom recipient "
        "list per alert. Five9: NOT DOCUMENTED for push alerts.",
        "At trigger. Genesys throttles with waitBetweenNotificationMs and can "
        "send an exiting-alarm (all-clear) notification.",
        "Not retained beyond the alerts inbox.",
        "Recipient list per rule (Genesys) or per alert (Dialpad).",
        "Genesys: recipients are specified on the rule. Dialpad: \"Admins can "
        "also set a custom list of recipients to push alerts beyond any other "
        "assigned admins or supervisors.\"",
        "SMS delivery consumes messaging - none of the three documents whether "
        "alert SMS is billable. NOT DOCUMENTED, and worth asking about.",
        "Alerts leave the platform. An alert body containing a caller number "
        "puts PII into email and SMS; keep bodies to metric, entity and value.",
        "Consumes fired alert rules.",
        "Four channels per recipient - Sms, Device, Email, Push - with a locale "
        "field so alerts arrive in the recipient's language, plus "
        "sendExitingAlarmNotifications to close the loop and "
        "waitBetweenNotificationMs to stop a flapping metric spamming. "
        "[GEN-API AlertNotification/CommonRule]",
        "\"View alerts on the dashboard or receive them by text message, email, "
        "or Slack\", with per-alert customisation of \"the notification method "
        "(email, text, or Slack) and who receives the alerts\". [DP-ALERTS]",
        "No push-notification channel documented for VCC KPI thresholds. NOT "
        "DOCUMENTED. [F9-KPI]",
        "Dialpad's Slack delivery is the practically most useful of anything "
        "the three offer - it lands where supervisors already are. Genesys's "
        "locale field and its all-clear notification are the two details "
        "everyone forgets to build: an alert that never says 'resolved' trains "
        "people to ignore alerts. Five9 has no push channel at all, which given "
        "its enterprise positioning is a surprising gap.",
        "Email, SMS, in-app and a chat webhook (Slack/Teams), per recipient, "
        "with a re-notify interval and a mandatory all-clear message. No "
        "customer identifiers in the body.",
        "GEN-API AlertNotification; GEN-ALERTS; DP-ALERTS; F9-KPI",
        "High.",
    ],
    [
        A,
        "Alert lifecycle and inbox",
        "What happens to an alert after it fires - whether anyone owns it and "
        "whether it ever closes.",
        "real-time",
        "The difference between an alerting system and a notification spammer. "
        "Only one of the three models state.",
        "Not a formula. Genesys alert states: normal, alerting, disabled; rules "
        "carry an inAlarm flag, a version, and creation/modification "
        "timestamps.",
        "Per rule, live.",
        "Inbox history; not documented as exportable.",
        "Per rule / per recipient.",
        "Alert rule permissions; inbox assignment is a supervisor action.",
        "Not separately charged.",
        "Alert history shows who was told about what and when - useful "
        "evidence in a service dispute.",
        "Consumes fired rules. Feeds nothing downstream, which is itself a gap "
        "- none of the three ties alerts to an incident or ticket.",
        "\"The Alerts inbox displays the current state of each alert. These "
        "states are normal, alerting, or disabled\", with the ability to assign "
        "an option to an alert, and full rule lifecycle management (create, "
        "edit, copy, delete, enable/disable). Rules carry inAlarm, version, "
        "dateCreated and dateLastModified. [GEN-ALERTS; GEN-API CommonRule]",
        "Alerts are viewable on the dashboard; no inbox, state model or "
        "acknowledgement is documented. NOT DOCUMENTED. [DP-ALERTS]",
        "No alert lifecycle documented. NOT DOCUMENTED. [F9-KPI]",
        "Genesys is alone in modelling alert state, and the three-state model "
        "(normal / alerting / disabled) plus an all-clear notification is the "
        "minimum for an alerting system anyone will keep switched on. Neither "
        "of the other two closes the loop, which is the usual reason alerting "
        "gets turned off within a month of go-live.",
        "Model alert state (normal / alerting / acknowledged / disabled), send "
        "an all-clear, and keep a history of who was notified and when. "
        "Acknowledgement is the piece none of the three has and the one that "
        "makes an alert someone's job.",
        "GEN-ALERTS; GEN-API CommonRule; DP-ALERTS; F9-KPI",
        "High on Genesys. High that the other two do not document it.",
    ],
    [
        A,
        "Dashboard ownership and sharing",
        "Who owns a dashboard someone built, and what happens when they leave.",
        "governance",
        "A small administrative question that becomes urgent the first time a "
        "supervisor resigns and takes the shared wallboard layout with them.",
        "Not a formula. Genesys documents both sharing and an explicit "
        "ownership-transfer procedure.",
        "Per dashboard.",
        "Dashboard definitions are configuration; not covered by data "
        "retention.",
        "private / shared with named users / public.",
        "Genesys: a documented Performance dashboard owners model plus \"Change "
        "performance dashboard ownership\". Dialpad: saved searches per user. "
        "Five9: shared custom reports (\"Reporting | Share a custom report\").",
        "Not separately charged.",
        "A dashboard shared publicly may expose queues or teams the viewer "
        "should not see - scoping is per viewer's permissions on Genesys.",
        "Consumes the widget/metric library.",
        "Dashboards can be private, shared or public; theme changes on public "
        "or shared dashboards \"are visible only to you\". Ownership is a "
        "documented object with a transfer procedure. [GEN-PDASH; Genesys "
        "'Performance dashboard owners' and 'Change performance dashboard "
        "ownership']",
        "Saved searches on the Multiple Contact Centers Dashboard and a pinned "
        "default analytics view per user. Ownership transfer NOT DOCUMENTED. "
        "[DP-MULTI; DP-DASH]",
        "Custom reports can be shared (\"Reporting | Share a custom report\"). "
        "Dashboard ownership transfer NOT DOCUMENTED. [Five9 KB]",
        "Only Genesys treats a dashboard as an owned object with a succession "
        "plan. It is a small thing that prevents a real operational failure. "
        "The related Genesys detail - a viewer's own permissions still scope a "
        "shared dashboard's data - is the correct behaviour and should not be "
        "assumed.",
        "Dashboards as owned objects with private/shared/public visibility, a "
        "documented ownership transfer, and data always scoped by the VIEWER's "
        "permissions rather than the author's.",
        "GEN-PDASH; Genesys dashboard ownership articles; DP-MULTI; DP-DASH; "
        "Five9 KB share a custom report",
        "High.",
    ],
]
