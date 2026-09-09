# -*- coding: utf-8 -*-
"""KPI dictionary - one flat table, every metric, every vendor's formula.

Where a vendor states arithmetic, it is quoted. Where a vendor gives only a
prose description, the cell says IMPLIED and quotes the prose. Where the vendor
is silent, the cell says NOT DOCUMENTED.

Full citations for every cell are in the "1 KPI definitions" sheet.
"""

SHEET = "KPI dictionary"

COLUMNS = [
    ("A", "Metric", 30),
    ("B", "Plain meaning", 44),
    ("C", "Exact formula (recommended reading)", 56),
    ("D", "Unit", 16),
    ("E", "Time basis", 34),
    ("F", "Real-time? Historical?", 22),
    ("G", "Genesys formula", 58),
    ("H", "Dialpad formula", 54),
    ("I", "Five9 formula", 56),
    ("J", "Recommended formula for our platform", 56),
]

ROWS = [
    [
        "Average Speed of Answer (ASA)",
        "How long the average answered caller waited in queue.",
        "SUM(queue wait seconds of answered interactions) / COUNT(answered "
        "interactions)",
        "seconds",
        "Stamped to the interval in which the call was ANSWERED, not the "
        "interval it arrived.",
        "Both",
        "\"Total Answered (tAnswered Sum) / Answered Count (tAnswered Count)\". "
        "Excludes unanswered; excludes time before the queue; recorded in the "
        "answer interval.",
        "IMPLIED. \"The duration that callers waited until an agent answered "
        "the call. Measured from after the greetings and menus are finished.\" "
        "No numerator/denominator published.",
        "IMPLIED for the average. Per call: \"the speed of answer is the "
        "interval between the call entering an ACD queue and being connected to "
        "an agent.\" Calls under the Speed of Answer Minimum Time (default 5 s) "
        "are excluded from statistics.",
        "SUM(wait seconds of answered queue calls) / COUNT(answered queue "
        "calls), wait measured from queue entry, stamped at answer time.",
    ],
    [
        "Service Level / SLA %",
        "Share of calls answered inside a target time.",
        "answered_within_target / (answered + abandoned_over_short_threshold) "
        "x 100",
        "%",
        "Stamped at answer time. Aggregate by summing totals across intervals, "
        "never by averaging interval percentages.",
        "Both",
        "\"Service Level = Conversations answered within the target time / "
        "Total conversations included in the calculation\". Denominator varies "
        "with three independent switches (include flowouts / short abandons / "
        "abandons). Ignores queue opening hours. Reported by answer time.",
        "IMPLIED. \"the percentage of calls answered during open hours within "
        "the time threshold set for that Contact Center, by default 60s. Short "
        "Abandoned calls are excluded.\" Only vendor to restrict to OPEN HOURS.",
        "\"Service level % = A / (A+B) * 100. A = calls answered within "
        "threshold. A + B = total number of calls answered + total number of "
        "calls abandoned after minimum time.\" Default threshold 20 s, minimum "
        "5 s. Skill-level QoS overrides global KPI.",
        "answered_within_target / (answered + abandoned over the short "
        "threshold) x 100. Target and short threshold configurable per queue. "
        "Aggregate by totals.",
    ],
    [
        "Abandon Rate (inbound queue)",
        "Share of queued callers who hung up before an agent answered.",
        "abandoned / offered x 100, published alongside "
        "(abandoned - short) / (offered - short) x 100",
        "%",
        "Interval of the abandonment.",
        "Both",
        "\"(Abandoned Count / Offered Count) * 100\". Separate columns for "
        "Abandon - No Short and Short Abandon %. Glossary: \"Abandoned in "
        "Assignment/Offered to Assignment\".",
        "IMPLIED. Abandoned = inbound calls that \"did not end up ringing any "
        "agents\" (five conditions) plus hang-ups before/during ring or in "
        "queue. Distinct from Missed, where agents WERE rung.",
        "IMPLIED for the rate. \"Percentage of total calls marked abandoned.\" "
        "The per-call flag already excludes hang-ups under the minimum speed of "
        "answer, so the raw rate is unavailable.",
        "Publish both: Abandon % = abandoned/offered x 100 and Abandon (excl. "
        "short) % = (abandoned-short)/(offered-short) x 100. Never one without "
        "saying which.",
    ],
    [
        "Short-abandon threshold",
        "Seconds under which a hang-up counts as a misdial, not an "
        "abandonment.",
        "A configured number of seconds, per queue.",
        "seconds",
        "Configuration; applies to new data.",
        "n/a (setting)",
        "Organisation-level abandon-interval configuration, group A threshold. "
        "Can be included or excluded from service level independently. Default "
        "NOT PUBLISHED.",
        "Default 10 s, settable 0-60 s, \"only contact centers can customize "
        "this value\". Excluded from service level only.",
        "\"Speed of Answer Minimum Time... The default value is five seconds.\" "
        "Calls under it are excluded from statistics ENTIRELY, not just from "
        "service level.",
        "Per-queue setting, default 5 s, stated on every report footer.",
    ],
    [
        "Average Handle Time (AHT)",
        "Average total time an agent spends finishing one interaction.",
        "(total talk + total hold + total ACW) / interactions handled",
        "seconds",
        "Stamped at ACW completion, so a long call lands in the interval it "
        "ENDED.",
        "Historical",
        "\"(cumulative talk time + cumulative hold time + cumulative after-call "
        "work + cumulative dialing time + cumulative contacting time) / Number "
        "of interactions handled\". Only vendor to add outbound dialing and "
        "contacting time.",
        "\"AHT = (average call duration + wrap-up time) / # of calls\". Average "
        "Call Duration is connected-to-end and \"includes any time spent on "
        "hold\" but excludes wrap-up. Arithmetically loose as written.",
        "\"Handle time = Talk time + ACW Time\", where TALK TIME \"includes: "
        "Hold time, Park time, and Consult time\". So park and consult sit "
        "inside Five9's AHT and outside Dialpad's.",
        "(total talk + total hold + total ACW) / interactions handled, stamped "
        "at ACW completion. Publish a separate campaign AHT that includes "
        "dialing and contacting time rather than mixing them.",
    ],
    [
        "Average Talk Time",
        "Average time actually speaking, hold excluded.",
        "total talk seconds excluding hold, park and consult / count of "
        "interactions with talk time > 0",
        "seconds",
        "Interval of completion.",
        "Historical",
        "Column: \"Total Talk time / Count of interactions with Talk time\". "
        "Glossary is stricter: \"Talk time per interaction segment/# of talk "
        "segments\". The two disagree on a call with holds.",
        "NOT DOCUMENTED. \"The amount of time a user spent talking\" - no "
        "formula, no statement on hold.",
        "\"TALK TIME: The total duration an agent spends on a call with a "
        "caller, this includes: Hold time, Park time, and Consult time.\" Use "
        "TALK TIME LESS HOLD AND PARK for the conventional meaning.",
        "Total talk seconds excluding hold/park/consult, divided by "
        "interactions with talk time > 0. Label it 'excluding hold'.",
    ],
    [
        "Average Hold Time",
        "Average time a customer spent on hold.",
        "sum of hold segment seconds / count of calls that had at least one "
        "hold",
        "seconds",
        "Interval of completion.",
        "Historical",
        "\"Average hold time (AHT): Hold time per interaction segments/# of "
        "interaction segments\". NB Genesys uses 'AHT' here to mean Average "
        "HOLD Time.",
        "NOT DOCUMENTED as a standalone metric; hold is only stated as being "
        "inside Average Call Duration.",
        "\"AVERAGE HOLD TIME = Sum of all hold time segments / Count of calls "
        "handled by agents with Talk Time > 0\".",
        "Sum of hold segments / count of calls with at least one hold, "
        "published with a '% of calls with a hold' column.",
    ],
    [
        "After-Call Work (ACW)",
        "Time spent finishing paperwork after the customer hangs up.",
        "Total ACW seconds; Avg ACW = total ACW / interactions handled",
        "seconds",
        "Interval in which ACW completes.",
        "Historical",
        "\"Avg ACW Handled... Total ACW Time / Number of Interactions Handled\" "
        "- explicitly \"all interactions handled, not just those that had "
        "ACW\".",
        "IMPLIED. \"The total amount of time spent in 'wrap up'... out of the "
        "total login time. A percentage is displayed as well.\"",
        "\"Time that the agent spends after a call disconnected until they set "
        "the disposition.\" Reported as a state duration; the denominator is "
        "the report's.",
        "Total ACW, and Avg ACW = total ACW / interactions handled (Genesys "
        "convention), with a '% of interactions with ACW' column.",
    ],
    [
        "Occupancy",
        "Of the time available to take work, the share spent working.",
        "(interacting + wrap-up) / (interacting + wrap-up + idle on queue) "
        "x 100",
        "%",
        "Per interval.",
        "Both",
        "\"(total time in 'Interacting' routing status / (total time in 'idle', "
        "'interacting', and 'communicating' routing statuses in interval)) * "
        "100; range: 0-100%\".",
        "\"Occupancy rate = (Occupied time + wrap up + digital occupied + other "
        "contact center occupied) / (Above Total + Idle Time) x 100\". Counts "
        "occupancy earned in OTHER contact centres.",
        "\"OCCUPANCY = LOGIN TIME - READY TIME\" - a DURATION, not a "
        "percentage. Not comparable with the other two without conversion.",
        "(interacting + wrap-up) / (interacting + wrap-up + idle on queue) x "
        "100. Genesys denominator. Always a percentage, never a duration.",
    ],
    [
        "Utilization",
        "Of the paid shift, the share spent on productive work.",
        "(interacting + wrap-up + scheduled productive non-queue time) / "
        "scheduled paid time x 100",
        "%",
        "Per shift or interval.",
        "Historical",
        "NOT DOCUMENTED as a named metric; covered by WFM adherence and "
        "shrinkage instead.",
        "NOT DOCUMENTED as a named metric; WFM has Planned Occupancy and Closed "
        "per Queue Hour.",
        "\"The utilization is calculated using the login time minus 'Wait' and "
        "'Not ready' times\" - again a duration, not a percentage.",
        "Do not ship until schedules exist. Then: productive time / scheduled "
        "paid time x 100.",
    ],
    [
        "Agent Adherence",
        "How closely an agent followed their schedule.",
        "seconds where actual state matches scheduled activity / scheduled "
        "seconds x 100",
        "%",
        "Per shift or interval.",
        "Both",
        "IMPLIED for the percentage. Publishes the STATUS vocabulary only: In "
        "Adherence, Out of Adherence, Unscheduled, Ignored, Unknown, plus "
        "Adherence Duration.",
        "\"Adherence % = (time in adherence / time scheduled) x 100\". Worked "
        "example: 6.5 h / 8 h = 81.25%.",
        "NOT DOCUMENTED in core reporting; delivered by the WEM vendor (Five9 "
        "WFM, Verint or Calabrio), so the formula depends on which you bought.",
        "Adherent seconds / scheduled seconds x 100, counting "
        "available-and-waiting as adherent (ICMI). Blocked until schedules "
        "exist.",
    ],
    [
        "Offered",
        "Calls the queue was asked to handle.",
        "Count. Identity: Offered = Answered + Abandoned + Flow-out",
        "count",
        "Interval of queue entry.",
        "Both",
        "\"The number of interactions routed into the queue for an agent to "
        "answer. Offered interactions are either answered, abandoned, or "
        "flow-out interactions.\"",
        "NOT DOCUMENTED as a single count; separate Answered, Missed, "
        "Abandoned, Unanswered Transferred and Voicemail counts with no "
        "published identity.",
        "NOT DOCUMENTED under that name; reported as CALLS with per-call flags.",
        "Publish Offered explicitly with the identity printed on the report and "
        "reconciled every time.",
    ],
    [
        "Answered",
        "Queued calls an agent picked up.",
        "Count of queue interactions where an agent was FIRST to connect; "
        "Answer % = answered / offered x 100",
        "count / %",
        "Interval of answer.",
        "Both",
        "\"Answered increments when the agent is the first to connect to the "
        "interaction.\" \"Answer % = (Answered / Offered) * 100\".",
        "\"Inbound calls connected to a Dialpad user. Even if the caller is "
        "routed from an IVR menu to a user, as long as they answer the call, it "
        "is considered an answered call.\"",
        "Per-call ACCEPTED boolean: \"Flag indicating if an agent accepted the "
        "call or voicemail.\" Count is the report's.",
        "Count where an agent was first to connect, one increment per "
        "interaction per queue. Keep Answered and Handled separate.",
    ],
    [
        "Handled",
        "Interactions an agent finished, including outbound.",
        "Count of interactions completed by the agent",
        "count",
        "Interval in which the interaction ENDS and ACW completes - so hourly "
        "Offered and Handled will not tie.",
        "Historical",
        "\"The total number of ACD and non-ACD interactions that agents were "
        "involved in... Handle increments in the interval in which the "
        "interaction ends, after the agent completes any after call work.\"",
        "\"All calls (with the available filters) that connected an agent to a "
        "caller\" - includes inbound, outbound, callbacks, transfers, in and "
        "out of business hours.",
        "NOT DOCUMENTED as a named count; derived as rows with a handle time.",
        "Count of interactions completed, stamped to completion, with the "
        "stamping rule printed on the report.",
    ],
    [
        "Transfer Rate",
        "How often agents pass a call on.",
        "(blind transfers + consult transfers by the agent) / interactions "
        "answered by that agent x 100, excluding system routing hops",
        "%",
        "Interval of the transfer.",
        "Historical",
        "Components only: Blind Transfer, Blind Transfer %, nTransferred, "
        "nConsultTransferred. A composite \"Transfer Rate\" appears as a "
        "customer-built custom column; the sample formula published is "
        "\"(Transferred / Handle) * 100\".",
        "NOT DOCUMENTED as a rate. Only Unanswered Transferred, sub-typed five "
        "ways (Router, Auto, Forward, DTMF, Scripted IVR).",
        "IMPLIED. \"TRANSFERS: ...Value is 1 if a transfer occurred\" - but "
        "beware: \"In ACD Queue report, a call routed from a Skill queue to an "
        "agent is counted as a transfer (Transfer = 1)\", so a naive rate "
        "approaches 100%.",
        "(blind + consult transfers by the agent) / interactions answered x "
        "100, credited to the answering queue, excluding system routing hops.",
    ],
    [
        "First Contact Resolution (FCR)",
        "Share of contacts that needed no follow-up.",
        "1 - (repeat contacts from the same party to the same queue within N "
        "days / total contacts) x 100, N published and defaulting to 7",
        "%",
        "Cumulative over the repeat window.",
        "Historical",
        "NOT DOCUMENTED - not computed. Supported only by pushing an external "
        "metric into performance scorecards.",
        "NOT DOCUMENTED. Nearest equivalents are CSAT and dispositions.",
        "IMPLIED. \"FIRST CALL RESOLUTION: Whether the call was set to First "
        "Call Resolution\" - a per-call boolean someone must set; no rule and "
        "no rate published.",
        "Repeat-contact based, the only version computable without surveys. "
        "Publish N on the report.",
    ],
    [
        "CSAT",
        "Share of surveyed customers who were satisfied.",
        "positive responses (top two boxes) / total responses x 100, published "
        "with the response rate",
        "%",
        "Per survey period.",
        "Historical",
        "Survey Performance views with surveyPromoterScore and a Survey Abandon "
        "metric; a CSAT formula is NOT DOCUMENTED.",
        "\"CSAT Score: ...Positive CSAT responses (4 & 5s) / all CSAT "
        "responses.\" Plus \"Survey Response Rate: the percentage of surveys "
        "with responses out of all the surveys sent\" and a separate \"Ai "
        "Prediction Rate\".",
        "Feedback reports by profile, group, media and sentiment; a CSAT "
        "formula is NOT DOCUMENTED.",
        "Top-two-box / total responses x 100, always shown with response rate. "
        "Never blend AI-predicted with stated scores.",
    ],
    [
        "Contact Rate (outbound)",
        "Of records dialled, how many reached a person.",
        "dials answered by a live person / dials attempted x 100",
        "%",
        "Per interval or campaign.",
        "Historical",
        "Collapsed into Connect Rate: \"The total number of calls detected as "
        "live voice divided by the total number of calls dialed, expressed as a "
        "percentage.\" Historical contact rate is a predictive-algorithm input, "
        "not a reportable metric.",
        "NOT DOCUMENTED. \"Answer rate\" is listed as a Power Dialer metric "
        "with no formula.",
        "\"Contacted: When Talk Time is greater than zero\", reported with "
        "\"Contacted per hour\" in the Campaign Activity report.",
        "Publish Contact Rate and Connect Rate separately; the gap between them "
        "is the drop problem.",
    ],
    [
        "Connect Rate (outbound)",
        "Of records dialled, how many reached one of our agents.",
        "calls joined to an agent / dial attempts x 100, excluding "
        "system-initiated callbacks",
        "%",
        "Per interval.",
        "Both",
        "TWO published metrics with different denominators: campaign tile "
        "\"live voice / calls dialed\"; performance column \"outbound "
        "campaign-connected conversations divided by the total number of "
        "campaign attempts for the selected interval\".",
        "IMPLIED. \"Outbound Connected Call: All outbound calls that were "
        "picked up - this does not include system-initiated callbacks.\"",
        "IMPLIED. Live Connects is a first-class count (the denominator half of "
        "the abandon rate) but no connect-rate percentage is published.",
        "Calls joined to an agent / dial attempts x 100, excluding "
        "system-initiated callbacks, with 'attempt' defined once and reused.",
    ],
    [
        "Right-Party Contact (RPC)",
        "Of people reached, how many were the intended person.",
        "attempts dispositioned right-party / attempts reaching a live person "
        "x 100",
        "%",
        "Per campaign.",
        "Historical",
        "NOT DOCUMENTED. Provides the machinery - wrap-up codes mapped to "
        "\"Business Success, Business Failure, and Business Neutral\" "
        "categories.",
        "NOT DOCUMENTED. Dispositions by type only.",
        "NOT DOCUMENTED. Custom dispositions plus an Agent Disposition Summary "
        "report.",
        "Add an outcome CATEGORY to every disposition, then RPC % = "
        "right-party attempts / live-person attempts x 100.",
    ],
    [
        "List Penetration %",
        "How far through the calling list a campaign has got.",
        "records completed / records with at least one callable number x 100",
        "%",
        "Cumulative for the campaign run; can DECREASE when recalls come due.",
        "Real-time",
        "\"the percentage of contact records with callable numbers completed on "
        "the active campaign. Contact records with callable numbers excludes: "
        "contacts without a number on a DNC list, wrap-up mapping applied, and "
        "attempt limits or rules set.\"",
        "NOT DOCUMENTED.",
        "\"List Penetration - Displays the monthly number and percentage of "
        "dialed records for each campaign and list.\" Denominator is list "
        "records outright, not callable records. NB Five9 also uses the same "
        "phrase for a DIALING MODE.",
        "Records completed / records with a callable number x 100, excluding "
        "DNC-suppressed, attempt-limited and rule-excluded records. Say on "
        "screen that it can go down.",
    ],
    [
        "Calls per Agent-Hour",
        "Calls got through per agent per hour on a campaign.",
        "campaign connects / agent hours logged in to that campaign",
        "count/hour",
        "Per interval or campaign run.",
        "Historical",
        "NOT DOCUMENTED. Components exist (nOutboundAttempted, "
        "nOutboundConnected, agent status durations).",
        "NOT DOCUMENTED for voice. WFM has \"Closed per Queue Hour = (# of "
        "closed / time scheduled on queues)\" for digital.",
        "IMPLIED. Campaign Activity ships \"Calls per hour\", \"Contacted per "
        "hour\" and \"Worksheets per hour\" against \"Campaign Login Time\"; "
        "arithmetic not published.",
        "Campaign connects / agent hours logged in to that campaign, published "
        "beside Attempts per Agent-Hour.",
    ],
    [
        "Abandoned-Call Rate (dialer / compliance)",
        "Share of answered outbound calls where no agent was available. "
        "Regulated.",
        "abandoned / (abandoned + live connects) x 100, rolling 30 days (US) or "
        "24 hours midnight-to-midnight (UK), machine/busy/SIT/no-answer "
        "excluded, hard ceiling 3%",
        "%",
        "Rolling regulatory window, not a reporting interval.",
        "Both",
        "Split in two: True Abandon (\"the contact ended the call before "
        "reaching an agent\") and Compliance Abandon (\"the system does not "
        "route the call to an available agent within the configured Compliance "
        "Abandon Threshold (default is two seconds)\"). Neither alone is the "
        "regulatory number.",
        "NOT DOCUMENTED. The Dialer reports no abandon rate at all.",
        "\"Abandoned Calls / (Abandon Calls + Live Connects) X 100 --> current "
        "rolling 30 days\"; UK domains use 24 hours. \"FCC and FTC "
        "telemarketing regulations require the abandoned call percentage... to "
        "3% or less over 30-day periods.\" Custom dispositions excluded.",
        "Five9's formula and windows, with a hard 3% clamp and persistent "
        "counters that survive a restart. Publish True Abandon separately.",
    ],
    [
        "Average Pacing Ratio",
        "Numbers rung per free agent.",
        "calls launched / available agents on the campaign",
        "ratio",
        "Live.",
        "Real-time",
        "Publishes a DIFFERENT thing under a similar name: \"Adjusted "
        "Calls/Agent: The ratio of the target abandon rate setting and the "
        "current abandon rate for the campaign.\" Not calls per agent.",
        "NOT DOCUMENTED.",
        "A configured Call to Agent Ratio in Power mode that the system reduces "
        "automatically when the abandon ceiling is exceeded. Predictive uses \"a "
        "patented stage-based algorithm\"; 10-15+ agents recommended.",
        "Calls launched / available agents, displayed next to the current "
        "abandon rate and its ceiling on one screen.",
    ],
    [
        "Conversion Rate (outbound)",
        "Share of calls that produced the outcome the campaign existed for.",
        "attempts with a success-category disposition / attempts reaching a "
        "live person x 100",
        "%",
        "Per campaign or interval.",
        "Historical",
        "IMPLIED. Delivered through \"Business Categories: The counts for the "
        "wrap-up codes that map to Business Success, Business Failure, and "
        "Business Neutral categories\", plus a rule that incomplete outcomes "
        "count as failures.",
        "NOT DOCUMENTED. Named as a question the Dialer report answers.",
        "NOT DOCUMENTED. Agent Disposition Summary and Percent reports.",
        "Success-category attempts / live-person attempts x 100. Categorise "
        "dispositions at creation; treat incomplete outcomes as failures.",
    ],
    [
        "Attempts per Record",
        "How many times we rang the same person.",
        "total dial attempts / distinct records attempted, published with the "
        "distribution (1, 2, 3+, at limit)",
        "count",
        "Cumulative over the campaign or the attempt-limit reset period.",
        "Historical",
        "NOT DOCUMENTED as a metric; attempt limits exist as a control and "
        "affect the list-penetration denominator.",
        "NOT DOCUMENTED.",
        "\"List Dial Attempts - Displays the number of attempts to reach a "
        "contact for the week for each campaign and list\", via \"Attempts to "
        "first contact\" - i.e. attempts before success, not attempts overall.",
        "Mean plus distribution. The distribution is what makes an over-dialled "
        "list visible; the mean hides it.",
    ],
    [
        "Agent Idle / Wait time",
        "Time agents spent waiting for work.",
        "Seconds in the idle-on-queue state, per agent per interval",
        "seconds",
        "Per interval.",
        "Both",
        "\"The amount of time an agent spends in the Idle routing status... On "
        "Queue and able to take interactions but are not currently working with "
        "interactions.\" Live: Idle Agents and Effective Idle Agents (idle AND "
        "dedicated to this campaign).",
        "Available time; Idle Time appears in the occupancy denominator. No "
        "campaign-specific idle metric.",
        "\"WAIT TIME: Duration when the agent is idle or waiting to receive an "
        "interaction. WAIT TIME calculates the same amount of time the agent is "
        "in READY TIME.\"",
        "Idle seconds per agent per interval; on campaign screens report "
        "Effective Idle Agents, not raw idle agents.",
    ],
    [
        "Per-call MOS",
        "A 1-5 score for how a call sounded.",
        "Minimum estimated MOS across the call's audio streams, computed from "
        "RTP statistics; report coverage alongside",
        "1-5",
        "Per call.",
        "Historical",
        "COMPUTED: \"minMos - The lowest estimated average MOS among all the "
        "audio streams belonging to this endpoint\" and "
        "mediaStatsMinConversationMos per conversation. Minima, not means. "
        "Underlying calculation NOT PUBLISHED.",
        "SURVEYED, not computed: a 1-5 star user rating that \"correlates to a "
        "Mean Opinion Score (MOS)\", with published bands (Best >4.34, High "
        "4.03-4.34, Medium 3.6-4.03, Low 3.1-3.6, Poor <3.1). Covers only rated "
        "calls.",
        "NOT DOCUMENTED. Voice Insights reports connectivity, geography, edges, "
        "protocol and number reputation instead.",
        "Compute from RTP per stream, report the MINIMUM per call, and publish "
        "the % of calls with media statistics. If a star rating is collected, "
        "call it 'user-rated quality', never MOS.",
    ],
]
