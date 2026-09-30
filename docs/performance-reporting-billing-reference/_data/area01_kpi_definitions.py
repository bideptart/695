# -*- coding: utf-8 -*-
"""Area 1 - KPI definitions.

Every formula cell quotes the vendor's own wording. Where a vendor gives only a
prose description and never states numerator/denominator, the cell is marked
IMPLIED. Where the vendor's documentation is silent, the cell is NOT DOCUMENTED.

Source keys used in column S:
  GEN-GLOS <slug>  help.mypurecloud.com/glossary/<slug>/
  GEN-COLS         help.mypurecloud.com/articles/consolidated-view-of-available-
                   columns-in-performance-views/
  GEN-OCD          help.mypurecloud.com/articles/outbound-campaign-details-view/
  GEN-API          api.mypurecloud.com/api/v2/docs/swagger, enum
                   ConversationAggregationQuery.metrics (fetched 2026-09-08)
  DP-GLOS          help.dialpad.com/docs/analytics-glossary
  DP-KEY           help.dialpad.com/docs/analytics-key-concepts
  DP-APR           help.dialpad.com/docs/agent-productivity-report
  DP-WFM           help.dialpad.com/docs/wfm-metrics
  DP-DIALER        help.dialpad.com/docs/dialpad-dialer-analytics-and-exports
  F9-DS            documentation.five9.com/bundle/reports-dashboards/page/
                   reports-dashboards/data-sources/_ch-data-sources.htm
  F9-KB<n>         Five9 knowledge article number <n> on documentation.five9.com
  F9-CAG           Five9 Campaign Administrator's Guide, June 2026 (PDF)
  ICMI             ICMI's Guide To Contact Center Metrics, 1st Edition
"""

SHEET = "1 KPI definitions"

A = "1 KPI definitions"

ROWS = [
    # ---------------------------------------------------------------- ASA ---
    [
        A,
        "Average Speed of Answer (ASA)",
        "How long the average caller waited in the queue before an agent picked "
        "up. Only calls that were actually answered count.",
        "historical + real-time",
        "Derived from queue events on the interaction record: the wait timer "
        "starts when the call enters the queue and stops when an agent "
        "connects. Surfaced on queue performance views, wallboards and the "
        "queue summary export. No setup beyond having a queue.",
        "Numerator: sum of wait time of ANSWERED interactions. Denominator: "
        "count of answered interactions. Excludes abandoned, flow-out and "
        "never-answered interactions, and excludes time before the queue (IVR, "
        "greeting). Time basis: recorded in the interval in which the agent "
        "ANSWERED, not the interval the call arrived.",
        "Per queue, per agent, per interval; smallest bucket 15 min "
        "(Genesys/Dialpad) or 30 min half-hour (Five9 agent tables). "
        "Real-time tiles refresh in seconds; historical aggregate lags the "
        "interaction's completion.",
        "Follows the platform's interaction/aggregate retention. Exported via "
        "the analytics aggregate query API and scheduled report export "
        "(CSV/XLSX). See Area 2 for retention per stage.",
        "company / division / site / queue / agent / DNIS; filterable to each "
        "on all three vendors.",
        "Supervisor and admin roles with analytics read. Genesys needs "
        "Analytics > conversationAggregate > View. Dialpad: Company/Office/CC "
        "admin, or supervisor with analytics access.",
        "Not itself an add-on on any of the three. Included in the base "
        "contact-centre seat everywhere.",
        "No PII in the metric itself; drill-down to the interaction exposes "
        "ANI/DNIS and therefore is subject to the same scoping as call logs.",
        "Feeds Service Level context, wallboard tiles and threshold alerts. "
        "Consumes queue wait events from the interaction record.",
        "\"Average Speed of Answer (ASA)\": \"the average amount of time an "
        "interaction waits in the queue before an agent answers. This metric "
        "includes only interactions that agents answered... does not include "
        "the time spent before entering the queue. ASA is recorded in the "
        "interval in which the agent answered.\" Calculated by: \"Total "
        "Answered (tAnswered Sum) / Answered Count (tAnswered Count)\". API "
        "metric tAnswered. [GEN-GLOS average-speed-of-answer-asa; GEN-COLS; "
        "GEN-API]",
        "\"Average Speed to Answer\": \"The duration that callers waited until "
        "an agent answered the call. Measured from after the greetings and "
        "menus are finished.\" No numerator/denominator published - FORMULA "
        "IMPLIED. [DP-GLOS, Contact Center terminology]",
        "SPEED OF ANSWER: \"For inbound calls, the speed of answer is the "
        "interval between the call entering an ACD queue and being connected "
        "to an agent.\" Reported per call; the average is a report "
        "aggregation, not a named published formula - AVERAGE FORMULA "
        "IMPLIED. Also has a Speed of Answer Minimum Time (default 5 s) below "
        "which calls are excluded from statistics. [F9-KB000024114; F9-DS]",
        "All three measure queue-wait-until-answer and all three exclude "
        "unanswered calls, so the number is broadly comparable. Two real "
        "differences: (a) Dialpad starts the clock only after greetings/menus "
        "finish, Genesys and Five9 start it at queue entry - a long menu makes "
        "Dialpad's ASA look better; (b) Five9 drops calls shorter than the "
        "Speed of Answer Minimum Time (default 5 s) from statistics entirely. "
        "ICMI canonical: \"Total delay / total number of answered contacts\" "
        "and warns ASA \"should not be looked at as the primary measure of "
        "accessibility\" - service level is. [ICMI p.48]",
        "ASA = SUM(wait_seconds of answered queue calls) / COUNT(answered "
        "queue calls), wait measured from queue entry (not from call arrival), "
        "stamped into the interval in which the call was ANSWERED. Publish the "
        "exclusion list on the report footer. Our current build already "
        "computes avg(callWaitSeconds) over answered calls, which matches - "
        "keep it, but stamp by answer time rather than row time.",
        "GEN-GLOS average-speed-of-answer-asa; GEN-COLS; GEN-API; DP-GLOS; "
        "F9-KB000024114; F9-DS; ICMI p.48",
        "High. Unknown: whether Dialpad stamps ASA to arrival or answer "
        "interval - not published.",
    ],
    # ------------------------------------------------------- Service level ---
    [
        A,
        "Service Level / SLA %",
        "The share of calls answered inside a target time, e.g. 80% answered "
        "within 20 seconds. The headline promise a contact centre makes.",
        "historical + real-time",
        "Each interaction's queue wait is compared against a configured "
        "target. What lands in the denominator is a configuration choice, and "
        "that choice is where vendors diverge most. Configured per queue "
        "(Genesys, Five9 per skill) or per contact centre (Dialpad).",
        "Numerator: interactions answered within the target. Denominator: "
        "vendor- and configuration-dependent - see N/O/P. Time basis: Genesys "
        "stamps by ANSWER time and aggregates by summing totals, never by "
        "averaging interval percentages.",
        "Per queue/skill, per interval; 15-30 min buckets. Real-time tile plus "
        "historical interval series.",
        "Same retention as the aggregate store. Exported through the "
        "aggregate query API and scheduled exports.",
        "queue / skill / contact centre / division / site; target itself is "
        "set at queue level (Genesys, Five9 skill) or contact-centre level "
        "(Dialpad).",
        "Viewing: supervisor/admin with analytics read. Changing the target "
        "and the inclusion options: contact-centre admin (Genesys: contact "
        "centre analytics options; Five9: VCC Admin > KPI tab).",
        "Not an add-on anywhere.",
        "No PII.",
        "Consumes queue wait + abandon events. Feeds wallboards, threshold "
        "alerts, WFM forecasting and most SLA-based commercial commitments.",
        "\"Service Level = Conversations answered within the target time / "
        "Total conversations included in the calculation\". Three independent "
        "switches change the denominator: include flowouts (counted as NOT "
        "meeting target), include short abandons, include abandons (counted as "
        "NOT meeting target). \"Service level calculations do not consider "
        "queue operating schedules\" - overnight waits count in full. "
        "\"Service level is reported based on when a conversation is answered, "
        "not when it enters the queue.\" Aggregates by totals, not by "
        "averaging percentages. API metric oServiceLevel. [GEN-GLOS "
        "service-level; GEN-COLS; GEN-API]",
        "\"This displays the percentage of calls answered during open hours "
        "within the time threshold set for that Contact Center, by default "
        "60s. Short Abandoned calls are excluded from this metric. Service "
        "level is measured once a call first starts ringing an agent or when "
        "the call is queued after any greetings and menus are finished.\" "
        "Default short-abandon threshold 10 s. [DP-GLOS]",
        "\"Example: Service level % = A / (A+B) * 100. A = calls answered "
        "within threshold. A + B = total number of calls answered + total "
        "number of calls abandoned after minimum time.\" Boolean per call: "
        "\"1: SOA <= SOA threshold... 0: SOA > SOA threshold\", "
        "\"- (dash) = Abandoned calls excluded from calculation\" (those under "
        "the minimum). Default threshold 20 s, default minimum 5 s. Skill-level "
        "QoS parameters override global KPI parameters. Queue-callback wait "
        "time is included only if the option is enabled. [F9-DS SERVICE LEVEL; "
        "F9-KB000024114]",
        "This is the single largest divergence in the whole sheet. Denominator: "
        "Five9 fixes it as answered + abandons over the minimum. Genesys makes "
        "it three independent switches, so two Genesys tenants can report "
        "different service levels off identical traffic. Dialpad excludes short "
        "abandons and additionally restricts to OPEN HOURS - the only vendor of "
        "the three to do so, which is why a Dialpad service level cannot be "
        "compared like-for-like with the other two. Default targets differ: "
        "Genesys per-queue, Five9 20 s, Dialpad 60 s. ICMI canonical: \"(Calls "
        "answered + Calls abandoned in Y seconds)/(Calls answered + Calls "
        "abandoned)\" - note ICMI credits abandons that happened INSIDE the "
        "target, which none of the three vendors do. [ICMI p.44]",
        "SL% = answered_within_target / (answered + abandoned_over_short_"
        "threshold) x 100, stamped by answer time, aggregated by summing "
        "totals not averaging intervals. Make target and short-abandon "
        "threshold per-queue settings, not constants. Our current build "
        "hardcodes a 20 s target and a 5 s short-abandon rule in "
        "src/pages/performance/reports/builders.ts and counts short abandons "
        "out of BOTH numerator and denominator - the denominator is right, the "
        "hardcoding is the gap.",
        "GEN-GLOS service-level; GEN-COLS; GEN-API; DP-GLOS; F9-DS SERVICE "
        "LEVEL; F9-KB000024114; ICMI p.44",
        "High.",
    ],
    # ------------------------------------------------------- Abandon rate ---
    [
        A,
        "Abandon Rate (inbound queue)",
        "The share of queued callers who hung up before an agent answered.",
        "historical + real-time",
        "Counted from the interaction's disconnect event while still in queue. "
        "Almost always reported alongside a short-abandon variant so misdials "
        "do not inflate it.",
        "Numerator: interactions the customer disconnected before agent "
        "connect. Denominator: offered. Whether short abandons sit in the "
        "numerator, the denominator, both or neither is the configurable part.",
        "Per queue, per interval; 15-30 min buckets. Real-time and historical.",
        "Aggregate-store retention; exported via aggregate query API and "
        "scheduled reports.",
        "company / division / queue / DNIS / campaign.",
        "Supervisor/admin with analytics read.",
        "Not an add-on.",
        "No PII in the metric.",
        "Consumes queue and disconnect events. Feeds service level (when "
        "abandons are included), staffing decisions and, for outbound, "
        "regulatory compliance reporting.",
        "\"Abandon %\": \"The percentage of offered interactions in which the "
        "customer disconnected before connecting with an agent... Calculated "
        "by: (Abandoned Count / Offered Count) * 100\". Separate columns exist "
        "for \"Abandon - No Short\" and \"Abandon - No Short %\" = \"Percent of "
        "abandons excluding the short abandons\", and \"Short Abandon %\". "
        "Glossary abandoned rate: \"Abandoned in Assignment/Offered to "
        "Assignment\". [GEN-COLS; GEN-GLOS abandoned-rate]",
        "\"Abandoned sessions... are inbound calls that did not end up ringing "
        "any agents\" - five listed conditions (never rang/connected, not "
        "transferred, no voicemail, no callback requested, no message left), "
        "plus \"calls where the caller hung up before the ring-out, during the "
        "ringing segment, or while waiting in the queue\". Explicitly distinct "
        "from Missed: \"with a missed call, there are available agents who have "
        "been rung out to... In an abandoned call, Dialpad never rang out to "
        "any agent\". No rate formula published - FORMULA IMPLIED. [DP-GLOS]",
        "ABANDONED (per call, boolean): inbound \"Abandon = 1 (True): The "
        "caller hangs up while still in queue, and their wait time is greater "
        "than or equal to the configured minimum speed of answer. Abandon = 0 "
        "(False): The caller hangs up in queue, but their wait time is less "
        "than the minimum speed of answer.\" ABANDONED RATE: \"Percentage of "
        "total calls marked abandoned.\" Threshold default set in VCC Admin > "
        "KPI tab, overridable per custom report. [F9-DS ABANDONED; F9-DS "
        "ABANDONED RATE]",
        "Genesys publishes the arithmetic and ships both the raw and the "
        "short-excluded variant as separate columns, so you can see the effect. "
        "Five9 bakes the short-abandon exclusion into the boolean itself, so "
        "the raw rate is unavailable. Dialpad publishes only a definition and "
        "no formula, and splits abandoned from missed on the basis of whether "
        "any agent was rung - a distinction the other two do not make, and the "
        "one most likely to make Dialpad's abandon rate look lower. ICMI: "
        "\"All calls abandoned/(all calls abandoned + all calls answered)\" - "
        "note the ICMI denominator is answered+abandoned, NOT offered, so it "
        "excludes flow-outs; Genesys's Offered denominator includes them. "
        "[ICMI p.47]",
        "Publish two columns, as Genesys does: Abandon % = abandoned / offered "
        "x 100, and Abandon (excl. short) % = (abandoned - short abandons) / "
        "(offered - short abandons) x 100. Never publish one without saying "
        "which it is. Keep our existing missed-vs-abandoned split honest - the "
        "2026-09-07 CDR direction backfill changed those counts (see "
        "/root/AGENT-SYNC/CAMPAIGN-SYNC.md item O-6).",
        "GEN-COLS; GEN-GLOS abandoned-rate; DP-GLOS; F9-DS ABANDONED; F9-DS "
        "ABANDONED RATE; ICMI p.47",
        "High.",
    ],
    # --------------------------------------------- Short abandon threshold ---
    [
        A,
        "Short-abandon threshold",
        "A cut-off in seconds under which a hang-up is treated as a misdial "
        "rather than a real abandonment.",
        "historical",
        "A single number configured at organisation or queue level. Everything "
        "downstream - abandon rate, service level, sometimes the abandon flag "
        "itself - keys off it.",
        "Unit: seconds. Genesys: organisation-level abandon-interval "
        "configuration, group A threshold. Dialpad: default 10 s, "
        "customisable in contact centres only. Five9: Speed of Answer Minimum "
        "Time, default 5 s.",
        "Per organisation (Genesys), per contact centre (Dialpad), per domain "
        "with per-skill override (Five9). Takes effect on new data.",
        "A configuration value, not a data series. No retention or export of "
        "its own; it is however the reason two exports of the same period can "
        "disagree.",
        "organisation / queue / contact centre / skill.",
        "Contact-centre admin. Not a supervisor-level setting on any of the "
        "three.",
        "Not an add-on.",
        "None.",
        "Feeds abandon rate, service level and the abandon flag on the "
        "interaction record.",
        "\"Short abandons are abandons that have been disconnected in a set "
        "interval. The set interval is configured in the organization's short "
        "abandon setting... A conversation can increment a short abandon if it "
        "abandons within the threshold set for group A in the organization's "
        "abandon interval configuration.\" Can be configured in or out of the "
        "service level calculation independently. [GEN-GLOS short-abandons]",
        "\"Short-abandoned calls are a subset of abandoned calls when callers "
        "hang up within a specific time frame. Short-abandoned calls are "
        "excluded from service level calculations. The default short-abandoned "
        "threshold is 10 seconds, and only contact centers can customize this "
        "value.\" [DP-GLOS]",
        "\"Setting the Speed of Answer Minimum Time (seconds). Calls shorter "
        "than this setting, such as abandoned calls and wrong numbers, are "
        "excluded from statistics. This parameter is not used in outbound "
        "campaigns because these campaigns do not use the ACD. The default "
        "value is five seconds.\" [F9-KB000024114]",
        "Same idea, three defaults - 5 s (Five9), 10 s (Dialpad), configurable "
        "with no published default (Genesys) - and three different blast "
        "radii. Genesys makes the exclusion optional per calculation; Dialpad "
        "hard-excludes from service level only; Five9 excludes the call from "
        "statistics altogether, which is the most aggressive. Departments and "
        "ring groups on Dialpad cannot set it at all. No industry standard "
        "value exists; ICMI does not name one.",
        "Make it a per-queue setting with a documented default of 5 s, and "
        "state on every report footer which threshold produced the numbers. "
        "Ours is currently the constant SHORT_ABANDON_SEC = 5 in "
        "src/pages/performance/reports/builders.ts - right value, wrong place.",
        "GEN-GLOS short-abandons; DP-GLOS; F9-KB000024114",
        "High.",
    ],
    # ---------------------------------------------------------------- AHT ---
    [
        A,
        "Average Handle Time (AHT)",
        "The average total time an agent spends finishing one interaction, "
        "including talking, holding and the paperwork afterwards.",
        "historical",
        "Summed from the agent's per-interaction time components and divided "
        "by interactions handled. What counts as a component is the whole "
        "argument.",
        "Numerator: cumulative talk + hold + after-call work (+ dialing and "
        "contacting time on outbound, Genesys only). Denominator: number of "
        "interactions handled. Time basis: stamped when the calculation "
        "completes - i.e. at ACW submission, so a call can land in a later "
        "interval than it started.",
        "Per agent, per queue, per campaign, per interval. Historical only on "
        "all three; a live AHT tile is a running aggregate, not an event.",
        "Aggregate-store retention. Exported through analytics APIs and "
        "scheduled reports.",
        "agent / queue / campaign / division / site / wrap-up code.",
        "Supervisor/admin with analytics read; agents can normally see their "
        "own (Genesys My Performance view).",
        "Not an add-on.",
        "No PII.",
        "Consumes talk, hold and ACW timers. Feeds occupancy, WFM forecasting, "
        "predictive dialer pacing and cost-per-contact.",
        "\"The average amount of time agents spent handling interactions. This "
        "calculation includes talk time, hold time, and after-call work. For "
        "outbound calls it also includes dialing and contacting time.\" "
        "Calculated by: \"(cumulative talk time + cumulative hold time + "
        "cumulative after-call work + cumulative dialing time + cumulative "
        "contacting time) / Number of interactions handled\". \"handle time "
        "will use the timestamp of after call work completion\" - a 45-minute "
        "call spanning two 30-minute intervals is reported entirely in the "
        "second. API metric tHandle. [GEN-GLOS average-handle-time-aht; "
        "GEN-COLS; GEN-API]",
        "\"The total time a customer is connected to an agent in addition to "
        "any wrap-up time the agent spent on the call. Calculation: AHT = "
        "(average call duration + wrap-up time) / # of calls.\" Average Call "
        "Duration is \"based on the connected date and end date of the call, "
        "and includes any time spent on hold\" and explicitly \"does not "
        "include your wrap-up time\". [DP-GLOS]",
        "\"Handle time = Talk time + ACW Time\", where \"TALK TIME: The total "
        "duration an agent spends on a call with a caller, this includes: Hold "
        "time, Park time, and Consult time\". So hold and park are inside AHT "
        "via talk time. \"Handle time displays only for calls that were handled "
        "by an agent; otherwise this column displays '-'... only the calls with "
        "Handle Time are considered when calculating averages.\" Agent Reports "
        "and Call Log Reports draw from different data sources and \"there will "
        "be times when the data will have a slight difference from each other "
        "because of the data being rounded off\". [F9-DS; F9-KB000015518]",
        "All three arrive at talk + hold + ACW, but by different routes and "
        "with two real differences. (1) Genesys alone adds outbound dialing and "
        "contacting time, which inflates campaign AHT against the other two. "
        "(2) Five9 folds park and consult time into talk time, so a warm "
        "transfer consult sits inside Five9's AHT and outside Dialpad's. "
        "Dialpad's published formula is arithmetically loose - it averages an "
        "average then divides by call count again - and should be read as "
        "(total duration + total wrap-up) / calls. Five9 also warns its own two "
        "reports disagree by rounding. ICMI/RingCentral canonical: total talk + "
        "hold + after-call work / total calls. [RingCentral support article "
        "\"Average Handle Time Formula in Central Reports\"]",
        "AHT = (total talk + total hold + total ACW) / interactions handled, "
        "stamped at ACW completion. Exclude dialing/contacting time from the "
        "inbound figure and publish a separate campaign AHT that includes it, "
        "rather than mixing them. Our build currently uses talk seconds only "
        "(avg(callTalkSeconds)) with no hold and no ACW - it is really Average "
        "Talk Time mislabelled as AHT, and is the most misleading number on "
        "our performance screen today.",
        "GEN-GLOS average-handle-time-aht; GEN-COLS; GEN-API; DP-GLOS; F9-DS "
        "TALK TIME/HANDLE TIME; F9-KB000015518; RingCentral AHT support article",
        "High.",
    ],
    # -------------------------------------------------------- Avg talk time ---
    [
        A,
        "Average Talk Time",
        "The average time an agent actually spent speaking to the customer, "
        "with hold time taken out.",
        "historical",
        "Talk timers accumulate per talk segment. A call with a hold in the "
        "middle produces two talk segments, and that is what makes the vendors "
        "differ.",
        "Numerator: total talk time. Denominator: differs - talk SEGMENTS "
        "(Genesys glossary) vs interactions with talk time (Genesys column) vs "
        "calls (Five9). Excludes hold on Genesys and Dialpad; INCLUDES hold, "
        "park and consult on Five9 unless the 'less hold and park' variant is "
        "used.",
        "Per agent, per queue, per interval. Historical.",
        "Aggregate-store retention; standard exports.",
        "agent / queue / campaign / wrap-up code.",
        "Supervisor/admin analytics read; own data visible to the agent.",
        "Not an add-on.",
        "No PII.",
        "Feeds AHT and occupancy. Consumes the talk timer on the interaction "
        "record.",
        "Column: \"The average number of seconds spent interacting on a media "
        "type. Calculated by: Total Talk time / Count of interactions with Talk "
        "time\". Glossary is stricter: \"Calculation: Talk time per interaction "
        "segment/# of talk segments\" with a worked example - ten calls of two "
        "3-minute segments each = 3,600 sec / 20 segments = 180 seconds. \"Only "
        "interactions that end within a given time period are used.\" API "
        "metric tTalk. [GEN-COLS; GEN-GLOS average-talk-time; GEN-API]",
        "\"Talk Time: The amount of time a user spent talking.\" No formula, no "
        "statement on whether hold is included - FORMULA NOT DOCUMENTED. The "
        "related Average Call Duration is defined as connected-to-end and "
        "\"includes any time spent on hold\". [DP-GLOS]",
        "\"TALK TIME: The total duration an agent spends on a call with a "
        "caller, this includes: Hold time, Park time, and Consult time. Talk "
        "Time less Hold and Park + (Hold Time + Park Time + Consult Time)\". A "
        "separate metric TALK TIME LESS HOLD AND PARK is \"Time an agent is "
        "actively talking with the caller. It also includes conference time\". "
        "[F9-DS TALK TIME]",
        "Five9's default 'Talk Time' is what the other two would call handle "
        "time minus ACW - it contains hold, park and consult. Anyone comparing "
        "a Five9 talk time to a Genesys talk time is comparing different "
        "things, and the Five9 column to use is TALK TIME LESS HOLD AND PARK. "
        "Genesys itself is internally inconsistent: its glossary divides by "
        "talk SEGMENTS while its column definition divides by INTERACTIONS, and "
        "on a call with two hold periods those give different answers. Dialpad "
        "publishes no formula at all. No ICMI canonical for talk time in "
        "isolation - it is treated as an AHT component.",
        "Average Talk Time = total talk seconds excluding hold, park and "
        "consult / count of interactions with talk time > 0. Publish it "
        "explicitly as 'excluding hold' so it is not mistaken for AHT. Our "
        "callTalkSeconds is already this; the fix is labelling, not maths.",
        "GEN-COLS; GEN-GLOS average-talk-time; GEN-API; DP-GLOS; F9-DS TALK TIME",
        "High. Unknown: whether Dialpad's Talk Time includes hold - not stated.",
    ],
    # ------------------------------------------------------- Avg hold time ---
    [
        A,
        "Average Hold Time",
        "How long, on average, a customer sat on hold during a call.",
        "historical",
        "Hold segments are timed individually and summed. A call can have "
        "several.",
        "Numerator: sum of all hold segments. Denominator: hold SEGMENTS "
        "(Genesys) vs calls handled with talk time > 0 (Five9). Excludes "
        "queue wait, which is not hold.",
        "Per agent, per queue, per interval. Historical.",
        "Aggregate-store retention; standard exports.",
        "agent / queue / interaction.",
        "Supervisor/admin analytics read.",
        "Not an add-on.",
        "No PII.",
        "Feeds AHT. Often paired with hold-time threshold alerts and QM "
        "scorecard criteria.",
        "\"Hold time is the total time an agent places a contact on hold during "
        "an interaction segment... Average hold time (AHT): Hold time per "
        "interaction segments/# of interaction segments\". Note Genesys uses "
        "the abbreviation AHT for Average HOLD Time here, colliding with "
        "Average Handle Time. \"For email, chat, and messaging interactions, "
        "Genesys Cloud counts the time agents spend working on other "
        "interactions as hold time.\" Column: \"Avg Hold/Music: The average of "
        "hold time and music time across interactions.\" API metric tHeld. "
        "[GEN-GLOS hold-time; GEN-COLS; GEN-API]",
        "No hold-time metric is defined in the analytics glossary. Hold time is "
        "stated only as being included inside Average Call Duration. NOT "
        "DOCUMENTED as a standalone metric. [DP-GLOS]",
        "\"HOLD TIME: Hold duration of a call. AVERAGE HOLD TIME = Sum of all "
        "hold time segments / Count of calls handled by agents with Talk Time > "
        "0\". A separate PARK TIME metric exists and is not the same thing. "
        "[F9-DS HOLD TIME]",
        "Genesys divides by interaction segments, Five9 by calls with talk time "
        "- on a call with three holds Genesys reports a smaller average than "
        "Five9 for the same call. Dialpad does not report hold time at all as a "
        "standalone metric, which is a genuine reporting gap rather than a "
        "definitional difference. Genesys additionally counts multitasking on "
        "digital channels as hold, which no one else does. Watch the "
        "abbreviation collision: Genesys's glossary AHT here means Average Hold "
        "Time. No ICMI canonical.",
        "Average Hold Time = sum of hold segment seconds / count of calls that "
        "had at least one hold segment, reported alongside a '% of calls with a "
        "hold' column so a low average is not read as a low incidence. We "
        "currently do not surface hold time at all - a gap.",
        "GEN-GLOS hold-time; GEN-COLS; GEN-API; DP-GLOS (absence); F9-DS HOLD "
        "TIME",
        "High for Genesys/Five9. High confidence that Dialpad does not document "
        "it.",
    ],
    # ---------------------------------------------------------------- ACW ---
    [
        A,
        "After-Call Work (ACW) / wrap-up time",
        "The time an agent spends finishing paperwork after the customer has "
        "hung up, before they are ready for the next call.",
        "historical",
        "A distinct agent state entered on disconnect and left when the agent "
        "submits a disposition or the timer expires. Configurable as optional, "
        "mandatory or timed.",
        "Total ACW: cumulative seconds in the ACW state. Average ACW: Genesys "
        "divides by ALL interactions handled, not only those that had ACW. "
        "Time basis: the interval in which ACW completes.",
        "Per agent, per queue, per wrap-up code, per interval. Historical.",
        "Aggregate-store retention; standard exports. Wrap-up code counts "
        "export alongside.",
        "agent / queue / wrap-up code / campaign.",
        "Supervisor/admin analytics read. Configuring ACW behaviour is a "
        "contact-centre admin action.",
        "Not an add-on.",
        "No PII in the timer; the wrap-up code attached to it can carry "
        "business-sensitive outcome data.",
        "Consumes the agent state machine. Feeds AHT, occupancy, and "
        "disposition/outcome reporting.",
        "\"Total ACW: The cumulative time spent in after-call work (ACW) on all "
        "interactions... If an agent must complete work before the agent can "
        "handle the next contact, then ACW is factored into the average handle "
        "time.\" \"Avg ACW Handled: The average time any interaction spent in "
        "ACW. This calculation takes into account all interactions handled, not "
        "just those that had ACW. Calculated by: Total ACW Time / Number of "
        "Interactions Handled\". API metric tAcw. [GEN-COLS; GEN-GLOS "
        "call-work-acw; GEN-API]",
        "\"Wrap up: The total amount of time spent in 'wrap up' within the "
        "selected date range and contact center out of the total login time. A "
        "percentage is displayed as well.\" Feeds AHT via \"+ wrap-up time\". "
        "No average-ACW formula published - FORMULA IMPLIED. [DP-APR; DP-GLOS]",
        "\"AFTER CALL WORK TIME: Applies to the voice channels. Time that the "
        "agent spends after a call disconnected until they set the "
        "disposition.\" Appears as an agent state (On ACW time) in the Agent "
        "Daily State Summary reports. [F9-DS AFTER CALL WORK TIME; "
        "F9-KB000020525]",
        "Definitions agree. The divergence is in the average: Genesys divides "
        "total ACW by ALL handled interactions (so a centre where half the "
        "calls need no wrap-up reports a low average ACW), while Five9 and "
        "Dialpad report ACW as a state duration and leave the denominator to "
        "the report. Dialpad is the only one to express it as a percentage of "
        "login time by default. No ICMI canonical for ACW alone; ICMI treats it "
        "inside AHT and inside adherence.",
        "Report both: Total ACW seconds, and Avg ACW = total ACW / interactions "
        "handled (Genesys convention, stated on the footer). Add a '% of "
        "interactions with ACW' column so the denominator choice is visible. We "
        "have no ACW state today - the platform has dispositions but no timed "
        "wrap-up state to measure, so this is a build gap, not a reporting gap.",
        "GEN-COLS; GEN-GLOS call-work-acw; GEN-API; DP-APR; DP-GLOS; F9-DS; "
        "F9-KB000020525",
        "High.",
    ],
    # ---------------------------------------------------------- Occupancy ---
    [
        A,
        "Occupancy",
        "Of the time an agent was available to take work, what share was spent "
        "actually working. A crowding measure, not a productivity one.",
        "historical",
        "Computed from the agent state timeline, not from calls. The state "
        "model underneath it decides the answer, so this metric is only "
        "comparable within one platform.",
        "Genesys: (time Interacting / (Idle + Interacting + Communicating)) x "
        "100, range 0-100. Dialpad: (Occupied + wrap up + digital occupied + "
        "other contact centre occupied) / (that total + Idle) x 100. Five9: "
        "OCCUPANCY = LOGIN TIME - READY TIME (a DURATION, not a percentage). "
        "Time basis: per interval.",
        "Per agent, per interval; Five9 half-hour tables. Historical; Genesys "
        "also exposes it live on Agents Status views.",
        "Aggregate/state-store retention; exported with agent status reports.",
        "agent / team / queue membership / site.",
        "Supervisor/admin analytics read; agent sees own (Genesys My Status).",
        "Not an add-on in the base platform. Dialpad's WFM Planned Occupancy "
        "is inside Dialpad WFM, an \"Optional Add-on\" on every Support tier.",
        "No PII, but it is an individual-performance measure and ICMI "
        "explicitly warns it \"is not directly within the control of agents and "
        "should not be a goal or standard for individuals\".",
        "Consumes the agent state timeline. Feeds WFM staffing and shrinkage "
        "models.",
        "\"The percentage of time that an agent spent handling ACD "
        "conversations against the total time on queue calculated by: (total "
        "time in 'Interacting' routing status / (total time in 'idle', "
        "'interacting', and 'communicating' routing statuses in interval)) * "
        "100; range: 0-100%\". Available on Agents Status Detail/Summary, Agent "
        "Timeline Detail and My Status views. [GEN-COLS]",
        "\"Occupancy rate: Total agent occupied time vs. idle time in selected "
        "contact center and date range. Occupancy rate = (Occupied time + wrap "
        "up + digital occupied + other contact center occupied) / (Above Total "
        "+ Idle Time) x 100\". Separately, Dialpad WFM has \"Planned "
        "Occupancy... the percentage of time that agents were scheduled on "
        "queue activities, excluding time spent on breaks\" - a scheduling "
        "metric, not an actuals metric. [DP-APR; DP-WFM]",
        "\"OCCUPANCY = LOGIN TIME - READY TIME\". The Agent Occupancy report "
        "states: \"The occupancy is calculated using the login time minus the "
        "'Wait' time\", and separately \"The utilization is calculated using "
        "the login time minus 'Wait' and 'Not ready' times\", \"The available "
        "time is calculated using the login time minus the 'Not ready' state "
        "time\". [F9-DS OCCUPANCY; F9 OneVue Agent Occupancy (2025); "
        "F9-KB000017554]",
        "The sharpest divergence after service level, and the one most likely "
        "to be misread. Five9's Occupancy is a DURATION in seconds, not a "
        "percentage - putting a Five9 occupancy figure next to a Genesys one is "
        "a category error. Genesys's denominator is on-queue time only, so "
        "breaks and off-queue work do not dilute it. Dialpad's denominator adds "
        "wrap-up into the numerator and counts occupancy earned in OTHER "
        "contact centres, which no one else does. ICMI canonical is different "
        "again and is workload-based, not state-based: \"For a half-hour: "
        "(Contact volume x Average Handle Time in seconds) / (number of agents "
        "x 1,800 seconds)\". RingCentral publishes yet another: \"(Handle time "
        "+ ACW) / Logged-in time x 100\", i.e. denominator = the whole login "
        "session including breaks. Four sources, four denominators. [ICMI p.42; "
        "RingCentral call-centre metrics reference]",
        "Occupancy % = (interacting + wrap-up seconds) / (interacting + "
        "wrap-up + idle-on-queue seconds) x 100, per interval, per agent - "
        "i.e. the Genesys denominator, which excludes breaks and off-queue "
        "time. State it as a percentage and never publish a duration under the "
        "name occupancy. Requires an agent state timeline we do not currently "
        "record; this is a prerequisite build, not a report.",
        "GEN-COLS; DP-APR; DP-WFM; F9-DS OCCUPANCY; F9 OneVue Agent Occupancy "
        "(2025); F9-KB000017554; ICMI p.42; RingCentral metrics reference",
        "High.",
    ],
    # -------------------------------------------------------- Utilization ---
    [
        A,
        "Utilization",
        "Of the whole paid shift, what share was spent on productive work - "
        "including training and meetings, not just calls.",
        "historical",
        "Distinguished from occupancy by using the full shift as the "
        "denominator rather than on-queue time. Needs a schedule to be "
        "meaningful, which is why it usually lives in WFM rather than in the "
        "ACD.",
        "Five9: LOGIN TIME - WAIT TIME - NOT READY TIME (a duration). "
        "Industry: productive time / total paid or scheduled time x 100. "
        "Time basis: per interval or per shift.",
        "Per agent, per interval or per shift. Historical.",
        "WFM/state-store retention; exported with agent state reports.",
        "agent / team / site.",
        "Supervisor/WFM manager. Five9 exposes it as a report column any "
        "reporting user can add.",
        "On Dialpad this lives in Dialpad WFM, an \"Optional Add-on\" on all "
        "three Support tiers. Five9 bundles WEM \"on a named-basis\" with "
        "vendor choice of Five9, Verint or Calabrio - price NOT PUBLISHED. "
        "Genesys pricing NOT PUBLISHED.",
        "Individual-performance data; same governance as occupancy.",
        "Consumes agent state + schedule. Feeds shrinkage and capacity "
        "planning.",
        "No metric named Utilization exists in the performance-view column "
        "reference or the glossary. Genesys covers this ground through "
        "Workforce Management adherence and shrinkage instead. NOT DOCUMENTED "
        "as a named Genesys Cloud metric. [GEN-COLS - absent; GEN-GLOS - "
        "absent]",
        "No Utilization metric in the analytics glossary or the Agent "
        "Productivity Report. Dialpad WFM covers adjacent ground with Planned "
        "Occupancy and Closed per Queue Hour. NOT DOCUMENTED as a named "
        "Dialpad metric. [DP-GLOS, DP-APR, DP-WFM - absent]",
        "\"The utilization is calculated using the login time minus 'Wait' and "
        "'Not ready' times.\" Worked example: \"Login Time - Wait Time and Not "
        "Ready Time = Total X number of Calls = TOTAL UTILIZATION\". Shipped as "
        "a column on the Agent Occupancy report. [F9 OneVue Agent Occupancy "
        "(2025); F9-KB000017554]",
        "Only Five9 of the three ships a named Utilization metric, and like its "
        "Occupancy it is a duration rather than a percentage. Genesys and "
        "Dialpad both leave the concept to their WFM products. The industry "
        "definition is a percentage over the paid shift - \"utilization uses "
        "the full paid shift as its base line, whereas occupancy uses only the "
        "time an agent is logged in and available\" - and neither vendor "
        "formula matches it. Anyone asking for 'utilization' should be asked "
        "which of the three they mean.",
        "Do not ship a metric called Utilization until a schedule exists to "
        "divide by. When it does: Utilization % = (interacting + wrap-up + "
        "scheduled non-queue productive time) / scheduled paid time x 100. "
        "Until then, publishing occupancy alone is the honest choice.",
        "GEN-COLS (absent); DP-GLOS/DP-APR/DP-WFM (absent); F9 OneVue Agent "
        "Occupancy (2025); F9-KB000017554; ICMI p.42; RingCentral metrics "
        "reference",
        "High on Five9. High that Genesys and Dialpad do not name it; medium "
        "that no equivalent exists under another name in their WFM products.",
    ],
    # ---------------------------------------------------------- Adherence ---
    [
        A,
        "Agent Adherence",
        "How closely an agent stuck to the schedule they were given - being on "
        "queue when they were meant to be.",
        "historical + real-time",
        "Compares the agent's actual state timeline against the WFM schedule, "
        "activity by activity, and expresses the overlap as a percentage. "
        "Requires published schedules; without them the metric cannot exist.",
        "Adherence % = time in adherence / time scheduled x 100 (Dialpad, "
        "explicit). Genesys exposes a real-time adherence STATUS (In "
        "Adherence, Out of Adherence, Unscheduled, Ignored, Unknown) plus a "
        "historical adherence view. Time basis: per shift or per interval.",
        "Per agent, per interval, per activity. Genesys shows adherence live "
        "on Queues Agents Detail ('always shows current, real-time data, even "
        "if you use the date filter').",
        "WFM store retention; exported through WFM reporting and, on Genesys, "
        "the WFM adherence API.",
        "agent / team / management unit / business unit.",
        "WFM manager and supervisor. Not agent-configurable.",
        "Genesys: part of Workforce Management, price NOT PUBLISHED. Dialpad: "
        "\"Dialpad WFM\" is an \"Optional Add-on\" on Essentials, Advanced and "
        "Premium alike - price NOT PUBLISHED on the pricing page, \"Contact "
        "your Customer Success Manager\". Five9: WEM named-basis add-on, price "
        "NOT PUBLISHED.",
        "Individual-performance data, frequently used in disciplinary "
        "processes; scope it tightly and log access.",
        "Consumes schedules + agent state timeline. Feeds shrinkage, "
        "forecasting accuracy and coaching.",
        "Real-time column: \"The current adherence status of the user, "
        "including In Adherence, Out of Adherence, Unscheduled, Ignored, or "
        "Unknown\", with \"Adherence Duration: The amount of time... of the "
        "adherence exception\". A separate historical adherence view exists. No "
        "percentage formula is published in the column reference - PERCENTAGE "
        "FORMULA IMPLIED. [GEN-COLS; article Navigate the historical adherence "
        "view]",
        "\"Adherence represents the percentage of an agent's scheduled time "
        "that they spent correctly following their schedule... Adherence is "
        "calculated by subtracting the time in adherence from the time "
        "scheduled, and multiplying by 100 to produce a percentage\", with the "
        "figure stated as \"Adherence % = (time in adherence / time scheduled) "
        "x 100\" and a worked example: 6.5 h in adherence / 8 h scheduled = "
        "81.25%. \"Dialpad WFM calculates adherence using real activity data "
        "from connected customer service platforms.\" [DP-WFM]",
        "Adherence is delivered through Five9 WFM / Verint, not through VCC "
        "reporting; the Verint \"Adherence Summary Report\" is referenced in "
        "the knowledge base. No formula published in the VCC data-source "
        "reference. NOT DOCUMENTED in the core reporting dictionary. [F9-DS - "
        "absent; F9 KB \"Verint | Running the Adherence Summary Report\"]",
        "Only Dialpad publishes the arithmetic, and its own prose contradicts "
        "its formula (the text says 'subtracting', the formula divides - the "
        "worked example confirms division is correct). Genesys publishes the "
        "status vocabulary but not the percentage. Five9 does not own the "
        "metric at all; it belongs to the WEM vendor you chose, which means two "
        "Five9 customers can compute adherence differently. ICMI canonical: "
        "\"Time during agents' shifts spent logged on, handling contacts, in "
        "after contact work, available waiting for a contact, or outbound "
        "contacts compared to scheduled log on time\" - note ICMI counts "
        "available-waiting as adherent, which is the point most in-house "
        "implementations get wrong. [ICMI p.41]",
        "Adherence % = seconds where actual state matches scheduled activity / "
        "scheduled seconds x 100, counting available-and-waiting as adherent "
        "per ICMI. Blocked until schedules exist - our report catalog already "
        "declares this honestly ('No workforce-management schedules exist to "
        "measure adherence against') and that is the right behaviour until then.",
        "GEN-COLS; Genesys 'Navigate the historical adherence view'; DP-WFM; "
        "F9-DS (absent); F9 KB Verint adherence; ICMI p.41",
        "High for Dialpad. Medium for Genesys (status documented, percentage "
        "not). Medium for Five9 - it is WEM-vendor dependent and the vendor "
        "formula is outside Five9's own documentation.",
    ],
    # ------------------------------------------------------------- Offered ---
    [
        A,
        "Offered (count)",
        "How many calls the queue was asked to handle. The denominator for "
        "most other queue percentages.",
        "historical + real-time",
        "Incremented when an interaction is routed into the queue. Everything "
        "that is offered must end up as answered, abandoned or flowed out.",
        "Count. Genesys identity: Offered = Answered + Abandoned + Flow-out. "
        "Time basis: interval of queue entry.",
        "Per queue, per interval, per DNIS, per campaign. Real-time and "
        "historical.",
        "Aggregate-store retention; standard exports.",
        "company / division / queue / DNIS / campaign / interval.",
        "Supervisor/admin analytics read.",
        "Not an add-on.",
        "No PII.",
        "The denominator of Abandon %, Answer %, Flow-out % and service level "
        "(when configured that way).",
        "\"The number of interactions routed into the queue for an agent to "
        "answer. Offered interactions are either answered, abandoned, or "
        "flow-out interactions.\" API metric nOffered. [GEN-GLOS offered; "
        "GEN-COLS; GEN-API]",
        "No metric named Offered. Dialpad's equivalent set is Answered Calls, "
        "Missed Calls, Abandoned, Unanswered Transferred and Voicemails, "
        "reported as separate counts with no published identity between them. "
        "NOT DOCUMENTED as a single offered count. [DP-GLOS]",
        "Reported as CALLS on the ACD Queue and Call Log data sources with "
        "per-call flags (ABANDONED, ACCEPTED, SERVICE LEVEL). No metric named "
        "Offered. NOT DOCUMENTED under that name. [F9-DS]",
        "Only Genesys names an Offered count and publishes the identity that "
        "makes it auditable. Dialpad and Five9 both leave you to build the "
        "denominator from component counts, which is exactly where two people "
        "reading the same export get different abandon rates. The presence of "
        "flow-outs in the Genesys denominator - and their absence from the ICMI "
        "denominator - is the substantive difference to carry forward.",
        "Publish Offered explicitly, with the identity Offered = Answered + "
        "Abandoned + Flow-out printed on the report, and reconcile it every "
        "time. Our summarise() already emits `offered`, `counted`, `handled` "
        "and `abandoned` but does not carry a flow-out bucket, so the identity "
        "does not currently close.",
        "GEN-GLOS offered; GEN-COLS; GEN-API; DP-GLOS (absent); F9-DS (absent)",
        "High.",
    ],
    # ------------------------------------------------------------ Answered ---
    [
        A,
        "Answered (count)",
        "How many queued calls an agent actually picked up.",
        "historical + real-time",
        "Incremented when an agent is the first party to connect to the "
        "interaction. Transfers to a second agent do not increment it again for "
        "the same queue.",
        "Count. Answer % = (Answered / Offered) x 100 (Genesys). Time basis: "
        "interval of answer.",
        "Per queue, per agent, per interval. Real-time and historical.",
        "Aggregate-store retention; standard exports.",
        "queue / agent / DNIS / campaign.",
        "Supervisor/admin analytics read.",
        "Not an add-on.",
        "No PII.",
        "Numerator of Answer % and, within a target, of service level.",
        "\"A measurement of the number of assigned ACD interactions answered by "
        "an agent in a given period. Answered increments when the agent is the "
        "first to connect to the interaction.\" \"Answer %: The percentage of "
        "offered interactions that an agent answered. Calculated by: (Answered "
        "/ Offered) * 100\". API metric nAnswered/tAnswered. [GEN-GLOS "
        "answered; GEN-COLS; GEN-API]",
        "\"Answered Calls: Inbound calls connected to a Dialpad user. Even if "
        "the caller is routed from an IVR menu to a user, as long as they "
        "answer the call, it is considered an answered call.\" Also \"Handled "
        "Calls: All calls (with the available filters) that connected an agent "
        "to a caller\" - a broader set that includes outbound and callbacks. "
        "[DP-GLOS]",
        "ACCEPTED: \"Flag indicating if an agent accepted the call or "
        "voicemail. 0 = Not accepted.\" Answered volume is derived by counting "
        "calls with talk time or with ACCEPTED = 1 in the Call Log. [F9-DS "
        "ACCEPTED]",
        "Genesys's 'first to connect' rule is the precise one and is what makes "
        "its Answered count non-double-counting across transfers. Dialpad's "
        "definition covers IVR-routed calls explicitly, which matters because "
        "many platforms lose those. Five9 exposes a per-call boolean and leaves "
        "the count to the report. The practical trap is Dialpad's separate "
        "'Handled Calls', which includes outbound and callbacks and is not the "
        "same denominator as Answered.",
        "Answered = count of queue interactions where an agent was the first "
        "party to connect, one increment per interaction per queue. Keep "
        "Answered (inbound queue) and Handled (all interactions incl. outbound) "
        "as two clearly separated columns.",
        "GEN-GLOS answered; GEN-COLS; GEN-API; DP-GLOS; F9-DS ACCEPTED",
        "High.",
    ],
    # ------------------------------------------------------------- Handled ---
    [
        A,
        "Handled (count)",
        "How many interactions an agent finished, counting outbound and "
        "non-queue work too.",
        "historical",
        "Increments at the END of the interaction, after wrap-up, which is why "
        "Handled and Answered can disagree at an interval boundary.",
        "Count. Time basis: the interval in which the interaction ENDS and ACW "
        "completes - not the interval it started.",
        "Per agent, per queue, per campaign, per interval.",
        "Aggregate-store retention; standard exports.",
        "agent / queue / campaign / media type.",
        "Supervisor/admin analytics read; agent sees own.",
        "Not an add-on.",
        "No PII.",
        "Denominator of AHT and of Avg ACW Handled.",
        "\"The total number of ACD and non-ACD interactions that agents were "
        "involved in for the selected media type. Handle increments in the "
        "interval in which the interaction ends, after the agent completes any "
        "after call work and completes the interaction.\" [GEN-COLS]",
        "\"Handled Calls: All calls (with the available filters) that connected "
        "an agent to a caller\", with an explicit filter list covering inbound, "
        "outbound, callbacks initiated, successful/unsuccessful callback, "
        "answered, manual transfer, business hours and out of business hours. "
        "[DP-GLOS]",
        "HANDLE TIME exists per call but no distinct Handled count is defined; "
        "handled volume is the count of Call Log rows with a handle time. "
        "\"Handle time displays only for calls that were handled by an agent; "
        "otherwise this column displays '-'\". NOT DOCUMENTED as a named count. "
        "[F9-DS]",
        "The interval-stamping rule is the thing that catches people out: "
        "Genesys states plainly that a long call is reported entirely in the "
        "interval in which it ended, so an hourly Offered and an hourly Handled "
        "will not tie for the same hour. Dialpad's Handled deliberately mixes "
        "inbound, outbound and callbacks; Genesys's mixes ACD and non-ACD. "
        "Neither is wrong, but they are not the same set, and Five9 does not "
        "name the concept at all.",
        "Handled = count of interactions the agent completed (including "
        "outbound and non-queue), stamped to the interval of completion. Print "
        "the stamping rule on the report so Offered and Handled not tying per "
        "interval reads as expected rather than as a bug.",
        "GEN-COLS; DP-GLOS; F9-DS (absent)",
        "High.",
    ],
    # ------------------------------------------------------- Transfer rate ---
    [
        A,
        "Transfer Rate",
        "How often agents pass a call on rather than finishing it themselves.",
        "historical",
        "Counted from transfer events on the interaction. Blind and warm "
        "(consult) transfers are usually counted separately because they mean "
        "different things.",
        "Numerator: interactions transferred by the agent. Denominator: "
        "interactions the agent answered. Genesys credits the transfer to the "
        "queue in which the agent ANSWERED, not the destination queue.",
        "Per agent, per queue, per interval.",
        "Aggregate-store retention; standard exports.",
        "agent / queue / transfer type / destination.",
        "Supervisor/admin analytics read.",
        "Not an add-on.",
        "No PII in the count; the destination can reveal org structure.",
        "Often paired with FCR and QM scores. Consumes transfer events.",
        "Component metrics, not a single rate: \"Blind Transfer: The number of "
        "interactions an agent answered in one queue and then blind "
        "transferred. A blind transfer counts for the queue in which an agent "
        "answers the interaction\"; \"Blind Transfer %: The percentage of "
        "interactions an agent answered in one queue and then blind "
        "transferred\"; consult transfers counted separately (nConsult, "
        "nConsultTransferred). API metrics nTransferred, nBlindTransferred, "
        "nConsultTransferred. A \"Transfer Rate\" appears as a Channel Insights "
        "dashboard metric and as a custom-column sample formula, i.e. it is "
        "composed by the customer. [GEN-COLS; GEN-API]",
        "\"Unanswered Transferred: Calls that were transferred and unanswered\", "
        "broken into five categories - Router Transfer (by area code), Auto "
        "Transfer (to another office/CC/department/geo router/team member/room "
        "phone), Forward Transfer (desk phone to another number), DTMF Transfer "
        "(via automated response menu) and Scripted IVR Transfer. \"Before "
        "August 12, 2022, Unanswered Transferred was referred to as "
        "Forwarded.\" No transfer-rate percentage published - FORMULA NOT "
        "DOCUMENTED. [DP-GLOS; DP-KEY]",
        "\"TRANSFERS: Indicates whether the Five9 interaction was transferred... "
        "Value is 1 if a transfer occurred, otherwise -. Skill queue to agent: "
        "In ACD Queue report, a call routed from a Skill queue to an agent is "
        "counted as a transfer (Transfer = 1).\" Also a \"Transfers % of "
        "group\" column on Agent Calls Extended Percent. [F9-DS TRANSFERS; "
        "F9-KB000020525]",
        "Five9 carries a real trap: in the ACD Queue report an ordinary "
        "skill-queue-to-agent delivery is flagged as a transfer, so a naive "
        "transfer rate off that data source approaches 100%. Dialpad only "
        "reports transfers that went UNANSWERED and classifies them by "
        "mechanism, so it cannot answer 'how often do agents hand off' at all. "
        "Genesys is the only one that separates blind from consult and states "
        "which queue gets the credit. None of the three ships a single named "
        "Transfer Rate as a first-class metric; all three expect you to compose "
        "it. No ICMI canonical.",
        "Transfer Rate % = (blind transfers + consult transfers completed by "
        "the agent) / interactions answered by that agent x 100, credited to "
        "the answering queue, with blind and consult also published separately. "
        "Exclude system routing hops from the numerator - explicitly, so we do "
        "not reproduce the Five9 trap.",
        "GEN-COLS; GEN-API; DP-GLOS; DP-KEY; F9-DS TRANSFERS; F9-KB000020525",
        "High on the components. Medium that no vendor ships a canonical "
        "single transfer rate - Genesys composes one in Channel Insights whose "
        "formula is not published.",
    ],
    # --------------------------------------------------------------- FCR ---
    [
        A,
        "First Contact Resolution (FCR)",
        "The share of customers whose problem was sorted on the first try, with "
        "no call-back needed.",
        "historical",
        "Cannot be derived from call events alone - something has to declare "
        "the contact resolved. In practice: an agent-set flag, a survey answer, "
        "a repeat-contact window, or an external system feeding a metric back "
        "in.",
        "Numerator: contacts resolved on the initial contact. Denominator: "
        "total contacts. The inclusion rule (what window counts as a repeat, "
        "who declares resolution) is the whole metric and no vendor fixes it.",
        "Per queue, per agent, per interval; usually daily or monthly rather "
        "than intraday.",
        "Depends on the source: survey store, QM store, or an external metric "
        "feed. Exported with the owning module.",
        "queue / agent / topic / wrap-up code.",
        "Supervisor/admin; on Genesys the external-metric route needs "
        "permission to configure performance scorecards.",
        "Genesys: available through performance scorecards / external metrics - "
        "part of Gamification and WEM, price NOT PUBLISHED. Dialpad: an agent "
        "flag only. Five9: a per-call flag in the base reporting.",
        "If FCR is derived from surveys, the survey response carries customer "
        "PII and free text; treat it as customer data.",
        "Consumes dispositions, surveys or repeat-contact detection. Feeds "
        "scorecards and coaching.",
        "Not a native computed metric. Genesys supports it via \"Configure "
        "external metrics for performance scorecards\" - the customer pushes an "
        "FCR value in from outside. FORMULA NOT DOCUMENTED because Genesys does "
        "not compute it. [Genesys article 'Configure external metrics for "
        "performance scorecards']",
        "Not present in the analytics glossary. Dialpad's nearest equivalents "
        "are CSAT (\"Positive CSAT responses (4 & 5s) / all CSAT responses\") "
        "and dispositions. NOT DOCUMENTED. [DP-GLOS]",
        "\"FIRST CALL RESOLUTION: Whether the call was set to First Call "
        "Resolution. Used in reports and in the dashboard.\" A per-call boolean "
        "someone has to set; Five9 does not define who sets it or on what rule. "
        "RATE FORMULA IMPLIED. [F9-DS FIRST CALL RESOLUTION]",
        "None of the three computes FCR. Five9 gives you a flag, Genesys gives "
        "you a pipe to push someone else's number in, Dialpad gives you "
        "nothing. That is the honest state of the market and it is worth saying "
        "plainly rather than promising an FCR report. ICMI canonical: "
        "\"Contacts resolved upon initial contact / total contacts\", sourced "
        "from \"Customer surveys, Quality Monitoring, Contact tracking reports, "
        "CRM, manual reports\", with the warning \"Benchmark with caution, as "
        "FCR measures vary widely\". [ICMI p.52]",
        "Ship FCR as repeat-contact-based, which is the only version we can "
        "compute without surveys: FCR % = 1 - (contacts from the same ANI to "
        "the same queue within N days / total contacts) x 100, with N a "
        "published setting defaulting to 7 days. Our Repeat Callers report is "
        "already the raw material for this.",
        "Genesys 'Configure external metrics for performance scorecards'; "
        "DP-GLOS (absent); F9-DS FIRST CALL RESOLUTION; ICMI p.52",
        "High that none of the three computes it. Medium on the exact Genesys "
        "external-metric mechanics.",
    ],
    # ================================ OUTBOUND / CAMPAIGN ==================
    [
        A,
        "Contact Rate (outbound)",
        "Of the records dialled, how many reached a person at all.",
        "historical",
        "Derived from call-analysis outcomes on the dial: live voice vs "
        "answering machine vs busy vs no answer. Requires answering-machine "
        "detection to be meaningful.",
        "Numerator: dials that reached a live person. Denominator: dials "
        "attempted (Genesys uses calls DIALED). Excludes non-live endpoints "
        "(machine, busy, SIT, no answer) from the numerator. Time basis: per "
        "campaign, per interval.",
        "Per campaign, per list, per agent, per interval. Genesys updates the "
        "campaign overview in real time \"whenever a value changes\".",
        "Aggregate-store retention; exported with campaign reporting.",
        "campaign / contact list / agent / interval.",
        "Genesys needs Outbound > Campaign > View plus Analytics > "
        "conversationAggregate > View. Dialpad: CC admin or supervisor with "
        "analytics.",
        "Not an add-on, but the dialer itself is: Dialpad Sell is a separate "
        "product line ($39/$95/$150 per user per month annual, 2026-09-08); "
        "Five9 includes the dialer in every bundle per its own footnote.",
        "No PII in the rate; the underlying attempt records carry contact PII "
        "and DNC status.",
        "Consumes call analysis / AMD. Feeds pacing, list strategy and the "
        "campaign progress indicator.",
        "\"Connect Rate: The total number of calls detected as live voice "
        "divided by the total number of calls dialed, expressed as a "
        "percentage.\" Genesys names this Connect Rate and does not ship a "
        "separate Contact Rate; \"historical contact rate\" is named as an "
        "INPUT to the predictive algorithm but is not published as a reportable "
        "metric. [GEN-OCD; Genesys 'Create predictive dialing campaign']",
        "\"Answer rate\" is listed as a Power Dialer key metric alongside Total "
        "calls, Connected calls, Voicemail rate and Unconnected calls (no "
        "answer, busy, failed). No formula published for any of them - FORMULA "
        "NOT DOCUMENTED. [DP-DIALER]",
        "Defined through the Campaign Activity report, which publishes both a "
        "contact definition and a rate: \"Contacted: When Talk Time is greater "
        "than zero\", reported alongside \"Calls\", \"Calls per hour\", "
        "\"Contacted per hour\" and \"Campaign Login Time\". The campaign "
        "guide adds that the dialer ignores \"unreachable numbers, such as "
        "those with busy signals, operator intercepts, no-answers, and "
        "do-not-call numbers\". [F9 Campaign Reports - Campaign Activity; "
        "F9-CAG]",
        "Genesys collapses contact rate and connect rate into one published "
        "metric (live voice / dialed). Five9 defines a contact behaviourally - "
        "talk time greater than zero - which means a call answered by a human "
        "who says nothing and hangs up still counts, and a call reaching an "
        "answering machine that the agent talks over counts too. Dialpad names "
        "an Answer rate with no formula at all. The industry distinction worth "
        "preserving - and which none of the three preserves - is that Contact "
        "Rate counts reaching ANY human, while Connect Rate counts reaching a "
        "human AND joining them to an agent; conflating them hides dropped "
        "connections.",
        "Publish both, separately: Contact Rate % = dials answered by a live "
        "person / dials attempted x 100, and Connect Rate % = calls joined to "
        "an agent / dials attempted x 100. The gap between them is the "
        "abandon/drop problem and should be visible.",
        "GEN-OCD; Genesys 'Create predictive dialing campaign'; DP-DIALER; "
        "F9 Campaign Reports - Campaign Activity; F9-CAG; F9-DS",
        "High for Genesys and Five9. Low for Dialpad - names an Answer rate "
        "without publishing arithmetic.",
    ],
    [
        A,
        "Connect Rate (outbound)",
        "Of the records dialled, how many ended up talking to one of our "
        "agents.",
        "real-time + historical",
        "Counted when the answered call is successfully joined to an agent. On "
        "a predictive dialer this is materially lower than contact rate, and "
        "the difference is the abandoned calls.",
        "Numerator: campaign-connected conversations. Denominator: campaign "
        "attempts in the interval. Time basis: per interval, per campaign.",
        "Per campaign, per interval. Real-time on the Genesys campaign "
        "overview.",
        "Aggregate-store retention; campaign exports.",
        "campaign / contact list / interval.",
        "As Contact Rate.",
        "As Contact Rate.",
        "No PII in the rate.",
        "Consumes dial + agent-connect events. Feeds pacing and abandon-rate "
        "management.",
        "Two published metrics. Campaign overview: \"Connect Rate: The total "
        "number of calls detected as live voice divided by the total number of "
        "calls dialed\". Performance column: \"Campaign connect rate: The total "
        "number of outbound campaign-connected conversations divided by the "
        "total number of campaign attempts for the selected interval.\" API "
        "metrics nOutboundConnected / nOutboundAttempted. [GEN-OCD; GEN-COLS; "
        "GEN-API]",
        "\"Connected calls\" is listed as a Power Dialer key metric; \"Outbound "
        "Connected Call: All outbound calls that were picked up - this does not "
        "include system-initiated callbacks.\" No rate formula - FORMULA "
        "IMPLIED. [DP-DIALER; DP-GLOS]",
        "Live connects are a first-class concept - they are the denominator "
        "half of Five9's abandon rate: \"Live Connects - Total Number of Live "
        "Connects\". No published connect-rate percentage. RATE FORMULA "
        "IMPLIED. [F9-KB000016569]",
        "Genesys ships two different connect rates under nearly the same name, "
        "with different denominators (calls dialed vs campaign attempts) - "
        "reading the campaign overview tile and the performance column as the "
        "same number is a mistake the documentation invites. Dialpad's "
        "exclusion of system-initiated callbacks from Outbound Connected is a "
        "real definitional choice worth copying. Five9 uses live connects only "
        "as an abandon-rate input.",
        "Connect Rate % = calls joined to an agent / dial attempts x 100 per "
        "interval, with 'attempt' defined once and used identically in Contact "
        "Rate, Connect Rate and Attempts per Record. Exclude system-initiated "
        "callbacks from both numerator and denominator, as Dialpad does.",
        "GEN-OCD; GEN-COLS; GEN-API; DP-DIALER; DP-GLOS; F9-KB000016569",
        "High for Genesys. Medium for Dialpad/Five9.",
    ],
    [
        A,
        "Right-Party Contact (RPC)",
        "Of the people reached, how many were the person we were actually "
        "trying to reach - the metric collections and sales teams live on.",
        "historical",
        "Cannot be detected by the switch. It is always a disposition the agent "
        "picks, mapped to an outcome category, then counted.",
        "Numerator: attempts dispositioned as right-party contact. "
        "Denominator: contacts reached (or attempts, depending on the "
        "convention chosen). Entirely dependent on the disposition taxonomy.",
        "Per campaign, per list, per agent, per interval.",
        "Follows disposition/wrap-up retention; exported with campaign and "
        "wrap-up reports.",
        "campaign / list / agent / disposition.",
        "Supervisor/admin analytics read; disposition taxonomy is an admin "
        "configuration.",
        "Not separately charged; the dialer that produces it is.",
        "The disposition itself can be a business record about an identified "
        "person - in collections it is regulated data.",
        "Consumes dispositions/wrap-up codes. Feeds list strategy, agent "
        "scorecards and conversion.",
        "No metric named Right-Party Contact. Genesys provides the machinery - "
        "wrap-up codes mapped to \"Business Success, Business Failure, and "
        "Business Neutral categories, for the campaign\" - and leaves RPC to be "
        "defined as a wrap-up code. NOT DOCUMENTED as a named metric. [GEN-OCD; "
        "GEN-COLS Business Categories]",
        "Not present. \"Dispositions by type\" is a Power Dialer metric and "
        "\"not interested vs wrong number\" is given as an example question the "
        "report can answer, but RPC is not named. NOT DOCUMENTED. [DP-DIALER]",
        "Not present as a named metric; Five9 supplies custom dispositions and "
        "an Agent Disposition Summary report to count them. NOT DOCUMENTED. "
        "[F9-KB000020525; F9 'Adding Custom Dispositions']",
        "None of the three ships RPC. All three ship the disposition machinery "
        "you would build it from, and Genesys goes furthest by giving "
        "dispositions a success/failure/neutral category so the numerator is "
        "structural rather than a name-matching convention. That category model "
        "is the piece worth taking.",
        "Add an outcome CATEGORY to every disposition (success / failure / "
        "neutral / right-party / wrong-party / no-contact), then RPC % = "
        "attempts dispositioned right-party / attempts that reached a live "
        "person x 100. Defining the category on the disposition, not in the "
        "report, is what makes this survive someone renaming a disposition.",
        "GEN-OCD; GEN-COLS; DP-DIALER; F9-KB000020525",
        "High that none of the three documents RPC. High on the Genesys "
        "category mechanism.",
    ],
    [
        A,
        "List Penetration %",
        "How far through the calling list the campaign has got.",
        "real-time",
        "A progress measure over the contact list, not over calls. The subtlety "
        "is which records are considered callable at all.",
        "Numerator: contact records completed. Denominator: contact records "
        "with callable numbers. Genesys excludes from the denominator: "
        "\"contacts without a number on a DNC list, wrap-up mapping applied, "
        "and attempt limits or rules set\". Time basis: cumulative for the "
        "campaign run.",
        "Per campaign, per contact list. Real-time indicator.",
        "Campaign state, not an interval series; not normally exported as a "
        "time series.",
        "campaign / contact list.",
        "Outbound admin / campaign supervisor.",
        "Not an add-on.",
        "No PII in the percentage.",
        "Consumes the contact list and attempt/DNC state. Feeds campaign "
        "completion and recycling decisions.",
        "\"The green campaign progress indicator shows the dialing mode and the "
        "percentage of contact records with callable numbers completed on the "
        "active campaign. Contact records with callable numbers excludes: "
        "contacts without a number on a DNC list, wrap-up mapping applied, and "
        "attempt limits or rules set.\" Warns the figure can go DOWN: "
        "\"numberOfContactsCalled statistic decreases when the time for a "
        "recall or rule schedule call is due\". [GEN-OCD]",
        "Not documented as a metric. NOT DOCUMENTED. [DP-DIALER]",
        "The word carries TWO meanings in Five9. (1) A standard report: \"List "
        "Penetration - Displays the monthly number and percentage of dialed "
        "records for each campaign and list\", built from Campaign, Contacted, "
        "Dial attempts, Dialed records, Final, List name and List records. (2) "
        "A dialing MODE: \"In List Penetration dialing, the main purpose is "
        "process the list quickly by dialing the... number 1... number 2... "
        "number 3, etc. List Penetration is the default dialing mode.\" The "
        "report is monthly-grained, not live. [F9 List Reports - List "
        "Penetration; F9-CAG p.87-90]",
        "Genesys and Five9 both publish a percentage but at opposite ends of "
        "the latency scale: Genesys is a live campaign progress indicator, "
        "Five9 is a monthly report. Their denominators differ too - Genesys "
        "divides by records with CALLABLE numbers (excluding DNC, wrap-up "
        "mapped and attempt-limited records), Five9 by list records outright, "
        "so a heavily DNC-suppressed list reads as under-worked on Five9 and "
        "complete on Genesys. Five9 additionally uses the same phrase for a "
        "dialing STRATEGY, so the term is ambiguous inside one product; "
        "importing it without qualifying which sense is meant would put a wrong "
        "label on a screen. Genesys's honest warning that the figure can move "
        "backwards has no Five9 equivalent.",
        "List Penetration % = contact records completed / contact records with "
        "at least one callable number x 100, excluding DNC-suppressed records, "
        "records past their attempt limit and records excluded by rules. State "
        "on the screen that it can decrease when recalls come due. Do NOT reuse "
        "the phrase for a dialing strategy.",
        "GEN-OCD; DP-DIALER (absent); F9 List Reports - List Penetration; "
        "F9-CAG",
        "High for Genesys and Five9. High that Dialpad does not document it.",
    ],
    [
        A,
        "Calls per Agent-Hour",
        "How many calls each agent got through per hour on the campaign - the "
        "headline productivity number for outbound.",
        "historical",
        "Attempts or connects divided by agent time logged into the campaign. "
        "Which numerator you pick changes what the number means entirely.",
        "Numerator: calls (attempts, or connects) on the campaign. "
        "Denominator: agent hours logged in to that campaign. Time basis: per "
        "interval or per campaign run.",
        "Per campaign, per agent, per interval.",
        "Aggregate-store retention; campaign exports.",
        "campaign / agent / interval.",
        "Supervisor/admin analytics read.",
        "Not an add-on.",
        "No PII.",
        "Consumes attempts + agent login time. Feeds staffing and pacing "
        "decisions.",
        "Not a named metric. Genesys ships the components (nOutboundAttempted, "
        "nOutboundConnected, agent status durations) and the related pacing "
        "metric \"Adjusted Calls/Agent\". NOT DOCUMENTED as calls per "
        "agent-hour. [GEN-OCD; GEN-API]",
        "Not a named metric. \"Total calls placed by Dialer\" and agent-level "
        "filters exist. Dialpad WFM ships the analogous \"Closed per Queue "
        "Hour... calculated by dividing the number of tickets closed by the "
        "number of hours scheduled for queue activities\" for digital work. NOT "
        "DOCUMENTED for voice. [DP-DIALER; DP-WFM]",
        "Shipped in the Campaign Activity report, which lists \"Calls per "
        "hour\", \"Contacted per hour\" and \"Worksheets per hour\" "
        "alongside \"Campaign Login Time\" - i.e. the rate is per campaign "
        "login hour, not per total login hour. The report \"Displays agent and "
        "campaign, and summary activity in time and percentages for the "
        "selected date range\" and \"You can't customize this report.\" No "
        "arithmetic is published, but the denominator is named - FORMULA "
        "IMPLIED. [F9 Campaign Reports - Campaign Activity]",
        "Five9 is the only one of the three that ships it for voice, and makes "
        "the right denominator choice - Campaign Login Time, so hours spent on "
        "another campaign do not flatter the rate - but publishes no arithmetic "
        "and does not let you customise the report. Genesys ships the "
        "components and the related Adjusted Calls/Agent but not the rate. "
        "Dialpad has the analogous Closed per Queue Hour for digital work "
        "(dividing by SCHEDULED queue hours, which is stricter still) and "
        "nothing for voice. Denominator, in increasing strictness: total login "
        "hours < campaign login hours (Five9) < scheduled queue hours "
        "(Dialpad).",
        "Calls per Agent-Hour = campaign connects / agent hours logged in to "
        "that campaign, published alongside Attempts per Agent-Hour so pacing "
        "and reach are separable. Divide by campaign-logged-in hours, not total "
        "login hours.",
        "GEN-OCD; GEN-API; DP-DIALER; DP-WFM; F9 Campaign Reports - Campaign "
        "Activity; F9-KB000020525",
        "High. Unknown: Five9's exact arithmetic for Calls per hour - the "
        "denominator is named but the formula is not published.",
    ],
    [
        A,
        "Abandoned-Call Rate (dialer / compliance)",
        "The share of people the dialer called, who answered, and then got "
        "silence or a hang-up because no agent was free. This one is regulated.",
        "real-time + historical",
        "The dialer tracks it continuously and throttles itself against a "
        "configured ceiling. Regulators (FCC/FTC in the US, Ofcom in the UK) "
        "set both the ceiling and the measurement window.",
        "Five9: \"Abandoned Calls / (Abandon Calls + Live Connects) X 100\", "
        "current rolling 30 days (US) or 24 hours (UK). Genesys splits it into "
        "True Abandon (customer hung up) and Compliance Abandon (system failed "
        "to connect within the threshold, default 2 s). Excludes non-live "
        "endpoints - answering machine, busy, tri-tone, no answer - from the "
        "calculation.",
        "Per campaign, rolling window; also per interval for reporting. Real "
        "time for the dialer's own throttling.",
        "Aggregate-store retention; a compliance artefact, so retain at least "
        "as long as the regulator's look-back.",
        "campaign / domain / country regime.",
        "Outbound admin sets the ceiling. Supervisors see the rate.",
        "Not an add-on; it is a property of the dialer.",
        "A compliance record. Under-reporting it - which Five9 documents as a "
        "real risk if an IVR script sets a non-Abandon disposition - is a "
        "regulatory exposure, not a reporting nuisance.",
        "Consumes dial + connect + queue-timeout events. Feeds the pacing "
        "algorithm directly: exceeding the ceiling slows dialing.",
        "Two distinct metrics. \"True Abandon: The number of interactions "
        "attempted to route to an available agent, but the contact ended the "
        "call before reaching an agent\"; \"Compliance abandon rate: The "
        "percentage of interactions that did not reach the agent within the "
        "configured compliance abandon threshold compared with the configurable "
        "interactions subject to the compliance abandon rate\". Glossary: "
        "\"For a Compliance Abandon call, the contact answers the call, but the "
        "system does not route the call to an available agent within the "
        "configured Compliance Abandon Threshold (default is two seconds).\" "
        "API metrics nOutboundAbandoned, oServiceTarget. [GEN-COLS; GEN-GLOS "
        "abandoned-call; GEN-API]",
        "Not documented for the Dialer. \"Unconnected calls (such as no answer, "
        "busy, failed)\" is the nearest listed metric, and it is not an abandon "
        "rate. NOT DOCUMENTED. [DP-DIALER]",
        "\"Abandon Call Rate Percentage - Abandoned Calls / (Abandon Calls + "
        "Live Connects) X 100 --> current rolling 30 days\". \"Outbound "
        "campaigns use the rolling 30 days to monitor the abandon rate for US "
        "domains, while for UK domains it uses 24 hours.\" \"FCC and FTC "
        "telemarketing regulations require the abandoned call percentage for a "
        "campaign to 3% or less over 30-day periods. Ofcom uses the last 24 "
        "hour period (midnight to midnight).\" \"custom dispositions aren't "
        "included in the calculation for the Abandoned Call Percentage\". "
        "Non-live endpoints \"are excluded from abandon rate calculations\". A "
        "separate ALTERNATE ABANDONED RATE (2 SECONDS RULE) column exists. "
        "[F9-KB000016569; F9-CAG; F9-DS]",
        "Five9 publishes the exact arithmetic, the window, the regulatory "
        "ceiling and - unusually candid - the way a misconfigured IVR "
        "under-reports it. Genesys splits customer-caused from system-caused "
        "abandonment, which is analytically better but means neither Genesys "
        "number alone is the regulatory one. Dialpad's dialer does not report "
        "abandonment at all, which for a product sold as a sales dialer is the "
        "single largest documentation gap found in this exercise. Note the "
        "denominator: Five9 uses abandons + live connects, NOT dials - using "
        "dials would divide by a much larger number and understate the rate.",
        "Compliance Abandon Rate % = abandoned / (abandoned + live connects) x "
        "100 over a rolling 30 days for US traffic and rolling 24 hours "
        "(midnight-to-midnight) for UK traffic, excluding machine/busy/SIT/no- "
        "answer outcomes, with a hard clamp at 3%. Publish True Abandon "
        "separately. Our platform already enforces a hard 3% clamp with "
        "persistent counters (dialer TCPA work, 2026-09-07) - this row is the "
        "definition that clamp should be documented against.",
        "GEN-COLS; GEN-GLOS abandoned-call; GEN-API; DP-DIALER (absent); "
        "F9-KB000016569; F9-CAG; F9-DS",
        "High.",
    ],
    [
        A,
        "Average Pacing Ratio",
        "How many numbers the dialer rings for each free agent. Turn it up and "
        "you get more conversations and more abandoned calls.",
        "real-time",
        "The dialer's own control variable. It is adjusted continuously against "
        "the abandon-rate ceiling, so it is an output of compliance as much as "
        "an input to productivity.",
        "Calls launched per available agent. Genesys publishes \"Adjusted "
        "Calls/Agent: The ratio of the target abandon rate setting and the "
        "current abandon rate for the campaign\" - i.e. a ratio of rates, not "
        "of calls. Five9's Power mode uses a configured Call to Agent Ratio "
        "that the system reduces when the abandon ceiling is breached.",
        "Per campaign, live. Not normally a historical series.",
        "Campaign state; not retained as an interval series by default.",
        "campaign.",
        "Outbound admin configures; supervisor observes.",
        "Not an add-on.",
        "No PII. It is the lever that produces regulatory abandonment, so "
        "changes to it should be in the audit log.",
        "Consumes agent availability + abandon rate. Feeds dial launch "
        "decisions and, indirectly, the abandon rate.",
        "\"Adjusted Calls/Agent: The ratio of the target abandon rate setting "
        "and the current abandon rate for the campaign.\" Also \"Idle Agents\" "
        "and \"Effective Idle Agents: The portion of idle agents that are "
        "dedicated to this campaign\", and \"Outbound Lines\" governed by a Max "
        "Line Utilization setting. Predictive mode \"uses input such as average "
        "handle time, after-call time, idle time, the stage setting on the "
        "agent script, and historical contact rate\". [GEN-OCD; Genesys 'Create "
        "predictive dialing campaign']",
        "Not documented. NOT DOCUMENTED. [DP-DIALER]",
        "\"For Power Mode, this setting works with Call to Agent Ratio by "
        "dialing fewer numbers at a time if the abandoned call percentage "
        "exceeds the Max Abandoned Call Percentage you select... the dialing "
        "algorithms will try to gradually slow down dialing.\" Predictive mode "
        "\"uses a patented stage-based algorithm\" and Five9 recommends \"at "
        "least 15 agents\" for accuracy (10-15 for progressive). [F9-CAG]",
        "Genesys's Adjusted Calls/Agent is not a pacing ratio in the ordinary "
        "sense at all - it is target abandon rate over actual abandon rate, and "
        "reading it as calls-per-agent would be wrong. Five9 exposes a "
        "configured ratio that the system overrides downward. Both make the "
        "same design choice worth copying: pacing is subordinate to the abandon "
        "ceiling, not the other way round. Both also warn the predictive "
        "algorithm needs 10-15+ agents to work, which is the honest limit "
        "small centres should be told about.",
        "Publish Pacing Ratio = calls launched / available agents on the "
        "campaign, as a live tile, next to the current abandon rate and the "
        "ceiling, so the trade-off is visible on one screen. Log every change "
        "to the configured ceiling with who made it.",
        "GEN-OCD; Genesys 'Create predictive dialing campaign'; DP-DIALER "
        "(absent); F9-CAG",
        "High for Genesys/Five9. High that Dialpad does not document it.",
    ],
    [
        A,
        "Conversion Rate (outbound)",
        "How many calls turned into the outcome the campaign existed for - a "
        "sale, an appointment, a payment.",
        "historical",
        "Always disposition- or outcome-driven; the platform cannot know what "
        "success means. Genesys is the only one of the three that makes success "
        "a structural property of the disposition.",
        "Numerator: attempts with a success-category outcome. Denominator: "
        "attempts, or contacts reached - state which. Time basis: per campaign "
        "or per interval.",
        "Per campaign, per list, per agent, per interval.",
        "Follows disposition/outcome retention; campaign exports.",
        "campaign / list / agent / disposition.",
        "Supervisor/admin analytics read; outcome categories are admin "
        "configuration.",
        "Not an add-on.",
        "Business-sensitive outcome data attached to an identified person.",
        "Consumes wrap-up codes / dispositions. Feeds list strategy and agent "
        "scorecards.",
        "Delivered through wrap-up categories rather than a named rate: "
        "\"Business Categories: The counts for the wrap-up codes that map to "
        "Business Success, Business Failure, and Business Neutral categories, "
        "for the campaign.\" A separate flow-Outcome model exists with "
        "\"Attempts: The number of times that an outcome occurred\" and the "
        "rule that \"Outcomes that are incomplete automatically have a failure "
        "result\". RATE FORMULA IMPLIED. [GEN-OCD; GEN-COLS]",
        "\"Which lists or campaigns have the highest answer and conversion "
        "rates?\" is given as a question the Dialer report answers, and "
        "\"Dispositions by type\" is a listed metric, but no conversion-rate "
        "formula is published. FORMULA NOT DOCUMENTED. [DP-DIALER]",
        "Delivered through custom dispositions and the Agent Disposition "
        "Summary / Agent Disposition Summary Percent reports (\"number or "
        "percentage of calls assigned to each disposition\"). No named "
        "conversion rate. NOT DOCUMENTED. [F9-KB000020525]",
        "Same pattern as RPC: everyone gives you dispositions, nobody gives you "
        "the rate. Genesys's success/failure/neutral mapping and its "
        "incomplete-outcomes-are-failures rule are the two design decisions "
        "worth taking, because both stop the numerator quietly drifting as "
        "people add dispositions.",
        "Conversion Rate % = attempts with a success-category disposition / "
        "attempts that reached a live person x 100. Categorise dispositions at "
        "creation time and treat an unfinished outcome as a failure, as Genesys "
        "does. Publish the denominator choice on the report.",
        "GEN-OCD; GEN-COLS; DP-DIALER; F9-KB000020525",
        "Medium-high. No vendor publishes a conversion formula; the mechanism "
        "each provides is documented.",
    ],
    [
        A,
        "Attempts per Record",
        "How many times we rang the same person before giving up.",
        "historical",
        "Counted against the contact record, not the call. Capped by attempt "
        "limits, which are themselves a compliance control in several "
        "jurisdictions.",
        "Numerator: dial attempts against the record. Denominator: 1 record "
        "(reported as a mean across the list). Attempt limits configured per "
        "campaign or per list cap the numerator. Time basis: cumulative over "
        "the campaign run or the limit's reset period.",
        "Per contact record, per list, per campaign.",
        "Held on the contact record; exported with contact-list exports rather "
        "than analytics.",
        "campaign / contact list / record.",
        "Outbound admin.",
        "Not an add-on.",
        "Attempt history against an identified person; regulated in "
        "collections and telemarketing contexts.",
        "Consumes dial events. Feeds attempt limits, recycling rules and list "
        "penetration (records past their limit leave the callable denominator).",
        "Attempt limits are a first-class configuration and their effect is "
        "visible in list penetration - callable records exclude those with "
        "\"attempt limits or rules set\". A published average-attempts-per- "
        "record METRIC is NOT DOCUMENTED. [GEN-OCD; Genesys 'Create set "
        "campaign rules']",
        "Not documented. NOT DOCUMENTED. [DP-DIALER]",
        "Shipped as the List Dial Attempts report: \"Displays the number of "
        "attempts to reach a contact for the week for each campaign and list\", "
        "with the data source \"Attempts to first contact\" over List records, "
        "expressed as a percentage of group. The List Details and Unreachable "
        "List Record Reasons reports cover the tail. Number-redial and recycle "
        "behaviour is documented separately in the campaign guide. [F9 List "
        "Reports - List Dial Attempts; F9-CAG]",
        "All three implement attempt limits as controls; only Five9 reports "
        "the result, and it reports \"attempts to first contact\" - the "
        "attempts needed before reaching someone - rather than attempts per "
        "record overall, so a record dialled twenty times and never reached is "
        "not visible in it. The blind spot is therefore narrower than it looks "
        "on Genesys and Dialpad but still real everywhere: none of the three "
        "shows the distribution, and without it a list being under-worked and "
        "one being hammered look identical in contact rate.",
        "Publish Attempts per Record = total dial attempts / distinct contact "
        "records attempted, plus a distribution (records at 1, 2, 3+ attempts, "
        "and records at the limit). The distribution is more useful than the "
        "mean and is what makes an over-dialled list visible.",
        "GEN-OCD; Genesys 'Create set campaign rules'; DP-DIALER (absent); "
        "F9 List Reports - List Dial Attempts / List Details / Unreachable List "
        "Record Reasons; F9-CAG",
        "High. Five9 publishes attempts-to-first-contact; Genesys and Dialpad "
        "publish no attempts metric.",
    ],
    [
        A,
        "Agent Idle / Wait time (outbound)",
        "How long agents sat waiting for the dialer to hand them a call.",
        "real-time + historical",
        "Taken from the agent state timeline while logged into a campaign. It "
        "is the cost side of pacing: low abandonment usually means high idle "
        "time.",
        "Genesys: \"Idle: The amount of time an agent spends in the Idle "
        "routing status... On Queue and able to take interactions but are not "
        "currently working with interactions.\" Five9: \"WAIT TIME: Duration "
        "when the agent is idle or waiting to receive an interaction. WAIT TIME "
        "calculates the same amount of time the agent is in READY TIME.\" Time "
        "basis: per interval.",
        "Per agent, per campaign, per interval. Genesys shows live Idle Agents "
        "and Effective Idle Agents on the campaign overview.",
        "State-store retention; agent state exports.",
        "agent / campaign / interval.",
        "Supervisor/admin analytics read.",
        "Not an add-on.",
        "Individual-performance data.",
        "Consumes the agent state timeline. Feeds occupancy, the predictive "
        "algorithm (idle time is a documented model input) and pacing "
        "decisions.",
        "\"Idle: The amount of time an agent spends in the Idle routing status. "
        "This routing status represents agents who are On Queue and able to "
        "take interactions but are not currently working with interactions.\" "
        "Live campaign tiles: \"Idle Agents: The number of available agents who "
        "are not currently on campaign calls\" and \"Effective Idle Agents: The "
        "portion of idle agents that are dedicated to this campaign.\" Idle "
        "time is a named input to the predictive algorithm. [GEN-COLS; "
        "GEN-GLOS idle-time; GEN-OCD]",
        "\"Available: The total time spent in the 'Available' status, in the "
        "selected contact centers and date range\" and Idle Time appears in the "
        "occupancy denominator. No campaign-specific idle metric. [DP-APR]",
        "\"WAIT TIME: Duration when the agent is idle or waiting to receive an "
        "interaction. WAIT TIME calculates the same amount of time the agent is "
        "in READY TIME.\" Wait time is the term subtracted from login time to "
        "produce Five9's Occupancy. [F9-DS WAIT TIME; F9 OneVue Agent Occupancy "
        "(2025)]",
        "The concept is common and the naming is not: Idle (Genesys), Available "
        "(Dialpad), Wait/Ready (Five9). Genesys is alone in splitting idle "
        "agents by campaign dedication, which is the number that actually "
        "matters when agents are blended across campaigns - without it, a "
        "campaign looks well-staffed when its agents are all busy elsewhere.",
        "Report Idle seconds per agent per interval, and on campaign screens "
        "report Effective Idle Agents (agents idle AND assigned to this "
        "campaign), not raw idle agents. Use one word - Idle - and map the "
        "others to it in the glossary.",
        "GEN-COLS; GEN-GLOS idle-time; GEN-OCD; DP-APR; F9-DS WAIT TIME; F9 "
        "OneVue Agent Occupancy (2025)",
        "High.",
    ],
]
