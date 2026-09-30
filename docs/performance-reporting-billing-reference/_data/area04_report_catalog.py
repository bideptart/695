# -*- coding: utf-8 -*-
"""Area 4 - Standard / canned report catalog.

One row per report FAMILY. The individual report names are enumerated in the
flat "Report catalog" sheet; this sheet is where the mechanics of each family
live (dimensions, measures, filters, period, drill-down, export, schedule).

Counted from the vendors' own catalogues on 2026-09-08:
  Genesys  80 distinct performance views named in the consolidated column
           reference, of which 60+ are listed as exportable.
  Dialpad  12 standard analytics exports + 16 BI Reporting templates (BI is a
           paid add-on).
  Five9    ~120 standard reports across 13 chapters, plus 39 OneVue standard
           reports and the Aceyus VUE report set (both add-ons).

Source keys as in Areas 1-3, plus:
  GEN-EXPORT  help.mypurecloud.com/articles/export-view-data/
  GEN-SCHEXP  help.mypurecloud.com/articles/scheduled-exports-view/
  F9-STD      documentation.five9.com/bundle/reports-dashboards/page/
              reports-dashboards/description-standard-and-social-reports/...
  F9-SCHED    .../reports-dashboards/creating-and-customizing-reports/
              creating-schedule.htm
  DP-BI       help.dialpad.com/docs/bi-reporting-* (Dialpad BI add-on)
"""

SHEET = "4 Report catalog"

A = "4 Report catalog"

ROWS = [
    [
        A,
        "Queue / ACD performance reports",
        "How each queue performed: how many calls came in, how many were "
        "answered, how fast, and how many gave up.",
        "historical",
        "Aggregated from the interaction record grouped by queue and interval. "
        "The backbone report family - if a platform ships only one report, this "
        "is it.",
        "Measures: Offered, Answered, Abandoned, Flow-out, Service Level %, "
        "ASA, AHT, Avg Talk, Avg Hold, Avg ACW, Max Wait. Dimensions: queue/"
        "skill, interval, media type, division. See Area 1 for each formula.",
        "Per queue per interval; quarter-hour on Genesys (by parameter) and on "
        "Five9's ACD Queue Quality of Service Details; hourly on Dialpad.",
        "Aggregate-store retention. Genesys: CSV/PDF via Export view data, "
        "scheduled or ad hoc, with static-link pull. Dialpad: CSV by email. "
        "Five9: CSV/XLS by email or FTP.",
        "company / division / site / queue / skill / media type.",
        "Analytics read plus the specific view permission.",
        "Included in the contact-centre seat on all three. Dialpad requires a "
        "Support or Sell plan, not Connect.",
        "No PII at summary level.",
        "Consumes the aggregate store. Feeds WFM forecasting, SLA reporting and "
        "most operational reviews.",
        "Queues Performance Summary/Detail views (the two largest views in the "
        "catalogue, 55 columns each), plus Queues Activity Summary/Detail, "
        "Queues Agents Detail, Queue Skill Expression Performance, Skills "
        "Performance, Queue Routing Performance summary, Abandon Insights, and "
        "media-specific Email/Message Queue Performance Summary/Detail. "
        "[GEN-COLS; GEN-EXPORT]",
        "Delivered as Group statistics (\"call metrics aggregated by each "
        "Department and Contact Center inside a single office\") and Daily "
        "statistics (\"call metrics aggregated by date\"), plus the Queue "
        "Health Report. Note Group statistics is \"only visible when viewing "
        "Office analytics\". [DP-EXPORT; Dialpad 'Queue Health Report']",
        "ACD Queue Reports chapter, 8 reports: ACD Queue Quality of Service; "
        "...Details (quarter-hour); ...Goal Results; ...Percent; ...Trend; ACD "
        "Queue Time By Campaign, Queue; ACD Queue Overflow; ACD Queue Time "
        "Totals. \"These reports contain the quality of service performance for "
        "each skill group\" and \"The speed of answer and queue time values are "
        "calculated in milliseconds to ensure report accuracy.\" Plus a "
        "Service Levels chapter (Agents SLA, First Response Group SLA, Groups "
        "SLA). [F9-STD acd-queue-reports; F9-STD service-levels-report]",
        "Genesys and Five9 both ship a deep family; Five9's five variants of "
        "the same quality-of-service report (summary, details, goal results, "
        "percent, trend) is a pattern worth noting - the same measures cut five "
        "ways rather than five different reports. Dialpad ships two summary "
        "exports and no queue-interval report outside the paid BI add-on, which "
        "is the thinnest queue reporting of the three by a wide margin. Five9's "
        "millisecond internal precision on speed of answer is a detail the "
        "others do not state.",
        "One Queue Summary and one Queue Interval report, both carrying "
        "Offered, Answered, Abandoned, Short Abandoned, Flow-out, SL%, ASA, "
        "AHT and Max Wait, with the identity Offered = Answered + Abandoned + "
        "Flow-out reconciled on the page. We already ship Queue Summary and "
        "Queue Interval (Hourly); the gaps are the flow-out bucket and "
        "15-minute granularity.",
        "GEN-COLS; GEN-EXPORT; DP-EXPORT; Dialpad Queue Health Report; F9-STD "
        "acd-queue-reports; F9-STD service-levels-report",
        "High.",
    ],
    [
        A,
        "Agent performance reports",
        "How each agent performed: how many they handled, how long they took, "
        "how much they transferred.",
        "historical",
        "Aggregated from the agent's participation in interactions. Distinct "
        "from agent STATE reports, which measure time rather than work.",
        "Measures: Handled, Answered, Avg Handle, Avg Talk, Avg Hold, Avg ACW, "
        "Transfers, Holds, Conferences, Consults. Dimensions: agent, agent "
        "group/team, queue, campaign, interval, disposition.",
        "Per agent per interval; half-hour on Five9's agent tables.",
        "Aggregate-store retention; CSV/PDF (Genesys), CSV (Dialpad), CSV/XLS "
        "by email or FTP (Five9).",
        "agent / team / agent group / queue / campaign / site.",
        "Supervisor and admin; agents normally see only their own (Genesys My "
        "Performance view; Dialpad \"Individual team members can access "
        "analytics for their own personal calls and messages\").",
        "Included in the contact-centre seat everywhere.",
        "Individual-performance data. Scope to the supervisor's own team by "
        "default rather than org-wide.",
        "Consumes interaction participation. Feeds coaching, QM and payroll-"
        "adjacent processes.",
        "Agents Performance Summary/Detail, Agent Timeline Detail (53 columns), "
        "Agents Queues Detail (51 columns), Agents Interactions Detail, Agents "
        "Wrap-Up Detail and Interval Detail, Agent Development Summary/Detail, "
        "My Performance, plus media-specific Email/Message Agent Performance "
        "Summary/Detail. [GEN-COLS]",
        "User statistics: \"call metrics aggregated for each user and date... "
        "User statistics include all calls made or received by users, including "
        "their direct line or through a department or contact center.\" Plus "
        "the Agent Productivity Report (agent states, occupancy rate, avg "
        "handle time, avg resolution time, customer interactions) and, on the "
        "BI add-on, the Agent Session Metrics Report. [DP-EXPORT; DP-APR; "
        "DP-BI]",
        "Agent Reports chapter, ~25 reports including Agent Call Time; Agent "
        "Call Time Percent; Agent Calls Extended; Agent Calls Extended Percent; "
        "Agent Occupancy; Agent Occupancy by Group; Agent Occupancy Percent; "
        "Agent Disposition Summary and Percent; Agents Information; Ring "
        "Attempt Details; Agent Preview Mode Interrupt Summary; Active Users; "
        "Active Users for Verint. Attribution rule: \"the final agent handling "
        "the interaction gets the credit... because they closed it or assigned "
        "the final disposition.\" [F9-STD agent-reports; F9-KB000020525; F9-SUP]",
        "The attribution rule is the divergence that matters and it is a "
        "straight contradiction: Five9 credits the LAST agent (\"the final "
        "agent handling the interaction gets the credit\"), Genesys credits the "
        "FIRST (\"Answered increments when the agent is the first to connect\"). "
        "On a transferred call the two platforms attribute the same interaction "
        "to different people. Neither is wrong; both must be stated. Five9's "
        "'Percent' twin for almost every agent report - same data as "
        "percentages rather than averages - is a cheap pattern worth copying.",
        "Agent Summary and Agent Interval reports carrying Handled, Avg Handle, "
        "Avg Talk, Avg Hold, Avg ACW and Transfers, with the attribution rule "
        "printed on the report: credit the agent who ANSWERED for queue "
        "metrics, the agent who DISPOSITIONED for outcome metrics, and never "
        "silently mix the two.",
        "GEN-COLS; DP-EXPORT; DP-APR; DP-BI; F9-STD agent-reports; "
        "F9-KB000020525; F9-SUP",
        "High.",
    ],
    [
        A,
        "Agent state / activity reports",
        "Where the agent's time went: logged in, ready, on a call, wrapping up, "
        "on a break.",
        "historical",
        "Built from the agent state timeline rather than from calls. This is "
        "the family that makes occupancy, utilisation and adherence possible.",
        "Measures: Login time, Ready/Idle, Interacting/On call, ACW, Not Ready "
        "by reason, Ringing, Voicemail, Occupancy, Utilisation. Dimensions: "
        "agent, agent group, date, state, interval.",
        "Per agent per interval; Five9 half-hour and daily; Genesys interval or "
        "timeline.",
        "State-store retention; standard exports. Genesys warns that log in/out "
        "granularity varies by period and \"If the time period is greater than "
        "30 days... the exports do not include log in and log out data.\"",
        "agent / team / agent group / site.",
        "Supervisor and WFM manager; agent sees own.",
        "Included in the seat. Dialpad requires Support/Sell; the WFM-derived "
        "variants need the Dialpad WFM add-on.",
        "Individual-performance data, and where custom not-ready reasons exist "
        "they can carry personal information.",
        "Consumes the agent state machine. Feeds occupancy, adherence, "
        "shrinkage and payroll.",
        "Agents Status Summary/Detail, Agent Timeline Detail, My Status. "
        "Columns include Occupancy, Idle, Interacting, Not Responding, Not "
        "Responding %, Busy, and the presence/routing-status pair. [GEN-COLS]",
        "Agent status statistics (Contact Centers) and Agent status logs "
        "(Contact Centers) as standard exports - note both are explicitly "
        "contact-centre only, so departments produce no state data at all. Plus "
        "the Agent Productivity Report. [DP-EXPORT; DP-APR]",
        "Agent Daily State Summary; Agent Daily State Summary Percent; Agent "
        "State Details; Agent State Summary by State; Agent State Summary by "
        "State as Percent; Agent Login-Logout; Agent Weekly Paid Time; Agent "
        "Weekly Unpaid Time Details (\"unpaid time for each reason code\"); "
        "Agent Voicemails. Data sources: Login time, Not ready time, On ACW "
        "time, On call time, On voicemail time, Ready time, Ringing time. "
        "[F9-STD agent-reports]",
        "Five9 is clearly strongest here and has the one report family neither "
        "other vendor ships: paid vs unpaid time by reason code, which turns "
        "the state timeline directly into a payroll and shrinkage artefact. "
        "Genesys is close behind with a proper timeline view. Dialpad restricts "
        "state reporting to contact centres, which is the same OnDutyRecord "
        "dividing line seen in Area 3 - departments generate no state data, so "
        "no state report can exist for them.",
        "Agent State Summary (time per state per agent per day) and Agent State "
        "Timeline (every state transition), plus a paid/unpaid split by reason "
        "code. This family is a prerequisite for occupancy and adherence and we "
        "have none of it - our catalog currently declares 'Presence history "
        "exists per agent but only as a per-agent timeline, with no aggregate "
        "endpoint', which is the honest position until the aggregate exists.",
        "GEN-COLS; DP-EXPORT; DP-APR; F9-STD agent-reports",
        "High.",
    ],
    [
        A,
        "Interaction / call log reports",
        "The raw list: one row per call, with everything known about it.",
        "historical",
        "A detail export rather than an aggregation. The report everyone "
        "actually downloads when they want to check something.",
        "One row per call or per leg. Measures: timestamps, durations by "
        "segment, disposition, direction, result flags. Dimensions: every "
        "attribute on the interaction record.",
        "Per interaction. Dialpad publishes 5-minute availability after call "
        "end on its BI call log.",
        "Interaction/CDR retention. Genesys: CSV/PDF, plus the Analytics "
        "Details API (which stops answering beyond 1.5 years). Dialpad: CSV. "
        "Five9: CSV/XLS by email or FTP.",
        "company / office / queue / agent / number / date range.",
        "The most PII-exposing report family - permission it separately from "
        "summary reporting, as Genesys does with conversationDetail vs "
        "conversationAggregate.",
        "Included in the seat; Dialpad's richer Call Logs Report is in the paid "
        "BI add-on.",
        "Contains full caller and called numbers, agent names, and links to "
        "recordings. This is the row that a DSAR is really about.",
        "Consumes the interaction record. Feeds dispute resolution, ad-hoc "
        "analysis and BI extraction.",
        "Interactions view, My Interactions view, Queues Interactions Detail, "
        "Agents Interactions Detail, Campaign Interactions Detail, plus the "
        "Content Search and Content Exploration views for transcript-level "
        "search. [GEN-COLS; GEN-EXPORT]",
        "Call logs standard export - \"a record of every call, as well as "
        "specific data for each call\" - with an important warning: \"When "
        "looking at call logs for a Contact Center or Department, you'll likely "
        "see more than one row per call. This is because there is always the "
        "'entry point' call to the Contact Center or Department, plus multiple "
        "'fan out' calls to one or more users.\" Also Text logs, Voicemails and "
        "Recordings exports, and the BI Call Logs Report. [DP-EXPORT; DP-BI]",
        "Call Log Reports chapter, 10 reports: Call Log; Outbound Call Log; "
        "Calls By Time Of Day; inbound call ID details; DNIS area code summary; "
        "Recording Log (x2); Visual IVR Session Log; voicemail details; Runtime "
        "AMD Call Analysis Report. [F9-STD call-log-reports]",
        "Dialpad's multi-row-per-call warning is the single most useful "
        "sentence in its export documentation and the trap most likely to "
        "produce wrong numbers - anyone summing a Dialpad contact-centre call "
        "log without de-duplicating on the entry-point call will overcount. "
        "Five9's separate Runtime AMD Call Analysis Report is unique among the "
        "three and directly useful for tuning answering-machine detection. "
        "Genesys is the only one to expose transcript-level search as a "
        "reporting surface.",
        "One Call Log report at INTERACTION grain with an optional leg-level "
        "expansion, never leg rows by default. Print the grain in the header. "
        "Permission it separately from summary reports.",
        "GEN-COLS; GEN-EXPORT; DP-EXPORT; DP-BI; F9-STD call-log-reports",
        "High.",
    ],
    [
        A,
        "IVR / flow reports",
        "What callers did in the menu before they reached a person - and where "
        "they gave up.",
        "historical",
        "Aggregated from the flow execution attached to each session. The "
        "family that tells you whether self-service is working.",
        "Measures: entries, exits by reason, time in flow, milestone hits, "
        "outcome success/failure, transfers out, abandons in IVR. Dimensions: "
        "flow, flow version, module, path, outcome, milestone.",
        "Per flow per interval.",
        "Aggregate-store retention; standard exports.",
        "flow / module / outcome / DNIS.",
        "Analytics read; flow authors usually also have it.",
        "Included in the seat.",
        "Caller input captured in IVR modules can include account numbers and "
        "card data - see Area 13 on secure IVR.",
        "Consumes flow execution events. Feeds IVR containment/self-service "
        "measurement and menu redesign.",
        "Flows Performance Summary/Detail, Flow Outcomes Summary/Detail/"
        "Interval Detail, Flow Milestone Detail/Interval Detail, Flows "
        "Destinations, Flow topics detail/summary. 101 flow dimensions "
        "including entryReason, exitReason, flowOutcome, flowOutcomeValue, "
        "recognitionFailureReason and transferTargetName. [GEN-COLS; GEN-API]",
        "No IVR or flow report family in the standard export set or the BI "
        "template set. NOT DOCUMENTED. [DP-EXPORT; DP-BI]",
        "IVR Reports chapter, 18 reports - the deepest of the three: Input "
        "Module Summary; IVR Module Summary; IVR Path Times; IVR Paths; IVR "
        "Paths to Abandon; IVR Paths to ACD Queue; IVR Paths to Agent; IVR "
        "Paths to No Match; IVR Paths with Calls Transferred by Agents; IVR "
        "Query Module Performance; IVR Script Summary and Percent; IVR Time to "
        "Abandon; Visual IVR Module Summary; Visual IVR Script Summary. "
        "[F9-STD ivr-reports]",
        "Five9 has the richest IVR reporting of the three by count, and its "
        "path-oriented cut (paths to abandon, to queue, to agent, to no match) "
        "is the more actionable shape - it tells you which route through the "
        "menu is losing people. Genesys's outcome/milestone model is more "
        "abstract but generalises to any flow, not just voice IVR. Dialpad "
        "ships nothing here at all, which for a product with a multi-level auto "
        "attendant on every tier is a notable gap.",
        "Two reports: IVR Paths (entries, exits by destination, abandons per "
        "node) and IVR Containment (share of interactions resolved without an "
        "agent). Path-to-abandon is the one that pays for itself.",
        "GEN-COLS; GEN-API; DP-EXPORT/DP-BI (absent); F9-STD ivr-reports",
        "High.",
    ],
    [
        A,
        "Outbound campaign reports",
        "How the dialer did: what it dialled, what it reached, what it cost and "
        "whether it stayed legal.",
        "historical",
        "Aggregated per campaign from dial attempts and their dispositions. "
        "Overlaps Area 1's outbound KPIs and Area 12's compliance controls.",
        "Measures: attempts, connects, contacts, abandons (compliance and "
        "true), dispositions, cost, calls per hour. Dimensions: campaign, list, "
        "agent, disposition, date, DNIS.",
        "Per campaign per interval; Five9 abandon-rate compliance on a rolling "
        "30-day (US) or 24-hour (UK) window.",
        "Aggregate-store retention; standard exports. Compliance figures should "
        "be retained at least as long as the regulator's look-back.",
        "campaign / list / agent / disposition / DNIS.",
        "Genesys requires four permissions for the campaign view alone "
        "(Outbound Contact List View, Outbound Campaign View, Routing Wrap-up "
        "Code View, Analytics conversationAggregate View).",
        "The dialer is chargeable on Dialpad (Sell: $39/$95/$150 per user per "
        "month annual, 2026-09-08); included in the VCC seat on Five9; NOT "
        "PUBLISHED on Genesys.",
        "Contact-level attempt history against identified people; regulated in "
        "collections and telemarketing.",
        "Consumes dial/connect/disposition events. Feeds pacing, list strategy "
        "and regulatory reporting.",
        "Campaign performance summary/detail (25 and 23 columns), Campaign "
        "Interactions Detail, Campaigns dashboard, Transfer calls campaign "
        "details, plus Messaging campaigns view for digital campaigns. "
        "[GEN-COLS; GEN-OCD]",
        "One Power Dialer report under Analytics > Reports > Powerdialer, "
        "filterable by date range, contact centre/group, campaign, agent and "
        "disposition, with Total calls, Connected calls, Answer rate, Voicemail "
        "rate, Unconnected calls, Dispositions by type, Talk time and handle "
        "time. Export includes campaign and contact-centre identifiers, lead "
        "identifiers and phone numbers, call results, dispositions, timestamps "
        "and the handling agent. [DP-DIALER]",
        "Campaign Reports chapter, 12 reports: Campaign Activity (with Calls "
        "per hour, Contacted per hour, Campaign Login Time); Campaign Details; "
        "Autodial Campaign Dispositions Summary and Trend; Outbound Campaign "
        "Dispositions Summary and Trend; Outbound Campaign Costs; Inbound "
        "Toll-Free Cost; Inbound Toll-Free Cost by Area Code; DNIS by Campaign; "
        "Interruptable Preview Campaign; and an abandoned-call percentage "
        "report per campaign. [F9-STD campaign-reports]",
        "Five9 is the only one of the three that puts COST inside the campaign "
        "report family - Outbound Campaign Costs and Inbound Toll-Free Cost, "
        "with 'Bill time (rounded)' as a data source. That single design choice "
        "lets a campaign manager see cost per contact without leaving "
        "reporting, and it is the strongest argument in this workbook for "
        "keeping billing and reporting on one record. Genesys has the deepest "
        "operational campaign metrics and no cost. Dialpad has one report and "
        "no abandonment or cost at all.",
        "Campaign Summary (attempts, contacts, connects, compliance abandon "
        "rate against ceiling, dispositions by outcome category) and Campaign "
        "Cost (bill seconds, rounded, at the applicable rate). Put cost in the "
        "campaign report, as Five9 does.",
        "GEN-COLS; GEN-OCD; DP-DIALER; F9-STD campaign-reports",
        "High.",
    ],
    [
        A,
        "Contact list reports",
        "How the calling list itself is being consumed: how far through it we "
        "are, how many attempts each record took, what is unreachable.",
        "historical",
        "Reports on the list object rather than on calls. Almost entirely a "
        "Five9 strength.",
        "Measures: list records, dialed records, contacted, dial attempts, "
        "attempts to first contact, penetration %, time to contact, "
        "unreachable reasons. Dimensions: campaign, list, disposition, date.",
        "Per list per campaign; Five9's List Penetration is monthly-grained.",
        "Contact-list store; CSV export.",
        "campaign / contact list / record.",
        "Outbound admin.",
        "Included with the dialer.",
        "Attempt history against identified people.",
        "Consumes list state and dial attempts. Feeds recycling, list sourcing "
        "and attempt-limit tuning.",
        "Contact lists are downloadable (\"Download contact list records\", CSV) "
        "and campaign progress is a live indicator, but there is no historical "
        "list-analytics report family. NOT DOCUMENTED as a report family. "
        "[GEN-RET; GEN-OCD]",
        "Not documented. NOT DOCUMENTED. [DP-DIALER]",
        "List Reports chapter, 7 reports: List Details; List Dial Attempts "
        "(\"the number of attempts to reach a contact for the week for each "
        "campaign and list\", via Attempts to first contact); List Disposition "
        "Summary By Date; List Penetration (\"the monthly number and percentage "
        "of dialed records for each campaign and list\"); List Statistics by "
        "Campaign; List Time to Contact; Unreachable List Record Reasons. Plus "
        "39 OneVue list-oriented standard reports on the add-on. [F9-STD "
        "list-reports; F9 OneVue standard reports]",
        "Five9 owns this category outright. Genesys and Dialpad both treat the "
        "contact list as an input to be configured rather than an asset to be "
        "measured, which means neither can answer 'is this list worth buying "
        "again'. Unreachable List Record Reasons in particular has no analogue "
        "anywhere else and is the report that turns a bad data purchase into "
        "evidence.",
        "List Penetration, List Dial Attempts (distribution, not just mean) and "
        "Unreachable Reasons. All three are cheap to build off the attempt "
        "records we already write and none of them exists today.",
        "GEN-RET; GEN-OCD; DP-DIALER (absent); F9-STD list-reports",
        "High.",
    ],
    [
        A,
        "Wrap-up / disposition reports",
        "What agents said the call was about, counted up.",
        "historical",
        "Counts of the codes agents assign at the end of an interaction. Only "
        "as good as the code taxonomy behind it.",
        "Measures: count and % per code, handle time per code. Dimensions: "
        "wrap-up code, agent, queue, campaign, interval, outcome category.",
        "Per code per interval.",
        "Aggregate-store retention; standard exports.",
        "queue / agent / campaign / code.",
        "Analytics read; the code list itself is admin configuration.",
        "Included in the seat.",
        "A disposition can be a business record about an identified person - in "
        "collections and healthcare it is regulated.",
        "Consumes wrap-up submission. Feeds conversion, RPC, quality sampling "
        "and campaign strategy.",
        "Agents Wrap-Up Detail, Agents Wrap-Up Interval Detail, Queues Wrap-up "
        "detail, Wrap-Up Performance Summary, with % Handle = \"(Handle for "
        "wrap-up code / total interactions for the selected date and media type "
        "for the selected agent)\". Codes map to Business Success/Failure/"
        "Neutral categories for campaigns. [GEN-COLS; GEN-OCD]",
        "Call disposition logs (Contact Centers & Coaching Teams) as a standard "
        "export, and Call Dispositions Analytics; the BI add-on adds Call "
        "Metrics By Disposition Report. [DP-EXPORT; Dialpad 'Call Dispositions "
        "Analytics'; DP-BI]",
        "Agent Disposition Summary and Agent Disposition Summary Percent; "
        "Autodial and Outbound Campaign Dispositions Summary and Trend; List "
        "Disposition Summary By Date; Worksheet Answers by Disposition; "
        "Worksheet AHT by Disposition; Worksheet Completion Time by "
        "Disposition. [F9-STD agent-reports, campaign-reports, list-reports, "
        "worksheet-reports]",
        "Genesys's Business Success/Failure/Neutral category on the code is the "
        "design that makes disposition reporting durable - rename a code and "
        "the conversion rate still works. Five9 cuts dispositions against "
        "worksheets, which links what the agent said happened to what they "
        "actually filled in. Dialpad has the thinnest treatment. None of the "
        "three enforces a taxonomy, so cross-tenant benchmarking of disposition "
        "reports is meaningless everywhere.",
        "Disposition Summary by code, agent and campaign, with an outcome "
        "CATEGORY on every code so success/failure counting survives renames. "
        "Our catalog currently declares 'Queue dispositions can be saved but "
        "the platform exposes no endpoint to read them back in aggregate' - "
        "that endpoint is the whole build.",
        "GEN-COLS; GEN-OCD; DP-EXPORT; Dialpad Call Dispositions Analytics; "
        "DP-BI; F9-STD",
        "High.",
    ],
    [
        A,
        "Survey / CSAT reports",
        "What customers said about the service afterwards.",
        "historical",
        "Post-interaction surveys linked back to the interaction and the agent. "
        "Response rate is the metric that decides whether the rest means "
        "anything.",
        "Measures: surveys sent, responses, response rate, score, NPS/promoter "
        "score, abandoned surveys. Dimensions: survey form, question, queue, "
        "agent, media type.",
        "Per survey; aggregated per agent/queue per period.",
        "Survey store; exported with the survey module.",
        "queue / agent / form / question.",
        "Quality/analytics roles.",
        "Genesys: part of the quality/WEM stack, NOT PUBLISHED. Dialpad: AI "
        "CSAT is an \"Optional Add-on\" on Essentials and Advanced, included on "
        "Premium (2026-09-08). Five9: feedback reporting sits with the digital/"
        "social product set.",
        "Survey responses carry customer free text and can contain anything the "
        "customer chose to type.",
        "Consumes the interaction record. Feeds agent scorecards and FCR "
        "proxies.",
        "Survey Performance Summary view and Surveys Performance Detail view; "
        "surveys are attached to the conversation record (AnalyticsConversation."
        "surveys). Includes a Survey Abandon metric - \"The number of surveys "
        "that customers opened but did not submit before the survey expired\" - "
        "and surveyPromoterScore as a dimension. [GEN-COLS; GEN-API]",
        "CSAT Survey responses (Contact Centers) standard export. \"CSAT Score: "
        "The percentage of satisfied customers out of all surveyed customers. "
        "It is calculated by: Positive CSAT responses (4 & 5s) / all CSAT "
        "responses.\" \"Survey Response Rate: the percentage of surveys with "
        "responses out of all the surveys sent.\" Plus \"Ai Prediction Rate: "
        "The percentage of inbound answered calls that have an Ai CSAT "
        "prediction.\" [DP-EXPORT; DP-GLOS]",
        "Feedback chapter, 10 reports: Channel Feedback by Profile/Group; "
        "Completed Feedback Over Time by Media/Profile; Customer Feedback by "
        "Group/Media/Profile; Customer Sentiment by Rate/Recommendation/"
        "Satisfaction. [F9-STD feedback-report]",
        "Dialpad is the only one of the three to publish the CSAT arithmetic "
        "(4s and 5s over all responses - i.e. a top-two-box score on a 5-point "
        "scale), and the only one to measure AI-PREDICTED CSAT coverage "
        "separately from real responses, which is honest: a predicted score and "
        "a real one should never be added together. Genesys's Survey Abandon "
        "metric is the one nobody else has and is the best early warning that a "
        "survey is too long.",
        "CSAT % = positive responses (top two boxes) / total responses, "
        "published alongside Response Rate and never without it. If AI-"
        "predicted sentiment is shown, label it separately - never blend "
        "predicted and stated scores in one number.",
        "GEN-COLS; GEN-API; DP-EXPORT; DP-GLOS; F9-STD feedback-report; Dialpad "
        "pricing matrix 2026-09-08",
        "High.",
    ],
    [
        A,
        "Quality management / evaluation reports",
        "How agents scored when a supervisor graded their calls.",
        "quality",
        "Aggregated from completed evaluation forms. Covered in depth in Area 6; "
        "this row is about the report family only.",
        "Measures: evaluations completed, average score, score by question "
        "group, calibration variance, disputes. Dimensions: evaluator, agent, "
        "form, queue, media type, calibration.",
        "Per evaluation; aggregated per agent per period.",
        "Genesys: agent evaluation data \"Retained indefinitely until "
        "termination\", exported as CSV/PDF via Export view data.",
        "agent / evaluator / form / queue / division / team.",
        "Quality evaluator, quality admin.",
        "A paid module on all three - see Area 6 and Area 11.",
        "Evaluations are employment records about a named individual.",
        "Consumes recordings. Feeds coaching, scorecards and disputes.",
        "Agents Evaluation Summary view and Agents Evaluation Detail view, with "
        "20 evaluation dimensions including calibrationId, evaluatorId, formId, "
        "released, rescored and systemSubmitted. Evaluations attach to the "
        "conversation record. Retention: \"Agent evaluation data (aka quality "
        "management evaluation data): Retained indefinitely until "
        "termination.\" [GEN-COLS; GEN-API; GEN-RET]",
        "Digital Scorecards and AI Scorecards with their own analytics (AI "
        "Scorecard Analytics) and a dispute workflow (Scorecard Dispute "
        "Management). AI Scorecards is an \"Optional Add-on\" on Essentials and "
        "Advanced, included on Premium (2026-09-08). [Dialpad AI Scorecards / "
        "AI Scorecard Analytics / Scorecard Dispute Management; Dialpad pricing "
        "matrix]",
        "Delivered through Five9 QM / Agentic QM / Verint rather than the VCC "
        "standard report set, with an AQM Dashboard. Not part of the standard "
        "reports chapters. [F9 AQM Dashboard; F9 QM articles]",
        "Genesys treats evaluations as first-class analytics objects with their "
        "own views and dimensions, which is why calibration variance and "
        "rescoring are reportable there and nowhere else. Dialpad is alone in "
        "shipping a dispute workflow as a documented feature - an agent being "
        "able to formally contest a score is a governance capability, not a "
        "nicety. Five9 pushes the whole family into the QM/WEM product, so a "
        "VCC-only customer has no evaluation reporting at all.",
        "Evaluation Summary (per agent, per form, per period) and Calibration "
        "Variance. Include a dispute state on the evaluation from the start - "
        "retrofitting it after the first contested score is much harder.",
        "GEN-COLS; GEN-API; GEN-RET; Dialpad scorecard articles; Dialpad "
        "pricing matrix 2026-09-08; F9 AQM/QM articles",
        "High.",
    ],
    [
        A,
        "Speech & text analytics / topic reports",
        "What was actually said on calls, counted: which topics came up, and "
        "how the customer sounded.",
        "quality",
        "Built on transcripts. A paid upgrade on all three, and dies with the "
        "recording (Area 2).",
        "Measures: topic hits, topic trend, sentiment score, sentiment trend, "
        "agent/customer talk ratio, overtalk, silence. Dimensions: topic, "
        "program, queue, agent, media type, date.",
        "Per interaction; aggregated per topic per period. Genesys: "
        "transcription \"available in the user interface and API within minutes "
        "of the call completing\".",
        "Transcript retention (Area 2). Genesys: Speech and Text Analytics "
        "APIs, JSON.",
        "queue / agent / topic / program / division.",
        "Speech and text analytics permissions, separate from call analytics.",
        "Genesys: a named upgrade add-on, price NOT PUBLISHED. Dialpad: Custom "
        "Moments is an \"Optional Add-on\" on Essentials, included on Advanced "
        "and Premium; transcription itself is included on all tiers. Five9: AI "
        "bundled at \"3000 minutes per bundled seat + usage\".",
        "Transcripts are full-text PII; topic and sentiment events are derived "
        "from them and inherit the same sensitivity.",
        "Consumes recordings/transcripts. Feeds QM scoring, agent assist and "
        "coaching.",
        "Topic Trends Summary/Detail, Agent topics summary/detail, Queue topics "
        "summary/detail, Flow topics summary/detail, plus Content Search and "
        "Content Exploration views. Transcript dimensions include topicId, "
        "categoryId, handleTime and conversationDuration. [GEN-COLS; GEN-API]",
        "Custom Moments tracking (\"your weekly email will show you the number "
        "of calls where the custom moment was triggered. The top 6 custom "
        "moments ranked by percent change\"), Positive/Negative Sentiment "
        "counts, Customer Questions and Competitor Mentions (\"Total number of "
        "times a customer mentions a competitor defined in your company "
        "dictionary\"). [DP-GLOS]",
        "Interaction Analytics is a WEM product rather than a VCC report "
        "family; Five9 Analytics carries curated data sets including attached "
        "variables. Standard-report coverage of topics/sentiment is NOT "
        "DOCUMENTED in the VCC chapters. [F9-ANALYTICS; F9 Interaction "
        "Analytics]",
        "Genesys's topic reporting is the most structured - topics belong to "
        "programs, and topics can be cut by agent, queue and flow, so the same "
        "topic model answers 'what are people calling about', 'which agents hit "
        "it' and 'which menu path leads to it'. Dialpad's Competitor Mentions "
        "off a company dictionary is a genuinely distinctive report with a "
        "clear commercial use. Five9 pushes it into a separate product.",
        "Topic Trends (hit count and trend per topic per period) and Sentiment "
        "Summary, both only over interactions that actually have a transcript, "
        "with transcript coverage % shown alongside. A topic report without "
        "coverage % invites the reader to treat a sample as the whole.",
        "GEN-COLS; GEN-API; DP-GLOS; Dialpad pricing matrix 2026-09-08; "
        "F9-ANALYTICS",
        "High.",
    ],
    [
        A,
        "Bot / virtual agent reports",
        "How the automated agent did before handing over to a person.",
        "historical",
        "A newer family, and the one growing fastest across all three. "
        "Self-service containment is its headline number.",
        "Measures: bot sessions, intents recognised, recognition failures, "
        "self-served %, escalations, bot turns, answers given, feedback "
        "ratings. Dimensions: bot, version, intent, slot, provider, language.",
        "Per bot session per interval.",
        "Aggregate-store retention; standard exports.",
        "bot / flow / queue / language.",
        "Analytics read.",
        "The bot itself is chargeable everywhere. Dialpad AI Agent: \"Essential "
        "tier: starts at $200/mo for 500 sessions; Advanced tier: 2k "
        "sessions/mo included; Platinum tier: 5k session/mo included\", on a "
        "credit model where \"A conversation is billable only when the AI "
        "retrieves information or executes a real action\" (2026-09-08). Five9 "
        "IVA/AI Agents are add-ons, price NOT PUBLISHED. Genesys NOT PUBLISHED.",
        "Bot transcripts are customer conversation data.",
        "Consumes bot session events. Feeds containment measurement and "
        "intent-model tuning.",
        "Bot Performance Summary and Detail views (33 columns each) with 28 bot "
        "dimensions: botFinalIntent, botIntent, botRecognitionFailureReason, "
        "botResult, botSlot, botSlotMechanism, askActionResult, selfServed, "
        "intermediateIntentName and more. Plus dedicated dashboards for Agent "
        "Copilot, Genesys Cloud Copilot and agentic virtual agents. [GEN-COLS; "
        "GEN-API]",
        "BI add-on reports: AI Agent Answers Report; AI Agent Queries Report; "
        "AI Agent Answer Feedback Report. Plus AI Agent Analytics and AI "
        "Agentic Analytics Report, and self-service widget usage metrics. "
        "[DP-BI; Dialpad AI Agent Analytics articles]",
        "IVA Studio and AI Insights carry their own analytics; the AQM "
        "Dashboard covers agentic quality. Not part of the VCC standard report "
        "chapters. [F9 IVA Studio / AI Insights / AQM Dashboard]",
        "Genesys's bot dimension set is far ahead - being able to group by "
        "recognition-failure REASON and by slot-filling mechanism is what turns "
        "a containment number into a fix. Dialpad's AI Agent Answer Feedback "
        "report closes the loop from answer to human rating, which neither "
        "other vendor documents. All three keep bot reporting separate from "
        "queue reporting, which makes end-to-end containment harder to compute "
        "than it should be.",
        "Bot Performance (sessions, self-served %, escalation reason, "
        "recognition failures by reason) reported on the SAME interaction "
        "record as the queue metrics, so containment is one query rather than a "
        "join between two products.",
        "GEN-COLS; GEN-API; DP-BI; Dialpad AI analytics articles; Dialpad "
        "pricing page 2026-09-08; F9 IVA Studio/AI Insights",
        "High.",
    ],
    [
        A,
        "Digital channel reports (email, chat, messaging, social)",
        "The same performance questions asked of non-voice channels.",
        "historical",
        "Genesys ships parallel view families per media type; Five9 has a "
        "legacy digital set plus social; Dialpad has digital session reports on "
        "the BI add-on.",
        "Measures: sessions, first response time, agent/customer response time, "
        "resolution time, concurrency, messages and segments. Dimensions: "
        "channel, message type, queue, agent, expertise.",
        "Per session per interval.",
        "Aggregate-store retention; Dialpad digital history is one year with "
        "paid archival beyond.",
        "channel / queue / agent / expertise / profile.",
        "Analytics read.",
        "Digital channels are chargeable: Dialpad \"Single Digital Channel\" "
        "and \"All Digital Channels\" are Optional Add-ons on Support "
        "Essentials/Advanced (2026-09-08); Five9 includes Chat, Email, SMS/MMS "
        "and Social Messaging in every bundle but notes \"SMS usage charges "
        "apply\".",
        "Message bodies are customer content; Dialpad's Text logs export "
        "\"includes the actual message content\".",
        "Consumes digital session events. Feeds omnichannel SLA reporting.",
        "Full parallel families: Email Agent Performance Summary/Detail, Email "
        "Queue Performance Summary/Detail, Message Agent Performance Summary/"
        "Detail, Message Queue Performance Summary/Detail - four of these are "
        "among the largest views in the catalogue (50-54 columns). Metrics "
        "include tFirstResponse, tAgentResponseTime, tAverageCustomerResponse"
        "Time, oMessageCount, oMessageSegmentCount, oMessageTurn. [GEN-COLS; "
        "GEN-API]",
        "Texts statistics and Text logs standard exports; BI add-on adds "
        "Digital Sessions Report, Digital Customer Sessions Report, Digital "
        "Customer Sessions Volume by Channel and by Day; plus Digital Session "
        "Analytics, Digital Engagement Analytics and Messaging Analytics "
        "Report. [DP-EXPORT; DP-BI]",
        "Legacy Digital Channel Reports chapter, 9 reports (Agent Achievement, "
        "Agent AHT SLA, Agent Max Handle Time, Average Handle Time Summary, "
        "Hourly Handle Time Summary, Hourly Interaction Times Summary, Preview "
        "Chat Activity and Summary, Volume Report), plus Social Reports, "
        "General (12 reports: Clusters Summary, Outreach Summary, Top Profiles, "
        "Top Voices, Workload Summary...) and Sources (3). [F9-STD]",
        "Genesys is alone in giving digital channels the SAME view structure as "
        "voice, which means one mental model covers everything and omnichannel "
        "SLA is computable. Five9's digital set is explicitly labelled legacy "
        "and its social reporting is a separate vocabulary altogether "
        "(clusters, profiles, voices) that does not reconcile with its voice "
        "reports. Dialpad puts most digital reporting behind the BI add-on. "
        "Genesys's message-segment count is the only published link between "
        "digital reporting and SMS billing.",
        "Mirror the voice report structure for each digital channel rather than "
        "inventing a parallel vocabulary, and carry message SEGMENT count "
        "(not message count) so reporting and SMS billing agree.",
        "GEN-COLS; GEN-API; DP-EXPORT; DP-BI; F9-STD; Five9 pricing page "
        "2026-09-08; Dialpad pricing matrix 2026-09-08",
        "High.",
    ],
    [
        A,
        "Usage, cost and capacity reports",
        "What we consumed and what it cost - minutes, numbers, lines, peaks.",
        "usage-counter",
        "Sits between reporting and billing. Covered in depth in Areas 8-10; "
        "this row is the report family.",
        "Measures: bill time (rounded), calls, cost, line utilisation, "
        "concurrent peaks, domain counts. Dimensions: DNIS, ANI area code, "
        "campaign, date.",
        "Per number/campaign/date; usage reports are a periodic download rather "
        "than a live query.",
        "Genesys: usage reports including CDRs, CSV, EU one year / US and AP "
        "five years. Five9: standard reports with cost columns.",
        "company / office / number / campaign / trunk.",
        "Billing admin rather than reporting admin.",
        "The reports are included; the usage they measure is what is charged.",
        "Full called/calling numbers.",
        "Consumes the CDR. Feeds invoicing, cost allocation and capacity "
        "planning.",
        "\"Download your usage reports\" (CSV) as a separate feature from "
        "analytics, with region-dependent retention. Telephony admin usage and "
        "license usage are separate surfaces. Cost is NOT a column in the "
        "performance views. [GEN-RET; Genesys usage/telephony admin articles]",
        "\"View your Dialpad Billing Summary\", Dialpad Credits and Usage, "
        "Credits Analytics, Understanding Self-Service Widget Usage, Toll-Free "
        "Usage on Meetings, and Manage Dialpad License Billing. Cost is not a "
        "column in the analytics exports. [Dialpad billing articles]",
        "Cost is a first-class report column. Operational Summary Reports "
        "chapter: Domain Counts Report; Inbound Line Utilization; Peaks Report. "
        "Campaign chapter: Outbound Campaign Costs (Calls, Campaign, Contacted, "
        "Cost, Date); Inbound Toll-Free Cost (Bill time (rounded), Calls, Cost, "
        "Date, DNIS); Inbound Toll-Free Cost by Area Code. [F9-STD "
        "operational-summary-reports; F9-STD campaign-reports]",
        "Five9 is the only one of the three that puts cost inside the reporting "
        "product; Genesys and Dialpad both make usage a billing-side download "
        "with its own permissions and its own retention. Five9's approach lets "
        "an operations manager answer 'what did that campaign cost' without a "
        "finance request; the other two force the join outside the platform. "
        "Five9's Peaks Report and Inbound Line Utilization are the only "
        "published capacity-planning reports among the three.",
        "Ship a Cost Summary alongside the operational reports, driven off "
        "'bill seconds' on the interaction record, plus a Concurrent Peak "
        "report. We already have a Cost Summary builder; the missing piece is "
        "concurrency and line utilisation.",
        "GEN-RET; Genesys usage articles; Dialpad billing articles; F9-STD "
        "operational-summary-reports; F9-STD campaign-reports",
        "High.",
    ],
    [
        A,
        "Filters, default period and drill-down",
        "How you narrow a report down, what period it opens on, and whether "
        "clicking a number shows you the calls behind it.",
        "historical",
        "Drill-down is what separates a report from a picture of a report. All "
        "three have it; they differ in how far it goes.",
        "Not a formula. Genesys: 84 conversation dimensions and 101 flow "
        "dimensions available as filters; date presets including Yesterday, "
        "Last Week, Last Month with the note that \"At midnight, the date "
        "interval adjusts to the new version\". Dialpad: date and multi-target "
        "filters, with the warning that \"only the Users/Groups (aka "
        "Multi-Target) filter, and the Date filter will apply to the exported "
        "data\". Five9: report criteria menus with a Quality of Service tab "
        "that can override global thresholds per report.",
        "Filters apply at query time; drill-down resolves to the interaction "
        "record.",
        "Drill-down depth is bounded by the interaction retention and, on "
        "Genesys, by the age-tiered retrievability ladder.",
        "Every dimension the vendor exposes.",
        "Drill-down to interaction level requires detail permission even where "
        "the summary does not.",
        "Not separately charged.",
        "Drill-down is where a summary report becomes a PII disclosure - it is "
        "the exact boundary the aggregate/detail permission split protects.",
        "Consumes the aggregate and detail stores.",
        "Filter by any of the published dimensions; date presets adjust at "
        "midnight; interval breakdown exports take an explicit granularity. "
        "Drill-down from any performance view to the interaction detail page, "
        "subject to interaction-query permission. [GEN-COLS; GEN-EXPORT; "
        "GEN-PDASH]",
        "Multi-target filtering across departments, contact centres, coaching "
        "teams, users and rooms, with \"Only departments, contact centers, and "
        "main lines can be mixed together\". BI reports carry named default "
        "filters (e.g. \"Calls is Entry Point Call\", \"Calls Start Time\", "
        "\"Call Target Name\") and drill through to call records in a popup: "
        "\"Click the day to view a pop-up of the call records - call duration, "
        "start time, disposition, and call summary - without having to leave "
        "the page.\" Critically, most filters do NOT carry into the export. "
        "[DP-KEY; DP-BI; DP-EXPORT]",
        "Report criteria include a Quality of Service tab where the abandon "
        "minimum-time threshold is \"Overridable in the Criteria menu\" - i.e. "
        "the same report run by two people with different criteria returns "
        "different abandon counts. Aceyus VUE (add-on) limits drills: \"All "
        "data drills have a maximum of 100 rows.\" [F9-DS ABANDONED; Aceyus VUE "
        "documentation]",
        "Two traps worth carrying forward. Dialpad's - only the target and date "
        "filters reach the export - means the CSV can legitimately disagree "
        "with the screen it was exported from. Five9's - the abandon threshold "
        "is overridable per report run - means two correct runs of the same "
        "report can disagree. Genesys avoids both by applying filters uniformly "
        "and keeping thresholds at org level. Genesys's filter surface is also "
        "an order of magnitude wider.",
        "Every filter on the screen applies to the export, always. Thresholds "
        "live in configuration, not in report criteria. Drill-down from any "
        "number to the interactions behind it, gated by detail permission.",
        "GEN-COLS; GEN-EXPORT; GEN-PDASH; DP-KEY; DP-BI; DP-EXPORT; F9-DS; "
        "Aceyus VUE documentation",
        "High.",
    ],
    [
        A,
        "Export formats and row limits",
        "What you get when you press download, and where it stops.",
        "historical",
        "The practical ceiling on self-service reporting. Row limits are poorly "
        "published across all three.",
        "Genesys: CSV and PDF from views; JSON from APIs; PCAP for SIP "
        "diagnostics; recordings as OGG_OPUS/MP3/WAV/WEBM (voice), HTML "
        "(digital), WEBM (screen); Terraform for configuration via CX as Code. "
        "Dialpad: CSV, delivered as an emailed download link; BI reports offer "
        "\"multiple formatting and selection options\". Five9: CSV/XLS by email "
        "or FTP; HTML and PDF on the Aceyus add-on.",
        "Export is asynchronous on all three - the file arrives by email or "
        "link rather than downloading inline.",
        "Genesys scheduled exports EXPIRE and \"Genesys Cloud sends daily email "
        "notifications to users with expired exports or exports expiring "
        "soon\". Static links let a third-party tool pull the latest run "
        "repeatedly.",
        "Whatever the report is scoped to.",
        "Genesys splits export into six permissions: Data Export All, Publish "
        "(to email addresses), Schedule, Static Link View, plus Custom "
        "Participant Attributes view. Dialpad: \"Standard plan users have a "
        "limited set of export options.\"",
        "Export capability is a plan feature on Dialpad (limited on Standard). "
        "Not separately metered on the others.",
        "An export is data leaving the platform. Genesys's static link is "
        "explicitly shareable with third-party applications, which makes it "
        "both the most useful and the most dangerous export surface documented "
        "here - \"The user's export configuration dictates the control over "
        "data shared within a static link export.\"",
        "Feeds BI, warehouses and finance.",
        "CSV or PDF per view, ad hoc or scheduled, delivered to the Genesys "
        "Cloud inbox or to email addresses, with an optional static link for "
        "repeated third-party pull via an OAuth client. \"Include all columns\" "
        "is available ad hoc but \"not available for the scheduled exports\". "
        "60+ views are listed as exportable. Row limits NOT DOCUMENTED. "
        "[GEN-EXPORT; GEN-SCHEXP]",
        "CSV only, always by emailed link: \"Once you select Export, the report "
        "is shared via email. You'll receive a link to download the CSV file "
        "directly to your device.\" Row limits NOT DOCUMENTED. [DP-EXPORT]",
        "Email (default) or FTP, with the FTP target given as an inline script "
        "block including host, login, password, onFailure address, folder and a "
        "strftime filename pattern. Core VCC row limits NOT DOCUMENTED; the "
        "Aceyus add-on publishes a 100-row drill limit and Inference publishes "
        "\"a CSV export limit for the first 10,000 rows of the datastore... a "
        "million data row limit overall\". [F9-SCHED; Aceyus VUE; F9 Inference "
        "FAQ]",
        "Nobody publishes a row limit for their core report export, which is "
        "the most consequential undocumented number in this whole area - it is "
        "discovered when a month-end export silently truncates. Five9's "
        "plaintext FTP password in the schedule definition is a security "
        "posture worth NOT copying. Genesys's static link is the only "
        "pull-based export among the three and is the right primitive for a "
        "warehouse feed.",
        "CSV and XLSX, asynchronous with an emailed link, plus a signed pull "
        "URL for warehouse feeds. Publish the row limit next to the export "
        "button and warn on truncation rather than truncating silently. Never "
        "store an FTP password in a schedule definition.",
        "GEN-EXPORT; GEN-SCHEXP; DP-EXPORT; F9-SCHED; Aceyus VUE; F9 Inference "
        "FAQ",
        "High on formats. Low on row limits - none of the three publishes one "
        "for its core export, and that absence is itself the finding.",
    ],
    [
        A,
        "Scheduled delivery and recipients",
        "Reports that turn up in an inbox on their own.",
        "historical",
        "The feature that decides whether reporting is used by more than the "
        "person who built it.",
        "Frequency options - Genesys: Run Once or Recurring, with granularity "
        "varying by period. Dialpad: daily, weekly or monthly. Five9 core: one "
        "time, interval, hourly, by minute (minimum 2), monthly, or once a "
        "year, plus day-of-week and nth-weekday-of-month patterns (Aceyus). "
        "Five9 also notes \"You can run custom reports by calling the reporting "
        "APIs at 15-minute or other scheduled interval.\"",
        "Delivery on the schedule; content as of generation time.",
        "Genesys scheduled exports expire and must be renewed. Aceyus retains a "
        "configurable number of past runs per schedule on the server.",
        "Whatever the report is scoped to - which is the risk: a schedule "
        "outlives the person who set it.",
        "Genesys: Analytics > Data Export > Schedule, and Publish for emailing "
        "to addresses - two separate permissions, so you can let someone "
        "schedule to themselves without letting them mail data outward. "
        "Dialpad: admins and supervisors. Five9: report scheduling permission.",
        "Not separately charged.",
        "A schedule mails data out of the platform on a recurring basis to a "
        "list nobody re-reviews. Expiry (Genesys) is the only published control "
        "against that among the three, and it is a good one.",
        "Consumes any report. Feeds finance, operations and executive routines.",
        "Run Once or Recurring, delivered to the Genesys Cloud Scheduled "
        "Exports view or to email addresses, with a time-zone selector, "
        "optional static link, and expiry with daily reminder emails. Exports "
        "can be enabled/disabled, copied, rerun, edited, renewed and deleted "
        "from the Scheduled Exports view. [GEN-EXPORT; GEN-SCHEXP]",
        "\"Use our scheduled reports feature to have reports delivered to your "
        "inbox on a daily, weekly, or monthly cadence\" - name the report, pick "
        "the frequency, save. Alert recipients are separately customisable per "
        "alert. [DP-EXPORT; Dialpad 'Scheduled Reports'; DP-ALERTS]",
        "Schedules can be created from a report output page, from the report "
        "wizard, or from the Scheduled Reports tab. Delivery by Email (default) "
        "or FTP. \"You may edit or delete the schedule, but you cannot delete "
        "the report.\" The Aceyus add-on adds interval, hourly, by-minute "
        "(minimum 2), yearly and nth-weekday patterns, with attach/link/zip "
        "email options, FTP and UNC targets, a per-schedule retention count, "
        "recipient distribution lists and styling. [F9-SCHED; Aceyus VUE Report "
        "Save Options]",
        "Five9 (with Aceyus) has by far the richest scheduling, including "
        "sub-hourly delivery, which the other two do not offer. Genesys is the "
        "only one that makes schedules EXPIRE, and the only one that separates "
        "'schedule a report' from 'mail it to an external address' as two "
        "permissions. Those two controls together are the answer to the "
        "recurring-export-nobody-owns problem, and neither of the other vendors "
        "has either.",
        "Daily, weekly and monthly delivery to named recipients, with a "
        "separate permission for external addresses, an expiry date on every "
        "schedule, and a renewal reminder. Copy the Genesys expiry model - a "
        "schedule that never expires becomes an unowned data feed.",
        "GEN-EXPORT; GEN-SCHEXP; DP-EXPORT; Dialpad Scheduled Reports; "
        "DP-ALERTS; F9-SCHED; Aceyus VUE",
        "High.",
    ],
]
