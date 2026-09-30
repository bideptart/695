# -*- coding: utf-8 -*-
"""Cells reused verbatim across modules, each traceable to one cited article."""

DP_SEC = ("Media/transport encryption not stated per-feature in the help centre. Platform baseline: "
          "\"we use encryption to safeguard customer data both in transit and at rest\" (Account Security). "
          "Residency: \"All permanent customer data, such as contact lists, call records, recordings, and transcripts, "
          "is stored in the United States via Google Cloud Platform and backed up daily. Transient customer data "
          "through Dialpad's data centers is held for no more than 72 hours\" (Security FAQs). "
          "Certifications: ISO 27001:2022, ISO 27017:2015, ISO 27018:2019, annually certified; HIPAA-ready with a "
          "one-click BAA; GDPR served by retention policies + DSAR portal (Security FAQs).")

DP_RET = ("Retention: \"By default, Dialpad retains your data until you delete it, cancel your account, or apply a "
          "custom retention policy. If your account is canceled, your data will be deleted after 180 days.\" Custom "
          "policies in 1-day increments at Office / Department / Contact Center / Coaching Team / User targets "
          "(Data Retention Policy).")

DP_EXPORT = ("Export: Analytics > Export (.csv); the file arrives as an emailed download link. Scheduled reports "
             "daily/weekly/monthly; \"The link will expire after 72 hours.\" All downloadable reports are also "
             "available via the Stats API, and scheduled reports can POST a payload with file_url + filename to a "
             "webhook (Export Your Analytics Data; Scheduled Reports; Exporting Dialpad Data to a BI Tool via API).")

DP_LIVE = ("Live Contact Center Dashboard (Support and Sell licences only; Contact Center Admins, Supervisors and "
           "Coaches). Widgets: Handled Calls, Total minutes, Missed Calls, Abandoned Calls, Call Volume by hour, "
           "Average Call Duration, Agent Status, Live Calls (\"the number of calls in progress and queued\"), "
           "Service Level (\"the percentage of calls answered ... within the time threshold set for that Contact "
           "Center (default is 60 seconds)\"). Refresh cadence is not published — the article says only \"real-time "
           "metrics\". Departments have no real-time dashboard at all (Differences Between Departments & Contact "
           "Centers: Real-Time Dashboard — Departments No, Contact Centers Yes).")

DP_QHR = ("Queue Health Report (Analytics > Reports > Queue health; Contact Center Admins and Supervisors). Metrics "
          "with published definitions: Total Conversations (inbound/outbound submetrics), Queued, Answered, Answered "
          "within SLA, Average Speed to Answer (\"includes ring time, time spent in queue or waiting for a callback ... "
          "does not include time spent on an IVR menu\"), Abandoned (\"did not ring any agents and were not forwarded\"), "
          "Average time before abandoned in queue, Average time before abandoned on agent extension, Callbacks "
          "requested, Outbound cancelled, Outbound connected, Longest speed to answer, Average Call Duration (ACD).")

GC_ANALYTICS = ("Genesys analytics expose the routing decision itself as a queryable dimension: "
                "ConversationAggregateQueryPredicate.dimension includes usedRouting, requestedRouting, activeRouting, "
                "routingRule, routingRuleType, routingRing, routingPriority, agentBullseyeRing, selectedAgentRank, "
                "agentScore, eligibleAgentCount, waitingInteractionCount, firstQueue, queueId, dnis, wrapUpCode.")
