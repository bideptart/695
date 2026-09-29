# Outbound campaign — developer specification

Generated from `_data/`. 103 features across 14 areas.

| Status | Features |
|---|---|
| GAP | 26 |
| HAVE | 43 |
| OWNER | 4 |
| PARTIAL | 30 |

## 1. Dialler modes

### Preview dialling  —  **HAVE**  (Phase -)

**What it must do.** The agent is handed the record before anything is dialled, reads it, then chooses to call or skip. No line is seized until they act, so the customer never hears dead air. Ratio 1:1, no abandons. The safest mode legally, and the right one for high-value or consent-sensitive calling.

**What we have today.** HAVE. dialMethod PREVIEW, live. Preview timer, a timeout action (RETURN_TO_POOL), skip-with-reason (declineDispositions, 15 hits in the deployed bundle) and agent-owned records (16 hits) all run. Evidence: 181 bundle /var/www/prod/campaign-api/dist/src/index.js; control settingsFromDialerSetting 7, invented name 0.

**What to build.** Nothing. Do not rebuild it.

**How it must behave.** Unchanged. The agent sees the record, a countdown runs, and on expiry the configured action fires. Skipping asks for a reason when the campaign lists decline reasons.

**The test that proves it.** Start a preview campaign, join as an agent, let the timer expire: the configured action fires. Control: skip a record and the reason list appears.

### Progressive dialling  —  **HAVE**  (Phase -)

**What it must do.** An agent becomes free, and only then does the system dial, one call at a time. The agent absorbs the ringing and no-answer time; the customer reaches a person almost immediately. Abandons are rare by construction.

**What we have today.** HAVE and server-placed. SERVER_DIALS_PROGRESSIVE = true since 6 Sep (src/lib/campaign-dial-mode.ts). Stored as NORMAL. DIALER_ENGINE_ENABLED=true, DIALER_DRY_RUN=false on 181.

**What to build.** Nothing.

**How it must behave.** Unchanged: one call per idle agent, ringing the agent through the campaign's queue when someone answers.

**The test that proves it.** Start a progressive campaign with one agent available: within seconds the board shows a call row and the agent's phone rings. Control: pause it and the board says Paused within 2 s with no new rows.

### Power (ratio) dialling  —  **PARTIAL**  (Phase 2)

**What it must do.** A fixed number of calls per free agent, set by hand, that does not adapt. An abandon monitor throttles it back to 1:1 when the cap is breached. The right mode for a small team with a big list and a low answer rate, where predictive has too few agents to model.

**What we have today.** PARTIAL. The ratio exists as max_calls_per_agent (1-15, default 3) but only inside PREDICTIVE. There is no POWER mode value: POWER returns 0 in the deployed bundle against a control of PREDICTIVE 96. /campaign/power-dialer in the frontend is a legacy second screen, not a second engine.

**What to build.** Expose POWER as its own dialMethod. Reuse max_calls_per_agent. Skip the predictive adjustment factor entirely - a fixed ratio must not drift. Keep the abandon throttle.

**How it must behave.** The campaign places exactly ratio x idleAgents calls per tick, never more, and does not recompute the ratio from the connect rate. When the windowed abandon rate breaches target_abandon_rate it drops to one call per free agent until it is back under, then returns to the configured ratio. min_agents_for_predictive does not apply.

**The test that proves it.** Power campaign, ratio 3, two free agents: 6 calls are placed. Control: the same campaign with ratio 1 places 2. Second control: force the abandon rate over the cap and it drops to 2, then recovers.

### Predictive dialling  —  **HAVE**  (Phase 3)

**What it must do.** The system forecasts when agents will be free and dials ahead of them, correcting continuously from the measured answer and abandon rates. Highest throughput, highest regulatory exposure. Needs scale - it degrades badly below roughly fifteen consistently active agents.

**What we have today.** HAVE, and the maths is real. pacing.ts holds DEFAULT_CONNECT_RATE 0.35, INITIAL_ADJUSTMENT 0.8, MIN 0.3, MAX 1.0, minSampleForRates 10 and perTickCap 5, with unit tests (pacing.test.ts). min_agents_for_predictive defaults to 5.

**What to build.** One change only: raise the honesty of the floor. Five agents is below the point at which a forecast is meaningful.

**How it must behave.** Unchanged behaviour. On screen, when min_agents_for_predictive is set below 10, show a plain warning that prediction needs more agents to be worth having, and name the health state the campaign will sit in.

**The test that proves it.** Run predictive with 4 agents when the floor is 5: the board reads Too few agents to dial ahead and pacing falls to one call per free agent. Control: add agents above the floor and the over-dial resumes.

### Agentless / IVR campaign  —  **GAP**  (Phase 2)

**What it must do.** The system calls and plays a recorded message or runs a menu. No agent is reserved and throughput is bounded by a line count, not by people. Reminders, notifications, collections messages, surveys. Enormous scale at low cost, and the most heavily regulated mode there is.

**What we have today.** GAP. AGENTLESS returns 0 in the deployed bundle against a control of PREDICTIVE 96. Four modes exist: PREVIEW, NORMAL, PREDICTIVE, INBOUND.

**What to build.** A fifth mode, AGENTLESS, with its own line count and no agent reservation. On answer, play media or run a menu, then hang up or transfer. DO NOT START until a compliance professional has confirmed the rules for the markets we sell in - under the US Telemarketing Sales Rule an autodialer may be used only where an existing business relationship exists.

**How it must behave.** No agent is reserved and no queue is involved. Pacing is bounded solely by dialerSetting.outbound_line_count. The abandon cap does not apply because no agent is promised. Everything else still does, on exactly the same code path: the do-not-call list, the calling window, cross-campaign attempt caps and consent. Answering-machine detection decides whether to play to a person only, or to a machine as well.

**The test that proves it.** Agentless campaign, line count 2, three owner-approved test numbers: exactly two calls open at a time, the message plays in full, the call ends cleanly. Control: put one number on the do-not-call list first - it is never dialled and the other two are.

### Manual / one-at-a-time touch dialling  —  **GAP**  (Phase 3)

**What it must do.** A deliberately degraded preview: contacts are shown but the agent must type each number by hand, with paste and auto-dial removed. It exists for a legal argument about calling mobiles without prior express consent, not for efficiency.

**What we have today.** GAP. No such mode. Not checked whether any customer has asked for it.

**What to build.** Do not build it yet. Record it as a known mode and raise it with the owner only if a customer asks, because it is a legal posture, not a feature.

**How it must behave.** If built: the number field accepts typing only - paste, drag-drop and click-to-dial are disabled, and the campaign carries no auto-dial capability at all.

**The test that proves it.** Not applicable until scoped.

## 2. Pacing

### Abandon-rate target and hard cap  —  **HAVE**  (Phase -)

**What it must do.** A ceiling on how many answered calls may be dropped because no agent was free. In the US the figure is 3% of live answers per campaign over a rolling 30 days; in the UK it is measured over 24 hours. Breaching it is a regulatory matter, not a quality one.

**What we have today.** HAVE, and done well. MAX_ABANDON_RATE_PERCENT = 3 is a hard ceiling in pacing.ts, and settingsFromDialerSetting clamps a stored value to 0.1-3 - a supervisor may set it lower, never higher. Over the cap the dialler paces down to one call per free agent; it never stops. Health chip: Over the abandon cap.

**What to build.** Nothing to the enforcement. See the next row about what the number means.

**How it must behave.** Unchanged.

**The test that proves it.** Drive a campaign over the cap: pacing falls to one call per free agent and the chip reads Over the abandon cap. Control: let it recover and the over-dial resumes.

### Say which denominator and window the abandon figure uses  —  **GAP**  (Phase 2)

**What it must do.** Two products' 3% are not the same 3%: one fixes a 30-day window and excludes custom dispositions, another lets you choose between all calls and only calls that reached the queue. A percentage without its denominator and window cannot be defended.

**What we have today.** GAP. One fixed definition, never stated on screen. The code comment says 3% of live answers per campaign per 30 days; no screen says it.

**What to build.** Make the denominator a setting, and print the denominator and window next to every abandon figure in the product.

**How it must behave.** dialerSetting.abandon_denominator is ALL_CALLS or ANSWERED_LIVE, default ANSWERED_LIVE (today's behaviour, so nothing changes for existing campaigns). Every place a percentage appears - campaign summary, compliance page, exports - carries the words that produced it, e.g. '2.1% of answered calls, rolling 30 days'.

**The test that proves it.** The same campaign shows two different percentages under the two denominators, both labelled. Control: the default setting reproduces today's number exactly.

### Pacing ratio (calls per free agent)  —  **HAVE**  (Phase -)

**What it must do.** How many calls to place for each agent who is free. The single knob that moves waiting from the agent to the customer.

**What we have today.** HAVE. max_calls_per_agent, 1-15, default 3, clamped in settingsFromDialerSetting. Predictive corrects it every tick from the measured connect rate within an adjustment band of 0.3-1.0.

**What to build.** Nothing, beyond exposing it in POWER mode (area 1).

**How it must behave.** Unchanged.

**The test that proves it.** Predictive campaign with a known connect rate places roughly ratio x idleAgents x adjustment calls. Control: pacing.test.ts passes.

### Line ceiling per campaign  —  **PARTIAL**  (Phase 1)

**What it must do.** The most calls one campaign may have open at once, whatever the agents are doing. The backstop that stops one campaign taking the whole platform.

**What we have today.** PARTIAL and dangerous. max_lines exists and is read (4 hits in the deployed bundle), range 0-500 - but it DEFAULTS TO 0, AND 0 MEANS NO CEILING. Both pacing.ts DEFAULT_PACING.maxLines and the wizard's consts.ts create campaigns with no ceiling at all.

**What to build.** A company-level ceiling that every campaign is clamped to, and a wizard that will not offer 0.

**How it must behave.** New company setting campaign_max_lines. If it is 0 or absent, fall back to the company's licence count x 3. Each campaign's own max_lines is clamped to it AT READ TIME inside settingsFromDialerSetting, not at save time, so lowering the company ceiling immediately affects campaigns that are already running. The wizard's minimum becomes 1. Existing campaigns stored on 0 keep working and inherit the company ceiling.

**The test that proves it.** Company ceiling 2, campaign max_lines 50, ten free agents: at most 2 calls are open and the chip reads At the line limit. Control: raise the company ceiling to 20 and the same campaign opens more than 2.

### Protect inbound from outbound  —  **GAP**  (Phase 1)

**What it must do.** A cap on how much of a company's total call capacity campaigns may hold, so a busy campaign can never leave the same company's inbound queue with no lines. This is the control that makes blending safe, and it is the one thing a contact centre will ask for first.

**What we have today.** GAP. Campaign traffic is DELIBERATELY excluded from the licence channel limit - the live comment in dialplan_service.py says so, and there is exactly one limit_actions call site, inside build_inbound_dialplan at line 5361. Control: build_campaign_dialplan 1, invented name 0. So campaigns and inbound compete for the same trunk with nothing arbitrating.

**What to build.** A company-wide outbound line utilisation cap, enforced in the dialler engine, not on the switch.

**How it must behave.** New company setting outbound_line_utilisation_percent, 1-100, default 70. A new pure function in pacing.ts, linesAvailableForOutbound(licences, capPercent, openCampaignCalls), is consulted on every tick alongside the existing ceilings. When the cap is reached the campaign paces down exactly as it does for the abandon cap and reports At the line limit. IT MUST NEVER HANG UP A CONNECTED CALL - a switch-side limit would abandon a live customer, which is why this belongs in the engine.

**The test that proves it.** Company with 5 licences, cap 60%: the campaign opens at most 3 lines and an inbound call to the same company still connects. Control: set the cap to 100 and the campaign opens more lines.

### Ring / no-answer timeout  —  **HAVE**  (Phase -)

**What it must do.** How long the customer's phone rings before the attempt is given up, and how long the agent's phone rings before the call is offered elsewhere.

**What we have today.** HAVE. max_ring_time (default 30 s) and ringing_agent_time (default 30 s), both read by the engine (4 hits each). A ringing leg that goes silent is given up as a no-answer - mirror commit 5ac4734.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** Dial a number that never answers: the attempt ends at max_ring_time and is recorded as a no-answer. Control: a number that answers is not cut off at that time.

### Wait-for-agent timeout, and what the customer hears  —  **HAVE**  (Phase 1)

**What it must do.** When the dialler over-dials and a person answers with no agent free, someone must speak to them. The law in most markets requires a message identifying who called and a number to ring back.

**What we have today.** HAVE. compliance_abandon_seconds (default 2 s, range 0-60) defines the abandon line, and the campaign carries a no_agent_available greeting described in the product as the abandoned-call message the rules require.

**What to build.** One addition: make the greeting required when the mode can abandon.

**How it must behave.** A campaign in PREDICTIVE or POWER mode cannot be saved without a no_agent_available greeting. PREVIEW, PROGRESSIVE and INBOUND are unaffected, because they cannot abandon.

**The test that proves it.** Try to save a predictive campaign with no such greeting: it is refused with a plain reason. Control: the same campaign in preview mode saves.

### Dynamic versus fixed pacing, and the burst guard  —  **HAVE**  (Phase -)

**What it must do.** A forecast that adjusts, versus a ratio that does not - and, either way, something that stops a single tick flooding the trunk.

**What we have today.** HAVE. perTickCap = 5 caps new calls per tick so a burst cannot swamp the trunk; minSampleForRates = 10 means measured rates are not trusted until the campaign has dialled enough to have any. Both are pure and tested.

**What to build.** Nothing. This is good work - do not refactor it.

**How it must behave.** Unchanged.

**The test that proves it.** pacing.test.ts passes. Control: a campaign with fewer than 10 dials uses DEFAULT_CONNECT_RATE, not a measured one.

## 3. Machine detection

### Answering-machine detection  —  **HAVE**  (Phase -)

**What it must do.** Decide, in the first seconds after answer, whether a person or a machine picked up, so an agent is never handed a voicemail greeting. The cost of getting it wrong in one direction is a wasted agent minute; in the other it is a hung-up-on customer.

**What we have today.** HAVE, and enforced on the switch - not merely saved. The live dialplan's campaign_amd_actions() dispatches /etc/freeswitch/scripts/campaign-amd.lua, and that script exists in the running container (11,175 bytes, 10 Sep). mod_avmd reports true. OLDER NOTES IN THIS REPOSITORY SAYING 'saved, not enforced' ARE OUT OF DATE - do not act on them.

**What to build.** Nothing to the mechanism.

**How it must behave.** Unchanged. Off unless the admin turns it on, because screening costs every answering customer about 3.5 extra seconds of silence.

**The test that proves it.** A campaign with detection on, dialling an owner-approved number that goes to voicemail: the agent is not connected. Control: the same campaign dialling a number a person answers does connect an agent.

### What happens to a detected machine  —  **HAVE**  (Phase -)

**What it must do.** Hang up, or leave a recorded message. Leaving a message is the commercially valuable half and the legally riskier half.

**What we have today.** HAVE. answering_detection_machine.type is HANGUP or VOICEMAIL, with a media file. If VOICEMAIL is chosen and the media cannot be resolved, the live code logs a warning and falls back to HANGUP rather than tying up an agent - a good failure choice.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** Detection on, action VOICEMAIL, valid media: the message plays to the machine. Control: remove the media and the call is hung up instead, with the warning logged.

### Beep detection  —  **PARTIAL**  (Phase 2)

**What it must do.** Wait for the tone before speaking, so a dropped message does not begin halfway through the customer's own greeting.

**What we have today.** NOT CHECKED. 'beep' returns 3 hits in the deployed bundle and mod_avmd is loaded, but the lua script was not read. Do not treat this row as either present or absent until someone reads campaign-amd.lua.

**What to build.** First, read /etc/freeswitch/scripts/campaign-amd.lua and report what it does. Only then decide whether anything is needed.

**How it must behave.** If missing: the message must not begin until the greeting has ended, judged by silence or by the tone, with a hard maximum wait so a machine with no beep does not hold the line forever.

**The test that proves it.** Leave a message on a real voicemail: the recording plays from its first word. Control: a mailbox with a long greeting also gets the message in full.

### Fax and special-information tones  —  **PARTIAL**  (Phase 2)

**What it must do.** A fax machine or a dead-number tone should end the attempt and mark the number, not be handed to a person or counted as an answer.

**What we have today.** NOT CHECKED. Same as beep detection - it lives in the lua script, which was not read.

**What to build.** Read the script first. If fax and SIT handling is absent, add it as two more outcomes.

**How it must behave.** A fax tone ends the call and records outcome FAX. A special-information tone ends the call, records the carrier cause, and the number is flagged for review rather than retried blindly.

**The test that proves it.** Dial an owner-approved fax line: outcome FAX, no agent involved. Control: a normal number in the same run still reaches an agent.

### Voicemail drop  —  **GAP**  (Phase 2)

**What it must do.** A pre-recorded message the agent triggers with one click when THEY reach a machine, so they do not record the same thirty seconds two hundred times a day. Different from the automatic message above, because a person decides.

**What we have today.** GAP. voicemailDrop returns 0 in the deployed bundle and 'voicemail drop' returns no real hit in the frontend, against a control of disposition 717.

**What to build.** A per-campaign library of drop messages and a one-click control on the agent's dialpad.

**How it must behave.** The agent presses one control, the chosen message is played into the live call, and the agent is released to wrap-up immediately - they do not wait for the message to finish. The call is dispositioned automatically with the campaign's configured machine outcome unless the agent overrides it.

**The test that proves it.** Agent reaches a machine, presses drop: the message plays on the customer's voicemail in full, and the agent moves to wrap-up within a second. Control: the same control is not offered on a call answered by a person.

### The safe-harbour message when the dialler abandons  —  **PARTIAL**  (Phase 1)

**What it must do.** When a person answers and no agent is free, a recording must identify who is calling and give a number to call back. Without it an abandoned call is not just a bad experience, it is a breach.

**What we have today.** HAVE as a control, NOT ENFORCED as a requirement. The greeting exists (greetings.no_agent_available) and is described correctly in the product. Nothing stops a predictive campaign being saved without one.

**What to build.** Make it mandatory for the modes that can abandon. Same item as area 2's wait-for-agent row - build once.

**How it must behave.** A campaign in PREDICTIVE or POWER mode cannot be saved without a no_agent_available greeting.

**The test that proves it.** Save a predictive campaign with no greeting: refused, with a plain reason. Control: the same campaign in preview mode saves.

## 4. Contact lists

### List import  —  **HAVE**  (Phase -)

**What it must do.** Get a customer's spreadsheet of people into the system without a developer, and tell them clearly what failed and why.

**What we have today.** HAVE. src/pages/leads/upload-contacts.tsx accepts CSV, XLS and XLSX, offers a downloadable sample, targets a lead group, and reports per-row upload errors (the first 50).

**What to build.** Nothing to the mechanism. See field mapping below.

**How it must behave.** Unchanged.

**The test that proves it.** Upload a file with two bad rows: the good rows land, the two are reported with their row numbers. Control: a valid file imports with no errors shown.

### Field mapping  —  **GAP**  (Phase 2)

**What it must do.** Let the customer say which of THEIR columns is the phone number, rather than forcing them to rename their spreadsheet to match ours. This is the difference between a customer importing in two minutes and a support ticket.

**What we have today.** GAP. The columns are fixed by name: firstName, lastName, email, phone, skill, with consent optional. The screen tells the customer what to call their columns. There is no mapping step.

**What to build.** A mapping step between choosing the file and importing it.

**How it must behave.** After the file is chosen, show the first rows and, for each of our fields, a dropdown of the customer's column headers with a best-guess pre-selection. Phone is the only required mapping. A saved mapping can be reused for the next file from the same source. Unmapped customer columns are kept on the contact as custom fields, not discarded - a customer who imports an account number wants it on the screen pop.

**The test that proves it.** Import a file whose columns are Mobile, Surname, Given name: the preview maps Mobile to phone, the customer corrects the two name columns, and the contacts land correctly. Control: import the same file with no mapping and it is refused, naming the missing phone field.

### Duplicate handling  —  **PARTIAL**  (Phase 2)

**What it must do.** Decide what happens when the same number is already on the list, or on a different list in the same company.

**What we have today.** PARTIAL. 'duplicate' returns 56 hits in the deployed bundle and 53 frontend files mention it, so something exists - but the rule a customer sees was NOT CHECKED, and there is no stated policy for the same number appearing in two lead groups.

**What to build.** First, read and report what the existing duplicate handling does. Then add a stated, per-import choice.

**How it must behave.** At import, the customer chooses: skip duplicates, update the existing contact, or import anyway. 'Duplicate' means the same E.164 number within the same company, not within the one list. The import summary states how many were skipped or updated.

**The test that proves it.** Import a file containing a number already in another lead group of the same company, with 'skip' chosen: it is not added and the summary says so. Control: with 'import anyway' chosen, it is added.

### Lead groups and dialling order  —  **PARTIAL**  (Phase 2)

**What it must do.** Group people, and decide who gets called first.

**What we have today.** PARTIAL. Lead groups exist (ContactGroupModel: groupName, groupMode, contactIds, contactCount, sortOrder, filterCriteria) and campaigns take groupId. Campaign priority 1-10 decides which CAMPAIGN gets a free agent first. What decides the order of leads WITHIN a group was NOT CHECKED.

**What to build.** Read and report the current within-group order, then make it a stated setting.

**How it must behave.** The campaign says how to order its leads: as imported, by a chosen field, or by last attempt (oldest first). The order is visible on the campaign summary so a supervisor can see what will be called next.

**The test that proves it.** Two campaigns on one group with different orders call the leads in different sequences. Control: the same campaign restarted repeats its own order.

### List penetration versus vertical dialling  —  **GAP**  (Phase 3)

**What it must do.** Work the whole list once before retrying anybody, versus exhausting each person's numbers before moving on. It changes both how fast a list is covered and how often one person is called.

**What we have today.** GAP. penetration returns 0 in the deployed bundle against a control of disposition 717. A contact currently has one phone field, so the vertical case does not arise yet.

**What to build.** Multiple numbers per contact first, then the two modes. Do not build the modes before the data supports them.

**How it must behave.** A contact may hold several numbers, each with a type (mobile, work, home) and its own attempt history. The campaign chooses: penetration - try each contact's first number across the whole list, then come back; or vertical - try all of one contact's numbers before moving on. Attempt caps count per CONTACT, not per number, or the cap means nothing.

**The test that proves it.** A list of 3 contacts with 2 numbers each, in penetration mode: the first pass calls 3 numbers, one per contact. Control: vertical mode calls contact one twice before touching contact two.

### Recycling and retry pools  —  **PARTIAL**  (Phase 3)

**What it must do.** When a list is exhausted, bring back the ones worth another try - busy, no answer, machine - without re-importing.

**What we have today.** PARTIAL. The retry ladder and per-outcome waits do this inside a running campaign (retry_ladder 7 hits, retry_by_outcome 6). recycle returns 0, so there is no explicit recycle of a FINISHED campaign.

**What to build.** A recycle action on a completed campaign.

**How it must behave.** A supervisor picks a finished campaign, chooses which outcomes to bring back, and gets a new campaign run against just those leads, with its own attempt counters. The original run's history is preserved and visible, not overwritten. Cross-campaign attempt caps still apply, so recycling cannot be used to get around them.

**The test that proves it.** Recycle a completed campaign on NO_ANSWER only: the new run contains exactly the no-answer leads. Control: the answered leads are not in it, and the original campaign's report is unchanged.

### Do-not-contact suppression  —  **HAVE**  (Phase 1)

**What it must do.** Never call a number that has asked not to be called - and make that impossible to bypass by accident.

**What we have today.** HAVE. DNC_SKIP is checked at dial time in the engine, and lead selection excludes do-not-call numbers, so preview is covered too. An external source is wired: DNC_URL points at api.ftc.gov, the US national registry, with DNC_URL and DNC_API_KEY referenced 3 times each in the deployed bundle (control: invented name 0). NOT CHECKED: whether the external registry is consulted on every dial or only at import.

**What to build.** Trace and report the external check's call path. If it runs only at import, move it to dial time.

**How it must behave.** The list is consulted at the moment of dialling, not only when the list was loaded, because a number can be registered between import and call. If the external service cannot be reached, the campaign pauses rather than dialling unchecked - this is a permission question, so it fails CLOSED.

**The test that proves it.** Add a number to the do-not-call list AFTER importing it, then run the campaign: it is not dialled. Control: a different number in the same import is dialled.

### List filters  —  **PARTIAL**  (Phase 2)

**What it must do.** Build a list from a rule rather than a hand-picked set - everyone in one city, everyone who has not been called this month.

**What we have today.** PARTIAL and UNREAD. ContactGroupModel carries filterCriteria and groupMode, with seven filterCriteria blocks in the model and 8 hits in the deployed bundle. Somebody has started this. Nobody has reported what it does.

**What to build.** READ THIS BEFORE BUILDING ANYTHING. Report what filterCriteria supports today, then close the gap to the behaviour below.

**How it must behave.** A group is either a fixed set or a rule. A rule group re-evaluates when the campaign starts, so contacts added afterwards are included. The rule supports at least: field equals or contains, last-attempt-older-than, and outcome-of-last-attempt. The campaign summary shows how many contacts the rule currently matches.

**The test that proves it.** A rule group on city = London matches 4 contacts; add a fifth London contact and restart the campaign - it matches 5. Control: a fixed group does not change.

### Timezone derivation  —  **HAVE**  (Phase 2)

**What it must do.** Work out what time it is where the person actually is, so we never call at the wrong hour. The number is the only reliable clue for an imported list.

**What we have today.** HAVE, and this is good work. areaCodeTimezone.ts derives the zone from the number's area code; zoneForNumber 6 hits and leadWindow 4 in the deployed bundle. The campaign also asks for a country at creation, which tells the parser what a local-format number means.

**What to build.** Nothing to the mechanism. One honesty addition.

**How it must behave.** Unchanged. Where a zone cannot be derived, show the contact as 'timezone unknown' on the list screen and say which rule will be applied to it, rather than silently using the campaign's own zone.

**The test that proves it.** Import a US number and a UK number: each is shown with its own local time. Control: import a number whose area code is not recognised - it is flagged, not silently defaulted.

### Contactable-hours windows  —  **HAVE**  (Phase -)

**What it must do.** Only call inside the hours the law and the customer allow, judged at the called person's local time, not ours.

**What we have today.** HAVE. CALLING_WINDOW_START_HOUR and END_HOUR with per-lead windows in the deployed bundle (4 hits), plus per-campaign days, holidays and start/end dates. The board reports Outside calling hours.

**What to build.** Nothing to the mechanism. See area 7 for state-level rules, which are a separate gap.

**How it must behave.** Unchanged.

**The test that proves it.** A campaign set outside the window places zero calls and the board says why. Control: the same campaign inside the window dials.

## 5. Retry & callback

### Retry rules per outcome  —  **HAVE**  (Phase -)

**What it must do.** Wait a different length of time depending on what happened. A busy number is worth trying again in minutes; an answering machine is not.

**What we have today.** HAVE. retry_by_outcome (6 hits in the deployed bundle) covers BUSY, NO_ANSWER, MACHINE and ABANDONED, and beats both the ladder and the default when set. WARNING: this feature has ZERO source on 215 - see the source-recovery blocker before touching it.

**What to build.** Nothing, once the source is recovered.

**How it must behave.** Unchanged.

**The test that proves it.** A busy outcome and a machine outcome on the same campaign wait different lengths. Control: an outcome with no rule falls back to the ladder, then to the default.

### Retry ladder  —  **HAVE**  (Phase -)

**What it must do.** A different wait after each successive attempt - try again soon, then later, then much later - so a person is not called five times in an hour.

**What we have today.** HAVE. retry_ladder (7 hits): entry 0 applies after the first attempt, entry 1 after the second, and anything past the end falls back to default_retry_period. ZERO source on 215 - same warning as above.

**What to build.** Nothing, once the source is recovered.

**How it must behave.** Unchanged.

**The test that proves it.** A ladder of 5 min, 1 hr, 1 day produces exactly those gaps. Control: a fourth attempt uses default_retry_period.

### Maximum attempts per person  —  **PARTIAL**  (Phase 1)

**What it must do.** A hard stop on how many times anyone is called. The number a regulator asks about.

**What we have today.** PARTIAL, and this is the sharpest legal edge on the platform. max_attempt_per_record (default 3) and max_attempts_per_day (default 0, meaning no daily cap) both work - but the counters live on CampaignNumberModel, the PER-CAMPAIGN copy of a lead (totalCallAttempts line 168, attemptsToday and attemptsDayKey line 67, written in DialerEngine.ts:605-610). So the cap is per campaign. Run one lead group through four campaigns and a person legally receives twelve calls without any campaign breaching its own cap.

**What to build.** A company-level attempt ledger keyed on the phone number, not the campaign, with a timezone-anchored reset window. Every campaign consults it before dialling.

**How it must behave.** New collection ContactAttempt { company_uuid, phone (E.164, normalised exactly as the dialler normalises), attempts, window_key, last_attempt_at } with a unique index on (company_uuid, phone, window_key). The window_key is computed in the CONTACT'S OWN timezone, not the server's. Two new company settings: cross_campaign_attempt_cap (0 = off, and it must default to 0 so nothing changes for existing tenants until a supervisor turns it on) and cross_campaign_attempt_window (day, week or month). A lead over the cap is SKIPPED with its own reason, beside the existing do-not-call and consent skips - it is not counted as an attempt.

**The test that proves it.** One lead group, two campaigns, cap 2. Campaign A calls the number twice. Campaign B does not dial it, and the skip reason names the cross-campaign cap. Control: a different number in the same group, with no attempts, IS dialled by campaign B.

### Multi-day strategy  —  **PARTIAL**  (Phase 3)

**What it must do.** Spread attempts across different days and different times of day, because someone who never answers at 10am may always answer at 6pm.

**What we have today.** PARTIAL. The ladder can express long gaps, and max_attempts_per_day caps a single day. What is missing is deliberate time-of-day variation across attempts.

**What to build.** Time-of-day bands on the ladder.

**How it must behave.** Each ladder entry may name a preferred band in the CONTACT'S local time - morning, afternoon, evening. The dialler holds the lead until the band opens, inside the legal calling window, and if the band never opens before the campaign ends it dials in the window rather than not at all. The lead's screen shows which band it is waiting for.

**The test that proves it.** A ladder whose second entry is 'evening' does not retry at 10am; it retries after 5pm in the contact's zone. Control: the first entry, with no band, retries immediately.

### Scheduled callbacks  —  **HAVE**  (Phase 2)

**What it must do.** The customer says 'call me Thursday at four'. The system must remember, and ring somebody at four on Thursday.

**What we have today.** HAVE. callback 232 hits and reschedule 54 in the deployed bundle, callbackAt 10, with a reschedule picker in the agent path. NOT CHECKED: whether a scheduled callback survives the campaign ending, and what happens if nobody is on duty at that time.

**What to build.** Answer the two unchecked questions and close whichever is wrong.

**How it must behave.** A callback is kept against the contact, not the campaign run, so it survives the campaign completing. If no agent is available at the appointed time it is queued and raised, not silently dropped, and the supervisor sees a count of callbacks that missed their appointment.

**The test that proves it.** Schedule a callback for five minutes ahead, then complete the campaign: the callback still fires. Control: a callback with nobody on duty appears in a missed list rather than disappearing.

### Agent-owned records and callbacks  —  **HAVE**  (Phase 2)

**What it must do.** 'The person I spoke to last time' - a lead with an owner goes only to that agent, so a relationship is not handed to a stranger.

**What we have today.** HAVE. agentOwnedRecords (16 hits), preview mode only. ZERO source on 215 - source-recovery blocker applies.

**What to build.** Nothing, once the source is recovered. One question to answer: what happens when the owning agent is not working.

**How it must behave.** Unchanged, plus a stated fallback: after a configurable wait with the owner unavailable, the lead is offered to the wider campaign rather than sitting forever. The lead's screen says which it is.

**The test that proves it.** An owned lead is offered only to its owner while that agent is available. Control: with the owner off duty and the fallback wait passed, another agent is offered it.

### Callback fulfilment reporting  —  **GAP**  (Phase 3)

**What it must do.** Prove the callbacks were actually made. Requested, attempted, unattempted, average time to call back - and, crucially, whether a miss was the agent's fault or the customer's.

**What we have today.** GAP. Callbacks are placed; the fulfilment report was not found. This is the one place where the mainstream UCaaS product we benchmarked is ahead of both contact-centre products, because it splits agent-missed from customer-missed - the metric that assigns responsibility.

**What to build.** A callback report with that split.

**How it must behave.** Per campaign and per date range: callbacks requested, attempted, unattempted, average time from request to call, and the miss split into agent missed (nobody rang at the appointed time) and customer missed (we rang and they did not answer). Both are exportable.

**The test that proves it.** A campaign with three callbacks, one fulfilled, one agent-missed, one customer-missed, reports exactly that. Control: a campaign with no callbacks reports zeros, not an error.

## 6. Caller identity

### Which number the customer sees  —  **HAVE**  (Phase -)

**What it must do.** Choose the number shown on the called person's phone, per campaign.

**What we have today.** HAVE. Campaigns carry a callerId pool (callerId 70 hits in the deployed bundle). The switch also applies a location-level caller-ID rule (site_caller_id, 18 hits in the live dialplan) and a person's display number, in a stated order of precedence.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A campaign with one caller ID shows that number on an owner-approved handset. Control: a different campaign shows its own.

### Caller ID rotation  —  **HAVE**  (Phase 2)

**What it must do.** Spread calls across several outgoing numbers so one number is not burned by volume and marked as spam.

**What we have today.** HAVE. rotateCallerId (11 hits), off by default - described in the product as a deliberate choice for local presence, never something a campaign gets by accident. That default is correct; keep it. The live agent path picks from the pool at random.

**What to build.** One change: random is the wrong selector at scale.

**How it must behave.** Selection becomes least-recently-used across the pool rather than random, so usage is even and no number is hit twice in a row by chance. The campaign summary shows calls placed per number in the pool, so a supervisor can see a number being burned.

**The test that proves it.** A pool of three numbers over nine calls uses each three times. Control: a pool of one number uses it nine times and does not error.

### Local presence  —  **GAP**  (Phase 2)

**What it must do.** Show a number that looks local to the person being called, because people answer local numbers. The commercially valuable version of rotation.

**What we have today.** GAP. localPresence returns 0 and lata returns 0 in the deployed bundle, against a control of callerId 70. Rotation exists; choosing BY the called person's geography does not.

**What to build.** Geographic selection from the caller-ID pool, and a rule for what happens when a call is returned.

**How it must behave.** When local presence is on, the dialler picks the pool number geographically closest to the called number - same area code first, then same region, then any. When somebody rings one of those numbers back, the return call routes to the agent who placed the original call if they are available, and to the campaign's inbound handling if not. Without that return path, local presence generates calls nobody can answer.

**The test that proves it.** A campaign with pool numbers in two regions calls a number in each: each sees a local number. Control: a number in a third region gets a pool number rather than no caller ID at all.

### Branded caller name  —  **GAP**  (Phase 3)

**What it must do.** Put the company's name, not just a number, on the called person's screen.

**What we have today.** GAP. cnam returns 0 in the deployed bundle. The switch sets effective_caller_id_name on outbound calls, so the mechanism exists at the SIP layer; what does not exist is a product feature, and outside our platform the name usually comes from carrier registration, not from us.

**What to build.** Establish what the carrier supports before designing anything. This is mostly a carrier and registration question, not a code question.

**How it must behave.** If supported: a per-company display name, registered with the carrier, applied to every outbound campaign call, with the product stating plainly that delivery is not guaranteed and varies by the called person's network.

**The test that proves it.** Place a call to an owner-approved handset on a network that displays names: the company name appears. Control: state in the product that other networks may show only the number.

### Call authentication and attestation  —  **GAP**  (Phase 3)

**What it must do.** Sign our outbound calls so the receiving carrier can tell they are genuinely from us, which is what keeps them out of a spam label.

**What we have today.** GAP, and definitively so. On the live switch: stir 0, shaken 0, attest 0, Identity-Header 0, sip_h_Identity 0 across every Python file, against a positive control of outbound_dialstring 2. mod_stirshaken reports false in the running FreeSWITCH. WE DO NOT SIGN ANY CALL. If our traffic is signed at all, the carrier signs it.

**What to build.** Not a build item yet. ASK THE CARRIER, IN WRITING, what attestation level they sign our traffic with, and what they need from us to raise it. Only design once that answer exists.

**How it must behave.** If we sign: every outbound campaign call carries an attestation, the level is recorded on the call log, and a supervisor can see the proportion of calls at each level - because a falling attestation rate is the earliest warning that numbers are being marked as spam.

**The test that proves it.** Place a call and read back the attestation on the log. Control: an invented attestation value is rejected rather than stored.

## 7. Compliance

### Calling windows, judged at the called person's local time  —  **HAVE**  (Phase -)

**What it must do.** Never call outside permitted local hours for the person being called. In the US that is 8am to 9pm at the CALLED party's location, not ours.

**What we have today.** HAVE. Per-lead windows from the number's own area code and timezone (CALLING_WINDOW_START_HOUR / END_HOUR, leadWindow, zoneForNumber - 4, 4 and 6 hits in the deployed bundle, control: invented name 0), plus campaign days, holidays and start and end dates. The board reports Outside calling hours.

**What to build.** Nothing to the mechanism.

**How it must behave.** Unchanged.

**The test that proves it.** A campaign whose leads are all outside the window places zero calls and says why. Control: a lead inside the window in the same campaign is dialled.

### State and region specific rules  —  **GAP**  (Phase 3)

**What it must do.** Some places set stricter hours than the national rule, ban calling on certain holidays, or forbid it on Sundays. The strictest applicable rule must win, automatically.

**What we have today.** GAP. Only the national window and a campaign-level holiday list exist. There is no per-state or per-region layer, and no arbitration. Neither of the two contact-centre products we benchmarked against has the full version of this either - only one competitor does - so this is a differentiator, not a catch-up.

**What to build.** A rule table keyed on the called number's region, and most-restrictive-wins arbitration.

**How it must behave.** A rule set holds, per region: permitted hours, banned dates, and banned days of week. The dialler resolves the called number's region, collects every rule that applies (national plus region plus campaign), and applies the STRICTEST of each. Training or test modes must not bypass it. The skip reason names which rule blocked the call, because 'blocked by compliance' is useless to a supervisor.

**The test that proves it.** A number in a stricter region is not dialled at a time that is legal nationally. Control: a number in a region with no special rule IS dialled at that same time.

### National and internal do-not-call lists  —  **HAVE**  (Phase 2)

**What it must do.** Two lists: the government register, and the company's own. Both must be checked before every call.

**What we have today.** HAVE for both. The company's own list is checked at dial time (DNC_SKIP) and excluded from lead selection so preview is covered. The national register is wired: DNC_URL points at api.ftc.gov, with DNC_URL and DNC_API_KEY at 3 hits each in the deployed bundle. NOT CHECKED: whether the national register is consulted on every dial or only at import.

**What to build.** Trace and report the national register's call path, then make the source a list rather than one entry.

**How it must behave.** Several sources, each with its own credentials, consulted in order at dial time. A source that cannot be reached PAUSES the campaign rather than letting it dial unchecked - permission questions fail closed. The skip reason names which source matched, so a customer can be told why a number was not called.

**The test that proves it.** Two sources configured, one returning a hit: that number is skipped and the reason names the source. Control: a number on neither list is dialled.

### Wireless and ported-number screening  —  **GAP**  (Phase 3)

**What it must do.** Knowing whether a number is a mobile changes what is legal, because calling mobiles without prior express consent is treated differently.

**What we have today.** GAP. Not found, and NOT CHECKED against a carrier lookup service. The contact model carries contactNumberType, but nothing verifies it against reality.

**What to build.** Establish first whether the carrier offers a number-type lookup, and at what price per query. This is a commercial question before it is a build.

**How it must behave.** If built: the number's type is resolved once at import and re-checked when stale, stored on the contact with the date it was checked, and a campaign may be set to refuse mobiles without recorded consent. An unresolvable number is treated as a mobile, because that is the stricter assumption.

**The test that proves it.** A known mobile in a campaign set to refuse unconsented mobiles is skipped. Control: a known landline in the same campaign is dialled.

### Consent capture and proof  —  **PARTIAL**  (Phase 1)

**What it must do.** Store not just that consent exists, but WHERE it came from and WHEN - and be able to produce that record for one named person, on demand, from inside the product.

**What we have today.** PARTIAL. require_consent works: the engine refuses to dial without consent.status = GIVEN and parks the lead as NO_CONSENT without counting an attempt (consent 50 hits in the deployed bundle). The import screen accepts a consent column. NOT CHECKED, and this is the important half: whether the SOURCE and TIMESTAMP are stored, and whether anyone can retrieve them through the product. Worth knowing: none of the three products benchmarked models consent properly either - this is the shared gap in the whole industry.

**What to build.** Report what is stored today, then complete the record and make it retrievable.

**How it must behave.** Every contact carries a consent record: status, source (where it was obtained - a form, a call recording, an import), the timestamp, and the text or reference of what they agreed to. It is visible on the contact's screen and exportable for a named person or a date range. It is never overwritten - a change appends, so the history survives.

**The test that proves it.** For one contact, produce the consent record, its source and its timestamp through the product, with no database access. Control: a contact with no consent shows an empty record rather than a blank field that looks like consent.

### Consent checked in the system of record at dial time  —  **GAP**  (Phase 2)

**What it must do.** A stored flag can be a day out of date. The only reliable answer is to ask the customer's own system at the moment of dialling.

**What we have today.** GAP. Today's check reads a stored flag. There is no live check.

**What to build.** An optional per-campaign HTTP check called at dial time.

**How it must behave.** dialerSetting.consent_check { enabled, url, timeout_ms, cache_seconds }. It returns allow or deny, is cached briefly, and FAILS CLOSED - an unreachable service means do not dial. Note this is deliberately the opposite of how capacity limits behave: a limit that cannot be calculated must not block calls, but a permission that cannot be confirmed must.

**The test that proves it.** Point it at a stub that denies one number and allows another: the denied one is skipped with a consent reason, the allowed one is dialled. Control: stop the stub and EVERY lead is skipped, not dialled.

### Frequency caps across campaigns  —  **GAP**  (Phase 1)

**What it must do.** A person must not be called five times a day because five campaigns each allowed one.

**What we have today.** GAP. Same root cause as the attempt-cap row in area 5 - counters live on the per-campaign copy of the lead. Build it once, there.

**What to build.** See area 5, 'Maximum attempts per person'. One build covers both.

**How it must behave.** As area 5.

**The test that proves it.** As area 5.

### Abandoned-call rate cap and its enforcement  —  **HAVE**  (Phase -)

**What it must do.** The regulator's limit on dropped calls, enforced automatically rather than reported afterwards.

**What we have today.** HAVE, and done well. A hard ceiling of 3% that a supervisor may lower but never raise; over the cap the dialler paces down to one call per free agent rather than stopping. See area 2.

**What to build.** Only the denominator and window labelling - see area 2.

**How it must behave.** Unchanged.

**The test that proves it.** See area 2.

### Known-litigant screening  —  **GAP**  (Phase 3)

**What it must do.** Some people make a living suing companies that call them. Commercial lists of those numbers exist, and screening against one is cheap insurance.

**What we have today.** GAP. litigator returns 0 in the deployed bundle against a control of consent 50. Of the three products benchmarked, only one integrates this natively.

**What to build.** It is the same mechanism as a second do-not-call source. Build the multi-source work first, then this is configuration rather than code.

**How it must behave.** A litigant list is just another do-not-call source with its own credentials, consulted at dial time, and its matches are reported separately from ordinary do-not-call matches so a supervisor can see them.

**The test that proves it.** A number on the litigant list is skipped and the reason names that source. Control: the same number removed from the list is dialled.

### Recording consent  —  **PARTIAL**  (Phase 2)

**What it must do.** In many places both sides must be told the call is recorded, and in some places the other side must agree.

**What we have today.** PARTIAL and NOT FULLY CHECKED. Recording policy exists per company and per direction (company_recording_policy, coaching_recording_mode, on-demand recording all in the live dialplan). What was NOT checked is whether an announcement is played on campaign calls, and whether a refusal stops the recording.

**What to build.** Report what a campaign call plays today, then close the gap.

**How it must behave.** A campaign may be set to play a recording notice before the agent is connected, in the language of the campaign's country. Where the law requires agreement rather than notice, a refusal stops the recording and the call continues - it must not drop the call.

**The test that proves it.** A campaign with the notice on plays it to an owner-approved handset before the agent speaks. Control: the same campaign with the notice off does not.

### Personal data handling, retention and residency  —  **PARTIAL**  (Phase 3)

**What it must do.** Know where a customer's contact data and recordings live, how long they are kept, and be able to delete one person's data on request.

**What we have today.** PARTIAL and LARGELY NOT CHECKED for the campaign area specifically. retention returns 7 hits in the deployed bundle; residency returns 0. Platform-wide data handling is outside this sheet's scope and is covered by the security work, not here.

**What to build.** Out of scope for the dialler build. Raise it as its own piece of work rather than half-solving it here.

**How it must behave.** If built: a retention period per data type (contact, call log, recording, transcript), a stated storage location, and an erase-this-person action that removes them from every list and suppresses future import of the same number.

**The test that proves it.** Erase one contact: they disappear from every lead group, and re-importing the same number does not resurrect them. Control: other contacts in the same group are untouched.

### A compliance report somebody could hand a regulator  —  **GAP**  (Phase 3)

**What it must do.** Not counts of what the system did - proof that no call was placed outside a permitted window, and evidence for any that were.

**What we have today.** GAP, and NONE OF THE THREE PRODUCTS BENCHMARKED PRODUCES ONE. All three give deferral and abandon counts, which evidence the system working; none produces the proof. This is a genuine differentiator and the data is already there.

**What to build.** A report built from what the dialler already records: the lead's timezone, the window, and the decision it took.

**How it must behave.** For a named date range and campaign: every call placed with its local time at the called number and the window it was inside; every call deferred with the rule that deferred it; the abandon rate with its denominator and window stated; and the attempt count distribution. Exportable, and stamped with the time it was produced.

**The test that proves it.** Produce the report for a campaign that has run: every row carries a local time and a rule. Control: a campaign that placed no calls produces an empty report with its headings, not an error.

## 8. Agent experience

### Screen pop / preview pane  —  **PARTIAL**  (Phase 2)

**What it must do.** Put the person's details in front of the agent before or as the call connects, so the first words are not 'who am I speaking to'.

**What we have today.** PARTIAL. The live agent path is /my-campaigns to the dialpad, and it carries campaign and contact identity on seven SIP headers, so the data reaches the agent. screenPop returns 0 as a term, but that is a naming false negative - the capability is the dialpad's contact panel. NOT CHECKED: what fields the agent actually sees, and whether custom imported fields appear.

**What to build.** Report what the agent sees today, then make it configurable per campaign.

**How it must behave.** The campaign chooses which fields appear and in what order, including custom fields carried in from the import. The panel is populated BEFORE the agent is connected in preview, and at the moment of connection in the server-dialled modes. It must never be empty - an unmapped contact shows the number and a plain 'no other details imported'.

**The test that proves it.** A campaign with a custom field mapped shows that field to the agent on a live call. Control: a contact with only a phone number shows the number and the plain message, not a blank panel.

### Call scripts  —  **HAVE**  (Phase -)

**What it must do.** Give the agent the words, and branch them on what the customer says.

**What we have today.** HAVE. A full script builder exists with starting templates (src/pages/auto-dialer/call-scripts/), agentScripting on the campaign, and callScript at 111 hits in the deployed bundle. Script ANSWERS are captured - the dead report for them is in area 12.

**What to build.** Nothing to the builder. The report is the gap - see area 12.

**How it must behave.** Unchanged.

**The test that proves it.** A campaign with a script shows it to the agent on a live call. Control: a campaign with agentScripting off shows none.

### Disposition codes  —  **PARTIAL**  (Phase 1)

**What it must do.** The agent says what happened. It is the single most-used control in the product and the one every report is built on.

**What we have today.** PARTIAL, and this is the biggest functional gap in the whole dialler. Dispositions exist and are saved (disposition 717 hits), with a parent for grouping. But DispositionModel carries only name, description, parent and a SYSTEM/AGENT type. THEY CARRY NO MEANING. An agent marks 'do not call again' and nothing happens - the word is recorded, the consequence is not.

**What to build.** Give a disposition an outcome, and make the engine act on it when one is saved.

**How it must behave.** Add outcome { endsLead, addsToDnc, schedulesCallback, retryAfter } to the disposition. endsLead finishes the lead in every campaign, not just this one. addsToDnc puts the number on the company list. schedulesCallback asks the agent when. retryAfter overrides the ladder for this outcome. DO NOT REMOVE parent - it is live and the summary screens read it. Mongoose will not backfill, so every read needs a default: existing dispositions have no outcome key at all.

**The test that proves it.** A disposition with addsToDnc true, chosen by an agent on a live call: the number is on the do-not-call list within seconds and the campaign does not dial it again. Control: a disposition with all four flags false leaves the lead in the normal retry ladder.

### Wrap-up / after-call work  —  **HAVE**  (Phase -)

**What it must do.** Paid time after the call to finish the notes, with a rule about whether it is optional, timed or forced.

**What we have today.** HAVE. wrapup_time, plus wrapup_mode carrying the same five rules a queue has (mandatory, optional, timed, forced, on request), and wait_after_call between wrap-up ending and the next lead. campaign-api ends wrap-up when the disposition is saved (wrapup-end, 6 hits). Reporting on it is the gap - see area 12.

**What to build.** Nothing to the mechanism.

**How it must behave.** Unchanged.

**The test that proves it.** An agent on a mandatory wrap-up campaign is not offered a new lead until the disposition is saved. Control: on an optional campaign they can end wrap-up early.

### Not-ready reasons, breaks and duty  —  **HAVE**  (Phase -)

**What it must do.** Know why an agent is not taking calls - break, lunch, training - so occupancy means something and a supervisor can act.

**What we have today.** HAVE. Break reasons exist with their own activity tracking (src/lib/break-reasons.ts and its tests; breakReason 6 hits in the deployed bundle), alongside agent duty state. The workday model is documented separately and should be read rather than re-derived.

**What to build.** Nothing here. The agent workday is its own piece of work with its own model - do not redesign it inside the dialler.

**How it must behave.** Unchanged.

**The test that proves it.** An agent going on a break with a reason shows that reason to the supervisor. Control: an agent simply unavailable shows no reason rather than a wrong one.

### Skills  —  **HAVE**  (Phase -)

**What it must do.** Route a lead to somebody qualified to handle it, and know how qualified.

**What we have today.** HAVE, and stronger than expected. Skills carry proficiency ratings, and the queue side supports required skills, minimum stars, ANY or ALL matching, per-row relaxation and weighting (queue_agent_service.py: skill 125 hits, rating 31, tier 39, control: invented name 0). Campaigns carry team skill requirements and a skill-coverage card, and the lead import accepts a Skill column.

**What to build.** Nothing. Do not rebuild skills routing.

**How it must behave.** Unchanged.

**The test that proves it.** A lead with a skill requirement reaches only agents holding that skill at the required rating. Control: a lead with no requirement reaches anyone on the campaign.

### Manual dial inside a campaign  —  **GAP**  (Phase 2)

**What it must do.** Let an agent call a number that is not on the list without leaving the campaign, and have it counted against the campaign.

**What we have today.** GAP. manualDial returns 0 in the deployed bundle against a control of disposition 717. An agent can dial from the ordinary dialpad, but NOT CHECKED whether that call is attributed to the campaign.

**What to build.** A manual dial control inside the campaign workspace.

**How it must behave.** The agent types or pastes a number inside the campaign, the call is placed with the campaign's caller ID, and it is recorded against the campaign with its own outcome and disposition. Every compliance rule still applies: do-not-call, the calling window, consent and the attempt caps. A manual call must never be a way around the rules.

**The test that proves it.** An agent manually dials an owner-approved number inside a campaign: the call appears on that campaign's report. Control: manually dialling a number on the do-not-call list is refused, with the reason shown.

## 9. Inbound

### Queues and distribution  —  **HAVE**  (Phase -)

**What it must do.** Hold callers in line and give each one to the right free person.

**What we have today.** HAVE. Seven ring strategies (ring all, longest idle, round robin, top down, least talk time, fewest calls, random) in queue_media.py:395-423 and queue_agent_service.py:1134-1145.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A queue with two agents distributes by its configured strategy. Control: change the strategy and the order changes.

### IVR and menus  —  **PARTIAL**  (Phase 3)

**What it must do.** Ask the caller what they want before deciding where to send them.

**What we have today.** PARTIAL. IVR menus exist and work, but they are rows in a table. The reference product treats a flow as source code - versioned, lockable, publishable, with typed inputs and reusable modules. That is the biggest structural difference between the two products.

**What to build.** Not a dialler item. Record it and raise flow versioning as its own piece of work, BEFORE the IVR builder grows further - retrofitting versioning later is far more expensive than adding it now.

**How it must behave.** If built: a flow has a saved version and a published version, an edit lock so two admins cannot clash, and reusable sub-flows.

**The test that proves it.** Two admins open the same flow: the second is told it is locked and by whom. Control: one admin alone can edit freely.

### Skills-based routing  —  **HAVE**  (Phase -)

**What it must do.** Send the caller to somebody qualified, best first.

**What we have today.** HAVE. Required skills, minimum rating, ANY or ALL, per-row relaxation and weighting - queue_agent_service.py:1246-1290, 1374-1396, 1522-1539.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A call needing a skill reaches only agents holding it. Control: relax the requirement and it reaches more agents.

### Queue priority  —  **HAVE**  (Phase -)

**What it must do.** When one agent serves several queues, decide which queue wins.

**What we have today.** HAVE. queue_agent_service.py:1661, applied at 2743.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** Two queues, one shared agent: the higher-priority queue is served first. Control: swap the priorities and the order swaps.

### Escalation and overflow  —  **HAVE**  (Phase -)

**What it must do.** Widen the search when nobody answers, and send the call somewhere else when the wait gets too long.

**What we have today.** HAVE. Tiered ringing that widens after N seconds with a minimum rating (queue_agent_service.py:1174-1180, 2241-2249), plus overflow after a maximum wait driven by after_max_wait_time.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A call unanswered by tier one reaches tier two after the configured wait. Control: answered in tier one, it never widens.

### Position and wait announcements  —  **HAVE**  (Phase -)

**What it must do.** Tell the caller where they are in the line and roughly how long it will be.

**What we have today.** HAVE. cc_announce_position and cc_announce_wait in queue_media.py (1 hit each, control: cc_callback 5, invented name 0), live in the queue Lua.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A caller in a queue with announcements on hears their position. Control: with it off, they do not.

### In-queue callback  —  **HAVE**  (Phase 3)

**What it must do.** Offer to ring the caller back instead of making them wait, and keep their place.

**What we have today.** HAVE, end to end. Offered in queue_media.py:474-520, scheduled by the callback scheduler, and the return call is placed by queue_agent_service.py:1983-2009.

**What to build.** One gap worth naming: there is no agent-facing view of the callbacks a queue has promised.

**How it must behave.** A supervisor and an agent can see outstanding promised callbacks, with the time promised and the time elapsed.

**The test that proves it.** A caller takes the callback option and is rung back. Control: a caller who declines stays in the queue.

### Voicemail fallback  —  **HAVE**  (Phase -)

**What it must do.** Take a message when nobody can answer.

**What we have today.** HAVE. Voicemail on the queue and person paths, with per-person greetings and voicemail limits in the live dialplan.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A call to a closed queue reaches voicemail. Control: the same queue open rings an agent.

### Business hours and holidays  —  **HAVE**  (Phase -)

**What it must do.** Open, closed and holiday behaviour, at three levels - company, location and number.

**What we have today.** HAVE, and more thorough than the reference. Company, location and number each keep their own hours, and either one saying closed is enough. holidays 14 hits and closed_hour_action 7 in the live dialplan. Only a definite 'closed' diverts - unknown hours behave as open, which is the safe direction.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A number whose location is closed diverts while the company is open. Control: with all three open, the call rings normally.

### Hold queue limits and experience  —  **HAVE**  (Phase -)

**What it must do.** Cap how many people wait, and control what they hear while waiting.

**What we have today.** HAVE. cc_max_callers with its own failover, plus six media slots - welcome, hold, waiting, ring tone, no-agent and all-busy - and a repeating delay message with its own interval.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** A queue at its caller limit sends the next caller to its failover. Control: below the limit, they join the queue.

## 10. Blended

### Somebody rings the campaign number back  —  **HAVE**  (Phase 2)

**What it must do.** A person sees a missed call, rings it back, and must reach the team that called them - not a dead number.

**What we have today.** HAVE. The campaign carries inbound handling: route_number sends the outgoing number's incoming calls to the campaign team while the campaign runs, with its own ring strategy and an out-of-hours destination. The live dialplan handles campaign callback headers.

**What to build.** One addition, tied to local presence (area 6): route the return call to the agent who placed the original.

**How it must behave.** When a returned call matches a recent outbound attempt, offer it first to the agent who made that attempt if they are available, then fall back to the campaign's inbound handling. Without this, caller-ID rotation generates return calls that reach a stranger.

**The test that proves it.** Call an owner-approved number from a campaign, then ring back: the call reaches the campaign team. Control: ring the same number outside the campaign's hours and the closed destination answers.

### Agents moving between outbound and inbound  —  **PARTIAL**  (Phase 1)

**What it must do.** One person doing both, without being rung by two things at once.

**What we have today.** PARTIAL. An agent can be on a campaign and a queue. NOT CHECKED: whether anything prevents a campaign call and a queue call being offered at the same moment. The reference product solves this with a per-agent concurrency cap per channel, which we do not have.

**What to build.** First, test whether the collision actually happens. Do not build a cap for a problem that may already be prevented.

**How it must behave.** An agent offered a call by one system is not offered one by the other until they are free again. Whichever arrives second waits or goes elsewhere; it is never dropped silently.

**The test that proves it.** Put one agent on a running campaign and a queue, and drive both at once: they receive one call at a time. Control: with the agent free, either system can reach them.

### Which wins when both want the same agent  —  **PARTIAL**  (Phase 2)

**What it must do.** Inbound customers are usually worth more than outbound attempts, but not always. Somebody has to decide, and it should be the customer.

**What we have today.** PARTIAL. Campaign priority 1-10 decides between CAMPAIGNS. Queue priority decides between QUEUES. Nothing states the rule BETWEEN a campaign and a queue.

**What to build.** One stated, configurable rule.

**How it must behave.** A company setting says whether inbound or outbound wins when both want the same free agent, with inbound as the default because a waiting customer is already engaged. The campaign's health chip shows Waiting for agents when it is losing the contest, so it is visible rather than mysterious.

**The test that proves it.** With inbound set to win, an agent free during an inbound spike takes the queue call, and the campaign reports Waiting for agents. Control: set outbound to win and the campaign gets the agent.

### Skill-based blending  —  **HAVE**  (Phase -)

**What it must do.** Use the same skills on both sides, so one person's qualifications mean one thing.

**What we have today.** HAVE. Skills with proficiency are shared between the queue side and the campaign side, and campaigns carry team skill requirements with a coverage card.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** An agent's skill rating governs both the queue calls and the campaign leads they receive. Control: remove the skill and both stop.

### Slow the dialler down when inbound gets busy  —  **GAP**  (Phase 2)

**What it must do.** The thing that makes blending safe: outbound automatically gives way when the queue fills up, without anybody watching.

**What we have today.** GAP. There is no automatic inbound-driven throttle. A supervisor must pause the campaign by hand. Of the three products benchmarked, two do this automatically - it is the single most-requested blending feature.

**What to build.** Automatic throttling driven by inbound pressure, on top of the line-utilisation cap in area 2.

**How it must behave.** The dialler watches the company's inbound queues. When waiting callers or the longest wait crosses a threshold, it reduces its line allowance in steps and reports the reason on the board; when inbound recovers it returns in steps rather than all at once. It never hangs up a connected call, and there is a floor below which it stops dialling entirely rather than trickling.

**The test that proves it.** Fill an inbound queue past the threshold while a campaign runs: the campaign's open lines fall and the board names inbound pressure as the reason. Control: drain the queue and the lines return.

## 11. Lifecycle

### The campaign object  —  **HAVE**  (Phase 1)

**What it must do.** One object holding the mode, the list, the people, the numbers, the timers, the rules and the media - so a campaign can be reasoned about, copied and audited as one thing.

**What we have today.** HAVE. A single campaign document carries about thirty dialerSetting keys plus members, caller IDs, greetings, script, dispositions and inbound handling. The reference product uses the same shape: one object with fields conditionally required per mode.

**What to build.** One rule to write down and enforce: dialerSetting is shared.

**How it must behave.** dialerSetting is ONE object written by five screens. Every save MERGES into it; nothing read-modify-writes the whole object, or a screen deletes what its neighbours own. This is a rule for the whole area, not one item.

**The test that proves it.** Change a timer on one screen and a pacing value on another, in either order: both survive. Control: reload the campaign and both are still there.

### Create, schedule, start, pause, stop  —  **HAVE**  (Phase -)

**What it must do.** Run the thing, and be able to stop it instantly.

**What we have today.** HAVE. Start, pause and stop are live, with a tenant-wide broadcast so every agent's screen follows, plus start and end dates and a pre-flight check before starting.

**What to build.** Nothing.

**How it must behave.** Unchanged. Pause must remain instant and must never drop a connected call.

**The test that proves it.** Pause a running campaign: the board says Paused within two seconds and no new call rows appear. Control: calls already connected continue to their end.

### Campaign sequences  —  **GAP**  (Phase 3)

**What it must do.** Run campaigns in a named order, each starting when the one before finishes, so a multi-stage outreach does not need somebody watching a clock.

**What we have today.** GAP. campaignSequence and campaignGroup both return 0 in the deployed bundle, against a control of campaignTemplate 58.

**What to build.** A sequence object holding an ordered list of campaigns.

**How it must behave.** A sequence starts the next campaign when the previous one completes, or on a schedule. It can be paused as a whole. Leads that reached a final outcome in an earlier stage are excluded from later ones by default, and attempt caps run across the whole sequence, not per stage - otherwise a sequence is a way around the caps.

**The test that proves it.** A two-stage sequence starts stage two when stage one completes. Control: pausing the sequence stops stage two from starting.

### Who owns a campaign  —  **PARTIAL**  (Phase 3)

**What it must do.** Scope campaigns so one part of a business cannot see or change another's.

**What we have today.** PARTIAL. Campaigns carry company_uuid and siteId, and there is an admin guard on campaign routes, live since 9 September. What does not exist is the reference product's DIVISION concept, where every object is scoped and a role is granted per division - so 'supervisor' means supervisor OF somewhere, not everywhere.

**What to build.** Not a dialler item. Record it; divisions are a platform-wide decision that belongs with the roles and permissions work.

**How it must behave.** If built: a campaign belongs to a division, and a supervisor's rights apply only within the divisions they hold.

**The test that proves it.** A supervisor in one division cannot list another division's campaigns. Control: they can list their own.

### Templates and reuse  —  **HAVE**  (Phase 2)

**What it must do.** Start a campaign from a known-good one instead of setting thirty things by hand.

**What we have today.** HAVE. campaignTemplate returns 58 hits in the deployed bundle with its own model and queue templates alongside.

**What to build.** Nothing to the mechanism. NOT CHECKED: whether a template carries the compliance settings as well as the timers.

**How it must behave.** A template must carry the compliance settings too - the abandon cap, the consent requirement and the calling window - or a copied campaign silently loses its guard rails.

**The test that proves it.** Create a campaign from a template: the abandon cap and consent requirement are carried over. Control: a campaign created from scratch gets the platform defaults, not blanks.

### Campaign health - why am I not dialling  —  **HAVE**  (Phase 1)

**What it must do.** Tell the supervisor the difference between a campaign that is broken and one that is correctly refusing to dial.

**What we have today.** HAVE, AND WE ARE AHEAD HERE. Eleven named states: Dialling normally, Waiting for agents, Waiting for contacts, Outside calling hours, At the line limit, Too few agents to dial ahead, Over the abandon cap, Agents dial, Paused, Stopping, Completed. Two of the three products benchmarked do not make this distinction explicit.

**What to build.** Nothing. PROTECT THIS. Every new limit built from this sheet must add its own named state rather than reusing a vague one.

**How it must behave.** Any new reason a campaign stops or slows gets its own named state and its own plain-English label. A campaign must never sit silent with no reason shown.

**The test that proves it.** Trigger each limit in turn: each produces its own distinct state. Control: a healthy campaign reads Dialling normally.

## 12. Reporting

### Live campaign monitor  —  **HAVE**  (Phase -)

**What it must do.** Watch a running campaign: what is dialling, who is talking, and why it is or is not going.

**What we have today.** HAVE. A live board with a snapshot endpoint, per-call states (dialling, ringing, answered, offering, talking, ended) and the eleven health states. liveSnapshot 2 hits, health 34.

**What to build.** Nothing.

**How it must behave.** Unchanged.

**The test that proves it.** Start a campaign and watch a call move through its states on the board. Control: pause it and the board reflects that within two seconds.

### Historical campaign summary  —  **PARTIAL**  (Phase 2)

**What it must do.** What a finished campaign actually achieved.

**What we have today.** PARTIAL. Campaign analytics models and summary screens exist, with report panels in the frontend. NOT CHECKED end to end against a campaign that has genuinely run.

**What to build.** Run one campaign to completion and check every figure on the summary against the call logs. Report what does not reconcile.

**How it must behave.** Every figure on the summary reconciles with the call log for the same campaign and date range. Where a figure is derived, the screen says how.

**The test that proves it.** Compare the summary's answered count with the call log's for one campaign: they match. Control: an invented campaign id returns an empty summary, not a wrong one.

### Disposition breakdown  —  **GAP**  (Phase 2)

**What it must do.** How many of each outcome the agents recorded. The most-asked-for report in outbound.

**What we have today.** GAP - the report is dead. Listed in the owner's brief as one of three dead reports.

**What to build.** Make it return rows.

**How it must behave.** Per campaign and date range: every disposition with its count and percentage, grouped by parent where a parent is set, and exportable. Agent-recorded and system dispositions are distinguished, because mixing them makes both meaningless.

**The test that proves it.** Run a campaign, record three different dispositions, open the report: three rows with correct counts. Control: an invented report name still returns not-found.

### Attempt and outcome detail  —  **PARTIAL**  (Phase 2)

**What it must do.** Every attempt on every lead, so a specific complaint can be answered.

**What we have today.** PARTIAL. Attempt data is stored (the per-campaign lead copy carries totalCallAttempts and the daily counters) and a tab-attempts screen exists. NOT CHECKED whether it returns rows for a real campaign.

**What to build.** Test it against a campaign that has run, then close whatever is broken.

**How it must behave.** For one named number: every attempt, with its time in the CONTACT'S local timezone, the outcome, the disposition, the agent and the caller ID used. This is the screen that answers 'why did you call me four times', so it must be reachable from a phone number alone.

**The test that proves it.** Search a number that has been called three times: three rows with local times. Control: a number never called returns an empty result, not an error.

### Wrap-up time  —  **GAP**  (Phase 2)

**What it must do.** How long agents spend after calls. It is half of occupancy and nobody can currently see it.

**What we have today.** GAP in reporting, HAVE in data. Wrap-up is ended by the disposition save (wrapup-end, 6 hits in the deployed bundle), so the timing exists. It appears in no report.

**What to build.** Surface what is already recorded.

**How it must behave.** Wrap-up time per agent, per campaign and per date range: total, average and the distribution, alongside talk time so occupancy can be computed. A wrap-up that never ended (the agent walked away) is shown separately rather than inflating the average.

**The test that proves it.** Wrap-up time appears for a real agent on a real call. Control: an agent who took no calls shows zero, not a blank.

### Call-script answers  —  **GAP**  (Phase 2)

**What it must do.** What customers actually said to the scripted questions. This is the report a sales manager buys the product for.

**What we have today.** GAP - the report is dead. The owner's brief records it as live in the API with 16 hits but no gateway line, which means the data is there and the route is not exposed.

**What to build.** Expose the route, then verify the data.

**How it must behave.** Per campaign: each scripted question with the distribution of answers, and a per-lead view showing one customer's answers. Exportable.

**The test that proves it.** Run a campaign with a script, answer the questions on a real call, open the report: the answers appear. Control: an invented report name still returns not-found.

### Agent performance and state  —  **PARTIAL**  (Phase 2)

**What it must do.** Time in each state, calls handled, occupancy - per agent and per campaign.

**What we have today.** PARTIAL. Agent states are real and break reasons are recorded with their own activity tracking. The agent-day rollups exist in campaign-api. NOT CHECKED whether the campaign-facing agent report reconciles with them.

**What to build.** Reconcile the campaign agent report against the agent-day rollups and report the difference.

**How it must behave.** Time in each state, calls handled, talk time, wrap-up time and occupancy, per agent, for a campaign and a date range. Occupancy states its own formula on screen, because two products' occupancy are rarely the same number.

**The test that proves it.** One agent's figures on the campaign report match the same agent's day rollup. Control: an agent not on the campaign does not appear.

### What every number means  —  **GAP**  (Phase 3)

**What it must do.** Write down the definition of each metric, on the screen, so two people reading the same report reach the same conclusion.

**What we have today.** GAP. No definitions are shown. This matters more than it sounds: abandon rate, occupancy and contact rate all have several defensible definitions.

**What to build.** A definition beside every figure.

**How it must behave.** Every metric carries a short definition reachable from the figure itself, naming its numerator, denominator and window. The same wording appears in the export. This is the cheapest credibility a reporting screen can buy.

**The test that proves it.** Every figure on the campaign summary has a reachable definition. Control: the export carries the same wording as the screen.

## 13. Integrations

### CRM sync  —  **PARTIAL**  (Phase 2)

**What it must do.** Pull leads from the customer's own system and push outcomes back, so the dialler is not a second place the truth lives.

**What we have today.** PARTIAL. The contact model carries fetchContactWhichCrm, pushContactWhichCrm and crmLeadInfo, and there is a crm-integration-api service. 38 frontend files mention CRM. NOT CHECKED which systems actually work end to end.

**What to build.** Report which integrations genuinely work today, with a named read for each, before building any more.

**How it must behave.** For each supported system: leads pull in on a schedule or on demand, and the outcome, disposition, notes and recording link push back to the originating record. A push that fails is retried and then raised - it is never dropped silently, because a lost outcome means the customer's system is wrong and nobody knows.

**The test that proves it.** A lead pulled from a connected system, called, and dispositioned: the outcome appears on the record in that system. Control: disconnect the system and the failure is raised, not swallowed.

### Campaign and contact-list API  —  **PARTIAL**  (Phase 3)

**What it must do.** Let a customer automate the boring parts - create a campaign, load a list, start it - without a person clicking.

**What we have today.** PARTIAL. campaign-api has routes for campaigns, leads, dispositions and a live snapshot, used by our own frontend. NOT CHECKED whether any of it is documented or safe as a customer-facing surface. Worth knowing: the mainstream UCaaS product we benchmarked has NO public dialler API at all - its published document contains no campaign, lead or do-not-call resource - so a documented one is a genuine advantage.

**What to build.** Decide first whether this is a customer-facing surface. If it is, it needs its own authentication, rate limits and documentation, and that is a separate piece of work from the dialler.

**How it must behave.** If exposed: create and manage a campaign, load and query a list, add to the do-not-call list, start, pause and stop, and read live and historical figures. Scoped to one company, rate limited, and documented with examples.

**The test that proves it.** Create a campaign, load ten leads and start it, entirely through the API. Control: the same calls with another company's credentials return not-found, never another company's data.

### Event streams and webhooks  —  **PARTIAL**  (Phase 3)

**What it must do.** Tell the customer's systems what happened as it happens, instead of making them poll.

**What we have today.** PARTIAL. webhook returns 49 hits in the deployed bundle and the platform uses NATS internally with websocket topics for live updates. NOT CHECKED whether any customer-facing webhook exists for campaign events.

**What to build.** Report what exists, then close the gap.

**How it must behave.** A customer-registered endpoint receives campaign events: call placed, answered, abandoned, dispositioned, lead finished, campaign started, paused and completed. Delivery is retried with backoff and signed so the receiver can verify it came from us. Failures are visible to the customer rather than silent.

**The test that proves it.** Register an endpoint and run a campaign: the events arrive in order and are signed. Control: an endpoint that returns errors shows a visible failure count rather than disappearing.

### Reporting API and export  —  **PARTIAL**  (Phase 2)

**What it must do.** Get the numbers out, in bulk, without a screen.

**What we have today.** PARTIAL. Export exists in the frontend for contacts and logs. NOT CHECKED whether reports export, or whether there is a reporting API.

**What to build.** Report what exports today. Every report built from area 12 gets an export in the same piece of work - do not leave it for later.

**How it must behave.** Every report is exportable as CSV for a named date range, carrying the same metric definitions as the screen. Large exports are produced in the background and made available rather than timing out.

**The test that proves it.** Export the disposition report and compare it with the screen: identical figures. Control: an export covering no data produces headings, not an error.

### Screen pop into another system  —  **GAP**  (Phase 3)

**What it must do.** Open the customer's own record in their own system when the call connects.

**What we have today.** GAP. Not found, and NOT CHECKED whether anyone has asked for it.

**What to build.** Simplest useful version first: a configurable URL.

**How it must behave.** The campaign holds a URL template with placeholders for the contact's fields. On connection the agent gets a control that opens it. That covers most systems without an integration per vendor.

**The test that proves it.** A campaign with a URL template opens the right record on a live call. Control: a campaign with no template shows no control, rather than a broken one.

## 14. Charges

### Seat pricing for the dialler  —  **OWNER**  (Phase -)

**What it must do.** What a dialler seat costs, and what it includes.

**What we have today.** OWNER DECISION. Benchmark, from the research set: one contact-centre product includes the dialler and blended inbound/outbound in its entry published bundle at 159 USD per seat monthly; the mainstream UCaaS product requires its premium seat at 150 USD annual or 170 monthly PLUS metered outbound.

**What to build.** The owner sets this. Not a build item. Recorded so the developer does not invent a rule.

**How it must behave.** Whatever is decided must be expressible in the plan model the billing work already uses. Do not invent a second pricing concept inside the dialler.

**The test that proves it.** Not a developer test.

### Outbound minutes  —  **PARTIAL**  (Phase 1)

**What it must do.** Campaign calls cost money per minute, and somebody must be billed for them.

**What we have today.** PARTIAL, and this IS a developer dependency. Campaign calls carry X-Billable and X-Billing-Owner-UUID headers on the ordinary outbound path. NOT CHECKED whether campaign-placed calls carry the same billing headers - they take a different code path (build_campaign_dialplan).

**What to build.** CHECK THIS BEFORE LAUNCH. If campaign calls are not billed, every campaign minute is a loss and nobody will notice until the carrier invoice arrives.

**How it must behave.** Every campaign call is attributed to the company that placed it, with the same billing headers and the same rating as an ordinary outbound call.

**The test that proves it.** Place one campaign call and find it on the company's usage. Control: an ordinary outbound call from the same company appears alongside it.

### Numbers and the caller-ID pool  —  **PARTIAL**  (Phase 3)

**What it must do.** Local presence and rotation mean buying more numbers, and each one is billed monthly.

**What we have today.** PARTIAL. Numbers are billed (the numbers audit found 11 billed nightly). NOT CHECKED whether a caller-ID pool's numbers are visibly attributed to the campaign that needs them.

**What to build.** Show the cost of a caller-ID pool where the pool is configured.

**How it must behave.** The campaign's caller-ID screen shows how many numbers the pool holds and what they cost per month, so a supervisor choosing local presence sees the bill they are creating.

**The test that proves it.** A pool of three numbers shows three numbers and their monthly cost. Control: a single-number campaign shows one.

### Recording and storage  —  **PARTIAL**  (Phase 3)

**What it must do.** Recording every call is not free, and one benchmarked product provisions recording PORTS per seat rather than recording everything.

**What we have today.** NOT CHECKED for campaigns specifically. Recording is on and working platform-wide. Whether campaign recordings are stored and retained differently was not examined.

**What to build.** Out of scope for the dialler build. Raise with the recording work.

**How it must behave.** Whatever is decided, the product must state plainly what proportion of calls is recorded. 'We record all calls' is a promise the storage bill has to keep.

**The test that proves it.** Not a developer test yet.

### Messaging and registration fees  —  **OWNER**  (Phase 0)

**What it must do.** Sending SMS costs money per message, and the carrier registration behind it has its own fees.

**What we have today.** OWNER DECISION on price. The developer dependency is the opt-out blocker - see the build brief. Sending without opt-out handling is not a pricing question, it is a legal one.

**What to build.** The owner sets this. Not a build item. Recorded so the developer does not invent a rule.

**How it must behave.** Not applicable.

**The test that proves it.** See the opt-out item in the build brief.

### Add-ons  —  **OWNER**  (Phase -)

**What it must do.** Voicemail drop, local presence, extra retention - the things sold on top.

**What we have today.** OWNER DECISION. Worth knowing from the research: add-on prices are genuinely unpublished across the products benchmarked, so there is no market rate to copy.

**What to build.** The owner sets this. Not a build item. Recorded so the developer does not invent a rule.

**How it must behave.** Not applicable.

**The test that proves it.** Not a developer test.

### Taxes and regulatory fees  —  **OWNER**  (Phase -)

**What it must do.** Per-line emergency-service fees and similar charges scale with headcount and are invisible in headline seat prices.

**What we have today.** OWNER DECISION, with the billing work. One benchmarked product charges 0.99 USD per line for emergency service on top of the seat price.

**What to build.** The owner sets this. Not a build item. Recorded so the developer does not invent a rule.

**How it must behave.** Not applicable.

**The test that proves it.** Not a developer test.

### Show the customer what a campaign will cost before they run it  —  **GAP**  (Phase 3)

**What it must do.** Nobody else does this. A supervisor about to dial fifty thousand leads has no idea what it will cost until the invoice.

**What we have today.** GAP everywhere, including in all three benchmarked products.

**What to build.** An estimate on the campaign summary before the campaign starts.

**How it must behave.** From the lead count, the measured or default connect rate and the average handle time, show an estimated minute cost and a range, stated clearly as an estimate. After the run, show the actual beside it, so the estimate earns trust or is corrected.

**The test that proves it.** A campaign of 100 leads shows an estimate before starting and the actual after finishing. Control: a campaign with no leads shows no estimate rather than zero.
