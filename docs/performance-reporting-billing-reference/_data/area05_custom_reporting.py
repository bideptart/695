# -*- coding: utf-8 -*-
"""Area 5 - Custom reporting & analytics.

Source keys as in Areas 1-4, plus:
  GEN-CUSTCOL  help.mypurecloud.com/articles/custom-column-sample-formulas/
  GEN-A3S      help.mypurecloud.com/articles/overview-of-the-analytics-add-on-
               solution/
  GEN-LAKE     help.mypurecloud.com/articles/about-genesys-cloud-data-
               lakehouse/ and .../genesys-cloud-data-lakehouse/
  DP-BI-MAIN   help.dialpad.com/docs/dialpad-business-intelligence-bi
  DP-BI-FAQ    help.dialpad.com/docs/dialpad-business-intelligence-bi-faqs
  DP-VIEWS     help.dialpad.com/docs/custom-analytics-report-views
  DP-RATE      developers.dialpad.com/docs/rate-limits (fetched 2026-09-08)
  F9-CUSTDIM   documentation.five9.com/bundle/analytics/.../data-sets/
               custom-dimensions.htm
"""

SHEET = "5 Custom reporting"

A = "5 Custom reporting"

ROWS = [
    [
        A,
        "Report / view builder",
        "Building your own report instead of using one of theirs.",
        "historical",
        "Two different models: modify a shipped view and save it (Genesys, "
        "Dialpad core, Five9 core), or start from a dataset in a separate "
        "analytics product (Genesys A3S, Dialpad BI, Five9 Analytics). The "
        "second is always a paid add-on.",
        "Not a formula. Capability, not calculation.",
        "Query time; bounded by the underlying store's granularity and "
        "retention.",
        "Saved as a report definition; outputs follow the export rules in Area "
        "4.",
        "Whatever the underlying dataset supports.",
        "Genesys: view permissions plus Analytics read. Dialpad core: available "
        "on \"all Dialpad Connect, Dialpad Sell, and Dialpad Support "
        "licenses\". Dialpad BI: \"Company Admin or... Company-Wide Analytics "
        "Manager Scope\". Five9: reporting user role.",
        "Modifying and saving a shipped view is included everywhere. A real "
        "builder is an add-on everywhere: Genesys Analytics add-on (A3S) NOT "
        "PUBLISHED; Dialpad BI \"a paid add-on\" with a 1-month trial, price "
        "NOT PUBLISHED; Five9 Analytics / Aceyus Vue NOT PUBLISHED.",
        "A builder lets a user compose a query that reaches data their role "
        "would not otherwise surface - scoping must be enforced at the dataset, "
        "not in the report definition.",
        "Consumes the aggregate and detail stores. Feeds saved views, "
        "schedules and BI extracts.",
        "Two layers. In-product: performance views with column selection, "
        "custom columns and saved dashboards. Add-on: Analytics add-on (A3S), "
        "\"a fully hosted solution that offers automated data integration, "
        "cloud-scale analytical data warehouse (historical), and real-time "
        "EventBridge data delivered in a dashboard tool\" with \"direct access "
        "via a SQL IDE for queries and creation of customs and views\". "
        "[GEN-COLS; GEN-A3S]",
        "Two layers. Core: \"Each report can have its views modified to suit "
        "your needs, and these views can be saved\", over four default reports "
        "- Agent productivity, Callbacks, Power Dialer, Queue Health. Add-on: "
        "Dialpad BI, \"the power of a full-featured business intelligence tool "
        "directly on top of your Dialpad data\". [DP-VIEWS; DP-BI-MAIN]",
        "Two layers. Core: custom reports built from the standard report "
        "wizard with a criteria menu. Add-on: Five9 Analytics, a \"custom "
        "reporting and analysis portal that allows you to create custom metrics "
        "and KPIs, create custom reports and dashboards, perform spontaneous "
        "analysis and data discovery\" with \"30+ modern visualization types\" "
        "and a 13-month retention. [F9-ANALYTICS; F9-CUSTDIM]",
        "All three follow the same commercial shape - a thin free builder over "
        "shipped views, and a real one sold separately - which is the single "
        "clearest market signal in this workbook. The free tier is deliberately "
        "just enough to stop a deal, not enough to replace a BI tool. Dialpad's "
        "free builder is the thinnest (four reports) and its paid one the most "
        "conventional; Genesys's paid one is the most ambitious (a Snowflake "
        "warehouse you get SQL access to, not a report writer).",
        "Ship column selection, filtering and saved views over every standard "
        "report as a free capability, and treat a full query builder as a "
        "later, separately-priced thing. The free tier must be genuinely "
        "useful - four reports is not.",
        "GEN-COLS; GEN-A3S; DP-VIEWS; DP-BI-MAIN; F9-ANALYTICS; F9-CUSTDIM",
        "High.",
    ],
    [
        A,
        "Custom metrics and calculated fields",
        "Making your own number out of theirs - a service level with a "
        "different denominator, an AHT without hold time.",
        "historical",
        "The capability that resolves every definitional argument in Area 1 "
        "locally. Genesys is unusually generous here and publishes worked "
        "formulas.",
        "Genesys publishes copy-paste sample formulas, including: transfer "
        "rate \"(Transferred / Handle) * 100\"; \"Percentage answered with "
        "outcome-based denominator instead of being based off offered count: "
        "(Answer / ( Answer + Abandon + Flow-Out ) ) * 100\"; \"Average hold "
        "based on handle count: Total Hold / Handle\"; \"Offer count that "
        "excludes conversations that disconnected quickly: Offered - Short "
        "Abandon\"; \"Average handle that excluded hold time: (Total Handle - "
        "Total Hold) / Handle\"; \"Occupancy that includes Communicating: "
        "((Total Interacting + Total Communicating) / (Total Interacting, Idle, "
        "and Communicating)) * 100\"; and four service-level variants matching "
        "the four combinations of the contact-centre analytics options.",
        "Evaluated at query time over the same aggregates.",
        "Custom columns and metrics are part of the report definition, not "
        "stored data.",
        "Same as the underlying view.",
        "Report-builder permission.",
        "In-product custom columns are included on Genesys; deeper custom "
        "metrics are in the paid add-ons everywhere.",
        "A custom metric can silently redefine a number an SLA is written "
        "against - versioning and naming discipline matter more than the "
        "feature.",
        "Consumes base metrics. Feeds saved views, dashboards and scorecards.",
        "Custom derived metric views are a first-class query feature "
        "(ConversationAggregationQuery.views: \"Custom derived metric views\"), "
        "and Genesys publishes a whole article of sample formulas - see column "
        "F. It even publishes the four different service-level formulas "
        "corresponding to its own configuration options, which is effectively "
        "an admission that its default is one choice among four. [GEN-CUSTCOL; "
        "GEN-API]",
        "\"Add automated custom calculations and formatting on your data to "
        "replace manual work you might be doing in a spreadsheet\" - in the "
        "paid BI add-on only. No custom-metric capability in core analytics. "
        "[DP-BI-MAIN]",
        "Custom Dimensions and Custom Measures in Five9 Analytics, built from "
        "published expression tables: \"to create a custom measure to display "
        "Active Talk Time in minutes, build this custom expression... "
        "ng_report_idr__segments__campaigns__ivrs__acds__agents."
        "total_active_talk_time_ms (1000*60)\". Rules: \"Use the pre-built "
        "expressions marked with the * prefix\"; \"Do not use pre-built "
        "expressions with the prefix z... for system use only\"; \"To preserve "
        "syntax, copy and paste from the metrics tables. Do not allow line "
        "breaks.\" [F9-CUSTDIM]",
        "Genesys's sample-formula article is the most useful single page found "
        "in this entire exercise, because it does the vendors' arguments for "
        "them: it hands you the exact expression for each rival definition of "
        "service level, AHT and occupancy. Five9's expression language is more "
        "powerful but raw - column names like "
        "ng_report_idr__segments__campaigns__ivrs__acds__agents are internal "
        "schema leaking into a user-facing builder. Dialpad has nothing without "
        "the add-on.",
        "Ship custom calculated columns over the standard metric set, and "
        "publish a sample-formula page as Genesys does - it is cheaper than "
        "arguing about definitions and it makes the platform's own choices "
        "auditable. Every custom metric carries the author and a definition "
        "string on the report.",
        "GEN-CUSTCOL; GEN-API; DP-BI-MAIN; F9-CUSTDIM",
        "High.",
    ],
    [
        A,
        "Saved views and personal reports",
        "Keeping a report configuration so you do not rebuild it every Monday.",
        "historical",
        "A small feature with an outsized effect on whether reporting gets "
        "used. All three have it; they differ on ownership and survival.",
        "Not a formula.",
        "Instant; the saved object is configuration.",
        "Saved views persist until deleted. On Dialpad they die with the "
        "subscription: \"You will lose access to the Dialpad BI features, and "
        "all existing saved/scheduled reports will be removed from the system.\"",
        "Personal or shared.",
        "Genesys: dashboard ownership with a documented transfer procedure. "
        "Dialpad: personal My reports list. Five9: custom reports can be shared "
        "(\"Reporting | Share a custom report\").",
        "Core saved views are free on Dialpad (\"all Dialpad Connect, Dialpad "
        "Sell, and Dialpad Support licenses\"); BI saved reports need the "
        "add-on.",
        "A shared saved view can widen data access if it is not re-scoped to "
        "the viewer - Genesys scopes to the viewer, which is correct.",
        "Consumes the builder. Feeds scheduled delivery.",
        "Performance dashboards can be private, shared with named users or "
        "public, with documented ownership and a transfer procedure so a "
        "leaver's dashboards survive. [GEN-PDASH; Genesys dashboard ownership "
        "articles]",
        "\"When you configure a default report... you can save the view for "
        "future reference\", with a Modified label appearing next to the title "
        "before saving, then Save new, a title and description, and retrieval "
        "under Reports > My reports. [DP-VIEWS]",
        "Custom reports are saved objects that can be created, accessed, "
        "deleted and shared; schedules attach to them (\"You may edit or delete "
        "the schedule, but you cannot delete the report\"). [F9 'Create, "
        "Access, and Delete a Custom Report'; F9-SCHED]",
        "Dialpad's Modified-label-then-save-new flow is the nicest interaction "
        "of the three and prevents the common accident of overwriting a shared "
        "report. Genesys is the only one that plans for the author leaving. "
        "Dialpad's rule that cancelling BI destroys all saved and scheduled "
        "reports is a real commercial lock-in worth naming: the work you did "
        "inside the add-on does not survive the add-on.",
        "Saved views owned by a user, shareable, transferable on departure, and "
        "scoped to the VIEWER's permissions. Saved definitions must survive a "
        "plan change - deleting a customer's report definitions when an add-on "
        "lapses is a choice, not a necessity.",
        "GEN-PDASH; Genesys dashboard ownership articles; DP-VIEWS; DP-BI-MAIN; "
        "F9 custom report articles; F9-SCHED",
        "High.",
    ],
    [
        A,
        "Filters, segments and filter logic",
        "How precisely you can carve the data - and whether you can express "
        "'this AND (that OR the other)'.",
        "historical",
        "Simple filters are everywhere; boolean filter LOGIC is the paid "
        "differentiator.",
        "Not a formula. Genesys: predicate-based query with clauses that "
        "\"Behave like one clause in a SQL WHERE\" and groupBy that \"Behaves "
        "like a SQL GROUPBY\", over 84 conversation and 101 flow dimensions. "
        "Dialpad core: date plus multi-target. Dialpad BI: \"more complex "
        "filter logic than are available elsewhere in Dialpad's other Analytics "
        "features\". Five9: criteria menus per report, with a Quality of "
        "Service tab that can override thresholds.",
        "Query time.",
        "Filters are part of the saved definition.",
        "Every published dimension.",
        "Report-builder permission.",
        "Complex filter logic is in the paid add-on on Dialpad; included on "
        "Genesys.",
        "A filter that reaches a dimension the user should not see is a "
        "disclosure - scope at the dataset.",
        "Consumes dimensions. Feeds every report.",
        "Full predicate model - clauses, dimensions, operators, groupBy at "
        "multiple levels, flattenMultivaluedDimensions, timeZone as an IANA "
        "name, and alternateTimeDimension. Search filters are \"limited to 200 "
        "total search dimensions\" and the queue list is \"limited to 500\" "
        "with 25 per page. [GEN-API; GEN-COLS]",
        "Core is deliberately limited - date and multi-target only, with \"Only "
        "departments, contact centers, and main lines can be mixed together\", "
        "and the export carries only those two filters. BI adds \"filtering "
        "call data for business hours, for multiple users/contact centers "
        "simultaneously\" and \"custom filters and aggregations... including "
        "using custom date/time intervals, subtotals, and totals\". [DP-KEY; "
        "DP-EXPORT; DP-BI-MAIN]",
        "Per-report criteria menus, including a Quality of Service tab where "
        "the abandon minimum threshold is \"Overridable in the Criteria menu\". "
        "Five9 Analytics adds a full Explore page with custom dimensions and "
        "measures. [F9-DS; F9-CUSTDIM]",
        "Genesys's filter surface is an order of magnitude wider than the "
        "others and is free. Dialpad monetises boolean logic, which is an "
        "aggressive line to draw - 'filter by business hours' is table stakes, "
        "not a BI feature. Five9's overridable thresholds in report criteria "
        "remain the most dangerous filter behaviour documented anywhere here, "
        "because it makes two correct runs disagree.",
        "Full boolean filter logic over every dimension, free, applying "
        "identically to the screen and the export. Thresholds belong in "
        "configuration, never in report criteria.",
        "GEN-API; GEN-COLS; DP-KEY; DP-EXPORT; DP-BI-MAIN; F9-DS; F9-CUSTDIM",
        "High.",
    ],
    [
        A,
        "Composable dashboards",
        "Assembling your own dashboard out of widgets rather than accepting a "
        "fixed layout.",
        "real-time + historical",
        "Widget-based composition with per-widget metric, filter and date "
        "range. The date range per widget is what makes 'today vs last week' "
        "possible on one screen.",
        "Not a formula.",
        "Per widget; real-time unless the widget selects a historical range.",
        "Dashboard definitions are configuration.",
        "Per widget.",
        "Dashboard ownership and sharing (Area 3).",
        "In-product dashboards included; A3S/Kibana, Dialpad BI and Five9 "
        "Analytics dashboards are add-ons.",
        "A dashboard aggregates many scopes onto one screen - the union of what "
        "it shows should still be inside the viewer's permission.",
        "Consumes metrics and views.",
        "Performance dashboards with add/edit, per-widget configuration, dark "
        "mode, ownership and sharing; historical date ranges per widget with "
        "midnight rollover. The A3S add-on adds \"Prebuilt and ready to use "
        "dashboards for real time in Kibana BI\". [GEN-PDASH; GEN-A3S]",
        "Live Contact Center Dashboard with customisable widgets - \"You can "
        "customize the widgets and data points displayed, and even rearrange "
        "them on the page\" - and widgets that adjust to the channel mix "
        "selected. [DP-DASH; Dialpad 'Customize your contact center "
        "dashboard']",
        "Dashboards and Reports supports creating and editing dashboards with "
        "Agent Metrics, Agent Statistics, Inbound Campaign Statistics and "
        "Campaign Statistics widgets; each table widget has Search, Sort and a "
        "Settings gear to \"open the Edit Widget and configure table display "
        "options\". Five9 Analytics adds \"30+ modern visualization types\". "
        "[F9 'Creating and Editing Dashboards'; F9-SNAP; F9-ANALYTICS]",
        "Broadly comparable. Genesys's per-widget historical date range plus "
        "the midnight-rollover note is the most carefully documented behaviour; "
        "Five9's per-widget search and sort on live tables is the most useful "
        "on a busy floor. Dialpad's channel-aware widget set - the dashboard "
        "changes shape depending on whether you picked voice or digital contact "
        "centres - is a nice touch none of the others has.",
        "Widget-composable dashboards with per-widget metric, filter and date "
        "range, and a visible freshness stamp per widget.",
        "GEN-PDASH; GEN-A3S; DP-DASH; F9 dashboard articles; F9-ANALYTICS",
        "High.",
    ],
    [
        A,
        "Data export API (detail and aggregate)",
        "Getting the numbers out programmatically instead of by download.",
        "historical",
        "The surface a warehouse feed or a custom wallboard is built on. Two "
        "shapes: query the aggregate, or pull the detail records.",
        "Not a formula. Genesys: postAnalyticsConversationsAggregatesQuery "
        "(grouped), postAnalyticsConversationsDetailsQuery and "
        "getAnalyticsConversationDetails (records), with equivalents for bots, "
        "flows, evaluations, surveys, transcripts, knowledge, journeys, task "
        "management and agent copilot.",
        "Synchronous, within retrievability limits (Genesys detail API stops "
        "answering beyond 1.5 years).",
        "JSON. Genesys additionally offers scheduled CSV/PDF with a static "
        "pull link.",
        "Every published dimension.",
        "Genesys permissions aggregate and detail separately - the single most "
        "useful governance control in reporting. Dialpad: API key per company, "
        "with a separate Digital Engagement API key.",
        "Included in the seat on Genesys and Five9. On Dialpad, \"Open APIs & "
        "webhooks\" are blank on Connect Standard and present on Pro and "
        "Enterprise (2026-09-08) - i.e. API access is a plan feature.",
        "The detail API is the bulk PII egress path. Genesys's static export "
        "link is explicitly designed to be shared with third-party "
        "applications, which makes its configuration a security decision.",
        "Consumes the stores. Feeds warehouses, custom wallboards and "
        "integrations.",
        "Four API families per subject area (observations, details, aggregates, "
        "jobs) across ~103 analytics paths. Genesys also exposes a Data "
        "Extraction path within the data lakehouse with published \"API "
        "specifications, schema details, and export configuration "
        "instructions\". [GEN-API; GEN-LAKE]",
        "Digital Engagement REST APIs with a bearer API key, returning JSON "
        "arrays, with a documented maximum query window of 7 days (\"End-start "
        "shouldn't be more than 7 days\") and limit/offset paging. Voice "
        "analytics exports are also available via API - the export article "
        "carries a 'Can I pull these exports through an API?' FAQ. "
        "[DP-OMNI; DP-EXPORT]",
        "Reporting web services and a Statistics API; \"You can run custom "
        "reports by calling the reporting APIs at 15-minute or other scheduled "
        "interval.\" [F9-SCHED; F9-RATE]",
        "Genesys's API surface is far the largest and is the only one that "
        "separates aggregate from detail permissions. Dialpad's 7-day maximum "
        "query window is the hardest practical constraint of the three for a "
        "warehouse feed and forces paging by week. Five9's 15-minute scheduled "
        "API pull is the pattern its own documentation recommends, which "
        "suggests its API is not intended for live use - consistent with its 5 "
        "rps limit.",
        "Aggregate and detail APIs, separately permissioned, plus a signed pull "
        "URL for scheduled extracts. Publish the maximum query window and the "
        "rate limit next to each endpoint.",
        "GEN-API; GEN-LAKE; DP-OMNI; DP-EXPORT; F9-SCHED; F9-RATE",
        "High.",
    ],
    [
        A,
        "Bulk / asynchronous query jobs",
        "Asking for more data than a live request can return, and collecting it "
        "later.",
        "historical",
        "The path for month-end extracts and backfills. Only Genesys ships it "
        "as a documented API pattern.",
        "Not a formula. Genesys job lifecycle: POST .../aggregates/jobs or "
        ".../details/jobs returns a jobId; GET .../jobs/{jobId} for status; GET "
        ".../jobs/{jobId}/results for output; DELETE to cancel.",
        "Asynchronous. The Conversation Detail Jobs API is \"Populated "
        "Nightly\", so even bulk access is next-day rather than on demand.",
        "JSON results, paged.",
        "Same as the synchronous query.",
        "Same permissions as the synchronous equivalent.",
        "Not separately charged.",
        "A bulk job is the largest single PII extraction the platform "
        "permits - it deserves its own audit entry.",
        "Consumes the detail store. Feeds warehouses and archival.",
        "A full job family per subject area: conversations, bots, flows, "
        "evaluations, surveys, transcripts, knowledge, journeys, task "
        "management, agent copilot, case management - each with jobs, "
        "jobs/{jobId}, jobs/{jobId}/results and a delete. Genesys also "
        "documents that the Conversation Detail Jobs API is \"Populated "
        "Nightly\" and remains available at every data age, unlike the "
        "synchronous details API. [GEN-API; GEN-RETAN]",
        "Not documented as an API pattern. The nearest equivalent is the "
        "asynchronous CSV export delivered by emailed link. NOT DOCUMENTED. "
        "[DP-EXPORT]",
        "Not documented as an API job pattern; the equivalent is a scheduled "
        "report delivered by email or FTP. Five9 does document async list "
        "loading (\"asyncAddRecordsToList WebAPI method... limited to 100 "
        "records per update\") but that is a write path, not a reporting one. "
        "NOT DOCUMENTED for reporting. [F9-SCHED]",
        "Genesys is alone in shipping a proper async job API for reporting, and "
        "it is the only one of the three whose bulk path keeps working as data "
        "ages past the synchronous API's limit. The other two answer bulk with "
        "email attachments, which does not scale and cannot be automated "
        "cleanly. For anyone building a warehouse, this row is the deciding "
        "difference between the three.",
        "A job API for any query too large to answer synchronously: submit, "
        "poll, collect, cancel, with a signed result URL and an audit entry per "
        "job. This is the difference between a reporting product and a "
        "reporting screen.",
        "GEN-API; GEN-RETAN; DP-EXPORT; F9-SCHED",
        "High.",
    ],
    [
        A,
        "Prebuilt BI connectors",
        "Ready-made Power BI or Tableau content instead of building the model "
        "yourself.",
        "historical",
        "Reduces a warehouse project to a connection string. Always part of a "
        "paid analytics tier.",
        "Not a formula.",
        "Follows the underlying warehouse refresh.",
        "Whatever the warehouse holds.",
        "Warehouse scope, not report scope - this is where per-queue or "
        "per-division scoping is usually lost.",
        "Warehouse credentials, separate from the platform's own roles. The "
        "usual place where reporting governance quietly ends.",
        "Genesys A3S NOT PUBLISHED; Dialpad BI NOT PUBLISHED; Five9 Analytics / "
        "Aceyus Vue NOT PUBLISHED. All three are quote-only.",
        "Once data lands in a customer-controlled warehouse, the platform's "
        "retention, deletion and DSAR guarantees stop applying to that copy. "
        "None of the three says this plainly.",
        "Consumes the warehouse. Feeds enterprise BI.",
        "\"Prebuilt business intelligence dashboard templates for you to host "
        "on your Power BI or Tableau instance\" and \"Historical dashboards are "
        "provided as an accelerator for you to host on Tableau or PowerBI\", "
        "plus \"Prebuilt and ready to use dashboards for real time in Kibana "
        "BI\". Connection via \"Snowflake-provided JDBC/ODBC drivers\". "
        "[GEN-A3S]",
        "No prebuilt Power BI or Tableau content documented; Dialpad BI is "
        "itself the BI tool. NOT DOCUMENTED. [DP-BI-MAIN]",
        "Aceyus Vue and Aceyus Vue Dashboards are sold as \"Advanced Analytics "
        "Add Ons\" - \"Custom dashboards built on industry best practices to "
        "provide the insights you need at a glance\" - and Five9 Analytics "
        "carries a \"Prebuilt report bundle\" and \"Prebuilt metrics library\". "
        "Prebuilt Power BI/Tableau content specifically is NOT DOCUMENTED. "
        "[Five9 pricing page 2026-09-08; F9-ANALYTICS]",
        "Only Genesys ships prebuilt content for the two BI tools enterprises "
        "actually use, and it does so by handing you a Snowflake warehouse "
        "rather than an API to model against - a materially different "
        "proposition from the other two, and the reason A3S is positioned as a "
        "data foundation rather than a report writer. Dialpad and Five9 both "
        "expect you to live inside their tool.",
        "Publish a documented star schema and a connection path (signed extract "
        "or read-only warehouse) rather than a proprietary BI tool. State "
        "explicitly that data leaving into a customer warehouse falls outside "
        "our retention and deletion guarantees.",
        "GEN-A3S; DP-BI-MAIN; Five9 pricing page 2026-09-08; F9-ANALYTICS",
        "High on capability. Prices NOT PUBLISHED for all three.",
    ],
    [
        A,
        "Data warehouse / data lake export",
        "A copy of the underlying data in your own analytical store, queryable "
        "with SQL.",
        "historical",
        "The top of the reporting ladder. Two published architectures among the "
        "three, and they differ fundamentally.",
        "Not a formula. Genesys A3S: a Snowflake warehouse on AWS, populated "
        "automatically from the analytics APIs, staged into a relational model "
        "covering \"Interaction details with participant attributes; Flow "
        "outcomes with IVR milestones; Dialer/outbound interaction information; "
        "User presence; Surveys\", with optional add-ons for workforce "
        "management, quality management, speech and text analytics and work "
        "automation. Genesys data lakehouse: \"brings together event data, "
        "analytics, and journey insights into a single, query-ready "
        "environment\" with published API specifications and schema.",
        "Batch; A3S deploys \"in 1-2 weeks\".",
        "Genesys hosted A3S: five years. Customer hosted: \"Set by customer\". "
        "Export \"via native Snowflake export, API, or JDBC/ODBC "
        "connectivity\".",
        "Warehouse-wide.",
        "Warehouse credentials with SSO and MFA support (A3S).",
        "NOT PUBLISHED on all three.",
        "A3S carries \"Enterprise security (SOC2, ISO27001, HIPAA)\". The "
        "governance point stands: retention in the warehouse is a separate "
        "commitment from retention in the platform, and on customer-hosted A3S "
        "it is the customer's.",
        "Consumes the analytics APIs. Feeds enterprise BI and data science.",
        "Two named products. A3S (Snowflake on AWS, SQL IDE access, JDBC/ODBC, "
        "five subject areas, four optional subject-area add-ons, real-time via "
        "EventBridge, Kibana for live and Power BI/Tableau templates for "
        "historical). Data lakehouse (\"a next-generation data foundation that "
        "brings together event data, analytics, and journey insights into a "
        "single, query-ready environment\") with a documented Data Extraction "
        "path. [GEN-A3S; GEN-LAKE]",
        "Digital history is stored for one year with \"additional storage and "
        "archival options... available for a fee\", accessed \"through the "
        "APIs, daily reports, and manual data extraction\". No warehouse "
        "product. NOT DOCUMENTED. [DP-OMNI]",
        "Five9 Analytics is a hosted analytics engine with 13-month retention "
        "and curated data sets rather than a customer-accessible warehouse. "
        "Aceyus provides an alternative analytics store. A customer-queryable "
        "warehouse is NOT DOCUMENTED. [F9-ANALYTICS]",
        "Genesys is the only one of the three that will hand a customer SQL "
        "access to their own contact-centre data, and it is the deciding "
        "capability for large enterprises with an existing data platform. "
        "Dialpad and Five9 both keep the data inside their analytics product "
        "and sell archival or a second analytics tool instead. That is a "
        "strategic difference, not a feature gap: one vendor treats the data as "
        "the customer's, two treat the reporting as the product.",
        "A documented extract path into the customer's own store - signed "
        "Parquet/CSV drops or a read-only replica - with a published schema. "
        "Treat the customer's data as theirs; sell the reporting, not the "
        "access.",
        "GEN-A3S; GEN-LAKE; DP-OMNI; F9-ANALYTICS",
        "High.",
    ],
    [
        A,
        "API rate limits and quotas",
        "How hard you are allowed to hit the API before it starts refusing.",
        "governance",
        "The practical ceiling on any integration. Two of the three publish "
        "numbers.",
        "Dialpad: \"20 requests/second per company\" general, with per-API "
        "limits - create contacts 100/min; initiate calls 5/min/user target; "
        "send SMS 100/min; callback to a specific number 5/min; callback to a "
        "specific call center 100/min; callback to a specific company "
        "1000/min; update callrouter configuration 1/5mins. \"Dialpad reserves "
        "the right to change the above limits.\" Five9: \"Do not exceed 5 "
        "requests per second (rps) per user\" and \"Limit to a maximum of 5 "
        "users in parallel\", with 429 handling via a Retry-After header or "
        "exponential backoff starting at 1 s and doubling, capped retries; 5xx "
        "handled with backoff and \"Retry to no more than 5 times\". Genesys: "
        "NOT VERIFIED - see column N.",
        "Per second / per minute / per user / per company as stated.",
        "n/a.",
        "Per OAuth client, per user or per company depending on vendor.",
        "Integration credentials.",
        "None of the three publishes an overage charge for API calls. NOT "
        "DOCUMENTED whether excess usage is billable or simply refused - on the "
        "published evidence it is refused, not billed.",
        "Rate limits are also an abuse control: they bound how fast an "
        "exfiltration can run.",
        "Constrains every integration, warehouse feed and custom wallboard.",
        "Genesys documents rate limits at developer.genesys.cloud/platform/api/"
        "rate-limits and organisation limits at developer.genesys.cloud/"
        "organization/organization/limits, and community material confirms "
        "429 responses with a Retry-After style message ('Rate limit exceeded "
        "the maximum. Retry the request in [N] seconds') and org-scoped "
        "requests-per-minute limits on selected routes. The developer centre "
        "renders entirely client-side and returned a 958-byte empty shell to "
        "every fetch attempted here, and the figures do not appear in the "
        "Resource Center or the swagger, so the exact numbers are NOT VERIFIED "
        "from a primary source in this exercise. In-product limits that ARE "
        "published: search filters \"limited to 200 total search dimensions\"; "
        "queue lists \"limited to 500\"; a program \"limited to 500 queues and "
        "to 500 flows\"; translations \"limited to 1,000 per organization per "
        "day\". [developer.genesys.cloud rate-limits and organization/limits "
        "pages (shell only); GEN-COLS; Genesys community threads]",
        "\"20 requests/second per company\" plus the per-API table in column F. "
        "The documentation does not state what is returned when limits are "
        "exceeded. Separately, Dialpad BI has no published limits but reserves "
        "them: \"there aren't currently any notable restrictions, to maintain "
        "system health and prevent abuse, if necessary we may consider imposing "
        "restrictions including but not limited to, the number of reports that "
        "can be saved/scheduled, the frequency at which reporting data can be "
        "downloaded, the duration or quantity of the data that can be "
        "queried.\" [DP-RATE; DP-BI-FAQ]",
        "\"Requests Per Second (RPS): Do not exceed 5 requests per second (rps) "
        "per user. Parallel Users: Limit to a maximum of 5 users in parallel.\" "
        "With ETag/If-Match concurrency guidance and \"Avoid performing "
        "concurrent updates to the same user\". Flagged as provisional: \"These "
        "are our initial rate limits and they are subject to change.\" "
        "[F9-RATE]",
        "Five9's 5 rps per user with a 5-user parallel cap is by far the "
        "tightest and effectively rules out API-driven live wallboards - "
        "consistent with its own advice to poll on a 15-minute schedule. "
        "Dialpad's 20 rps per company is more generous in aggregate but its "
        "per-API limits are severe where it matters (5 calls/min per user "
        "target). Genesys's limits could not be verified from a primary source "
        "here. Two of the three explicitly reserve the right to change limits "
        "without notice, which is worth knowing before building against them.",
        "Publish a rate limit per endpoint, return 429 with Retry-After, and "
        "state it next to the endpoint. Do not reserve unspecified future "
        "limits in documentation - it makes the API unplannable.",
        "DP-RATE (fetched 2026-09-08); DP-BI-FAQ; F9-RATE; "
        "developer.genesys.cloud rate-limits and organization/limits (client-"
        "rendered, not retrievable); GEN-COLS",
        "High for Dialpad and Five9. Low for Genesys - the pages exist but "
        "render client-side; the figures were NOT VERIFIED and should be "
        "confirmed from a logged-in developer centre session before being "
        "relied on.",
    ],
]
