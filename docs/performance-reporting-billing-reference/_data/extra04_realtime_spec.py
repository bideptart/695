# -*- coding: utf-8 -*-
"""Real-time monitoring spec - views, tiles, refresh, agent states, alerting.

Per vendor plus the recommended shape. Full citations are in the
"3 Real-time monitoring" sheet.
"""

SHEET = "Real-time spec"

COLUMNS = [
    ("A", "Element", 32),
    ("B", "What it is", 44),
    ("C", "Genesys", 62),
    ("D", "Dialpad", 58),
    ("E", "Five9", 58),
    ("F", "Recommended for our platform", 62),
]

ND = "NOT DOCUMENTED"

ROWS = [
    [
        "Views available",
        "The distinct live screens a supervisor can open.",
        "Performance dashboards (composable, owned, shareable, dark/light), "
        "plus live views: Interactions, Queues Activity Summary/Detail, Queues "
        "Agents Detail, Agents Status Summary/Detail, My Status, My Queues "
        "Activity, Campaigns dashboard, Outbound campaign details, Scheduled "
        "Callbacks. A3S add-on adds Kibana real-time dashboards.",
        "Live Contact Center Dashboard (single CC) and Multiple Contact Centers "
        "Dashboard with two tabs - \"Dashboard: Visualizes 10 key call "
        "metrics\" and \"Contact Centers: Provides call statistics for each "
        "Contact Center in a customizable table\". Plus a leaderboard and a "
        "real-time dashboard for coaching teams.",
        "Supervisor Plus (installed desktop app) with ACD Queue, Agents, "
        "Campaigns and Queue Performance tabs. Queue Performance splits "
        "Snapshot Statistics from Time Interval Statistics. Plus the AQM "
        "dashboard for near-real-time quality.",
        "One browser dashboard with composable widgets, covering queue, agent, "
        "interaction and campaign views. No installed application.",
    ],
    [
        "Queue tiles",
        "The live numbers per queue.",
        "oWaiting, oInteracting, oAlerting, oLongestWaiting, "
        "oLongestInteracting, oOnQueueUsers, oOffQueueUsers, oActiveUsers, "
        "oMemberUsers, oUserPresences, oUserRoutingStatuses - published as a "
        "queryable observation API.",
        "Ongoing calls, average speed to answer, agent availability; queue size "
        "and longest wait exist as alert parameters. Full tile list " + ND + ".",
        "Snapshot Statistics columns: Active Calls, Calls In Queue, Calls On "
        "Hold, plus queue name, with per-widget Search, Sort A-Z and Settings.",
        "Waiting, longest waiting, interacting, alerting, agents on queue, "
        "agents off queue, agents available - exposed through an observation "
        "API so customers can build their own wallboard.",
    ],
    [
        "Agent tiles",
        "The live state of each agent.",
        "Agents Status views with Occupancy, Idle, Interacting, Not Responding, "
        "Not Responding %, Busy; Queues Agents Detail carries live Adherence, "
        "Scheduled Activity, Adherence Duration, Interactions and Duration "
        "columns that stay live even under a historical date filter.",
        "Agent states Available / Not available / Occupied / Occupied by other "
        "CC, with occupancy rate, AHT, avg resolution time and customer "
        "interactions. Agent Status details do not populate when multiple "
        "contact centres are selected.",
        "Agent statistics monitoring fields (assigned interactions by channel, "
        "agent groups, actions). Attribution rule: \"the final agent handling "
        "the interaction gets the credit.\"",
        "Presence, routing status, current interaction and duration, time in "
        "state, and today's handled count. Keep agent tiles working across "
        "multi-queue selections.",
    ],
    [
        "Campaign tiles",
        "The live state of an outbound campaign.",
        "Connect Rate, Idle Agents, Effective Idle Agents, Adjusted "
        "Calls/Agent, Outstanding Calls, Scheduled Calls, Compliance Abandon "
        "Rate, True Abandon Rate, Outbound Lines, Business Categories, plus a "
        "colour-coded progress indicator (green running, yellow stopping).",
        "Power Dialer report with live filters - total calls, connected calls, "
        "answer rate, voicemail rate, unconnected calls, dispositions, talk and "
        "handle time. No pacing, abandonment or idle-agent tiles.",
        "Campaigns tab with customisable campaign statistics fields and "
        "start/stop/reset control.",
        "Pacing ratio, effective idle agents, compliance abandon rate against "
        "its ceiling, list penetration, and live wrap-up outcomes - on one "
        "screen, so the pacing/compliance trade-off is visible.",
    ],
    [
        "Refresh rate",
        "How fresh the numbers are.",
        "Defined honestly: \"the rate at which the system processes the near "
        "real-time data at the earliest possible time... The actual refresh "
        "timing depends on the load on the region at that time, the lag on the "
        "user's internet connection, and the speed at which the user's machine "
        "processes the data.\" Campaign tiles and callback lists refresh every "
        "10 seconds; A3S real-time \"up to 5 seconds\".",
        ND + " for the live dashboard. BI reports publish \"Availability after "
        "Call End: 5 Minutes\" per column; runtime data is served from a 30-day "
        "store.",
        ND + ". Snapshot Statistics is described as real-time; no interval "
        "published.",
        "Publish a latency figure per surface and show a 'data as of HH:MM:SS' "
        "stamp on every live tile. Target sub-10-second for instance metrics.",
    ],
    [
        "Instantaneous vs interval",
        "Whether a tile is 'now' or 'the last N minutes'.",
        "Typed in the data model: metricType Interval|Instance, metricValueType "
        "Count/Min/Timer/Max/Percentage/Average/Observation. The o* metrics are "
        "the instance family.",
        "Not distinguished; the live dashboard mixes both without labelling. "
        + ND + ".",
        "Separated in the interface: Snapshot Statistics vs Time Interval "
        "Statistics as two tables on the same tab.",
        "Label every tile 'now' or 'last N minutes', and type the metric in the "
        "model so an alert cannot be built against the wrong kind. Copy Five9's "
        "two-table layout.",
    ],
    [
        "Historical look-back on a live view",
        "Using the live screen to look at yesterday.",
        "Supported, with an explicit per-column warning: \"this column is a "
        "real-time status column and always shows current, real-time data, even "
        "if you use the date filter to show historical data\" - repeated on "
        "Adherence, Scheduled Activity, Adherence Duration, Interactions, "
        "Duration and phone number.",
        "\"The Live Dashboard can be filtered by date and specific Contact "
        "Center(s).\" No warning about columns that stay live. " + ND + ".",
        "Time Interval Statistics takes a selected interval; Snapshot is by "
        "definition current. The separation prevents the trap.",
        "Never mix instantaneous and historical columns in one table. If a view "
        "must, mark the live columns in the header, not in a help article.",
    ],
    [
        "Agent state model",
        "The states an agent can be in and who sets them.",
        "TWO LAYERS. User-chosen presence: Available, Busy, Away, Break, Meal, "
        "Meeting, Training, Out of Office, Offline. System-derived routing "
        "status: Off Queue, Idle, Interacting, Communicating, Not Responding - "
        "\"Users cannot directly change routing statuses.\"",
        "On Duty / Off Duty recorded in OnDutyRecords for CONTACT CENTRES ONLY "
        "- \"There are no OnDutyRecords for department operators\" - layered "
        "with Available / Not available / Occupied / Occupied by other CC and "
        "custom off-duty statuses. \"Unavailable Time = Busy Time + Breaks + "
        "Missed Calls\".",
        "Flat state list: Ready, Not Ready (with reason codes), Ringing, On "
        "Call, After Call Work, On Voicemail, plus Login/Logout. No "
        "presence/routing distinction, which is why occupancy is a duration "
        "rather than a percentage.",
        "Two layers: chosen presence (Available, Break, Meal, Meeting, "
        "Training, Busy, Offline) and derived routing status (Off Queue, Idle, "
        "Interacting, Not Responding), with configurable not-ready reasons "
        "under Busy. Record the timeline from day one - occupancy and adherence "
        "cannot be backfilled.",
    ],
    [
        "Not-ready reasons",
        "Why an agent is unavailable.",
        "Fixed secondary statuses (Break, Meal, Meeting, Training, Busy, Away, "
        "Out of Office), customisable at organisation level.",
        "Custom off-duty statuses, surfaced in reporting and in the 'no agents "
        "on duty' email, which \"mentions who the last agent on duty was, and "
        "the reason they went off duty.\"",
        "Not Ready with reason codes configured per domain; Not ready time is a "
        "reportable data source and a KPI-tab threshold.",
        "A fixed base vocabulary (Break, Meal, Meeting, Training, Admin, Other) "
        "with customer-added reasons beneath, always reported as reason + "
        "duration, always included in the 'nobody is on duty' notification.",
    ],
    [
        "Supervisor intervention",
        "Listening, coaching, joining or taking over a live call.",
        "THREE levels, FOUR permissions: Conversation > Call > Monitor / Add / "
        "Coach / Barge. \"You cannot monitor or coach an interaction and "
        "participate in the call at the same time.\" Recorded on the record as "
        "monitoredParticipantId, coachedParticipantId, bargedParticipantId; "
        "metrics tMonitoring, tCoaching, tBarging.",
        "FOUR levels: Call listening, Call whisper, Call barging, Call takeover "
        "(\"takes control of the call and removes the Agent\"). Escalation is "
        "in-flow. Gated by ONE office-level switch, so listen cannot be granted "
        "without barge. Not available on Mainline calls.",
        "Barge In is a documented call event: \"A Supervisor barged in to "
        "become an active participant during call monitoring.\" Governed by "
        "supervisor permissions; included in every published bundle.",
        "Four capabilities (listen, whisper, barge, takeover), FOUR separate "
        "permissions, every use written to the interaction record and the audit "
        "log with who, whom and how long. Available on every line type.",
    ],
    [
        "Live screen monitoring",
        "Watching the agent's desktop as they work.",
        "A first-class capability with its own articles, its own permission, "
        "the session field screenMonitoredUserId and the metric "
        "tScreenMonitoring. Multi-monitor supported.",
        ND + " as a live capability. Screen RECORDING exists, retained one year "
        "outside the retention policy.",
        ND + " as a live capability. Screen recording is delivered through "
        "Five9 QM / Verint with multi-monitor capture.",
        "If built: a separate permission from call monitoring, a visible "
        "indicator on the agent's own screen while active, and an audit entry "
        "per session.",
    ],
    [
        "Threshold rules",
        "Configuring what triggers an alert.",
        "A RULE ENGINE. 28 alertable metrics (nAbandon, nOffered, oWaiting, "
        "tWait, tAbandon, tAcw, tHandle, serviceLevel, tAdherenceStatus and "
        "more), five rule types (ConversationMetrics, UserPresence, "
        "WorkforceManagement, OperationalConsole, Anomaly), six comparison "
        "operators, entity = user/group/queue/team, media type, "
        "waitBetweenNotificationMs, sendExitingAlarmNotifications.",
        "FOUR FIXED ALERTS, configurable but not extensible: Service level "
        "(target seconds + % threshold), Agent duty status (No agents on-duty, "
        "Agents off-duty, plus an email naming the last agent and their "
        "reason), Call queue size, Wait time. Service-level alerts are "
        "\"triggered during open hours, on the hour, and are calculated over "
        "the preceding hour\" - a trailing report, not an alert.",
        "REPORT-TIME THRESHOLDS, not push alerts. KPI tab sets Speed of Answer "
        "Threshold (default 20 s), Speed of Answer Minimum Time (default 5 s), "
        "queue-callback inclusion, and Agent Productivity Exceptions (Long/"
        "Short Call Duration, Long/Short ACW, Long Hold, Long Park). AQM adds "
        "quality alerts: Dead Air, Over Talk, Sentiment Score, Total Hold Time.",
        "A rule engine, not a fixed list: metric + entity + operator + value + "
        "channel, with a re-notify interval and an all-clear. Evaluate instance "
        "metrics continuously. Start with queue waiting, longest waiting, "
        "service level, abandon rate, agents on queue and compliance abandon "
        "rate. Add Five9's Dead Air and Over Talk.",
    ],
    [
        "Alert channels",
        "How the alert reaches a person.",
        "Sms, Device, Email, Push - per recipient, with a locale so the alert "
        "arrives in the recipient's language, plus an all-clear notification "
        "and a throttle between repeats.",
        "\"View alerts on the dashboard or receive them by text message, email, "
        "or Slack\", with a custom recipient list per alert. Slack delivery is "
        "unique among the three.",
        ND + " - no push channel for VCC KPI thresholds. AQM alerts appear on "
        "the dashboard with agent name and interaction ID and can be cleared.",
        "Email, SMS, in-app and a chat webhook (Slack/Teams), per recipient, "
        "with a re-notify interval and a mandatory all-clear. No customer "
        "identifiers in the body.",
    ],
    [
        "Alert lifecycle",
        "What happens after an alert fires.",
        "Alerts Inbox with three states - normal, alerting, disabled - an "
        "inAlarm flag on the rule, versioning, and full rule lifecycle (create, "
        "edit, copy, delete, enable/disable).",
        ND + " - alerts are viewable on the dashboard; no state model or "
        "acknowledgement.",
        ND + " for VCC. AQM alerts can be cleared and deep-linked to the "
        "evaluation.",
        "Model alert state (normal / alerting / acknowledged / disabled), send "
        "an all-clear, and keep a history of who was notified. Acknowledgement "
        "is the piece none of the three has and the one that makes an alert "
        "someone's job.",
    ],
    [
        "Wallboard licensing",
        "How a screen on the wall is paid for.",
        "A distinct account type sold \"at reduced prices compared to the use "
        "of a full Genesys Cloud license\", added via AppFoundry under a "
        "BILLING permission.",
        "No separate licence; Fullscreen mode on the existing dashboard.",
        ND + " as a distinct licence; delivered through Supervisor Plus or "
        "Aceyus dashboards.",
        "A read-only wallboard account with no interaction rights, no customer "
        "identifiers on screen, and a price well below a supervisor seat. A "
        "licence class, not a display mode.",
    ],
    [
        "Dashboard ownership",
        "Who owns a shared dashboard and what happens when they leave.",
        "Private / shared / public, with a documented owners model and an "
        "ownership-transfer procedure. Data is scoped to the VIEWER's "
        "permissions, not the author's.",
        "Saved searches and a pinned default view per user. Ownership transfer "
        + ND + ".",
        "Custom reports can be shared. Dashboard ownership transfer " + ND + ".",
        "Dashboards as owned objects with private/shared/public visibility, a "
        "documented ownership transfer, and data always scoped by the viewer.",
    ],
]
