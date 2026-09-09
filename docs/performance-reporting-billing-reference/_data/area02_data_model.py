# -*- coding: utf-8 -*-
"""Area 2 - Reporting architecture / data model.

The pipeline every later Area references:
  platform events -> interaction (conversation) record -> CDR / usage record
  -> interval aggregation -> report, dashboard, export, API.

Source keys as in Area 1, plus:
  GEN-RET    help.mypurecloud.com/articles/data-retention-periods-by-feature/
  GEN-RETAN  help.mypurecloud.com/articles/retention-period-for-analytics-data-
             and-recording/
  GEN-MAXRET help.mypurecloud.com/articles/set-the-maximum-interaction-data-
             retention-time/
  GEN-PDASH  help.mypurecloud.com/articles/performance-dashboards-overview/
  DP-RET     help.dialpad.com/docs/data-retention-policy
  DP-OMNI    help.dialpad.com/docs/omnichannel-reporting-and-data-apis
  DP-EXPORT  help.dialpad.com/docs/export-your-analytics-data
  F9-SEG     documentation.five9.com/bundle/reports-dashboards/.../call-and-
             interaction-segments/call-events.htm
  F9-ANALYTICS documentation.five9.com/bundle/analytics/.../introduction/
  F9-RATE    documentation.five9.com/bundle/api-docs/.../api-usage/rate-limiting
  F9-RETFAQ  documentation.five9.com/bundle/resource-center/.../how-do-i-
             increase-our-call-log-call-recording-retention.htm
  F9-AITRANS documentation.five9.com/bundle/ai-transcription/.../retention/
             retention-policy.htm
"""

SHEET = "2 Data model"

A = "2 Data model"

ROWS = [
    [
        A,
        "Stage 1 - platform event stream",
        "The raw firehose: every state change the switch and the routing engine "
        "emit as it happens - ringing, answered, held, transferred, agent went "
        "on break.",
        "real-time",
        "Produced by the media/routing layer. Consumed internally to build the "
        "interaction record, and exposed outward as a notification/streaming "
        "channel rather than as a queryable store. You subscribe to it; you do "
        "not run reports against it.",
        "Not a metric. Unit: one event. NOT DOCUMENTED as a retained, queryable "
        "dataset by any of the three - all three treat events as transport, not "
        "storage.",
        "Per event, sub-second. This is the only stage where 'real time' means "
        "actually real time.",
        "Not retained as an event log for customers on any of the three. "
        "Genesys exposes it live through notifications/websocket and streams "
        "audio+metadata via AudioHook; Five9 through its socket/streaming "
        "products; Dialpad through webhooks.",
        "Subscription is per topic - queue, user, conversation.",
        "Developer/integration credentials, not report roles.",
        "Not separately charged on any of the three; the products that consume "
        "it (streaming transcription, third-party WFM) are.",
        "The stream carries audio and PII in flight. It is the surface where a "
        "third party gets raw customer conversation, so contracts and DPAs "
        "attach here.",
        "Feeds every later stage. Consumed by real-time dashboards, streaming "
        "transcription, third-party WFM and QM connectors.",
        "Notifications API (websocket topics), plus AudioHook Monitor - \"a "
        "mechanism and generic protocol to provide a near real-time stream of "
        "voice interactions from the Genesys Cloud platform to any third-party "
        "service endpoint\" - and Transcription Connector for a \"near "
        "real-time stream of voice interactions... to any third-party "
        "transcription service endpoint\". [Genesys AudioHook Monitor / "
        "Transcription Connector articles]",
        "Webhooks and the Digital Engagement REST APIs. The raw event stream "
        "itself is not documented as a customer-facing surface. NOT DOCUMENTED. "
        "[DP-OMNI]",
        "Call events are documented as a data concept rather than a stream: "
        "\"Call events are actions or changes that occur during a call. They "
        "show what happened in the interaction, such as when a call was "
        "answered, placed on hold, transferred, or merged into a conference.\" "
        "Result vocabulary includes Answered, Barge In, Call Merge, Conference, "
        "Consult, Hold, Incoming Call, Incoming Voice Mail, Leave Conference, "
        "Originating Call, Rejected. [F9-SEG]",
        "Genesys is the only one of the three that publishes an open protocol "
        "for the live stream, which is why third-party WFM/QM integrates most "
        "cleanly there. Five9 documents the event vocabulary but as report "
        "data, not as a subscription. Dialpad documents neither. For anyone "
        "building their own analytics, the availability of this stage decides "
        "whether you can compute your own metrics or must accept the vendor's.",
        "Keep the event stream as the system of record and derive everything "
        "else from it, so a metric definition can be changed and replayed "
        "rather than only applied going forward. Publish the event vocabulary "
        "(Genesys/Five9 both do) so integrators are not reverse-engineering it.",
        "Genesys AudioHook Monitor and Transcription Connector articles; "
        "DP-OMNI; F9-SEG",
        "Medium-high. All three under-document this stage; the absence is the "
        "finding.",
    ],
    [
        A,
        "Stage 2 - interaction / conversation record",
        "One row per customer contact, from first ring to final wrap-up, "
        "however many people and transfers it involved.",
        "historical",
        "Assembled from the event stream when the interaction ends (and "
        "progressively while it is live). This is the canonical unit: every "
        "queue metric is an aggregation over these, and every drill-down lands "
        "on one.",
        "Not a metric. One record per conversation, keyed by a conversation/ "
        "interaction ID, carrying start, end, direction, division, and the "
        "nested participant/session/segment tree.",
        "Per interaction. Complete once the interaction and its ACW finish; "
        "queryable live in a partial state.",
        "Genesys: 90 days to 5 years, default undefined (see the retention "
        "row). Dialpad: until deleted, or per retention policy. Five9: "
        "commercially negotiated. Exported via detail-query APIs and view "
        "exports.",
        "company / division / queue / agent / campaign / DNIS / external "
        "contact.",
        "Analytics read permission; on Genesys additionally gated by the "
        "record's own accessAttributes and divisionIds.",
        "Not separately charged.",
        "Carries ANI, DNIS, remote party name, external contact ID, email "
        "addresses and callback numbers. This record IS the PII surface for "
        "reporting.",
        "Built from events. Feeds the CDR, the aggregate store, QM (which "
        "attaches evaluations to it), and every drill-down.",
        "AnalyticsConversation carries conversationId, conversationStart/End, "
        "originatingDirection, divisionIds, externalTag, selfServed, "
        "customerParticipation, mediaStatsMinConversationMos, "
        "mediaStatsMinConversationRFactor, plus nested evaluations, surveys, "
        "resolutions and participants. Retrieved via "
        "getAnalyticsConversationDetails, postAnalyticsConversationsDetails"
        "Query and postAnalyticsConversationsDetailsJobs. [GEN-API]",
        "The model is Call vs Call Leg: \"A Call is the path from the caller... "
        "to the callee... A Call Leg is a portion of the call between two "
        "devices and every call is made up of several call legs. While a call "
        "counts for the entire duration of the call, a call leg counts for only "
        "a specific segment... Every call leg is a call, but not every call is "
        "a call leg.\" Calls are further typed as Direct call, Operator call "
        "(which creates TWO calls - an entry point call and an operator call) "
        "and Transferred sessions. [DP-KEY]",
        "Two parallel record shapes rather than one: the Call Log data source "
        "(what happened on the call) and the Agent data source (what state the "
        "agent was in). Five9 states plainly that the two disagree: \"each "
        "report is getting information from different data sources... there "
        "will be times when the data will have a slight difference from each "
        "other because of the data being rounded off.\" [F9-KB000015518; F9-DS]",
        "Genesys has a single conversation record with everything hanging off "
        "it - the cleanest model of the three and the reason its drill-downs "
        "always reconcile. Five9 has two records that it openly admits do not "
        "tie, which means 'handle time' has two legitimate answers depending on "
        "which report you ran. Dialpad's operator-call model creates two call "
        "records for one customer contact, so naive counting double-counts "
        "contact-centre traffic. There is no industry standard record shape; "
        "the Genesys conversation/participant/session/segment tree is the most "
        "complete published one.",
        "One interaction record per customer contact with a stable ID, carrying "
        "every leg beneath it - never two peer records for one contact. Our "
        "CDR is currently leg-shaped (the 2026-09-07 direction backfill was a "
        "symptom: an agent's own outbound leg filed as an inbound missed call), "
        "so an interaction layer above the CDR is the prerequisite for "
        "trustworthy queue reporting.",
        "GEN-API AnalyticsConversation; DP-KEY; F9-KB000015518; F9-DS",
        "High.",
    ],
    [
        A,
        "Stage 2a - participants, sessions and segments",
        "The tree inside one interaction: who was on it, on which channel, and "
        "what each of them was doing minute by minute.",
        "historical",
        "Participants are the parties (customer, agent, IVR, supervisor). Each "
        "participant has one or more sessions (their leg on a media type). Each "
        "session has segments (talk, hold, wrap-up, alert). Every duration "
        "metric in Area 1 is a sum over segments.",
        "Not a metric. Genesys: conversation -> participants[] -> sessions[] -> "
        "segments[] + metrics[] + mediaEndpointStats[]. Five9: call events and "
        "call segments, where \"Call segments are time-based portions of a "
        "call... bill time, call time, talk time, and optional segments like "
        "consultation time, hold time, and queue time\".",
        "Per segment, sub-interaction. This is the finest grain any of the "
        "three exposes.",
        "Same retention as the parent interaction record. Exported inside the "
        "detail record, not separately.",
        "participant / session / segment; filterable by participant purpose "
        "and media type.",
        "Analytics read; Genesys hides the interactions tab entirely if the "
        "user lacks permission to query interactions.",
        "Not separately charged.",
        "Segments carry addresses (addressFrom/addressTo/addressSelf/"
        "addressOther), ANI/DNIS and the monitored/coached/barged participant "
        "IDs - i.e. evidence of who listened to whom.",
        "The substrate for talk, hold, ACW, alert and wait metrics. Also where "
        "monitoring/coaching/barge events are recorded, which Area 3 and Area "
        "13 depend on.",
        "AnalyticsParticipant (participantId, purpose, userId, teamId, "
        "externalContactId, screenRecording flag, sessions[]) -> "
        "AnalyticsSession (~90 documented fields including ani, dnis, "
        "protocolCallId, recording, snippetRecording, sharingScreen, "
        "monitoredParticipantId, coachedParticipantId, bargedParticipantId, "
        "outboundCampaignId/ContactId/ContactListId, dispositionAnalyzer, "
        "dispositionName, mediaEndpointStats, flow, metrics[], segments[]). "
        "[GEN-API]",
        "Call legs are the documented sub-unit; a segment/participant tree is "
        "not published. Unanswered transfers are sub-typed five ways (Router, "
        "Auto, Forward, DTMF, Scripted IVR). NOT DOCUMENTED as a formal "
        "participant/session/segment model. [DP-KEY; DP-GLOS]",
        "\"Call segments are time-based portions of a call. They measure how "
        "long different phases last, such as bill time, call time, talk time, "
        "and optional segments like consultation time, hold time, and queue "
        "time.\" Separate Multi-Channel Interaction Segments documentation "
        "covers digital. [F9-SEG]",
        "Genesys is an order of magnitude more granular here than the other "
        "two, and it is the reason Genesys can answer questions the others "
        "cannot (per-attempt routing decisions, who barged, per-stream MOS). "
        "Five9's segment list is the practical minimum - note that 'bill time' "
        "sits alongside talk time as a first-class segment, which is exactly "
        "the link between reporting and billing that Area 8 needs. Dialpad's "
        "leg model is the coarsest.",
        "Model it as interaction -> participant -> leg -> segment, and make "
        "'bill seconds' an explicit segment alongside talk and hold, as Five9 "
        "does, so the usage counters in Area 8 derive from the same record as "
        "the KPIs rather than from a parallel pipeline.",
        "GEN-API AnalyticsParticipant/AnalyticsSession; DP-KEY; DP-GLOS; F9-SEG",
        "High.",
    ],
    [
        A,
        "Stage 3 - CDR / usage record",
        "The billing-grade row for a call: who called whom, for how long, over "
        "which trunk, at what rate.",
        "usage-counter",
        "Derived from the same interaction but written for rating rather than "
        "for analysis. Different retention, different residency rules and "
        "different consumers from the analytics record.",
        "One row per billable leg. Duration in billable seconds/minutes with "
        "the vendor's own rounding increment (see Area 9). Time basis: the "
        "billing period, not the reporting interval.",
        "Per call leg, per number, per trunk. Available on a slower cycle than "
        "analytics - usage reports are a download, not a live query.",
        "Genesys: \"Usage reports (including call detail records)\" - \"EU "
        "Regions - one year; AP and US Regions - five years\", downloadable as "
        "CSV. Dialpad: call log entries survive Remove Content and are only "
        "removed by Remove Content and PII. Five9: Call Log retention is "
        "commercially set.",
        "company / office / number / trunk / country.",
        "Billing admin rather than reporting admin on all three - a different "
        "role from the analytics roles in column J elsewhere.",
        "The CDR is the input to every metered charge in Areas 9-11. It is not "
        "itself charged for; longer retention of it is (Dialpad and Five9 both "
        "sell that).",
        "Contains full called/calling numbers. Genesys's residency-linked "
        "retention (1 yr EU vs 5 yr US/AP) is the clearest published example of "
        "a vendor bending retention to a privacy regime.",
        "Consumes the interaction record. Feeds rating, invoicing, usage "
        "reports and fraud/spend controls.",
        "Usage reports including CDRs are a distinct feature from analytics "
        "with their own fixed retention: \"EU Regions - one year; AP and US "
        "Regions - five years\", exported as CSV via \"Download your usage "
        "reports\". [GEN-RET]",
        "The call log entry is treated as separate from call CONTENT: \"Removing "
        "content doesn't remove the listing for entry for the call itself. Nor "
        "does it remove the name or phone number of the caller or the called "
        "party. Names and phone numbers are personal information, but they "
        "aren't 'content'.\" Only \"Remove content and PII\" deletes \"Call Log "
        "PI Details\". [DP-RET]",
        "Call Log is one of the named data sources and carries per-call billing "
        "and quality fields. Retention is not published: \"How can I increase "
        "our retention of call logs and recordings - Reach out to your Five9 "
        "account manager or sales team.\" NOT PUBLISHED. [F9-DS; F9-RETFAQ]",
        "Genesys publishes fixed CDR retention and varies it by region; Dialpad "
        "makes the CDR deliberately survive content deletion, which is the "
        "right call for billing and a real consideration for DSARs; Five9 makes "
        "it a commercial conversation and publishes nothing. The design point "
        "all three share and none states outright: the CDR must outlive the "
        "analytics record, because invoices get disputed after reports get "
        "purged.",
        "Keep the CDR as a separate store from the analytics aggregate, with "
        "its own longer retention, and make content deletion (recordings, "
        "transcripts) independent of CDR deletion - Dialpad's Remove Content vs "
        "Remove Content and PII split is the model to copy.",
        "GEN-RET; DP-RET; F9-DS; F9-RETFAQ",
        "High.",
    ],
    [
        A,
        "Stage 4 - interval aggregation",
        "Pre-computed totals per queue per time slice, so a dashboard does not "
        "have to read a million call records to draw one number.",
        "historical",
        "Metrics are stamped into a time bucket and summed. The stamping rule - "
        "which interval a long call lands in - is the single most "
        "misunderstood thing in contact-centre reporting.",
        "Aggregate = SUM/COUNT of the metric over the interval. Default "
        "stamping: the interval in which the metric COMPLETED (answer time for "
        "ASA, ACW completion for AHT), not the interval the call arrived. "
        "Genesys alone lets you override this.",
        "Configurable granularity down to 15 minutes (Genesys ISO-8601 period, "
        "default = the whole interval), 30-minute half-hour tables (Five9 agent "
        "reports), hourly (Dialpad BI reports).",
        "Genesys: aggregate query and job APIs, CSV/PDF view exports. Dialpad: "
        "CSV export by email + scheduled reports. Five9: report scheduling and "
        "the reporting web service.",
        "Grouped by any dimension the vendor exposes - Genesys publishes 84 "
        "conversation dimensions and 101 flow dimensions.",
        "Analytics read. Genesys's aggregate query is separately permissioned "
        "(Analytics > conversationAggregate > View) from detail query.",
        "Genesys sells a separate Analytics add-on (A3S) for deeper "
        "aggregation - price NOT PUBLISHED. Five9 sells Five9 Analytics and "
        "Aceyus as Advanced Analytics Add Ons - prices NOT PUBLISHED. Dialpad "
        "includes \"Real-time analytics & reporting\" on every Connect tier.",
        "Aggregates carry no PII, which is why they are the safe surface to "
        "expose widely.",
        "Consumes the interaction record. Feeds dashboards, wallboards, "
        "scheduled reports, alert thresholds and BI connectors.",
        "postAnalyticsConversationsAggregatesQuery with interval (ISO-8601 "
        "range), granularity (\"aggregates metrics into subpartitions within "
        "the time interval... The default granularity is the same duration as "
        "the interval\"), timeZone (IANA, default UTC), groupBy (\"Behaves like "
        "a SQL GROUPBY\"), views (custom derived metrics) and - critically - "
        "alternateTimeDimension: \"Choosing 'eventTime' uses the actual time of "
        "the data event.\" Async equivalents exist as ...AggregatesJobs. "
        "[GEN-API]",
        "Analytics are pre-aggregated behind the dashboard; the aggregation "
        "layer itself is not documented as a customer-queryable surface. "
        "Runtime/dashboard analysis data is stored for 30 days. NOT DOCUMENTED "
        "as a query API for voice analytics. [DP-OMNI; DP-EXPORT]",
        "Five9 Analytics is the aggregation product: \"Modern analytics engine "
        "that provides: 30+ modern visualization types, Prebuilt metrics "
        "library, Prebuilt analytical functions, 13-month data retention\" over "
        "\"Curated data sets, including: Interaction statistics, IVR "
        "statistics, Attached variables\". VCC reports aggregate at half-hour "
        "and daily table level (a_daily). [F9-ANALYTICS; F9 OneVue reports]",
        "Genesys's alternateTimeDimension is the standout: it is the only "
        "published mechanism among the three for re-stamping metrics by event "
        "time instead of completion time, which is what you need when a report "
        "has to tie to an operational hour. Five9 publishes a hard 13-month "
        "aggregate retention; Dialpad publishes 30 days for runtime dashboard "
        "data, which is much shorter than most people assume. Nobody's default "
        "granularity is 15 minutes - Genesys defaults to the whole interval, "
        "which quietly hides intraday variation unless you ask for it.",
        "Aggregate at 15-minute granularity, stamp by completion time by "
        "default, and expose an event-time alternative as Genesys does. State "
        "the stamping rule on every interval report so Offered and Handled not "
        "tying per interval reads as expected.",
        "GEN-API; DP-OMNI; DP-EXPORT; F9-ANALYTICS",
        "High.",
    ],
    [
        A,
        "Smallest time bucket",
        "The finest slice of time a report can show.",
        "historical",
        "A property of the aggregation store. Finer buckets cost storage and "
        "query time, which is why vendors cap it.",
        "Genesys: any ISO-8601 period via granularity (P1D, P1DT12H, PT15M); "
        "default = the full interval. Five9: quarter-hour on ACD queue detail "
        "reports, half-hour on agent tables, daily a_daily rollup. Dialpad: "
        "hourly on the BI report set. ICMI notes the industry norm: "
        "accessibility is \"most often measured/tracked in half-hour intervals "
        "(by 31%). The second most common interval is 15-minutes (29%)\".",
        "15 min (Genesys on request; Five9 on ACD queue detail) / 30 min "
        "(Five9 agent tables) / 1 hour (Dialpad).",
        "Follows aggregate retention.",
        "Applies to every grouped dimension.",
        "Analytics read.",
        "Not separately charged.",
        "None.",
        "Determines what WFM can forecast against and how tight an alert "
        "threshold can be.",
        "Fully configurable via the granularity parameter; no published floor. "
        "[GEN-API]",
        "Hourly is the finest published bucket (\"Call Volumes by Hour and Day "
        "of Week\" BI report). Finer granularity NOT DOCUMENTED. [Dialpad BI "
        "reporting article set]",
        "Quarter-hour on queue detail: \"ACD Queue Quality of Service Details - "
        "Displays the number of calls that meet your quality of service "
        "objectives for the selected date, queue, and quarter-hour interval\", "
        "with Quarter hour as a named data source. Half-hour is the standard "
        "AGENT reporting interval (\"Agent Occupancy Report by Half Hour\"), "
        "with a daily rollup table (a_daily). [F9 ACD Queue Reports; "
        "F9-KB000017554; F9 OneVue Agent Occupancy (2025)]",
        "Genesys and Five9 both reach 15 minutes; Genesys by parameter on any "
        "query, Five9 only on the ACD queue detail reports while its agent "
        "tables stay at half-hour - so a Five9 queue metric and an agent metric "
        "cannot be aligned on the same 15-minute grid. Dialpad at hourly cannot "
        "support 15-minute WFM forecasting or tight intraday alerting at all, "
        "which is consistent with WFM being a separate add-on there. Both "
        "half-hour and 15-minute match common industry practice per ICMI (31% "
        "and 29%). Genesys defaults to the whole interval, so intraday "
        "variation is hidden unless asked for.",
        "15-minute buckets, with the interval selectable down to 15 min and up "
        "to daily on every interval report. Anything coarser forecloses WFM "
        "later.",
        "GEN-API; Dialpad BI reporting articles; F9 ACD Queue Reports; "
        "F9-KB000017554; ICMI p.49",
        "High for Genesys/Five9. Medium for Dialpad - hourly is the finest "
        "documented, a finer internal bucket may exist unpublished.",
    ],
    [
        A,
        "Data latency per stage",
        "How stale each screen is: live tiles, near-real-time dashboards, and "
        "historical reports each lag by a different amount.",
        "real-time",
        "Latency is cumulative down the pipeline and is load-dependent. Vendors "
        "are careful to say 'near real time', not 'real time', for anything "
        "past the event stream.",
        "Not a formula. Published figures: Genesys campaign tiles and scheduled "
        "callback lists refresh every 10 seconds; A3S real-time is \"near "
        "real-time (up to 5 seconds)\"; transcription is \"available in the "
        "user interface and API within minutes of the call completing\"; "
        "Conversation Detail Jobs API is \"Populated Nightly\". Dialpad "
        "publishes a per-column figure on its BI reports: \"Availability after "
        "Call End: 5 Minutes\" for Call ID, Target ID, Category List, "
        "endpoints, Start Time, durations and dispositions alike. Five9: NOT "
        "DOCUMENTED as a published latency figure.",
        "Per stage - see the formula cell.",
        "n/a.",
        "n/a.",
        "n/a.",
        "n/a.",
        "None.",
        "Determines whether an alert can be acted on, and whether a wallboard "
        "and a report can legitimately disagree.",
        "Explicit and honest: \"Performance dashboard refresh rate is defined "
        "as the rate at which the system processes the near real-time data at "
        "the earliest possible time and makes it available to the user once all "
        "the jobs along the chain are done. The actual refresh timing depends "
        "on the load on the region at that time, the lag on the user's internet "
        "connection, and the speed at which the user's machine processes the "
        "data.\" Campaign overview updates \"in real time as the campaign "
        "progresses, whenever a value changes\"; interactions and wrap-up "
        "graphs \"every 10 seconds\"; A3S real-time \"up to 5 seconds\". "
        "[GEN-PDASH; GEN-OCD; Genesys 'Overview of the Analytics add-on "
        "solution']",
        "Published per column on the BI reports as \"Availability after Call "
        "End\", uniformly \"5 Minutes\" across Call ID, Target ID, Target "
        "Kind, Category List, Internal/External Endpoint, Start Time, Connected "
        "Duration, Duration, Disposition List and View Call Summary. Runtime "
        "data is served from a separate 30-day store: \"Dialpad "
        "runtime/dashboard analysis data is stored for 30 days. This data is "
        "displayed in the Dashboard, Statusboard, and other runtime screens.\" "
        "No refresh interval published for the LIVE dashboard itself. "
        "[DP-BI-VOLUMES; DP-OMNI]",
        "No published end-to-end latency figure for VCC reporting or Five9 "
        "Analytics. NOT DOCUMENTED. [F9-ANALYTICS; F9-DS]",
        "Dialpad publishes the most concrete number of the three - a flat 5 "
        "minutes from call end to BI availability, stated per column - but only "
        "for its paid BI add-on, and says nothing about the live dashboard. "
        "Genesys publishes no single number but is the only one to define what "
        "refresh rate means and admit it is load-dependent, which is the honest "
        "position. Five9 publishes nothing at either layer, so 'real-time' on "
        "its screens is unverifiable. This matters commercially: an SLA "
        "promising real-time monitoring is unenforceable without a published "
        "latency.",
        "Publish a latency figure per surface and show a 'data as of HH:MM:SS' "
        "stamp on every live tile, as Genesys does with its last-updated "
        "timestamp. A wallboard without a freshness stamp is the fastest way to "
        "lose a supervisor's trust.",
        "GEN-PDASH; GEN-OCD; Genesys Analytics add-on overview; "
        "help.dialpad.com/docs/bi-reporting-call-volumes-by-hour-and-day-of-"
        "week; DP-OMNI; F9-ANALYTICS",
        "High. Dialpad publishes 5-minute BI availability but no live-dashboard "
        "latency; Five9 publishes neither.",
    ],
    [
        A,
        "Interaction / analytics data retention",
        "How long the detailed record of each contact survives before it is "
        "deleted.",
        "governance",
        "A tenant-level setting with a floor and a ceiling, and on Genesys a "
        "one-way ratchet. It also caps recording retention, so it is the "
        "master control.",
        "Genesys: \"90 days to five years. By default, the retention period is "
        "undefined\", minimum 90 days once set; \"After you set the maximum "
        "interaction data retention time, you can change the value to a shorter "
        "or longer duration, but you cannot change the value back to null.\" "
        "Dialpad: \"any retention period in 1-day increments, with the shortest "
        "being 1 day\"; default is until you delete it; \"If your account is "
        "canceled, your data will be deleted after 180 days.\" Five9: NOT "
        "PUBLISHED.",
        "Per tenant (Genesys, Five9 domain); per Office/Department/Contact "
        "centre/Coaching team/User target (Dialpad).",
        "This row IS the retention. Export before expiry: Genesys \"Export view "
        "data\" and Data Extraction (CSV, PDF); Dialpad CSV by email; Five9 "
        "report export.",
        "Genesys: organisation-wide only. Dialpad: five target levels with "
        "inheritance from Office down, overridable per target. Five9: per "
        "domain.",
        "Genesys: Analytics > DataRetention > Edit/View plus Recording > "
        "Recording > View. Dialpad: \"only Company Admins are able to set "
        "retention policies\" - explicitly not Office Admins. Five9: account "
        "team.",
        "Longer retention is a paid extension on two of the three. Dialpad: "
        "\"Users on any of these plans can extend access by purchasing a longer "
        "retention period\", and digital history beyond one year has "
        "\"additional storage and archival options... available for a fee\". "
        "Five9: \"Reach out to your Five9 account manager or sales team.\" "
        "Genesys: NOT PUBLISHED.",
        "The central GDPR/CCPA control. Dialpad's three policy modes - Cleanup "
        "and archive (hide), Remove Content (delete content, keep the call log "
        "row), Remove content and PII (delete external party name/number, "
        "participant IDs, routing data) - are the most granular published "
        "model. Dialpad also warns \"user PII, such as user name, may be "
        "retained in Dialpad's internal changelogs\".",
        "Caps recording retention, transcript retention and analytics "
        "retrievability. Feeds DSAR handling (Area 13).",
        "\"Conversation data (aka interaction data): 90 days to five years. By "
        "default, the retention period is undefined.\" Setting it is a one-way "
        "ratchet away from null, and it OVERRIDES QM policies: \"Even "
        "recordings that are not related to any QM policy are deleted when "
        "their date is beyond the specified maximum interaction data retention "
        "time\", with conflicting QM policies blocking the change until they "
        "are shortened first. [GEN-RET; GEN-RETAN; GEN-MAXRET]",
        "\"By default, Dialpad retains your data until you delete it, cancel "
        "your account, or apply a custom retention policy.\" Separates "
        "RETENTION from ACCESS: \"Essential and Advanced users have a 45-day "
        "access window, while Premium users can access their data for up to a "
        "year.\" Retroactive cleanup is opt-in, irreversible, and unavailable "
        "at office level above 30 sub-targets. Deleted users: data accessible "
        "72 hours, then permanently deleted and anonymised. [DP-RET]",
        "Call log and recording retention are not published and are set "
        "commercially. Five9 Analytics carries \"13-month data retention\". AI "
        "Transcription: \"The default retention period is 60 days... You can "
        "configure a shortened retention period of 1 to 60 days\", per domain, "
        "with permanent removal \"typically... within 72 hours of a "
        "transcription expiring\". [F9-RETFAQ; F9-ANALYTICS; F9-AITRANS]",
        "Three completely different postures. Genesys publishes a range and a "
        "hard 90-day floor, and makes the setting a one-way ratchet that "
        "overrides everything below it - the most rigorous model. Dialpad's "
        "split of retention from ACCESS is the commercially sharpest move in "
        "this whole sheet: your data is kept, but you can only reach it for 45 "
        "days unless you buy Premium or pay for more. Five9 publishes nothing "
        "for its core data and 60 days for transcripts. No industry standard "
        "exists; GDPR requires only that the period be defined and justified, "
        "which is an argument for Genesys's 'you must set a number' approach.",
        "One tenant-level maximum interaction retention with a published "
        "default, a 90-day floor, and per-queue overrides that cannot exceed "
        "it. Do NOT copy the retention/access split - charging to reach data "
        "you are already storing is defensible commercially but reads badly and "
        "invites DSAR argument. State the number on the screen.",
        "GEN-RET; GEN-RETAN; GEN-MAXRET; DP-RET; DP-OMNI; F9-RETFAQ; "
        "F9-ANALYTICS; F9-AITRANS",
        "High.",
    ],
    [
        A,
        "Recording retention",
        "How long call and screen recordings are kept.",
        "governance",
        "Set by policy rather than by a single number on all three, and always "
        "subordinate to the interaction retention ceiling.",
        "Genesys: voice and digital recordings \"No maximum or minimum limit\"; "
        "screen recordings \"Up to 365 days (one year)\" - a hard cap. Dialpad: "
        "follows the retention policy; screen captures are explicitly OUTSIDE "
        "it - \"Screen captures will be retained by default for one year and "
        "then deleted.\" Five9: NOT PUBLISHED.",
        "Per recording; policy applied at QM policy (Genesys) or target "
        "(Dialpad) level.",
        "Genesys export formats: OGG_OPUS, MP3, WAV, WEBM for voice; HTML for "
        "digital; WEBM for screen. Bulk export via the AWS S3 recording bulk "
        "actions integration or the Bulk Action API.",
        "Genesys: per QM policy. Dialpad: Office / Department / Contact centre "
        "/ Coaching team / User. Five9: domain.",
        "Recording admin / QM admin. On Genesys, changing max interaction "
        "retention requires Recording > Recording > View as well.",
        "Storage beyond the included allowance is chargeable - see Area 11. "
        "Genesys publishes a data storage allocation model; Dialpad and Five9 "
        "sell extended retention.",
        "Recordings are the highest-risk data in the platform: voice "
        "biometrics, card numbers, health information. Consent capture and "
        "PCI pause/resume are covered in Area 13.",
        "Feeds QM evaluation, speech analytics and transcripts - all of which "
        "die with the recording.",
        "\"The retention period that you set for your quality management (QM) "
        "policy determines retention of recording files for policy-based "
        "recordings. Screen recording policies have a one-year maximum "
        "retention period. Call recordings and digital recordings have no upper "
        "limits.\" But: \"The recording retention period for a QM policy is "
        "subject to the maximum interaction data retention period... Even "
        "recordings that are not related to any QM policy are deleted when "
        "their date is beyond the specified maximum interaction data retention "
        "time.\" [GEN-RETAN; GEN-RET]",
        "Recordings are \"Hidden\" under Cleanup and archive and \"Deleted\" "
        "under both Remove Content and Remove content and PII. Agent screen "
        "recordings are carved out: \"Are agent screen recordings included in "
        "retention policies? No. Screen captures will be retained by default "
        "for one year and then deleted.\" [DP-RET]",
        "Not published; a commercial conversation (\"Reach out to your Five9 "
        "account manager or sales team\"). NOT PUBLISHED. [F9-RETFAQ]",
        "All three cap screen recording at one year and none caps voice - a "
        "genuine industry convergence, and worth adopting without further "
        "argument. The divergence is who wins a conflict: Genesys makes "
        "interaction retention override QM policy and blocks you from creating "
        "the conflict in the first place, while Dialpad simply exempts screen "
        "capture from the policy altogether, which is the same outcome reached "
        "less deliberately.",
        "Recording retention set per policy, hard-capped by the tenant "
        "interaction retention, with screen recording capped at 365 days. "
        "Refuse to save a policy that exceeds the ceiling rather than silently "
        "truncating it - Genesys's structural approach beats a validation "
        "message.",
        "GEN-RETAN; GEN-RET; DP-RET; F9-RETFAQ",
        "High.",
    ],
    [
        A,
        "Transcript / speech-analytics data retention",
        "How long the text of a call, and the topics and sentiment found in it, "
        "are kept.",
        "governance",
        "On two of the three the transcript is a dependent of the recording and "
        "dies with it. Five9's AI Transcription is the exception and has its "
        "own short clock.",
        "Genesys: \"The transcript of a recording follows the same retention "
        "period that you set for recording files via quality management (QM) "
        "policy. After the recording is deleted, the related transcripts "
        "delete, along with the topic and sentiment events\"; overall sentiment "
        "score, sentiment trend and acoustics survive \"until all the "
        "recordings with related transcripts are deleted\". Five9 AI "
        "Transcription: default 60 days, configurable 1-60 days per domain. "
        "Dialpad: transcripts follow the retention policy.",
        "Per interaction. Genesys: transcription available \"within minutes of "
        "the call completing\" on Genesys Cloud Voice or BYOC Cloud.",
        "Genesys: Speech and Text Analytics APIs, JSON. Five9: retrieval API "
        "within the window only. Dialpad: export/download before the access "
        "window closes.",
        "Per interaction / per domain / per target.",
        "Speech and text analytics permissions; separate from call analytics.",
        "Speech and text analytics is a paid upgrade on Genesys (\"Add speech "
        "and text analytics upgrade add-on to your organization\") - price NOT "
        "PUBLISHED. Dialpad includes transcription on all tiers; the judgement "
        "built on it (AI Scorecards, AI CSAT, Custom Moments) is add-on. Five9: "
        "AI is bundled at \"3000 minutes per bundled seat + usage\".",
        "Transcripts are full-text PII and are the usual target of redaction "
        "requirements. Genesys's cascade (delete recording -> delete transcript "
        "-> delete topic and sentiment events) is the cleanest published "
        "deletion contract of the three.",
        "Consumes recordings. Feeds QM scorecards, topic/sentiment analytics "
        "and agent assist.",
        "\"The transcript of a recording follows the same retention period that "
        "you set for recording files via quality management (QM) policy. After "
        "the recording is deleted, the related transcripts delete, along with "
        "the topic and sentiment events that the system detects in the "
        "transcript. Overall sentiment score, sentiment trend, and acoustics "
        "data for an interaction are retained until all the recordings with "
        "related transcripts are deleted from the interaction.\" [GEN-RETAN]",
        "\"Transcripts: Hidden / Deleted / Deleted\" across the three policy "
        "modes; \"AI Training Data: Hidden / Deleted / Deleted\". Transcripts "
        "cannot be deleted independently of recordings: \"it can't be set to "
        "delete audio but not transcripts... Remove Content means all "
        "content.\" [DP-RET]",
        "\"The Transcription service stores call transcriptions so you can "
        "retrieve them during a live call and shortly after it ends; it isn't "
        "intended for long-term archival... The default retention period is 60 "
        "days... Minimum configurable shortened retention period 1 day... "
        "Maximum 60 days... Scope: Per domain.\" Expired transcripts are "
        "excluded from retrieval immediately and permanently deleted \"typically "
        "within 72 hours\". \"It applies to transcript text only - it does not "
        "apply to call recordings.\" [F9-AITRANS]",
        "Genesys and Dialpad tie the transcript to the recording; Five9's AI "
        "Transcription deliberately does not, and caps it at 60 days on the "
        "explicit grounds that it \"isn't intended for long-term archival\". "
        "That is the most honest statement any of the three makes about a "
        "derived data type, and it is the right default: a transcript is an "
        "operational artefact, not a record. Dialpad's inability to delete "
        "audio without deleting transcripts (and vice versa) is a real "
        "limitation for anyone with different legal bases for the two.",
        "Transcript retention defaults to the recording's, with an independent "
        "shorter override, and a published deletion cascade: delete recording "
        "-> delete transcript -> delete derived topic/sentiment events. Make "
        "the cascade a documented contract, not an implementation detail.",
        "GEN-RETAN; DP-RET; F9-AITRANS",
        "High.",
    ],
    [
        A,
        "Raw diagnostic / signalling retention",
        "How long the low-level network evidence (SIP traces, packet captures) "
        "is kept for troubleshooting a bad call.",
        "quality",
        "Short-lived by design: high volume, low long-term value, high "
        "sensitivity. It is the data you need within days of an incident and "
        "never again.",
        "Genesys: \"SIP diagnostics stored in SIP PCAP files: Yes (fixed), 21 "
        "days\", exported as PCAP. Dialpad: NOT DOCUMENTED. Five9: NOT "
        "DOCUMENTED.",
        "Per call leg / per edge device. Available for the retention window "
        "only.",
        "Genesys: PCAP download via SIP Diagnostics. The others publish no "
        "export.",
        "Per edge / per trunk / per call.",
        "Telephony admin, not reporting admin.",
        "Not separately charged.",
        "PCAPs can contain signalling metadata and, if media is captured, "
        "conversation content - treat as recordings for access purposes.",
        "Feeds voice-quality investigation (Area 7). Consumes the media layer.",
        "\"SIP diagnostics stored in SIP PCAP files - Fixed retention period: "
        "Yes - Retention period: 21 days - Export: SIP Diagnostics - Format: "
        "PCAP\". Audit trail data is \"available, at a minimum, for data that "
        "is less than one year old\". [GEN-RET; GEN-RETAN]",
        "No published retention for signalling diagnostics. NOT DOCUMENTED. "
        "[Dialpad KB - absent]",
        "No published retention for signalling diagnostics. NOT DOCUMENTED. "
        "[Five9 documentation - absent]",
        "Only Genesys publishes a number, and 21 days is a sensible one: long "
        "enough to investigate a reported incident, short enough not to become "
        "a liability. The other two say nothing, which in practice means "
        "'ask support'. There is no industry standard, but 21-30 days matches "
        "common carrier practice.",
        "Retain SIP traces for 21 days, published, with a per-call download for "
        "telephony admins. This is directly relevant to us: our own live "
        "incidents (one-way audio, MEDIA_TIMEOUT, carrier-side codec failures) "
        "have all been diagnosed from exactly this data, ad hoc.",
        "GEN-RET; GEN-RETAN; Dialpad KB (absent); Five9 documentation (absent)",
        "High for Genesys. High that the other two do not publish it.",
    ],
    [
        A,
        "Data residency of the analytics store",
        "Which country's servers hold the reporting data, and what that changes.",
        "governance",
        "Region is chosen at tenant creation and is generally not movable "
        "afterwards. On Genesys it visibly changes retention, which is the "
        "clearest evidence that residency is a first-class design constraint "
        "rather than a marketing claim.",
        "Not a formula. Genesys publishes region-dependent CDR retention: EU "
        "one year, AP and US five years. Recording storage can be pinned: "
        "\"Store recordings in local Genesys Cloud regions\". Encryption keys "
        "can be customer-held (AWS KMS symmetric key for recordings and for "
        "conversations).",
        "Per organisation/region. Not a per-report property.",
        "Region determines where exports originate and therefore which transfer "
        "rules apply.",
        "Per organisation.",
        "Set at provisioning; not a report permission.",
        "Regional hosting is not separately priced by any of the three in "
        "published material. NOT PUBLISHED.",
        "The core GDPR question. Genesys is the only one of the three whose "
        "public documentation makes residency change a data-lifecycle "
        "behaviour.",
        "Constrains where recordings, transcripts and CDRs live, and therefore "
        "what a DSAR can reach.",
        "Region-dependent retention published in the retention table (\"Usage "
        "reports (including call detail records): EU Regions - one year; AP and "
        "US Regions - five years\"). Recording residency controllable via "
        "\"Store recordings in local Genesys Cloud regions\", and customer-"
        "managed encryption via \"Use an AWS KMS symmetric key for "
        "recordings\"/\"...for conversations\". Analytics add-on can be Genesys "
        "hosted (five years) or customer hosted (\"Set by customer\"). "
        "[GEN-RET; Genesys regional recording storage and KMS articles]",
        "Regional data centres exist commercially; residency of the ANALYTICS "
        "store specifically is not documented in the help centre. NOT "
        "DOCUMENTED. [Dialpad KB - absent]",
        "EU and other regional instances exist (eu1.five9.eu), and GDPR/CCPA "
        "handling is documented, but residency of the reporting store "
        "specifically is not published. NOT DOCUMENTED. [Five9 GDPR and CCPA "
        "Data Protection Requirements; Five9 login domains]",
        "Genesys is far ahead here and it is not close: published per-region "
        "retention, pinnable recording storage, and customer-held encryption "
        "keys for both recordings and conversations. Neither Dialpad nor Five9 "
        "publishes where the analytics store physically lives. For anyone "
        "selling into the EU this is a procurement question that only one of "
        "the three answers in public.",
        "State the region of the analytics store and the CDR store on the "
        "trust page, and let recording storage be pinned per tenant. If we "
        "cannot yet pin it, say so rather than leaving it unstated - our own "
        "portals already span several hosts and the honest answer is per-portal.",
        "GEN-RET; Genesys 'Store recordings in local Genesys Cloud regions'; "
        "Genesys AWS KMS articles; Dialpad KB (absent); Five9 GDPR/CCPA article",
        "High for Genesys. High that the other two do not publish it; medium on "
        "whether an unpublished commitment exists in their contracts.",
    ],
    [
        A,
        "Age-tiered retrievability",
        "Old data does not just get deleted - it gets progressively harder to "
        "reach first. Some APIs stop answering long before the data expires.",
        "governance",
        "A capability ladder tied to data age, separate from retention. It is "
        "the reason 'we keep it for five years' and 'you can report on five "
        "years' are different claims.",
        "Genesys publishes an explicit matrix by age band (<1.5 yrs / 1.5-5 "
        "yrs / >5 yrs). Notably the Analytics Details API answers Yes / No / "
        "No, and automatic QM-policy bulk recording export is available only "
        "under 1.5 years, while the Bulk Action API works at every age.",
        "Per age band. The Conversation Detail Jobs API is \"Populated "
        "Nightly\", so even in-band bulk access is a next-day path, not a "
        "live one.",
        "This row IS the export constraint: it says which export surface still "
        "works at each age.",
        "Applies organisation-wide.",
        "Same permissions; the limit is technical, not role-based.",
        "Not separately charged, but it is the reason long retention without a "
        "planned export is worth little.",
        "Affects DSAR feasibility: if the detail API stops answering at 1.5 "
        "years, a subject request for older data needs the bulk path.",
        "Constrains BI extraction and archival strategy.",
        "Published matrix: Searching for Conversation in Interactions view - "
        "Yes/Yes/Yes. Interaction Details view including recording playback - "
        "Yes/Yes*/Yes*. Recording Bulk Export established via QM Policy "
        "(Automatic) - Yes/N/A/N/A. Recording Bulk Export via Bulk Action API - "
        "Yes/Yes/Yes. Recording Bulk Delete and Bulk Archive via Bulk Action "
        "API - Yes/Yes/Yes. Analytics Details API - Yes/No/No. Analytics "
        "Conversation Detail Jobs API - \"Populated Nightly\". [GEN-RETAN]",
        "The retention-vs-access split is Dialpad's version of this: \"Retention "
        "determines how long your recordings, transcripts, and data are stored "
        "before they're deleted. Access defines how long you can retrieve "
        "recordings, transcripts, and data\", with a worked example of 7-year "
        "retention behind a 45-day access window. [DP-RET]",
        "Not published. NOT DOCUMENTED. [Five9 documentation - absent]",
        "Genesys degrades access technically with age and publishes the ladder; "
        "Dialpad degrades it commercially and publishes the price ladder; Five9 "
        "publishes neither. Both published models make the same underlying "
        "point that buyers routinely miss - retention is not the same as "
        "reportability - and a procurement checklist should ask for both "
        "numbers separately.",
        "Publish two numbers per data type: how long we keep it, and how long "
        "it stays queryable through each surface. If any API stops answering "
        "before the retention date, say so in the same table, as Genesys does.",
        "GEN-RETAN; DP-RET; Five9 documentation (absent)",
        "High.",
    ],
    [
        A,
        "Reprocessing / restatement behaviour",
        "What happens to yesterday's published numbers when a bug is fixed or a "
        "definition changes.",
        "governance",
        "The least documented area across all three vendors, and the one that "
        "does the most damage when it goes wrong.",
        "Not a formula. Documented behaviours: Genesys makes metric definitions "
        "immutable and instead offers alternateTimeDimension to re-stamp at "
        "query time, and warns that a live campaign progress figure can "
        "DECREASE. Dialpad restated its definitions wholesale on a dated "
        "boundary (12 August 2022) and documented the change rather than "
        "backfilling. Five9 documents that two of its own reports disagree by "
        "rounding and does not reconcile them.",
        "n/a - this is a behaviour, not a series.",
        "Restatements are not versioned or exposed as such by any of the three.",
        "Organisation-wide.",
        "n/a.",
        "n/a.",
        "A restatement that changes a figure someone has already invoiced or "
        "reported on is an audit event; none of the three treats it as one.",
        "Touches every metric in Area 1 and every invoice in Area 10.",
        "No published restatement policy. The design instead avoids "
        "restatement: metrics are stamped once at completion, and re-cutting by "
        "event time is a QUERY option (alternateTimeDimension: \"Choosing "
        "'eventTime' uses the actual time of the data event\") rather than a "
        "rewrite. Genesys does document one legitimately moving figure: "
        "\"numberOfContactsCalled statistic decreases when the time for a "
        "recall or rule schedule call is due\". [GEN-API; GEN-OCD]",
        "Handled by dated redefinition rather than backfill: \"On August 12th, "
        "2022, we launched our improved analytics definitions\", with a "
        "dedicated 'Change in analytics definitions' article and a note that "
        "\"Before August 12, 2022, Unanswered Transferred was referred to as "
        "Forwarded.\" Also a dated change to CSAT response rates and exports "
        "(31 March 2022). No general restatement policy - NOT DOCUMENTED. "
        "[DP-GLOS; Dialpad 'Change in analytics definitions'; Dialpad 'Changes "
        "to CSAT response rates and exports March 31, 2022']",
        "No restatement policy. Five9 instead documents the discrepancy and "
        "leaves it: \"there will be times when the data will have a slight "
        "difference from each other because of the data being rounded off\", "
        "and for abandon rate offers \"custom reporting services to address "
        "various configuration approaches\". NOT DOCUMENTED. [F9-KB000015518; "
        "F9-CAG]",
        "Nobody restates. Genesys avoids needing to by making stamping "
        "immutable and re-cutting a query-time option - the strongest design of "
        "the three. Dialpad's approach of announcing a dated definition change "
        "and keeping the old name documented is the strongest COMMUNICATION of "
        "the three, and is worth copying regardless of the underlying "
        "mechanics. Five9's position - two reports that disagree, sold a "
        "consulting engagement to reconcile - is the one to avoid.",
        "Never silently rewrite published figures. When a definition changes, "
        "date the change, keep the old definition documented under its old "
        "name, and mark affected periods on the report. This is live for us "
        "right now: the 2026-09-07 CDR direction backfill rewrote 169 "
        "historical rows across 8 tenant databases and reclassified 99 of them "
        "away from 'Missed' - that is a restatement, and it needs a dated note "
        "on the reports before this week's numbers are read.",
        "GEN-API; GEN-OCD; DP-GLOS; Dialpad 'Change in analytics definitions'; "
        "F9-KB000015518; F9-CAG; /root/AGENT-SYNC/CAMPAIGN-SYNC.md (our own, "
        "2026-09-07)",
        "High on the vendor behaviours. High that none publishes a restatement "
        "policy.",
    ],
    [
        A,
        "Query surfaces - live, detail, aggregate, job",
        "The four different doors into the data, each with different limits: a "
        "live tile, one interaction, a grouped total, and a bulk overnight "
        "extract.",
        "historical + real-time",
        "Which door you use decides your latency, your row limit and your "
        "permission. Mixing them up is the usual cause of 'the dashboard and "
        "the export disagree'.",
        "Not a formula. Genesys: observation query (live), conversation details "
        "(one record), aggregates query (grouped, synchronous), aggregates/"
        "details JOBS (asynchronous bulk). Five9: reports UI, scheduled "
        "reports, reporting web service, Statistics API. Dialpad: dashboard, "
        "CSV export by email, scheduled reports, REST APIs for digital.",
        "Live: seconds. Detail: on demand. Aggregate: on demand within "
        "retrievability limits. Job: nightly for conversation details.",
        "Each surface has its own export format and limit - see Area 5.",
        "All support the vendor's dimension set for filtering.",
        "Genesys permissions them separately (conversationAggregate vs "
        "conversationDetail), which is how you give a supervisor totals without "
        "giving them customer numbers.",
        "The bulk/BI surfaces are where add-on pricing appears (Genesys "
        "Analytics add-on, Five9 Analytics/Aceyus). Prices NOT PUBLISHED.",
        "The detail surface exposes PII; the aggregate surface does not. "
        "Separating their permissions is the single most useful governance "
        "control in reporting.",
        "Everything in Areas 3-8 is delivered through one of these four doors.",
        "Four distinct API families under /api/v2/analytics/: observations "
        "(live), conversations/{id}/details and conversations/details/query "
        "(detail), conversations/aggregates/query (aggregate), and "
        "conversations/aggregates/jobs plus conversations/details/jobs "
        "(asynchronous, with jobId, results and delete operations). Equivalent "
        "families exist for bots, flows, evaluations, surveys, transcripts, "
        "knowledge, journeys, task management and agent copilot. [GEN-API]",
        "Dashboard and Statusboard (live, 30-day store), CSV export delivered "
        "by email link, scheduled reports daily/weekly/monthly, and REST APIs "
        "for Digital Engagement with a documented 7-day maximum query window "
        "(\"End-start shouldn't be more than 7 days\"). [DP-OMNI; DP-EXPORT]",
        "Supervisor Plus (live), Dashboards and Reports (historical), scheduled "
        "reports, the reporting web service, and Five9 Analytics for "
        "self-service. API limits: \"Do not exceed 5 requests per second (rps) "
        "per user\" and \"Limit to a maximum of 5 users in parallel\", with 429 "
        "handling via Retry-After or exponential backoff. [F9-RATE; F9-DS]",
        "Genesys's split of aggregate from detail permissions is the design "
        "worth taking - it is the only clean way to let a team lead see "
        "performance without seeing customer phone numbers. Dialpad's 7-day "
        "maximum query window on the digital API is a hard practical limit "
        "anyone building a warehouse feed has to page around. Five9's 5 rps / 5 "
        "parallel users is the tightest published rate limit of the three and "
        "effectively rules out real-time API-driven wallboards.",
        "Ship all four doors and permission the aggregate door separately from "
        "the detail door. Publish the rate limit and the maximum query window "
        "next to the endpoint, as Five9 and Dialpad do - an undocumented limit "
        "is discovered in production.",
        "GEN-API; DP-OMNI; DP-EXPORT; F9-RATE; F9-DS",
        "High.",
    ],
    [
        A,
        "Pipeline summary (text diagram)",
        "The whole chain on one line, with where each vendor's data stops.",
        "historical",
        "events -> interaction record (participants > sessions > segments) -> "
        "[CDR / usage record] and [interval aggregate] -> report | dashboard | "
        "scheduled export | API | BI connector. Recordings, transcripts and QM "
        "evaluations hang off the interaction record and inherit its retention "
        "ceiling.",
        "Not a formula. The chain is: raw event (sub-second, not retained) -> "
        "interaction record (complete at wrap-up; 90 d - 5 yr) -> CDR (1-5 yr, "
        "region dependent) -> aggregate (13 months Five9 / 30 days Dialpad "
        "runtime / interaction-retention-bound Genesys) -> report.",
        "See the individual stage rows above.",
        "See the individual stage rows above.",
        "company / division / site / queue / campaign / agent / number at every "
        "stage past the event.",
        "Aggregate and detail permissioned separately (Genesys); target-scoped "
        "(Dialpad); role-scoped (Five9).",
        "Add-on pricing attaches at the aggregate and BI stages, never at the "
        "event or interaction stage.",
        "PII concentrates at the interaction and CDR stages and is absent from "
        "the aggregate stage - which is what makes the aggregate stage safe to "
        "expose widely.",
        "This row is the map for Areas 3 to 13.",
        "Conversation -> participants -> sessions -> segments/metrics/"
        "mediaEndpointStats, with evaluations, surveys and resolutions attached "
        "at conversation level; usage reports/CDRs as a separate feature with "
        "separate fixed retention. [GEN-API; GEN-RET]",
        "Call -> call legs, with Operator Calls producing an entry-point call "
        "plus an operator call; retention policies applied at target level to "
        "the data those interactions produce. [DP-KEY; DP-RET]",
        "Two parallel sources - Call Log (call-shaped) and Agent (state-shaped) "
        "- feeding VCC reports and, above them, Five9 Analytics with 13-month "
        "retention. Call events and call segments describe the sub-call "
        "structure, with bill time as a first-class segment. [F9-DS; F9-SEG; "
        "F9-ANALYTICS]",
        "One conversation record with a nested tree (Genesys) beats two "
        "parallel records that admittedly disagree (Five9) and beats a "
        "leg-oriented model that duplicates contact-centre calls (Dialpad). The "
        "detail worth stealing from Five9 despite that: bill time as a segment, "
        "so billing and reporting share one source.",
        "events -> interaction -> {CDR, aggregate} -> {report, dashboard, "
        "export, API}. One interaction record per contact; bill seconds as a "
        "segment on it; CDR retained longer than analytics; aggregates at "
        "15-minute granularity carrying no PII. Every later Area in this "
        "workbook assumes this shape.",
        "GEN-API; GEN-RET; DP-KEY; DP-RET; F9-DS; F9-SEG; F9-ANALYTICS",
        "High.",
    ],
]
