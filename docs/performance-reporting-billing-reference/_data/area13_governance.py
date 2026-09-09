# -*- coding: utf-8 -*-
"""Area 13 - Report security & governance.

Source keys as in Areas 1-12, plus:
  GEN-AUDIT   help.mypurecloud.com/articles/view-interactions-audit-trail/ and
              .../view-audit-events/
  GEN-REDACT  help.mypurecloud.com/articles/enable-automatic-redaction-of-
              sensitive-information/
  GEN-KMS     help.mypurecloud.com/articles/use-an-aws-kms-symmetric-key-for-
              recordings/ and .../for-conversations/
  F9-PRIV     documentation.five9.com/bundle/htmlprivacycompliance/...
"""

SHEET = "13 Governance"

A = "13 Governance"

ROWS = [
    [
        A,
        "Who can view, build, schedule and export",
        "Splitting reporting rights into separate permissions instead of one "
        "'reports' switch.",
        "governance",
        "The granularity of these permissions decides whether least privilege "
        "is expressible at all.",
        "Not a formula. Genesys splits export alone into six permissions: "
        "Analytics > Data Export > All / Publish (to email addresses) / "
        "Schedule / View / Edit / Delete, plus Analytics > Data Export Static "
        "Link > View and Reporting > Custom Participant Attributes > view. "
        "Aggregate and detail query are separately permissioned (Analytics > "
        "conversationAggregate > View vs interaction-query permission).",
        "n/a.",
        "n/a.",
        "role / division / office / contact centre.",
        "This row IS the permission model.",
        "Not charged, though Dialpad gates export breadth by plan: \"Standard "
        "plan users have a limited set of export options.\"",
        "The Publish permission is the important one - it separates 'can run a "
        "report' from 'can mail data outside the platform', which is the "
        "boundary that matters for exfiltration.",
        "Gates every report in Area 4 and every API in Area 5.",
        "The most granular published model of the three, and the split that "
        "matters most is aggregate vs detail: a supervisor can be given totals "
        "without customer phone numbers. Genesys also hides surfaces rather "
        "than disabling them - \"If the user does not have permissions to query "
        "interactions, Genesys Cloud hides the interactions tab.\" [GEN-EXPORT; "
        "GEN-SCHEXP; GEN-OCD; GEN-API]",
        "Role-and-scope based: \"Company Admins can access analytics for all "
        "Offices, Departments, and individual team members in their company. "
        "Office Admins can access analytics for their Office, Departments, and "
        "individual team members they are the admin of. Department Admins "
        "and/or Contact Center Admins can access analytics for departments "
        "and/or contact centers they are the admin of. Individual team members "
        "can access analytics for their own personal calls and messages. They "
        "can only access company-wide analytics if granted permission by their "
        "account admins.\" Plus a named \"Company-Wide Analytics Manager "
        "Scope\" for BI. [DP-CHART; DP-BI-MAIN]",
        "Permission groups and subsets granted per user in Admin Console (e.g. "
        "group aqm subset dashboards \"View Agentic Quality Management "
        "Dashboard\"; group networksvc subset voice-insights \"Access Voice "
        "Insights\"; group vcc subset domainadmin \"Access billing tab in "
        "portal\"). Supervisor capabilities are assigned per role. [F9-AQM; "
        "F9-VI; F9-PORTAL; F9-SUP]",
        "Genesys's separation of aggregate from detail is the single most "
        "useful governance control in reporting and neither other vendor has "
        "it: it is the only clean way to give a team leader performance data "
        "without giving them customer identities. Dialpad's model is scope-"
        "based and reads more naturally (\"you see what you administer\") but "
        "cannot express 'totals but not numbers'. Five9's group/subset "
        "permissions are granular per feature but the cascading delegation in "
        "the billing portal weakens the whole model.",
        "Separate permissions for: view aggregate, view interaction detail, "
        "build, schedule, export, and publish externally. Default a supervisor "
        "to aggregate-only. Hide surfaces the user cannot use rather than "
        "greying them out.",
        "GEN-EXPORT; GEN-SCHEXP; GEN-OCD; GEN-API; DP-CHART; DP-BI-MAIN; "
        "F9-AQM; F9-VI; F9-PORTAL; F9-SUP",
        "High.",
    ],
    [
        A,
        "Data scoping by division, site, team, queue, self",
        "Limiting what a report can reach, not just who can open it.",
        "governance",
        "Scoping at the DATA layer rather than the report layer. Without it, a "
        "custom report builder becomes a way around the permission model.",
        "Not a formula. Genesys: divisions are a first-class object; "
        "conversations carry divisionIds and accessAttributes (\"Set of "
        "attributes that limit which users can access the conversation\"). "
        "Dialpad: office, department, contact centre, coaching team and user "
        "targets. Five9: agent groups, skills and campaigns.",
        "Applied at query time.",
        "Scoping must survive into the export, or the export is the leak.",
        "division (Genesys); office / department / contact centre / coaching "
        "team / user (Dialpad); agent group / skill / campaign (Five9).",
        "Assigned with the role.",
        "Not charged.",
        "This is what stops a report being a lateral-movement tool.",
        "Gates the analytics store itself.",
        "Divisions plus per-conversation accessAttributes give two independent "
        "scoping mechanisms - one organisational, one per record - which is "
        "unusually strong. A shared dashboard is scoped to the VIEWER's "
        "permissions, not the author's. [GEN-API; GEN-PDASH]",
        "Target-based scoping applied consistently across analytics, retention "
        "and billing, with the same five target types used everywhere. "
        "[DP-CHART; DP-RET; DP-CREDITS]",
        "Group- and skill-based scoping; a per-record access attribute is NOT "
        "DOCUMENTED. [F9-SUP; F9-AQM]",
        "Genesys's per-record accessAttributes are the strongest published "
        "control - they allow a single sensitive interaction to be restricted "
        "regardless of who has queue access, which is what a VIP or an "
        "escalated complaint actually needs. Dialpad's consistency is its "
        "strength: the same five targets scope analytics, retention AND "
        "billing, so an admin only learns one model. Five9 has the weakest "
        "record-level story.",
        "Scope at the data layer by office and queue, with a per-interaction "
        "restriction attribute for sensitive records. Use ONE scoping "
        "vocabulary across reporting, retention and billing, as Dialpad does.",
        "GEN-API; GEN-PDASH; DP-CHART; DP-RET; DP-CREDITS; F9-SUP; F9-AQM",
        "High.",
    ],
    [
        A,
        "PII in reports and exports",
        "Which reports carry customer identities, and what leaves the platform "
        "when someone hits export.",
        "governance",
        "The practical boundary is aggregate vs detail. Aggregates carry no "
        "PII; detail rows carry everything.",
        "Not a formula. PII-bearing fields on the interaction record include "
        "ani, dnis, remote, remoteNameDisplayable, addressFrom/To/Self/Other, "
        "bcc, cc, callbackNumbers, callbackUserName, externalContactId, "
        "participantName. Dialpad's call log export carries \"Internal "
        "Endpoint\" and \"External Endpoint\" phone numbers; its Text logs "
        "export \"includes the actual message content\"; its Power Dialer "
        "export includes \"Lead identifiers and phone numbers\".",
        "Per exported row.",
        "The export is the egress. Genesys's static link is the highest-risk "
        "surface because it is designed to be consumed repeatedly by a third "
        "party: \"You can share the static link exports with users and "
        "third-party applications. The user's export configuration dictates the "
        "control over data shared within a static link export.\"",
        "Whatever the report is scoped to - which is why scoping must apply to "
        "the export, and on Dialpad it does not fully: \"only the Users/Groups "
        "(aka Multi-Target) filter, and the Date filter will apply to the "
        "exported data.\"",
        "Detail-level permission should be separate from aggregate; only "
        "Genesys does this.",
        "Not charged.",
        "This row is the main personal-data exposure in reporting.",
        "Feeds DSAR scope and breach impact.",
        "Detail and aggregate separately permissioned; static links "
        "configurable and explicitly shareable outward; custom participant "
        "attributes need their own permission to export. [GEN-EXPORT; GEN-API]",
        "Export content is documented per report, including that text logs "
        "carry message bodies. The filter-does-not-reach-export behaviour is a "
        "real leak vector: a user who narrows a report on screen and exports it "
        "may get more rows than they saw. [DP-EXPORT; DP-DIALER]",
        "Report data sources are documented field by field, so PII content is "
        "knowable per report; a distinct PII-suppression mode is NOT "
        "DOCUMENTED. [F9-DS]",
        "Dialpad's filter/export mismatch is the most concrete governance "
        "defect found in this workbook: it means the exported file can contain "
        "data the person was deliberately filtering away, and nothing on screen "
        "warns them. Genesys's static links are powerful and correspondingly "
        "dangerous - a URL that always returns the latest export, shareable "
        "with third parties, is an excellent warehouse feed and an excellent "
        "exfiltration channel. Neither vendor offers a PII-suppressed export "
        "mode, which is the obvious missing feature.",
        "Every filter on screen applies to the export, always. Offer a "
        "PII-suppressed export variant (hashed or truncated identifiers) as the "
        "default for anyone without detail permission. Any pull URL is signed, "
        "expiring and revocable.",
        "GEN-EXPORT; GEN-API; DP-EXPORT; DP-DIALER; F9-DS",
        "High.",
    ],
    [
        A,
        "PII in recordings, and redaction",
        "Removing card numbers and other sensitive content from audio and "
        "transcripts.",
        "governance",
        "Two techniques: never capture it (pause/resume, secure IVR) or remove "
        "it afterwards (redaction). The first is far more reliable.",
        "Not a formula. Genesys ships automatic redaction of sensitive "
        "information as a documented feature, plus secure IVR and secure flow "
        "concepts, plus secure pause and resume (documented at least for the "
        "ServiceNow integration). Five9 ships Secure Pay as a named product. "
        "Dialpad: redaction is NOT DOCUMENTED; its retention policy offers "
        "wholesale deletion (\"Remove Content\") rather than selective "
        "redaction, and explicitly cannot be selective: \"it can't be set to "
        "delete audio but not transcripts... Remove Content means all "
        "content.\"",
        "During the call (pause/resume, secure IVR) or after (redaction).",
        "Redacted content should not be recoverable from any export.",
        "policy / flow / interaction.",
        "Recording and quality admin.",
        "Five9 Secure Pay is a named product; price NOT PUBLISHED. Genesys "
        "redaction is part of the platform/analytics stack; price NOT "
        "PUBLISHED.",
        "This row is PCI DSS scope reduction in practice. Genesys defines PCI "
        "DSS in its glossary as \"a set of security policies and procedures for "
        "organizations that accept, process, store or transmit credit card "
        "information\" and publishes a PCI DSS compliance article.",
        "Consumes recordings and flows. Feeds every downstream artefact - "
        "unredacted audio poisons transcripts, evaluations and analytics alike.",
        "\"Enable automatic redaction of sensitive information\" is a "
        "documented feature; secure IVR and secure flow exit are glossary "
        "concepts; secure pause and resume is documented for recordings. A "
        "dedicated PCI DSS compliance article exists. [GEN-REDACT; GEN-GLOS "
        "secure-ivr/secure-flow-exit/pci-dss; Genesys 'Secure pause and resume "
        "call recordings in ServiceNow'; Genesys 'PCI DSS compliance']",
        "Not documented. The only published mechanism is wholesale content "
        "removal via retention policy, which is deletion rather than redaction "
        "and cannot be applied selectively within an interaction. NOT "
        "DOCUMENTED. [DP-RET]",
        "Secure Pay is a named product area in the documentation portal; "
        "handling personal data in text interactions is documented separately. "
        "Automatic redaction of audio is NOT DOCUMENTED. [Five9 Secure Pay "
        "documentation; F9-PRIV]",
        "Genesys is the only one of the three with automatic redaction; Five9 "
        "has a purpose-built secure-payment product; Dialpad has neither and "
        "its all-or-nothing content deletion is the weakest position - a "
        "customer who takes a card number on a recorded line has no way to "
        "remove just that segment. The industry-standard answer is "
        "pause/resume triggered by the agent or the payment flow, which avoids "
        "capture entirely and is what PCI scope reduction actually requires; "
        "post-hoc redaction is a fallback.",
        "Pause/resume driven by the payment step rather than the agent, so "
        "capture never happens, plus post-hoc redaction for what slips through. "
        "Never make deletion the only tool - it destroys the whole recording to "
        "remove sixteen digits.",
        "GEN-REDACT; GEN-GLOS; Genesys PCI DSS and secure pause articles; "
        "DP-RET; Five9 Secure Pay documentation; F9-PRIV",
        "High.",
    ],
    [
        A,
        "Recording consent capture",
        "Evidence that it was lawful to record - see Area 6 for the full "
        "treatment.",
        "governance",
        "Repeated here because consent is a REPORTING governance question too: "
        "if you cannot show which calls were consented, you cannot defend the "
        "dataset the reports are built on.",
        "Dialpad's destination Exception List suppresses recording for "
        "configured area codes, seeded from a published all-party-consent list "
        "(California, Connecticut, Delaware, Florida, Illinois, Maryland, "
        "Massachusetts, Michigan, Montana, Nevada, New Hampshire and others), "
        "with the correct caveat: \"This list is a starting point for "
        "convenience only and is not legal advice.\" Consent EVIDENCE - a "
        "per-call record of the announcement or the exception - is NOT "
        "DOCUMENTED by any of the three.",
        "At call setup.",
        "The absence of a retained consent artefact is the gap.",
        "contact centre / coaching team (Dialpad).",
        "Recording admin.",
        "Not charged.",
        "This is the lawful-basis question for every recording in the estate.",
        "Gates recording, which gates QM, transcripts and speech analytics.",
        "Recording is policy-driven; a consent-capture mechanism is NOT "
        "DOCUMENTED. [GEN-QM]",
        "The only published mechanism, and it is structural: block recording by "
        "destination rather than relying on an announcement. [DP-REC; "
        "DP-CONSENT]",
        "NOT DOCUMENTED. [Five9 documentation]",
        "Dialpad's approach is the strongest published control and the caveat "
        "it attaches is correct practice. What nobody does is RECORD the "
        "consent decision per call, which is what an auditor or a court "
        "actually asks for. A flag on the interaction saying which rule applied "
        "and why it was or was not recorded costs almost nothing and is the "
        "difference between a policy and evidence.",
        "A destination exception list plus a per-call consent flag on the "
        "interaction record: recorded / not recorded / suppressed by rule, with "
        "the rule named. Evidence, not just policy.",
        "GEN-QM; DP-REC; DP-CONSENT; Five9 documentation (absent)",
        "High.",
    ],
    [
        A,
        "Audit log of report and recording access",
        "A record of who looked at what - the control that makes every other "
        "control checkable.",
        "governance",
        "Access logging on the DATA, not just on configuration changes. Only "
        "one vendor publishes it at interaction level.",
        "Not a formula. Genesys interaction Audit Trail, verbatim: \"The Audit "
        "Trail tab displays a history of how users accessed or changed the "
        "interaction, including access to the recordings or changes to "
        "annotations, evaluations, and calibrations\", listing objects and "
        "actions (\"Evaluation: create, delete, read, update\"). Gated on "
        "Audits > Interaction Details > View plus the quality administrator and "
        "quality evaluator roles. Retention: \"Audit trail data is available, "
        "at a minimum, for data that is less than one year old\", and \"Customer "
        "audit data: Yes (fixed), 365 days (one year)\", exportable as JSON via "
        "the Amazon EventBridge integration.",
        "Per access event; loaded on demand per interaction (\"Load All "
        "Audits\").",
        "365 days, JSON via EventBridge.",
        "per interaction / per user / per object type.",
        "A separate Audits permission domain, not part of analytics.",
        "Not charged.",
        "This is the row that lets you answer 'who listened to that customer's "
        "call' - the question that follows every complaint and every leak.",
        "Consumes access events across analytics, QM and recordings.",
        "A first-class audit domain: interaction-level audit trail, an Audit "
        "Events viewer, a WFM audit log viewer, a Change Insight and Audit "
        "Assistant, 365-day retention and JSON export. The interaction audit "
        "trail specifically records READ access to recordings, which is the "
        "hard part. [GEN-AUDIT; GEN-RET; GEN-RETAN]",
        "Not documented as an access audit. Dialpad documents change "
        "notification instead - \"Each time a retention policy is changed, "
        "Company Admins receive an email notification\" - and admits internal "
        "changelogs retain PII: \"user PII, such as user name, may be retained "
        "in Dialpad's internal changelogs for later diagnostic purposes.\" "
        "ACCESS AUDIT NOT DOCUMENTED. [DP-RET]",
        "An Audit Viewer exists with published row limits (10,000 records with "
        "an empty text search, 5,000 with a search term). Whether it records "
        "recording ACCESS as opposed to configuration change is NOT DOCUMENTED. "
        "[Five9 Audit Viewer documentation]",
        "Genesys is far ahead and the specific thing it does that the others do "
        "not is log READ access to a recording. Configuration audit is common; "
        "access audit is rare and is the one that matters after an incident. "
        "Dialpad's candour about PII in internal changelogs is worth noting - "
        "it is honest and it is also a disclosure that its own deletion "
        "guarantees have an exception.",
        "Log read access to recordings, transcripts and interaction detail, not "
        "just configuration changes, with 365-day retention and export. Surface "
        "it per interaction as Genesys does - 'who has listened to this call' "
        "should be one click from the call.",
        "GEN-AUDIT; GEN-RET; GEN-RETAN; DP-RET; Five9 Audit Viewer "
        "documentation",
        "High for Genesys. Medium for Five9 (viewer exists, scope unclear). "
        "High that Dialpad does not document access audit.",
    ],
    [
        A,
        "Retention and deletion per data type",
        "A different clock for each kind of data, and a documented cascade when "
        "one expires.",
        "governance",
        "Fully covered in Area 2; repeated here as the governance control it "
        "is.",
        "See Area 2 for the full tables. The governance-critical mechanics: "
        "Genesys's maximum interaction retention is a ONE-WAY ratchet away from "
        "null and overrides QM policies (\"Even recordings that are not related "
        "to any QM policy are deleted when their date is beyond the specified "
        "maximum interaction data retention time\"), with a published deletion "
        "cascade (recording -> transcript -> topic and sentiment events). "
        "Dialpad's three policy modes and its opt-in, irreversible retroactive "
        "cleanup. Five9's per-domain transcript retention (1-60 days, default "
        "60) with permanent removal \"typically within 72 hours\".",
        "Per data type; see Area 2.",
        "This row IS retention.",
        "organisation (Genesys); five target levels with inheritance (Dialpad); "
        "domain (Five9).",
        "Genesys: Analytics > DataRetention > Edit/View plus Recording > "
        "Recording > View. Dialpad: Company Admins only, explicitly not Office "
        "Admins.",
        "Longer retention is chargeable on all three - Area 11.",
        "The central GDPR control.",
        "Bounds DSAR reach, breach impact and storage cost simultaneously.",
        "A hard floor (90 days), a hard ceiling, a one-way ratchet, an override "
        "of everything below it, refusal to save conflicting policies, and a "
        "published cascade. The most rigorous published model. [GEN-MAXRET; "
        "GEN-RETAN; GEN-RET]",
        "The most granular target model (Office / Department / Contact centre / "
        "Coaching team / User, with inheritance) and the most granular ACTION "
        "model (Cleanup and archive / Remove Content / Remove content and PII, "
        "with a published matrix of what each does to nine data types). "
        "Retroactive cleanup is opt-in and \"irreversible\". [DP-RET]",
        "Per-domain transcript retention with a published default and range; "
        "call log and recording retention are commercial. [F9-AITRANS; "
        "F9-RETFAQ]",
        "Genesys wins on rigour, Dialpad on granularity. Dialpad's three-mode "
        "matrix is the more useful model for a privacy officer because it "
        "distinguishes hiding from deleting content from deleting identity - "
        "three genuinely different legal positions. Genesys's structural "
        "refusal to accept a conflicting policy is the better engineering. "
        "Combining both is the right answer.",
        "A tenant maximum with a 90-day floor that overrides everything "
        "beneath it and refuses conflicting policies, plus Dialpad's three-mode "
        "action model (archive / remove content / remove content and identity) "
        "applied per target. Publish the deletion cascade as a contract.",
        "GEN-MAXRET; GEN-RETAN; GEN-RET; DP-RET; F9-AITRANS; F9-RETFAQ",
        "High.",
    ],
    [
        A,
        "GDPR / data-subject request handling",
        "Finding, exporting and deleting everything about one person on "
        "request.",
        "governance",
        "The operational test of every control above. Documented as an "
        "obligation by all three; documented as a WORKFLOW by fewer.",
        "Not a formula. Five9 publishes the obligation set verbatim: \"Right to "
        "rectification: Customers may update their information as needed. Right "
        "to be forgotten: Customers may request that you delete part or all "
        "their information. Right to data portability and access: Customers may "
        "request a copy of the information that you store. Right to be informed "
        "of a breach: Customers must be notified within 72 hours of a breach... "
        "Data retention: You should retain their data only if you have a valid "
        "business reason.\" Five9 also ships \"Exporting or Deleting Interaction "
        "Data\" in Supervisor Plus as the operational tool.",
        "Per request; response time is a regulatory deadline.",
        "The export must reach the same data the retention policy retains - "
        "which is exactly where Dialpad's retention-vs-access split creates a "
        "problem (Area 11).",
        "per data subject, across every store.",
        "Privacy or compliance role.",
        "Not charged, though Dialpad notes some transitions require support "
        "involvement: \"The remaining PII on call metadata (caller identity, "
        "phone numbers) requires a different process, and you will need to "
        "contact Customer Support for assistance.\"",
        "This row IS the DSAR capability.",
        "Consumes every store. Feeds deletion and export.",
        "Documented as a compliance posture (\"Genesys Cloud and GDPR "
        "compliance\", data privacy request articles) with per-interaction and "
        "bulk deletion via the Recording bulk job API and the maximum "
        "interaction retention setting. A single 'find everything about this "
        "person' workflow is NOT DOCUMENTED. [Genesys GDPR compliance article; "
        "GEN-MAXRET]",
        "Delivered through retention policy modes rather than a per-subject "
        "workflow: \"Remove content and PII... removes from the call history "
        "all data that is personally identifiable: External party name and "
        "number, Call participant IDs, Routing data, All content.\" Deleted "
        "users: \"When a user is deleted, their data can be accessed for 72 "
        "hours. After 72 hours, the user's data is permanently deleted, and all "
        "records associated with that user will be anonymized.\" Timing is "
        "honest and unhelpful: \"If there's a large amount of data to be "
        "processed, removal of content (or deletion) could take several days, "
        "even weeks.\" A per-subject DSAR workflow is NOT DOCUMENTED. [DP-RET]",
        "The most explicit published treatment: a dedicated privacy-compliance "
        "bundle covering GDPR and CCPA requirements, handling personal data in "
        "text interactions, data stored in the product, submitting cases, and a "
        "Supervisor Plus function for \"Exporting or Deleting Interaction "
        "Data\". [F9-PRIV; F9-SUP compliance]",
        "Five9 has the best-documented DSAR story of the three - it names the "
        "rights, maps them to product functions, and gives supervisors a tool "
        "to export or delete interaction data. Genesys has the strongest "
        "underlying machinery (bulk job APIs, per-record access attributes, "
        "published deletion cascade) with the weakest published workflow. "
        "Dialpad's answer is retention policy, which is a blunt instrument for "
        "a per-person request - and its 'several days, even weeks' timing sits "
        "uncomfortably against a one-month statutory deadline.",
        "A per-subject request workflow: search every store by identifier, "
        "produce a portable export, and delete or anonymise on confirmation, "
        "with a completion record. Publish the expected turnaround. Retention "
        "policy is not a DSAR tool.",
        "Genesys GDPR compliance article; GEN-MAXRET; DP-RET; F9-PRIV; F9-SUP",
        "High.",
    ],
    [
        A,
        "Encryption and customer-managed keys",
        "Who holds the key to the recordings.",
        "governance",
        "The control that decides whether the vendor can read your data. Only "
        "one of the three publishes a customer-managed key option.",
        "Not a formula. Genesys: \"Use an AWS KMS symmetric key for "
        "recordings\" and \"Use an AWS KMS symmetric key for conversations\" - "
        "two separate customer-managed key scopes. Encryption keys are a "
        "glossary concept. Dialpad and Five9: transport and at-rest encryption "
        "are asserted commercially (Five9's VCC seat includes SRTP); "
        "customer-managed keys are NOT DOCUMENTED.",
        "Applied at write; affects every read thereafter.",
        "A customer-held key means the customer can render their own data "
        "unreadable - which is a deletion mechanism as well as a "
        "confidentiality one.",
        "organisation.",
        "Security admin.",
        "Not published as a chargeable add-on by any of the three.",
        "The strongest available confidentiality control, and the answer to "
        "'can your staff listen to our recordings'.",
        "Gates recordings and conversation data at rest.",
        "Two documented customer-managed key scopes (recordings and "
        "conversations) using AWS KMS symmetric keys, alongside regional "
        "recording storage. [GEN-KMS; Genesys 'Store recordings in local "
        "Genesys Cloud regions'; GEN-GLOS encryption-key]",
        "Encryption is asserted in security material; customer-managed keys are "
        "NOT DOCUMENTED. [Dialpad security articles]",
        "SRTP is listed inside the VCC seat (\"Virtual Contact Center seat "
        "includes Agent Desktop Plus, Geo Redundancy, SRTP, Call Recording...\"); "
        "customer-managed keys are NOT DOCUMENTED. [Five9 pricing page "
        "2026-09-08]",
        "Genesys is alone in offering customer-managed keys, and offering them "
        "separately for recordings and for conversation data is a genuinely "
        "sophisticated distinction - the two have different access patterns and "
        "different sensitivity. For a regulated buyer this is often a "
        "procurement gate that only one of the three passes. Five9 naming SRTP "
        "in the seat description is a media-encryption claim, not a key-"
        "management one, and the two are frequently conflated in evaluations.",
        "Encrypt at rest by default and offer a customer-managed key for "
        "recordings. Do not present transport encryption (SRTP/TLS) as an "
        "answer to a key-management question.",
        "GEN-KMS; Genesys regional recording storage and encryption-key "
        "articles; Dialpad security articles; Five9 pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Export controls and watermarking",
        "Stopping an authorised export from becoming an unauthorised copy.",
        "governance",
        "Watermarking, download limits and link expiry. Almost entirely absent "
        "across the three.",
        "Not a formula. Watermarking of exported reports or recordings is NOT "
        "DOCUMENTED by any of the three. Related published controls: Genesys "
        "scheduled exports EXPIRE with reminder emails, and static links are "
        "governed by \"The user's export configuration\"; Dialpad exports are "
        "delivered as an emailed download link with no documented expiry.",
        "At export.",
        "This row IS the export control.",
        "per export / per schedule.",
        "Genesys separates Publish (email addresses) from Schedule, which is "
        "the only published control that limits outward distribution.",
        "Not charged.",
        "An emailed CSV of call detail is a permanent, uncontrolled copy of "
        "customer PII the moment it lands in an inbox.",
        "Consumes the export surfaces in Area 4.",
        "Schedule expiry, a separate Publish permission for external addresses, "
        "and configurable static-link exports. Watermarking NOT DOCUMENTED. "
        "[GEN-EXPORT; GEN-SCHEXP]",
        "Exports are delivered by emailed link; expiry, download limits and "
        "watermarking are NOT DOCUMENTED. [DP-EXPORT]",
        "Exports by email or FTP, with the FTP credentials stored in the "
        "schedule definition in plaintext (\"login:'myusername', "
        "password:'mypassword1234'\"). Watermarking NOT DOCUMENTED. [F9-SCHED]",
        "Nobody watermarks. Genesys's export EXPIRY is the only meaningful "
        "published control and is a good one - it forces periodic review of "
        "every recurring data feed. Five9 storing an FTP password in plaintext "
        "inside a report schedule is the single worst security detail found in "
        "this exercise and should not be reproduced under any circumstances.",
        "Expiring signed download links, an expiry date on every schedule with "
        "a renewal prompt, a separate permission for external recipients, and "
        "credentials for delivery targets stored in a secret store and "
        "referenced by handle - never inline in a schedule.",
        "GEN-EXPORT; GEN-SCHEXP; DP-EXPORT; F9-SCHED",
        "High that nobody watermarks. High on the Five9 plaintext-credential "
        "finding.",
    ],
    [
        A,
        "Access to the analytics store itself",
        "What happens to governance when the data leaves for a warehouse.",
        "governance",
        "The point at which the platform's controls stop applying and the "
        "customer's begin. None of the three says this plainly.",
        "Not a formula. Genesys A3S: a Snowflake warehouse with \"support for "
        "single sign-on and multi-factor authentication\" and \"Enterprise "
        "security (SOC2, ISO27001, HIPAA)\", hosted by Genesys (five-year "
        "retention) or by the customer (\"Set by customer\"). Once data is in "
        "the warehouse, platform retention, deletion and DSAR guarantees do not "
        "reach the copy - NOT STATED by any vendor.",
        "Batch.",
        "Warehouse retention is separate from platform retention: five years "
        "Genesys-hosted, customer-defined otherwise.",
        "warehouse-wide - organisational scoping is typically lost at this "
        "boundary.",
        "Warehouse credentials, not platform roles. This is where the careful "
        "permission model of row 1 stops applying.",
        "Add-on pricing NOT PUBLISHED.",
        "The most important unstated risk in Area 5: a customer who exercises "
        "deletion in the platform may still hold the data in their warehouse, "
        "and a DSAR response that ignores the warehouse is incomplete.",
        "Consumes the analytics store. Feeds enterprise BI.",
        "The only vendor to publish a warehouse product, with a documented "
        "security posture and a customer-hosted option. The governance "
        "boundary is not discussed. [GEN-A3S; GEN-LAKE]",
        "Digital history is one year with paid archival; no customer warehouse. "
        "The governance boundary does not arise. [DP-OMNI]",
        "Analytics is hosted with 13-month retention; no customer warehouse. "
        "[F9-ANALYTICS]",
        "Genesys is the only vendor whose product creates this problem, because "
        "it is the only one that gives customers their own copy of the data - "
        "which is also its biggest advantage. The absence of any published "
        "guidance on what happens to deletion obligations across that boundary "
        "is a real gap, and it is the question a privacy officer will ask "
        "first. The honest answer is that the copy becomes the customer's "
        "responsibility, and it should be written down.",
        "If an extract path is offered, state in the documentation that "
        "exported data falls outside our retention, deletion and DSAR "
        "guarantees, and give the customer a deletion feed (tombstone records) "
        "so their warehouse can honour a deletion we process.",
        "GEN-A3S; GEN-LAKE; DP-OMNI; F9-ANALYTICS",
        "High on the products. High that none of the three addresses the "
        "governance boundary.",
    ],
]
