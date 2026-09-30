# -*- coding: utf-8 -*-
"""Area 7 - Voice quality / QoS reporting.

Source keys as in Areas 1-6, plus:
  GEN-MES     Genesys swagger, AnalyticsMediaEndpointStat definition
  GEN-SIPDIAG help.mypurecloud.com/articles/... SIP Diagnostics (via GEN-RET)
  GEN-MEDIA   help.mypurecloud.com/articles/monitor-cloud-media-resources/
  DP-QOS      help.dialpad.com/docs/quality-of-service-dashboard
  DP-CQ       help.dialpad.com/docs/call-quality-overview
  F9-VI       documentation.five9.com/bundle/voice-insights/... and
              .../voice-insights-number/... and .../voice-insights-agent/...
  F9-QOSNET   .../technical-reqs/network/other/VoIP-services/quality-of-
              service-features.htm
"""

SHEET = "7 Voice quality"

A = "7 Voice quality"

ROWS = [
    [
        A,
        "Per-call MOS",
        "A single 1-to-5 score for how good a call sounded.",
        "quality",
        "Two completely different ways of producing the same-looking number: "
        "compute it from RTP stream statistics, or ask the user to rate the "
        "call. The vendors split on exactly this.",
        "MOS scale 1 (bad) to 5 (excellent), standardised by ITU-T. COMPUTED "
        "(Genesys): \"minMos - The lowest estimated average MOS among all the "
        "audio streams belonging to this endpoint\", rolled up to the "
        "conversation as \"mediaStatsMinConversationMos - The lowest estimated "
        "average MOS among all the audio streams belonging to this "
        "conversation\" - note both are the MINIMUM, not the mean. SURVEYED "
        "(Dialpad): a 1-5 star user rating which \"correlates to a Mean Opinion "
        "Score (MOS)\". The underlying calculation is NOT PUBLISHED by either.",
        "Per audio stream, per endpoint, per conversation. Genesys computes it "
        "as the call runs; Dialpad collects it after the call ends and only if "
        "the user rates it.",
        "Genesys: on the conversation record, so interaction retention. "
        "Dialpad: on the QoS dashboard, filterable by date, users, departments "
        "and contact centres.",
        "endpoint / conversation / user / department / contact centre.",
        "Genesys: analytics read (it is a field on the conversation record). "
        "Dialpad: \"Company Admins can access analytics for all offices... "
        "Office Admins can access analytics for their office\".",
        "Dialpad: the QoS dashboard needs Support or Sell, or Connect on Pro or "
        "Enterprise - the pricing matrix shows \"Quality-of-service reports\" "
        "blank on Standard and present on Pro and Enterprise (2026-09-08). "
        "Genesys and Five9: included, price NOT PUBLISHED.",
        "No PII in the score; the underlying call record carries it.",
        "Consumes RTP statistics (Genesys) or a user prompt (Dialpad). Feeds "
        "quality dashboards, trend reports and support escalation.",
        "Computed from the media streams and carried on the analytics record at "
        "two levels: AnalyticsMediaEndpointStat.minMos per endpoint and "
        "AnalyticsConversation.mediaStatsMinConversationMos per conversation. "
        "Because both are minima, one bad stream drags the whole conversation's "
        "reported MOS down - deliberately, since that is what the caller "
        "experienced. [GEN-MES; GEN-API]",
        "Surveyed, not computed: \"At the end of each call, Dialpad users can "
        "rate the call using a 1-5 star rating, which correlates to a Mean "
        "Opinion Score (MOS)\". Dialpad publishes the interpretation bands - "
        "\"Best: Over 4.34, Excellent audio - rarely attained in VoIP; High: "
        "4.03-4.34; Medium: 3.6-4.03, Good audio, barely perceptible quality "
        "drop; Low: 3.1-3.6, Audio sounds 'robotic' or 'digital'; Poor: Below "
        "3.1, Broken audio and odd sounds\" - and advises \"Be sure to train "
        "your team(s) to rate calls on a regular basis!\", which concedes the "
        "coverage problem. Calls rated 1 or 2 stars can open a support ticket "
        "at the moment of rating. [DP-QOS]",
        "MOS is not published as a metric in Voice Insights or the standard "
        "report set; Voice Insights reports on connectivity, geography, edges, "
        "protocols and number reputation instead. NOT DOCUMENTED as a per-call "
        "MOS. [F9-VI]",
        "This is the sharpest divergence in the Area and it is easy to miss "
        "because both vendors say 'MOS'. Genesys's is a computed estimate from "
        "packet statistics, available on every call automatically, and reported "
        "as a MINIMUM. Dialpad's is a human star rating on the calls someone "
        "bothered to rate - a satisfaction survey wearing a network metric's "
        "name, with a coverage problem Dialpad itself acknowledges by telling "
        "you to train staff to rate calls. They are not comparable and should "
        "never be charted together. Five9 does not report MOS at all, which for "
        "an enterprise CCaaS is a surprising gap. ITU-T's scale is the only "
        "thing all three agree on.",
        "Compute MOS from RTP statistics per stream and report the MINIMUM per "
        "call, as Genesys does, alongside the coverage (% of calls with media "
        "statistics). If a user star rating is also collected, label it "
        "'user-rated quality' and never call it MOS.",
        "GEN-MES; GEN-API; DP-QOS; DP-CQ; F9-VI; Dialpad pricing matrix "
        "2026-09-08",
        "High.",
    ],
    [
        A,
        "R-factor",
        "The transmission-rating number that MOS is usually derived from - "
        "0 to 100 rather than 1 to 5.",
        "quality",
        "Closer to the network than MOS and more useful for diagnosis, because "
        "it is not compressed into a five-point scale.",
        "\"minRFactor - The lowest R-factor value among all of the audio "
        "streams belonging to this endpoint\"; "
        "\"mediaStatsMinConversationRFactor - The lowest R-factor value among "
        "all of the audio streams belonging to this conversation\". Again "
        "minima, not means.",
        "Per stream, per endpoint, per conversation.",
        "On the conversation record; interaction retention.",
        "endpoint / conversation.",
        "Analytics read.",
        "Included.",
        "None.",
        "Consumes RTP statistics. Feeds MOS estimation and diagnosis.",
        "Published as a first-class field at both endpoint and conversation "
        "level, alongside minMos. [GEN-MES; GEN-API]",
        "Not reported. NOT DOCUMENTED. [DP-QOS]",
        "Not reported. NOT DOCUMENTED. [F9-VI]",
        "Only Genesys reports R-factor, and it is the more diagnostically "
        "useful of the two numbers - a drop from 93 to 78 is legible in a way "
        "that 4.4 to 4.0 is not. Publishing both, as minima, at both endpoint "
        "and conversation level, is the most complete voice-quality data model "
        "of the three by a wide margin.",
        "Record R-factor per stream alongside MOS and expose both; use R-factor "
        "for engineering and MOS for reporting to non-engineers.",
        "GEN-MES; GEN-API; DP-QOS (absent); F9-VI (absent)",
        "High.",
    ],
    [
        A,
        "Jitter, packet loss and latency",
        "The three network faults that actually cause bad audio.",
        "quality",
        "Counted per audio stream from RTP. The raw evidence behind any MOS "
        "figure; without them a MOS drop cannot be diagnosed.",
        "Genesys publishes six packet counters and one latency figure per "
        "endpoint: receivedPackets (\"the total number of packets received for "
        "all audio streams belonging to this endpoint (includes invalid)\"), "
        "discardedPackets (\"received too late or too early, jitter queue "
        "overrun or underrun\"), duplicatePackets (\"received with the same "
        "sequence number as another one recently received\"), invalidPackets "
        "(\"malformed or not RTP packets, unknown payload type, or discarded "
        "probation packets\"), overrunPackets (\"no room in the jitter queue "
        "when it was received\"), underrunPackets (\"received after their "
        "timestamp/seqnum has been played out\"), and maxLatencyMs (\"the "
        "maximum latency experienced by any audio stream belonging to this "
        "endpoint, in milliseconds\"). Loss rate is NOT published as a derived "
        "percentage - you compute it from the counters.",
        "Per endpoint per call, with an eventTime stamp.",
        "On the conversation record; interaction retention. Also recoverable "
        "from SIP PCAPs for 21 days.",
        "endpoint / stream / conversation.",
        "Analytics read; PCAP access is a telephony-admin function.",
        "Included.",
        "PCAPs can contain media - treat as recordings for access purposes.",
        "Consumes RTP. Feeds MOS/R-factor, trend reports and escalation.",
        "The seven fields listed in column F, each per endpoint, with "
        "codecs and eventTime alongside. This is stream-level truth, not a "
        "summary. [GEN-MES]",
        "Explained but not measured: \"The three most common culprits of poor "
        "call quality are Latency, Jitter, or Packet Loss. Latency: The amount "
        "of time it takes for a block of information (a packet) to travel "
        "across your network. Callers recognize latency as a delay in their "
        "audio. Jitter: A change in the amount of time it takes for a packet to "
        "travel across your network. Callers recognize jitter as choppy audio. "
        "Packet Loss: When packets are inadvertently dropped during their "
        "travel across your network. Callers recognize packet loss as a drop in "
        "audio.\" No per-call jitter, loss or latency figures are reported. NOT "
        "DOCUMENTED as metrics. [DP-CQ]",
        "Not reported per call. Five9 addresses QoS at the network-"
        "configuration layer instead: \"Five9 VCC uses Diffserv QoS markings of "
        "SIP and RTP network packets\" with published port ranges (RTP source "
        "UDP 8000-8015, destination UDP 1025-65535; SIP source UDP 5060, "
        "destination UDP 5080) and the honest limitation that \"Five9 VCC does "
        "not mark the DSCP header on packets leaving the workstation destined "
        "for the Five9 network.\" NOT DOCUMENTED as per-call metrics. "
        "[F9-QOSNET]",
        "Genesys is the only one of the three that gives you the packet "
        "counters, and it is the difference between being able to diagnose a "
        "quality complaint and being able only to confirm it. Dialpad defines "
        "the three faults clearly for the reader and then reports none of them. "
        "Five9 helps you configure the network and reports none of them either. "
        "For a platform operator, these counters are the single most valuable "
        "thing in this Area - they are what turns 'the audio was bad' into "
        "'the jitter buffer overran on the agent side'.",
        "Record and expose per-stream received/discarded/duplicate/invalid/"
        "overrun/underrun packet counts and max latency, per endpoint, per "
        "call. Derive a loss percentage for reporting but keep the counters. "
        "Directly relevant to us: our own one-way-audio and media-timeout "
        "incidents have been diagnosed by hand from packet counts, which is "
        "exactly what this data model exists to make routine.",
        "GEN-MES; DP-CQ; F9-QOSNET",
        "High.",
    ],
    [
        A,
        "Codec reporting",
        "Which audio encoding the call actually used - which bounds how good it "
        "could ever have sounded.",
        "quality",
        "A per-endpoint attribute. Matters because a MOS ceiling is codec-"
        "dependent and because codec mismatch is a common failure cause.",
        "Genesys: \"codecs - The MIME type(s) of the audio encodings used by "
        "the audio streams belonging to this endpoint\" - plural, so a "
        "renegotiation is visible. Dialpad states its default rather than "
        "reporting per call.",
        "Per endpoint per call.",
        "On the conversation record.",
        "endpoint / conversation.",
        "Analytics read.",
        "Included.",
        "None.",
        "Consumes SDP/RTP. Feeds MOS interpretation and interop diagnosis.",
        "Reported per endpoint as a list of MIME types. [GEN-MES]",
        "Not reported per call; the default is stated: \"Dialpad uses the OPUS "
        "codec for most voice calls because of its ability to provide extremely "
        "high quality, far beyond other industry-standard codecs (such as "
        "G.711, G.722 and G.729)\", and the MOS standard \"defines how to "
        "calculate MOS for VoIP Quality based on multiple factors such as the "
        "specific codec used\". PER-CALL CODEC NOT DOCUMENTED. [DP-QOS]",
        "Not reported per call. NOT DOCUMENTED. [F9-VI]",
        "Only Genesys reports the codec actually used, and reporting it as a "
        "LIST is the detail that matters - it makes mid-call renegotiation "
        "visible, which is a common cause of audio artefacts nobody can "
        "otherwise explain. Dialpad tells you what it normally uses; Five9 says "
        "nothing. Anyone running a carrier interconnect needs the per-call "
        "answer, not the default.",
        "Record the codec list per endpoint per call. This is directly relevant "
        "to us - our outbound leg has to be forced to PCMU/PCMA because browser "
        "Opus reaching the carrier fails, and a per-call codec field would make "
        "that class of failure self-evident in reporting instead of requiring a "
        "packet capture.",
        "GEN-MES; DP-QOS; F9-VI (absent)",
        "High.",
    ],
    [
        A,
        "One-way audio / media failure detection",
        "Spotting the calls where the line connected but nobody could hear "
        "anything.",
        "quality",
        "The hardest voice failure to detect from signalling alone, because the "
        "call looks answered. Detected from an absence of inbound RTP.",
        "Not published as a named metric by any of the three. The Genesys "
        "packet counters make it derivable - receivedPackets near zero on one "
        "endpoint while the other endpoint sends normally is one-way audio. NOT "
        "DOCUMENTED as a shipped detection anywhere.",
        "Per endpoint per call.",
        "Derivable from the conversation record on Genesys; not derivable at "
        "all on the other two.",
        "endpoint / conversation / trunk.",
        "Analytics read.",
        "Not separately charged.",
        "None.",
        "Consumes RTP counters. Would feed quality alerting and carrier "
        "escalation.",
        "No named one-way-audio metric, but AnalyticsMediaEndpointStat provides "
        "everything needed to derive it (receivedPackets per endpoint, plus "
        "codecs and maxLatencyMs), and SIP PCAPs are retained 21 days for the "
        "signalling side. DERIVABLE, not shipped. [GEN-MES; GEN-RET]",
        "Not documented. The QoS dashboard shows user ratings, which would "
        "catch a one-way call only if the user rated it. NOT DOCUMENTED. "
        "[DP-QOS]",
        "Not documented as a detection. Voice Insights reports connectivity and "
        "answer rates rather than media health. NOT DOCUMENTED. [F9-VI]",
        "Nobody ships one-way audio detection, and it is the single most "
        "common serious voice complaint in real deployments. Genesys is the "
        "only one whose data model makes it computable after the fact. This is "
        "a genuine market gap rather than a comparison point.",
        "Detect it: flag any answered call where one endpoint's received packet "
        "count is below a threshold while the peer endpoint transmitted "
        "normally, and surface it as a distinct call outcome. This is a "
        "recurring live failure mode on our own platform (browser never "
        "allocating a TURN relay, RTP bound to loopback, carrier returning "
        "telephone-event only), every instance of which was found by hand. "
        "Shipping the detection would have caught all of them.",
        "GEN-MES; GEN-RET; DP-QOS (absent); F9-VI (absent)",
        "High that none of the three ships it.",
    ],
    [
        A,
        "Network path, edge and geolocation",
        "Where the call went and which piece of infrastructure it crossed.",
        "quality",
        "Locates a problem to a region, an edge or a client population rather "
        "than to a call. This is where Five9 is strongest.",
        "Not a formula. Five9 Voice Insights Agent Health: \"Connected Voice "
        "Agents - The count of unique Station IDs for Softphone or WebRTC "
        "clients that have established a voice connection\"; \"Connected Voice "
        "Minutes\"; \"# Countries with Connected Agents\"; \"Five9 uses an "
        "IP-based geolocation to map the Softphone and WebRTC signaling IP "
        "addresses to real-world geographic city locations\"; pie charts for "
        "\"Connected Voice Agents by Edge\" and \"by Protocol\" (SIP or "
        "WebRTC).",
        "Aggregated, with published windows: Telco Health calling summary over "
        "30 days, Number Health over 7 days and trends over 90.",
        "Dashboard views; export not documented.",
        "edge / country / city / protocol / station.",
        "Five9: permission group networksvc / voice-insights. Genesys: "
        "Telephony UI > Cloud Media > View and Telephony > Callmetrics > View.",
        "Genesys Cloud Media monitoring is available with BYOC Cloud or Genesys "
        "Cloud Voice. Five9 Voice Insights outbound Number Health \"visualizes "
        "metrics exclusively for Five9 telco customers outbound calls\" - i.e. "
        "it is a benefit of buying Five9's carriage, not of the platform.",
        "Agent IP geolocation is personal data about the employee's location. "
        "None of the three flags this.",
        "Consumes signalling and media. Feeds capacity planning and incident "
        "localisation.",
        "Cloud Media monitoring with gauges for \"Usage toward autoscaling "
        "threshold\", \"Usage of on-demand capacity\" and \"Resource usage\" "
        "(sessions and calls, where \"Each call is made up of multiple sessions "
        "and each session can be... Agents, IVRs, External participants, "
        "Monitors, Barge-in participants\"). Edge identity is carried on the "
        "session (edgeId) and SIP PCAPs are available per call. [GEN-MEDIA; "
        "GEN-API; GEN-RET]",
        "Not documented as a network-path or edge view. The QoS dashboard "
        "filters by user, department and contact centre - organisational, not "
        "topological. NOT DOCUMENTED. [DP-QOS]",
        "The strongest of the three: a Telco Health dashboard (30-day calling "
        "summary, daily calls by direction, call volume split, \"Calling "
        "Traffic by Voice Edge\" with voice edge, direction, calls and minutes) "
        "and an Agent Health dashboard with IP geolocation mapping, connected "
        "agents by edge and by protocol. [F9-VI]",
        "Five9 is clearly ahead: it is the only one of the three that shows you "
        "your traffic by carrier edge and your agents by geography and "
        "protocol, which is exactly the view you need when quality degrades for "
        "one region or one client type. Genesys shows platform capacity rather "
        "than path. Dialpad shows neither. The catch is that Five9's best "
        "views are gated on buying Five9 as your carrier.",
        "A traffic-by-edge and agents-by-region view, plus session and "
        "concurrent-call gauges. Locating a fault to a region or a media server "
        "before touching individual calls is the fastest path through an "
        "incident, and we currently have neither view.",
        "GEN-MEDIA; GEN-API; GEN-RET; DP-QOS (absent); F9-VI",
        "High.",
    ],
    [
        A,
        "Device / endpoint / client health",
        "Whether the problem is the agent's headset, browser, desk phone or "
        "laptop rather than the network.",
        "quality",
        "Endpoint-side reporting. Thinly covered by all three.",
        "Not a formula. Dialpad reports Device Usage as a dimension - "
        "\"Desktop App (Native App Mac or Windows, or the Chrome App), "
        "Forwarding Number (Placed or received a call on another PSTN number), "
        "Mobile HD Calling (VoIP) on iOS or Android, Desk Phone (Any form of "
        "SIP desk phone - Obihai, Polycom, and any SIP device)\". Five9 reports "
        "protocol split (SIP vs WebRTC) and unique Station IDs.",
        "Per call (device dimension) or aggregated (protocol split).",
        "With the call record.",
        "user / device type / station / protocol.",
        "Analytics read.",
        "Included.",
        "Device and station identifiers are attributable to an individual "
        "employee.",
        "Consumes endpoint registration and call setup. Feeds support triage.",
        "Endpoint and station identity carried on the session (stationId, "
        "edgeId), managed vs unmanaged phones as a configuration concept, and "
        "WebRTC client alerting priority so an agent with several clients "
        "logged in has a deterministic one that rings - \"All: Alerts all "
        "logged-in WebRTC clients. Highest priority: Add and prioritized WebRTC "
        "clients.\" Client health as a REPORT is NOT DOCUMENTED. [GEN-API; "
        "Genesys WebRTC client alerting article]",
        "Device Usage is a reportable dimension in the analytics glossary "
        "covering desktop app, forwarding number, mobile VoIP and SIP desk "
        "phone. Headset and hardware health are covered as troubleshooting "
        "articles, not reports. [DP-GLOS; Dialpad headset articles]",
        "Agent Health dashboard reports connected agents by protocol (SIP vs "
        "WebRTC) and unique station IDs; separate documentation covers "
        "headsets, Busylight, headset call control, virtual desktop and remote "
        "agent setup. [F9-VI; F9 headset/VDI/remote agent articles]",
        "All three report the device TYPE and none reports device HEALTH - no "
        "audio-device errors, no CPU or browser diagnostics, no headset "
        "disconnects, in any of the three. Dialpad's device-usage breakdown is "
        "the most useful published dimension because it separates real VoIP "
        "from calls forwarded out to a PSTN number, which are a different "
        "quality problem entirely. Five9's SIP-vs-WebRTC split does the same "
        "job for a different question.",
        "Carry device type and protocol on every call as a reportable "
        "dimension, and separate 'forwarded to an external number' from "
        "in-platform VoIP - they fail differently and mixing them makes a "
        "quality trend meaningless.",
        "GEN-API; Genesys WebRTC client alerting; DP-GLOS; F9-VI",
        "High that device type is reported and device health is not.",
    ],
    [
        A,
        "Carrier / number reputation",
        "Whether the numbers we call FROM are being flagged as spam and "
        "therefore not answered.",
        "quality",
        "Not a media-quality metric at all, but it determines answer rates more "
        "than audio quality does. Five9 is alone in reporting it.",
        "Not a formula. Five9 Number Health reports, per number over a 30-day "
        "window with 90-day trending: Busy Rate (\"The percentage of inbound "
        "calls made to the called number that reach a call status of Busy\") "
        "and Answer Rate (\"The percentage of inbound calls made to the called "
        "number that reach a call status of Answered by either a person, "
        "voicemail, or machine\") for the top 50 inbound called numbers, and "
        "equivalents for the top 50 outbound calling numbers.",
        "Per number; 7-day and 30-day windows, 90-day trend.",
        "Dashboard; export not documented.",
        "per number / per direction.",
        "Five9 permission group networksvc / voice-insights.",
        "\"Voice Insights outbound Number Health dashboard visualizes metrics "
        "exclusively for Five9 telco customers outbound calls\" - gated on "
        "buying Five9 carriage. Separately, Five9 sells a Number Reputation "
        "product and a Pindrop Integration as named add-ons; prices NOT "
        "PUBLISHED.",
        "Caller-ID reputation is a compliance-adjacent concern: a number "
        "flagged for fraud is often a symptom of dialling practice, which "
        "connects this row to Area 12.",
        "Consumes carrier feedback and call outcomes. Feeds dialling strategy "
        "and number rotation.",
        "Not documented as a capability. Genesys documents spam-related "
        "concerns elsewhere but no number-reputation dashboard appears in the "
        "material reviewed. NOT DOCUMENTED. [Genesys RC - absent]",
        "\"Automatic spam call detection\" is listed as an included feature on "
        "every Connect tier (2026-09-08) - i.e. protection against receiving "
        "spam, not measurement of our own numbers' reputation. Outbound number "
        "reputation reporting is NOT DOCUMENTED. [Dialpad pricing matrix]",
        "A dedicated product area: \"The Voice Insights Number Health dashboard "
        "provides essential metrics to help uphold best practices and safeguard "
        "your Caller ID reputation... continuously monitors and tracks changes "
        "to your outbound Caller ID over a 30-day period.\" Stated purpose "
        "includes \"Minimizes Call Blocking\", \"Supports Compliance with "
        "Carrier Standards\" and \"Monitors Changes Over Time: Tracks Caller ID "
        "health trends over 90 days\", with the honest note that \"PSTN "
        "carriers evaluate Caller ID quality based on various factors. A poor "
        "rating can lead to calls being flagged as spam, marked for fraud, or "
        "even blocked.\" Also a separate ANI Rotator product. [F9-VI number "
        "health]",
        "Five9 owns this category and it is the most commercially valuable "
        "capability in this Area for any outbound operation - a blocked number "
        "costs more than a bad codec ever will. Genesys and Dialpad both treat "
        "spam as something that happens TO you. The gating is the catch: "
        "Five9's number health only works if Five9 carries your calls, which is "
        "a deliberate tie between reporting and carriage.",
        "Report per outbound number: answer rate, busy rate and a 30-day trend, "
        "with an alert when answer rate drops sharply - the usual first sign of "
        "a number being flagged. Pair it with number rotation. Cheap to build "
        "off the CDR we already write.",
        "Genesys RC (absent); Dialpad pricing matrix 2026-09-08; F9-VI number "
        "health; Five9 pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Quality trend reporting",
        "Whether call quality is getting better or worse over weeks, not just "
        "what happened on one call.",
        "quality",
        "Aggregation of the per-call quality metrics over time, sliced by the "
        "dimension you suspect.",
        "Not a formula beyond averaging the underlying metric. Published "
        "windows: Five9 Telco Health 30 days, Number Health 7 days with 90-day "
        "trend; Dialpad QoS filterable by date range.",
        "Daily or longer.",
        "Follows the underlying metric's retention.",
        "user / department / contact centre (Dialpad); edge / country / number "
        "(Five9); queue / endpoint (Genesys, by aggregating the record).",
        "Analytics read.",
        "Included where the underlying metric is.",
        "None.",
        "Consumes per-call quality metrics. Feeds network investment decisions "
        "and carrier escalation.",
        "No dedicated quality trend view; MOS and R-factor are fields on the "
        "conversation record and can be aggregated through the normal analytics "
        "queries, which is arguably better - quality trends by queue, agent or "
        "DNIS come free. TREND VIEW NOT DOCUMENTED as a shipped report. "
        "[GEN-MES; GEN-API]",
        "The QoS dashboard shows \"the average rating and the number of rated "
        "calls\" at the top and is filterable by date range, users, departments "
        "and contact centres - so trending is by organisational unit. Note the "
        "denominator problem: an average over rated calls only. [DP-QOS]",
        "Explicit multi-window trending: 30-day calling summary, 7-day number "
        "health, and \"Tracks Caller ID health trends over 90 days, enabling "
        "early detection of any issues\". [F9-VI]",
        "Genesys does not ship a quality trend report but makes quality a "
        "dimension of the general analytics, which is more powerful - you can "
        "ask 'has MOS fallen for this queue' without a special report. Dialpad "
        "ships the trend but over a self-selected sample. Five9 ships explicit "
        "windows but for connectivity and reputation rather than audio quality. "
        "None of the three lets you trend audio quality by CARRIER, which is "
        "the cut that would settle most escalations.",
        "Make MOS, R-factor and loss ordinary dimensions of the analytics store "
        "so they can be trended by queue, agent, region, device type and "
        "carrier without a bespoke report. Carrier is the cut nobody offers and "
        "the one that resolves disputes.",
        "GEN-MES; GEN-API; DP-QOS; F9-VI",
        "High.",
    ],
    [
        A,
        "Alerting on quality degradation",
        "Being told the audio is degrading while calls are still happening.",
        "quality",
        "Thresholds over the live quality metrics. Barely present in any of the "
        "three.",
        "Not a formula. Genesys's general alert engine covers 28 conversation "
        "and presence metrics, none of which is a media-quality metric; its "
        "Anomaly rule type (characteristic Deviation or Score) is the closest "
        "mechanism. Five9's AQM alerts cover conversation dynamics (Dead Air, "
        "Over Talk) rather than network quality.",
        "Would be near real time; not shipped.",
        "n/a.",
        "Would be per queue, edge, region or carrier.",
        "Alert rule permissions.",
        "Not separately charged.",
        "None.",
        "Would consume live media statistics; would feed incident response.",
        "The alert metric enum contains no MOS, R-factor, jitter, loss or "
        "latency metric - the 28 alertable metrics are all conversation, "
        "presence, adherence or event counts. Cloud Media gauges show capacity, "
        "not quality, and there is no documented threshold alert on them. "
        "MEDIA-QUALITY ALERTING NOT DOCUMENTED. [GEN-API CommonRulePredicate; "
        "GEN-MEDIA]",
        "The four contact-centre alerts are service level, agent duty, queue "
        "size and wait time - none is quality. Individual low ratings can open "
        "a support ticket at the point of rating (\"Calls with a 1 or 2-star "
        "rating have the option to open a support ticket with the Dialpad "
        "Support team at the time of rating\"), which is a per-call escalation "
        "path rather than an alert. NOT DOCUMENTED as quality alerting. "
        "[DP-ALERTS; DP-QOS]",
        "AQM alerts cover Dead Air, Over Talk, Sentiment Score and Total Hold "
        "Time - conversation dynamics, not network quality. Voice Insights "
        "offers \"actionable insights\" on number health rather than "
        "threshold alerts. NETWORK-QUALITY ALERTING NOT DOCUMENTED. [F9-AQM; "
        "F9-VI]",
        "None of the three alerts on network voice quality, which is "
        "remarkable given all three sell voice as their core product. Dialpad's "
        "one-click support ticket from a 1-star rating is the closest thing to "
        "an escalation path and it depends entirely on a user bothering to "
        "rate. The practical consequence: on all three platforms, a degrading "
        "carrier is noticed by customers before it is noticed by the platform.",
        "Alert on a sustained drop in MOS or a rise in packet loss for a queue, "
        "edge or carrier over a rolling window - not per call, which would "
        "flap. This is the highest-value gap identified in this Area and it is "
        "buildable from the packet counters in row 3.",
        "GEN-API; GEN-MEDIA; DP-ALERTS; DP-QOS; F9-AQM; F9-VI",
        "High that none of the three ships it.",
    ],
    [
        A,
        "Signalling diagnostics (SIP traces)",
        "The call-setup evidence: who sent what to whom, and what came back.",
        "quality",
        "Packet captures of the signalling, retained briefly. The tool of last "
        "resort and the one that actually settles carrier disputes.",
        "Not a formula. Genesys: \"SIP diagnostics stored in SIP PCAP files - "
        "Fixed retention period: Yes - Retention period: 21 days - Export: SIP "
        "Diagnostics - Format: PCAP\".",
        "Per call leg; available for 21 days on Genesys.",
        "21 days (Genesys), PCAP download. Not documented elsewhere.",
        "call / edge / trunk.",
        "Telephony admin, not reporting admin.",
        "Not separately charged.",
        "PCAPs carry signalling metadata and, where media is captured, "
        "conversation content. Access should be logged.",
        "Consumes the signalling layer. Feeds carrier escalation and interop "
        "diagnosis.",
        "A documented, permissioned feature with a published retention and "
        "export format. [GEN-RET; GEN-RETAN]",
        "Not documented. NOT DOCUMENTED. [Dialpad KB - absent]",
        "Not documented as a customer-accessible capability; Five9 documents "
        "QoS marking and port requirements for the customer's own network "
        "instead. NOT DOCUMENTED. [F9-QOSNET]",
        "Only Genesys gives the customer their own SIP traces, and 21 days is a "
        "well-judged window - long enough to investigate a reported incident, "
        "short enough not to become a liability. On the other two, a signalling "
        "question becomes a support ticket. For anyone operating their own "
        "carrier interconnects, self-service traces are the difference between "
        "a same-day resolution and a week of correspondence.",
        "Retain SIP traces for 21 days with per-call self-service download for "
        "telephony admins, and log every download. Every serious voice incident "
        "on our own platform - carrier codec-less answers, INCOMPATIBLE_"
        "DESTINATION, MEDIA_TIMEOUT at 120 s - was settled from exactly this "
        "evidence, gathered ad hoc each time.",
        "GEN-RET; GEN-RETAN; Dialpad KB (absent); F9-QOSNET",
        "High.",
    ],
]
