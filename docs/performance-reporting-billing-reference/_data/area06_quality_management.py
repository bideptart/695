# -*- coding: utf-8 -*-
"""Area 6 - Quality management reporting.

Source keys as in Areas 1-5, plus:
  GEN-QM      help.mypurecloud.com/glossary/quality-management-policies/,
              .../recording-policy/, .../calibration/
  GEN-AGEVAL  help.mypurecloud.com/articles/agent-evaluations/
  GEN-CALEVAL help.mypurecloud.com/articles/calibration-evaluations/
  DP-REC      help.dialpad.com/docs/set-up-call-recording-for-a-contact-center
  DP-CONSENT  help.dialpad.com/docs/add-all-party-consent-states-to-exception-
              list
  DP-SCORE    help.dialpad.com/docs/ai-scorecards, .../grading-with-ai-
              scorecards, .../ai-scorecard-analytics
  DP-DISPUTE  help.dialpad.com/docs/scorecard-dispute-management
  F9-AQM      documentation.five9.com/bundle/aqm-dashboard/... (dashboard,
              forms, calibration, disputes, benchmark, coaching)
"""

SHEET = "6 Quality management"

A = "6 Quality management"

ROWS = [
    [
        A,
        "Recording coverage and policy",
        "Which calls get recorded at all - everything, a sample, or only when "
        "an agent presses record.",
        "quality",
        "Three models coexist: always-on at a scope, policy-based selection by "
        "criteria, and on-demand by the agent. What you record bounds "
        "everything else in this Area.",
        "Coverage % = recorded interactions / eligible interactions. None of "
        "the three publishes this as a shipped metric; Five9 comes closest with "
        "an Evaluation Coverage tile (which measures evaluations, not "
        "recordings). FORMULA NOT DOCUMENTED as a shipped metric anywhere.",
        "Per interaction; the policy is evaluated at or during the call.",
        "Recording retention per Area 2: Genesys voice/digital unlimited but "
        "capped by interaction retention, screen 365 days; Dialpad per policy "
        "with a 45-day or 1-year ACCESS window by plan; Five9 NOT PUBLISHED.",
        "office / department / contact centre / coaching team / user "
        "(Dialpad); QM policy criteria (Genesys); domain and campaign (Five9).",
        "Recording admin / QM admin. Not a supervisor right on any of the "
        "three.",
        "Included in the contact-centre seat on all three - Five9's footnote "
        "lists \"Call Recording\" inside the VCC seat; Dialpad shows Call "
        "Recording on every Connect and Support tier; Genesys ties QM policies "
        "to CX 2/3/4 or the WEM add-on. Storage beyond the included allowance "
        "is chargeable everywhere - see Area 11.",
        "The recording is the highest-risk artefact in the platform. Consent "
        "(next row), PCI pause/resume and redaction (Area 13) all attach here.",
        "Feeds transcripts, speech analytics, evaluations and scorecards. "
        "Everything in this Area dies if the recording is not made.",
        "Policy-driven: \"Quality management policies define the criteria that "
        "Genesys Cloud uses to determine which interaction recordings to "
        "retain, archive, delete, assign for evaluation, and/or calibrate.\" "
        "One policy object therefore controls recording, retention, evaluation "
        "assignment and calibration together. Snippet recording is a separate "
        "flag on the session (snippetRecording, tSnippetRecord). [GEN-QM; "
        "GEN-API]",
        "Scope-driven: \"Admins can turn on automatic call recording at the "
        "office level (for all or a select group of users), as well as for "
        "shared lines, including the Mainline, Departments, Coaching Teams, and "
        "Contact Centers.\" Contact-centre recording requires a Dialpad Support "
        "plan. [DP-REC; Dialpad 'Enable office-wide call recording']",
        "Domain and campaign level, with supervisor override (\"Enabling "
        "'Record All Calls This Session'\"), and a Recording Log standard "
        "report. Included in the VCC seat per the pricing footnote. [F9-STD "
        "call-log-reports; Five9 pricing page 2026-09-08; F9 supervisor "
        "articles]",
        "Genesys's single policy object controlling recording, retention, "
        "evaluation assignment and calibration together is the strongest "
        "design - it makes 'record 10% of calls in this queue and send them for "
        "evaluation' one configuration rather than three. Dialpad and Five9 "
        "both configure recording by scope and then assign evaluations "
        "separately. None of the three ships a recording COVERAGE metric, which "
        "is a genuine gap: without it nobody knows what share of calls their "
        "quality programme could theoretically see.",
        "Policy-based recording (criteria -> record, retain, assign for "
        "evaluation) rather than a per-scope on/off switch, plus a published "
        "Recording Coverage % = recorded / eligible interactions on the quality "
        "dashboard. Coverage is the first number a quality programme needs and "
        "no vendor gives it.",
        "GEN-QM; GEN-API; DP-REC; Dialpad office-wide recording article; "
        "F9-STD; F9 supervisor articles; Five9 pricing page 2026-09-08",
        "High on the mechanisms. High that no vendor ships a coverage metric.",
    ],
    [
        A,
        "Recording consent capture",
        "Making sure it is legal to record - telling the caller, and not "
        "recording where the law says you cannot.",
        "governance",
        "Two approaches: an announcement, or structural suppression by "
        "destination. Only Dialpad publishes the second in operational detail.",
        "Not a formula. Dialpad's model: an exception list of destination area "
        "codes where recording is suppressed, seeded from a published "
        "all-party-consent list. Genesys: intercept-recordings is a defined "
        "concept and recording is policy-driven. Five9: NOT DOCUMENTED as a "
        "consent mechanism in the material reviewed.",
        "Evaluated per call at setup.",
        "The consent evidence itself (announcement played, exception applied) "
        "is not published as a retained artefact by any of the three - a real "
        "gap for anyone who has to prove consent later.",
        "Per contact centre / coaching team (Dialpad exception list); per "
        "policy (Genesys).",
        "Recording admin.",
        "Not separately charged.",
        "This is the row that keeps recording lawful. Dialpad states the law "
        "plainly - \"One-party consent: An individual can record conversations "
        "they are a part of without the other person's consent. Currently, 38 "
        "states and DC currently require one-party consent... Two-party "
        "consent: All parties must be informed... Currently, 11 states require "
        "two-party consent\" - and adds the correct caveat that \"If a state "
        "has no law in place regarding call recording consent, it is considered "
        "to have a one-party consent requirement under federal law.\"",
        "Gates recording, which gates everything else in this Area.",
        "Recording is controlled by policy and there is an intercept-recordings "
        "concept in the glossary, but a consent-capture mechanism (announcement "
        "enforcement or destination suppression) is not documented in the "
        "material reviewed. NOT DOCUMENTED as a consent feature. [GEN-QM; "
        "GEN-GLOS intercept-recordings]",
        "The most operational treatment of the three. Recommends the "
        "announcement - \"Using the phrase (or a variation of), 'This call may "
        "be monitored or recorded for quality and training purposes,' lets your "
        "customer know that the call will be recorded, and if they proceed, "
        "they're consenting to be recorded\" - and ships a destination "
        "Exception List seeded with a published table of all-party-consent US "
        "area codes (California, Connecticut, Delaware, Florida, Illinois, "
        "Maryland, Massachusetts, Michigan, Montana, Nevada, New Hampshire and "
        "more), with the honest caveat: \"Some U.S. states have conflicting or "
        "unclear all-party consent laws. This list is a starting point for "
        "convenience only and is not legal advice.\" [DP-REC; DP-CONSENT]",
        "Not documented as a consent mechanism in the material reviewed. NOT "
        "DOCUMENTED. [Five9 documentation - absent]",
        "Dialpad is well ahead here and it is the one capability in this "
        "workbook most worth copying wholesale: suppressing recording by "
        "DESTINATION AREA CODE turns a legal requirement into a structural "
        "guarantee rather than a training instruction. The caveat it attaches "
        "is also correct practice - shipping a legal list without disclaiming "
        "it is worse than not shipping one. Neither of the other two publishes "
        "any consent machinery, which does not mean they lack it, but does mean "
        "a buyer cannot verify it.",
        "A destination exception list that suppresses recording for configured "
        "prefixes, seeded with all-party-consent area codes and clearly marked "
        "as a starting point rather than legal advice; plus a per-call flag "
        "recording WHY a call was or was not recorded, so consent can be "
        "evidenced later. Nobody retains that evidence today.",
        "GEN-QM; GEN-GLOS; DP-REC; DP-CONSENT; Five9 documentation (absent)",
        "High for Dialpad. Medium for the others - absence of documentation is "
        "not proof of absence of the feature.",
    ],
    [
        A,
        "Screen recording",
        "Capturing the agent's screen alongside the call.",
        "quality",
        "A separate artefact from the audio, with its own retention cap and its "
        "own consent profile. Universally capped at one year.",
        "Not a formula. Retention: Genesys \"Screen recording policies have a "
        "one-year maximum retention period\"; Dialpad \"Screen captures will be "
        "retained by default for one year and then deleted\" and are explicitly "
        "OUTSIDE the retention policy; Five9 via QM/Verint with multi-monitor "
        "capture.",
        "Per interaction or per session; Genesys supports capture across "
        "interactions as well as during one.",
        "365 days maximum on Genesys and Dialpad. Export WEBM (Genesys).",
        "agent / team / policy.",
        "QM admin; on Genesys, screen monitoring is separately permissioned "
        "from call monitoring.",
        "Dialpad lists \"Screen Recording\" as included on Support Essentials, "
        "Advanced and Premium (2026-09-08). Genesys ties it to the WEM/QM "
        "licence, price NOT PUBLISHED. Five9 delivers it through Five9 QM or "
        "Verint, price NOT PUBLISHED.",
        "The most invasive artefact in the platform - it captures whatever the "
        "agent had open, including their own personal data. All three cap it at "
        "a year, which is itself a governance signal.",
        "Feeds evaluations (a scorecard question about system navigation needs "
        "it) and coaching.",
        "Policy-based screen recording with a hard 365-day cap, multi-monitor "
        "screen recording, plus live screen monitoring as a separate "
        "capability. Session fields screenRecording and screenMonitoredUserId; "
        "metric tScreenMonitoring. [GEN-RETAN; GEN-API; Genesys multi-monitor "
        "screen recording article]",
        "Agent screen capture with a fixed one-year retention that the data "
        "retention policy does not govern: \"Are agent screen recordings "
        "included in retention policies? No.\" That carve-out means a customer "
        "who sets a 30-day retention policy still holds screen captures for a "
        "year. [DP-RET; Dialpad 'Agent screen capture']",
        "Delivered through Five9 QM / Verint, with \"Enable Multi-Monitor "
        "Screen Capture Support\" documented. Retention NOT PUBLISHED. [F9 QM/"
        "Verint articles]",
        "The universal 365-day cap is a genuine industry convergence and should "
        "be adopted without further debate. Dialpad's carve-out of screen "
        "capture from its own retention policy is the notable divergence and "
        "arguably a defect: a customer who deliberately shortens retention for "
        "privacy reasons will not expect screen recordings of their staff to "
        "survive a year regardless. Genesys is the only one to keep screen "
        "recording inside the same policy object as everything else.",
        "Screen recording under the SAME retention policy as audio, capped at "
        "365 days, with a visible indicator to the agent while capture is "
        "active. Do not carve it out of the retention policy.",
        "GEN-RETAN; GEN-API; DP-RET; Dialpad agent screen capture article; F9 "
        "QM/Verint articles; Dialpad pricing matrix 2026-09-08",
        "High.",
    ],
    [
        A,
        "Evaluation forms / scorecards",
        "The grading sheet a supervisor fills in when they review a call.",
        "quality",
        "A form of question groups and questions, scored and weighted, "
        "submitted against one interaction and one agent. The unit of the whole "
        "quality programme.",
        "Score % = points awarded / points available, subject to weighting and "
        "to fatal/critical questions that zero the whole form. Genesys names "
        "both concepts in its glossary - \"fatal question\", \"critical "
        "question\", \"question group\", \"scoring index\", \"weighting\", "
        "\"metered evaluation\", \"expert evaluator\".",
        "Per evaluation; aggregated per agent per period.",
        "Genesys: \"Agent evaluation data... Retained indefinitely until "
        "termination\", exported CSV/PDF. Five9: AQM forms with scores by date. "
        "Dialpad: scorecard analytics.",
        "form / question group / question / agent / evaluator / queue / team.",
        "Genesys: \"Quality > Evaluation > View permission\" plus a CX 2/3/4 or "
        "WEM Add-on II licence. Roles include quality admin, quality evaluator "
        "and expert evaluator. Five9: AQM permission groups. Dialpad: Support "
        "or Sell plan with the Scorecard add-on.",
        "A paid module on all three. Genesys: \"Genesys Cloud CX 1 WEM Add-on "
        "II, Genesys Cloud CX 2, Genesys Cloud CX 3, or Genesys Cloud CX 4 "
        "license\" - price NOT PUBLISHED. Dialpad: AI Scorecards is an "
        "\"Optional Add-on\" on Support Essentials and Advanced, included on "
        "Premium (2026-09-08); price NOT PUBLISHED. Five9: AQM / WEM "
        "named-basis add-on with vendor choice of Five9, Verint or Calabrio - "
        "price NOT PUBLISHED.",
        "An evaluation is an employment record about a named individual and is "
        "often disclosable in an employment dispute. Genesys retaining it "
        "\"indefinitely until termination\" is a deliberate choice with real "
        "consequences.",
        "Consumes recordings. Feeds agent QA scores, calibration, coaching and "
        "disputes.",
        "Evaluation forms with question groups, weighting, and fatal/critical "
        "questions; evaluations attach to the conversation record "
        "(AnalyticsConversation.evaluations). The Agent Evaluations dashboard "
        "gives \"form, section, question, and answer-level insights... without "
        "the need to drill down into each evaluation\", with columns Agent, "
        "# of evaluations and Average Score. 20 evaluation dimensions including "
        "formId, evaluatorId, released, rescored, systemSubmitted and "
        "calibrationId. [GEN-AGEVAL; GEN-COLS; GEN-API; GEN-GLOS evaluation-"
        "form/fatal-question/critical-question/question-group/weighting]",
        "AI Scorecards and Digital Scorecards, with human grading (\"Grading "
        "with AI Scorecards\") and \"follow up questions... These non-score "
        "impacting questions enable graders to capture more detailed feedback "
        "when a primary question warrants additional explanation.\" Dedicated "
        "AI Scorecard Analytics. [DP-SCORE]",
        "AQM Forms (\"Displays the AQM form in the agent scorecard\"), created "
        "in the AQM console, with an Agent Leaderboard scoring \"by date\" and "
        "Team Performance Tiles for \"Quality Score, Evaluation Coverage, and "
        "Critical Issues\" whose \"numbers refresh live as soon as a call is "
        "completed\". [F9-AQM]",
        "Genesys has the most complete published vocabulary (fatal vs critical "
        "questions, weighting, scoring index, expert evaluator, metered "
        "evaluation) and the only answer-level analytics dashboard. Five9's "
        "Evaluation Coverage tile is the metric the other two lack and the one "
        "quality managers are actually asked for. Dialpad's non-scoring "
        "follow-up questions are a small, good idea - they let a grader explain "
        "without distorting the score. All three now auto-score with AI; none "
        "publishes the auto-score's agreement rate with human graders.",
        "Weighted forms with question groups, fatal questions that zero the "
        "form, and non-scoring follow-up questions. Publish Evaluation "
        "Coverage % (evaluations completed / interactions eligible) next to "
        "Average Score - a high score over 1% coverage means nothing.",
        "GEN-AGEVAL; GEN-COLS; GEN-API; GEN-GLOS; DP-SCORE; Dialpad pricing "
        "matrix 2026-09-08; F9-AQM; Five9 pricing page 2026-09-08",
        "High.",
    ],
    [
        A,
        "Calibration",
        "Checking that different supervisors grade the same call the same way.",
        "quality",
        "Several evaluators score one interaction independently; the spread is "
        "the finding. The control that stops quality scores being a measure of "
        "who graded you.",
        "Variance across evaluators on the same interaction. None of the three "
        "publishes the variance arithmetic. FORMULA NOT DOCUMENTED.",
        "Per calibration session; aggregated per evaluator.",
        "Retained with evaluation data.",
        "calibration session / evaluator / form.",
        "Quality admin selects the interactions and assigns evaluators.",
        "Part of the paid QM module everywhere.",
        "Same as evaluations.",
        "Consumes recordings and forms. Feeds evaluator training and the "
        "credibility of every agent score.",
        "\"In Quality Management, calibration is a set of features that support "
        "consistency in quality evaluation. Quality administrators select "
        "recorded interactions for calibration and assign quality evaluators to "
        "the calibration evaluations. Then, quality evaluators complete the "
        "calibration evaluations and results are compiled to make it easy to "
        "view variation in the evaluations.\" A calibrationId dimension exists "
        "on evaluation analytics and a Calibration evaluations article "
        "documents the workflow. Glossary also defines \"calibrator\". "
        "[GEN-GLOS calibration/calibrator; GEN-CALEVAL; GEN-COLS]",
        "Not documented as a feature. NOT DOCUMENTED. [Dialpad KB - absent]",
        "AQM Calibration with a labelling workflow (\"Start Labeling\") and an "
        "AQM Benchmark capability alongside it. [F9-AQM calibration/benchmark]",
        "Genesys and Five9 both ship calibration; Dialpad does not document it "
        "at all, which for a product selling AI-graded scorecards is a notable "
        "omission - AI scoring makes calibration MORE important, not less, "
        "because the question becomes whether the model agrees with your "
        "graders. None of the three publishes a variance formula or a target, "
        "so calibration results are not comparable between organisations.",
        "Calibration sessions with a published variance measure (standard "
        "deviation of scores on the same interaction across evaluators) and, "
        "where AI scoring exists, the model treated as one more evaluator in "
        "the calibration so its agreement rate is visible.",
        "GEN-GLOS calibration; GEN-CALEVAL; GEN-COLS; Dialpad KB (absent); "
        "F9-AQM",
        "High that Genesys and Five9 ship it and Dialpad does not document it.",
    ],
    [
        A,
        "Agent QA scores and leaderboards",
        "The score that follows an agent around, and the board it is published "
        "on.",
        "quality",
        "Aggregated evaluation results per agent. Where quality reporting meets "
        "performance management, and where it becomes contentious.",
        "Average Score = mean of submitted evaluation scores for the agent in "
        "the period (Genesys states exactly this). Weighted variants are "
        "possible but not published.",
        "Per agent per period; Five9's team tiles \"refresh live as soon as a "
        "call is completed\".",
        "With evaluation data - indefinitely on Genesys.",
        "agent / team / agent group / form / queue.",
        "Supervisor and quality roles; the agent normally sees their own.",
        "Part of the paid QM module.",
        "An individual performance score, published to peers on a leaderboard, "
        "derived from recordings of customers. Every part of that sentence is a "
        "governance question and none of the three addresses the leaderboard "
        "visibility question in its documentation.",
        "Consumes evaluations. Feeds coaching, gamification and, in practice, "
        "pay and promotion.",
        "Agents Evaluation Summary and Detail views; the Agent Evaluations "
        "dashboard gives \"Summary of evaluations by agent, Total evaluations "
        "completed, Average evaluation scores\" with \"# of evaluations: The "
        "total number of evaluations submitted for that agent\" and \"Average "
        "Score: The average score across all submitted evaluations for that "
        "agent\". A separate Gamification API family (62 paths) covers "
        "leaderboards and scorecards. [GEN-AGEVAL; GEN-COLS; GEN-API]",
        "AI Scorecard Analytics reports scorecard results per agent; the Live "
        "Contact Center Dashboard carries \"A leaderboard... that tracks call "
        "volume, moments, and sentiment\" - note that Dialpad's leaderboard is "
        "activity-based, not evaluation-based. [DP-SCORE; DP-DASH]",
        "\"Agent Leaderboard: Identifies the name of any agent who has "
        "participated in an interaction and belongs to either Forms or Agent "
        "groups, and scores by date\", plus Team Performance Tiles for Quality "
        "Score, Evaluation Coverage and Critical Issues. [F9-AQM]",
        "Genesys keeps QA scores in analytics and puts competitive display in a "
        "separate Gamification product - a cleaner separation, because a "
        "quality score and a game score have different governance needs. Five9 "
        "merges them into one AQM leaderboard. Dialpad's leaderboard measures "
        "volume, moments and sentiment rather than evaluated quality, which is "
        "a different thing wearing the same name. Nobody publishes guidance on "
        "who should be able to see whose score.",
        "Average QA Score per agent, always shown with evaluation count and "
        "coverage. Keep quality scores out of public leaderboards by default; "
        "make peer visibility an explicit, off-by-default setting.",
        "GEN-AGEVAL; GEN-COLS; GEN-API; DP-SCORE; DP-DASH; F9-AQM",
        "High.",
    ],
    [
        A,
        "Dispute workflow",
        "An agent formally contesting a score, and someone having to answer.",
        "governance",
        "The control that makes quality scoring defensible. Two of the three "
        "ship it.",
        "Not a formula. A state machine on the evaluation: submitted -> "
        "disputed -> reviewed -> upheld or rescored.",
        "Per evaluation.",
        "With evaluation data.",
        "evaluation / agent / evaluator / reviewer.",
        "Agent raises; a reviewer resolves.",
        "Dialpad: \"available for voice interactions on Dialpad for users with "
        "a Dialpad Support or Dialpad Sell Premium Plan that includes the "
        "Scorecard add-on\" - i.e. Premium plan AND the add-on, the narrowest "
        "gating of any feature in this workbook. Five9: part of AQM. Genesys: "
        "see column N.",
        "A dispute record is evidence in an employment process. It should be "
        "retained at least as long as the evaluation it contests.",
        "Consumes evaluations. Feeds rescoring and calibration.",
        "Not documented as a dispute workflow, but the machinery is visible in "
        "the analytics dimensions: evaluations carry rescored and released "
        "flags, and the glossary defines an \"expert evaluator\" role. A formal "
        "agent-initiated dispute process is NOT DOCUMENTED. [GEN-COLS; GEN-API; "
        "GEN-GLOS expert-evaluator]",
        "A documented feature: Scorecard Dispute Management, for voice "
        "interactions, on Premium plans with the Scorecard add-on. [DP-DISPUTE]",
        "AQM Disputes is a first-class section of the AQM console alongside "
        "Forms, Calibration, Coaching and Benchmark. [F9-AQM disputes]",
        "Dialpad and Five9 both ship a dispute workflow; Genesys ships the "
        "rescoring mechanics without a documented agent-initiated process. "
        "Dialpad's gating is the aggressive part - the ability to CONTEST a "
        "score sits behind the top plan plus a paid add-on, which means the "
        "customers most likely to need the governance are the ones who have "
        "it. That is a pricing choice worth not copying.",
        "A dispute state on every evaluation (raised / under review / upheld / "
        "rescored) with the agent able to raise one, available to every "
        "customer who has scoring at all. If you can score someone, they can "
        "contest it - that should not be a paid feature.",
        "GEN-COLS; GEN-API; GEN-GLOS; DP-DISPUTE; F9-AQM",
        "High.",
    ],
    [
        A,
        "Speech & text analytics - topics and intents",
        "Automatically spotting what a call was about, from what was said.",
        "quality",
        "Topic models run over transcripts. Sold as an upgrade on all three, "
        "and dependent on the recording surviving (Area 2).",
        "Topic hit count and trend per topic per period; Genesys organises "
        "topics into programs. Genesys glossary defines \"speech analytics\" "
        "and \"topic\" concepts; scoring uses a \"compliance confidence\" "
        "measure.",
        "Per interaction; transcription \"available in the user interface and "
        "API within minutes of the call completing\" on Genesys Cloud Voice or "
        "BYOC Cloud.",
        "Transcript retention (Area 2) - the transcript, topics and sentiment "
        "all die with the recording on Genesys.",
        "topic / program / queue / agent / flow / media type.",
        "Speech and text analytics permissions, separate from call analytics.",
        "Genesys: \"Add speech and text analytics upgrade add-on to your "
        "organization\" - an explicit upgrade, price NOT PUBLISHED. Dialpad: "
        "transcription and AI Moments included on all Support tiers; Custom "
        "Moments an \"Optional Add-on\" on Essentials, included on Advanced and "
        "Premium (2026-09-08). Five9: AI bundled at \"3000 minutes per bundled "
        "seat + usage\"; Interaction Analytics is a WEM add-on.",
        "Transcripts are full-text PII. Topic and sentiment events are derived "
        "and inherit the sensitivity; Genesys deletes them when the recording "
        "goes.",
        "Consumes transcripts. Feeds QM scoring, agent assist and the topic "
        "reports in Area 4.",
        "Topics organised into programs, with Topic Trends Summary/Detail, "
        "Agent/Queue/Flow topics views, and Content Search and Content "
        "Exploration for transcript-level search. Transcript dimensions include "
        "topicId and categoryId. Deletion cascade is published: delete "
        "recording -> delete transcript -> delete topic and sentiment events. "
        "[GEN-COLS; GEN-API; GEN-RETAN; Genesys speech and text analytics "
        "articles]",
        "AI Moments (included) and Custom Moments (add-on on Essentials): "
        "\"When you enable Dialpad AI you can track your own keywords with "
        "Custom Moments. Your weekly email will show you the number of calls "
        "where the custom moment was triggered. The top 6 custom moments ranked "
        "by percent change are shown.\" Plus Competitor Mentions against a "
        "company dictionary. [DP-GLOS; Dialpad Custom Moments article]",
        "Interaction Analytics (WEM), Five9 Analytics curated data sets, and "
        "third-party speech analytics through Verint or Sestek (\"Five9 QM | "
        "Sestek Speech Analytics Flags\"). Not part of core VCC reporting. "
        "[F9-ANALYTICS; F9 Verint/Sestek articles]",
        "Genesys's program/topic hierarchy is the most structured and the only "
        "one that lets the same topic be cut by agent, queue AND flow. "
        "Dialpad's decision to include transcription and basic moment detection "
        "on every tier while charging for CUSTOM moments is the clearest "
        "example in this workbook of the pattern noted in Area 9: give away the "
        "by-product, charge for the judgement built on it. Five9 outsources the "
        "analytics to WEM partners, so two Five9 customers can have different "
        "topic engines.",
        "Include transcription and a stock topic set; charge for customer-"
        "defined topics and for the scoring built on them. Publish transcript "
        "COVERAGE % on every topic report so a sample is not read as the whole.",
        "GEN-COLS; GEN-API; GEN-RETAN; Genesys STA articles; DP-GLOS; Dialpad "
        "Custom Moments; Dialpad pricing matrix 2026-09-08; F9-ANALYTICS; F9 "
        "Verint/Sestek articles",
        "High.",
    ],
    [
        A,
        "Sentiment and conversation dynamics",
        "How the call felt, and its shape: who talked over whom, how much "
        "silence there was.",
        "quality",
        "Derived from transcript and acoustics. The dynamics metrics (dead air, "
        "overtalk, talk ratio) are more objective and more actionable than "
        "sentiment, and less widely shipped.",
        "Genesys: overall sentiment score, sentiment trend and acoustics data, "
        "with metrics tAgentTalk, tCustomerTalk, Avg Agent Talk %, Avg Customer "
        "Talk %. Five9 AQM alert types: Dead Air (\"any period of silence "
        "during a customer interaction when neither the customer nor the agent "
        "speaks\"), Over Talk (\"one person speaking while another is also "
        "speaking\"), Sentiment Score, Total Hold Time. Dialpad: Positive and "
        "Negative Sentiment counts (\"Total number of times the customer says "
        "something generally positive/negative\") plus AI CSAT prediction.",
        "Per interaction; Five9's AQM tiles refresh as each call completes.",
        "Genesys: \"Overall sentiment score, sentiment trend, and acoustics "
        "data for an interaction are retained until all the recordings with "
        "related transcripts are deleted from the interaction\" - i.e. they "
        "outlive the transcript but not the recording.",
        "interaction / agent / queue / topic.",
        "Speech analytics permissions.",
        "Part of the AI/analytics upgrade everywhere. Dialpad AI CSAT is an "
        "\"Optional Add-on\" on Essentials and Advanced, included on Premium "
        "(2026-09-08).",
        "Sentiment attributed to a named customer is an inference about a "
        "person and is treated as personal data under GDPR. None of the three "
        "documents a subject's right to contest an inferred sentiment score.",
        "Consumes transcripts and acoustics. Feeds QM alerts, coaching and CSAT "
        "prediction.",
        "Sentiment score, sentiment trend and acoustics retained per "
        "interaction with a published lifecycle; talk-ratio metrics (Avg Agent "
        "Talk, Avg Customer Talk and their percentages) available as performance "
        "columns. [GEN-RETAN; GEN-COLS]",
        "Counted rather than scored: \"Positive Sentiment: Total number of "
        "times the customer says something generally positive\"; \"Negative "
        "Sentiment: Total number of times the customer says something generally "
        "negative\"; plus \"Customer Questions\" and \"Competitor Mentions\", "
        "and \"Ai Prediction Rate: The percentage of inbound answered calls "
        "that have an Ai CSAT prediction.\" [DP-GLOS]",
        "Four alertable conversation-dynamics measures in AQM - Dead Air, Over "
        "Talk, Sentiment Score, Total Hold Time - each defined and each "
        "configurable under Alert Configuration, with alerts tied to a specific "
        "agent and interaction ID. [F9-AQM]",
        "Five9 is the only one of the three that turns conversation dynamics "
        "into ALERTS a supervisor can act on, and Dead Air and Over Talk are "
        "the two most objective quality signals available without a human "
        "listening - no interpretation required. Dialpad counts sentiment "
        "EVENTS rather than scoring a call, which is more defensible than a "
        "single score but harder to trend. Genesys scores and trends, and is "
        "alone in publishing how long the score survives. Dialpad's separation "
        "of AI-predicted CSAT coverage from real CSAT is the honest handling of "
        "an inferred metric.",
        "Ship Dead Air and Over Talk before sentiment - they are objective, "
        "cheap to compute from the transcript timings, and directly coachable. "
        "If sentiment is shown, label it as inferred and never blend it with "
        "stated CSAT.",
        "GEN-RETAN; GEN-COLS; DP-GLOS; Dialpad pricing matrix 2026-09-08; "
        "F9-AQM",
        "High.",
    ],
    [
        A,
        "Quality alerting and risk rules",
        "Being told about a bad call while it still matters, instead of finding "
        "it in next month's sample.",
        "quality",
        "Rules over the conversation-dynamics signals. Turns QM from a sampling "
        "exercise into a monitoring one.",
        "Not a formula. Five9 AQM alert types: Dead Air, Over Talk, Sentiment "
        "Score, Total Hold Time, each with a configurable threshold under Alert "
        "Configuration, and a Coaching Risk Rule concept.",
        "Near real time - \"the central location for showing near real-time "
        "visibility across agents and teams... review live interactions as they "
        "are completed, and have alerts that can be acted on immediately.\"",
        "Alerts carry the alert title, agent name and interaction ID, and can "
        "be cleared.",
        "agent / agent group / team / form.",
        "AQM permission groups (Five9). Genesys: alert rules with the Anomaly "
        "rule type.",
        "Part of the paid QM module.",
        "An alert names an agent and an interaction - it is a performance "
        "record the moment it is raised.",
        "Consumes conversation dynamics. Feeds coaching.",
        "The general alert engine supports a rule type of Anomaly with a "
        "characteristic of Deviation or Score, which is the closest published "
        "equivalent, but QM-specific alert types are NOT DOCUMENTED as a "
        "distinct family. [GEN-API CommonRule]",
        "Not documented as a QM alerting family. The four contact-centre alerts "
        "(service level, agent duty, queue size, wait time) are operational, "
        "not quality. NOT DOCUMENTED. [DP-ALERTS]",
        "A full QM alerting family: alert types Dead Air, Over Talk, Sentiment "
        "Score and Total Hold Time, configured under Alert Configuration, "
        "surfaced on the AQM dashboard with agent and interaction ID, "
        "clearable, and with a deep link to the evaluation. Plus a Coaching "
        "Risk Rule. [F9-AQM]",
        "Five9 owns this outright and it is the most forward-looking capability "
        "in the whole Area: instead of sampling 2% of calls a month, you get "
        "told about the calls that had 40 seconds of dead air today. Genesys "
        "has a generic anomaly rule type but no QM-specific alerts. Dialpad has "
        "none. This is where quality management is going and only one of the "
        "three has shipped it.",
        "Alert on Dead Air, Over Talk and Long Hold with configurable "
        "thresholds, each alert carrying agent, interaction ID and a link "
        "straight to the recording. This is cheaper to build than a full "
        "evaluation programme and finds more problems.",
        "GEN-API CommonRule; DP-ALERTS (absent); F9-AQM",
        "High.",
    ],
    [
        A,
        "Coaching",
        "Turning a bad score into a conversation and a plan.",
        "quality",
        "The output side of quality management. Present on all three but "
        "shaped differently.",
        "Not a formula. Genesys metrics tCoaching and tCoachingComplete measure "
        "live coaching during interactions; a separate Coaching API family (14 "
        "paths) covers coaching appointments.",
        "Per session; per agent per period for the aggregate.",
        "With QM data.",
        "agent / coach / team.",
        "Coach role; on Dialpad, Coaching Teams are a distinct target type with "
        "their own retention policy and their own analytics.",
        "Genesys: part of WEM. Dialpad: AI Live Coach Cards is an \"Optional "
        "Add-on\" on Support Essentials and included on Advanced and Premium; "
        "AI Live Coach is an \"Optional Add-on\" on Essentials and Advanced and "
        "included only on Premium (2026-09-08). Five9: part of AQM.",
        "Coaching records are performance records about a named individual.",
        "Consumes evaluations and QM alerts. Feeds development plans and, on "
        "Genesys, the Agent Development views.",
        "A Coaching API family plus Agent Development Summary/Detail and My "
        "Development views, and live coaching during interactions (tCoaching, "
        "tCoachingComplete). Development activity metrics: nActivities, "
        "nPlannedActivities, nInProgressActivities, nCompleteActivities, "
        "nOverdueActivities, nPassedActivities, nFailedActivities, "
        "oActivityScore. Learning assignments carry the same metric set. "
        "[GEN-API; GEN-COLS]",
        "Coaching Teams as a first-class target type (coaches and trainees, "
        "with coaches able to listen to trainees' calls), a Coaching Hub, "
        "real-time dashboards for coaching teams, and Real-Time Assist speech "
        "coaching. AI Live Coach and AI Live Coach Cards are separately "
        "licensed. Note \"Coaching groups deprecation and data retention\" - "
        "the older construct is being retired. [DP-KEY; Dialpad coaching "
        "articles; Dialpad pricing matrix 2026-09-08]",
        "AQM Coaching with a Coaching Agent View and Coaching Risk Rules. "
        "[F9-AQM coaching]",
        "Genesys treats coaching as a measurable development programme with its "
        "own metric set (planned, in progress, complete, overdue, passed, "
        "failed, score) - the only one of the three that can answer 'did the "
        "coaching happen and did it work'. Dialpad's coaching team as a "
        "first-class target with its own retention policy is a neat structural "
        "idea. Five9 links coaching to risk rules so the system nominates who "
        "needs it. All three charge for live in-call coaching; Dialpad's "
        "two-tier split (cards on Advanced, full Live Coach only on Premium) is "
        "the most granular monetisation of it.",
        "Coaching sessions linked to the evaluation or alert that triggered "
        "them, with a completion state, so 'coaching delivered' is a reportable "
        "number rather than an assertion. Copy Genesys's development metric set "
        "(planned / complete / overdue) - it is what turns coaching into a "
        "programme.",
        "GEN-API; GEN-COLS; DP-KEY; Dialpad coaching articles; Dialpad pricing "
        "matrix 2026-09-08; F9-AQM",
        "High.",
    ],
]
