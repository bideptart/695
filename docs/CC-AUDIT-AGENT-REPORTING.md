# Contact centre audit — agent experience, reporting and QA

Date: 19 September 2026. Read-only audit. No code changed, nothing deployed.

Scope set by `docs/BUILD-SCOPE.md` (19 Sep). Method from
`.claude/skills/study-the-reference-product/SKILL.md`. Researched answers taken
from the `agent-workday-model` skill rather than re-derived.

**Labels are the four in BUILD-SCOPE §1 and nothing else:**
WORKING · NOT WORKING · IN PROGRESS (owner) · PHASE 2.

**Hosts named in every piece of evidence.** `134.119.214.215` = "215", source.
`104.194.8.181` = "181", everything that runs. `142.93.121.121` is retired and
was not used.

**Every absence claim below carries a control** — the same search finding
something known to be present. Where I could not get a control, the row says so.

---

## 1. The headline: are agent states real?

**Yes. Settled by reading the running code on 181.**

A commit on 16 Sep (`e984fad`, "Performance > Agents: say that the status is a
connection, not a sign-in") has been read since as "our agent states are fake".
That reading is wrong, and the commit does not say it. There are **two columns**
on that screen and the commit renamed only the first one:

| Column | What it is | State today |
|---|---|---|
| **Live Status** (On Call / Ringing / Available / Offline) | The console's **socket connection** plus presence. Drops when a laptop sleeps. | WORKING as a connection indicator, and the screen now says that is what it is |
| **Duty** (On duty / On break + reason / Off duty) | A deliberate act with a timestamp, written to every one of the person's queue rows | **WORKING — and the switch acts on it** |

Proof that the ACD acts on duty, from the **running** picker on 181,
`/opt/queue-agent-service/queue_agent_service.py` (systemd `queue-agent-service`,
active):

- line 434 `BREAK_STATUSES = ("on break", "onbreak", "break")`
- line 1011 `if status in BREAK_STATUSES:` inside `duty_state(...)`, which
  returns BUSY — not AVAILABLE
- line 1050 `is_ringable(...)` ends `return duty_state(...) == AVAILABLE`
- lines 2976–3005: a duty change made **during** a call is parked as
  `pending_duty` and applied to every one of the person's rows when the call ends

Control for those greps: `should_record` returns 10 hits in the sibling live
dialplan file and `zzznotamarker` returns 0 in the same bundles, so a zero here
would have meant something.

**Consequence for this audit:** occupancy, break and productivity reports are
*not* meaningless. They are built on a real duty record. What is wrong with them
is narrower and is row 1 of the NOT WORKING list below — the **numerator**, not
the denominator.

---

## 2. NOT WORKING — the spine

Ranked by what a supervisor or customer notices first.

### N1. Occupancy and "on calls" count campaign talk time only
**A supervisor running an inbound queue sees near-zero occupancy for people who
were on the phone all day.**

| | |
|---|---|
| Where it shows | Performance › Agents, "Occupancy ≈N%" and "On calls" (`src/pages/performance/agents-tab.tsx:117-127`); Performance › Reports › Agent Status Summary (`src/pages/performance/reports/builders.ts:322`) |
| Does anything act on it | The duty half yes. The call half **no, for queue calls.** `src/lib/agent-day.ts:15-17` states it plainly: *"time on calls is the campaign call log's billsec, so it is exact for campaign calls and does not include queue or direct calls"* |
| And wrap-up | Same file, 17-18: wrap-up time is *"what the browser reported at the end of each wrap-up (a preview event); with no events it is zero"*. A queue agent emits no campaign preview events, so their wrap-up is always 0 |
| What is missing | The agent-day aggregation must add queue-leg and direct-call talk time, and take wrap-up from the queue row's own wrap window rather than a browser event |
| Where it must be enforced | **campaign-api**, `src/services/agentDay.ts` (the live copy is inside `/var/www/prod/campaign-api/dist/src/index.js` on 181 — `agent_status_history` and `agent-day/summary` both present, control marker 0). The pure arithmetic is mirrored in `src/lib/agent-day.ts` on 215 and the two copies must move together |
| Size | **M** (2–3 days). The data exists — the picker already stamps `last_bridge_start`/`last_bridge_end` on the queue rows |
| Interim honesty | The screen already marks the figure `≈`. That is right, but `≈` is doing a lot of work for a number that can be out by 100% |

### N2. The Disposition Logs screen calls three endpoints that do not exist
| | |
|---|---|
| Where it shows | `src/pages/auto-dialer/disposition-logs/index.tsx`, routed at `src/router/index.tsx:1890` |
| Does anything act on it | **No.** It calls `/api/campaign/disposition/general-summary` and `/general-single-summary`. On 181, `/var/www/prod/default-api/dist/routers/campaignRoute.js` lines **102–104** are commented out. `grep -o` against the live campaign-api bundle returns `disposition/list` ×1 and the summary routes **×0** |
| Control | `disposition/list` found in the same file by the same search |
| What is missing | Either restore the three controllers behind the commented routes, or point the screen at a read that exists |
| Where it must be enforced | default-api `src/routers/campaignRoute.ts` (the gateway) and whichever service holds the disposition rows |
| Size | **S–M** (1–2 days) — the controllers are named in the commented lines, so the shape is known |

### N3. Queue wrap-up codes are written into a hole
| | |
|---|---|
| Where it shows | The agent types a disposition on a queue call; `POST /api/call-queue/notes-disposition/save` (`default-api/src/routers/callQueueRoute.ts:69`) |
| Does anything act on it | **No.** That is the only `disposition` line in the whole queue router. There is no read, no list, no aggregate |
| Control | The campaign router next door has `disposition/upsert`, `/list`, `/delete` — the search finds those |
| Honest already | Performance › Reports "Wrap-up by Queue" says so in `catalog.ts:155` and renders nothing. That is the right behaviour, and it is still a feature customers think they bought |
| What is missing | A read endpoint (per queue × code × range) and the catalogue row's `build` |
| Where it must be enforced | default-api queue controller + the tenant DB table the save writes to |
| Size | **S** (1 day) |

### N4. Recording playback: the decision is enforced on the list, not on the file
**Board P0-5 / B-NEW-3. Security's to test — recorded here, not attacked.**

| | |
|---|---|
| Does anything act on it | **Half.** The file *name* is now scrubbed server-side: `tenant-api/src/middlewares/RecordingAccessFilter.ts`, mounted for every route at `src/routers/api.ts:74`, and **deployed** — `RecordingAccessFilter` is present in `/var/www/prod/tenant-api/dist/routers/api.js` on 181 (control: `AuthMiddleware` found in the same file) |
| What is still open | The audio itself. `media-api/src/routes/api.ts:20-22` mounts `GET /api/v1/:uuid/:type/:file_name` and `GET /api/v1/direct/...` with **no auth middleware of any kind**. Control: sibling routes in the same file (`/upload/url`, `/delete`) do carry `Validator(...)`, so middleware demonstrably can be attached there and its absence is real |
| Both code comments say it | `src/hooks/use-recording-access.ts:22-36` — *"It is a guard rail, not a lock… do not cite this hook to a customer as proof their recordings are private."* |
| Where it must be enforced | media-api, before the file is streamed |
| Size | **M**, and it is a security item with a security owner |

### N5. Two report rows refuse for reasons that stopped being true
| | |
|---|---|
| `skills-performance` (`catalog.ts:177`) | Says *"Queues here route by membership, not by skill. There is no skills model in the platform."* There is: Admin › Phone system › Skills (`src/pages/admin-settings/phone-systems/skills/`), twelve `/api/campaign/skills/*` routes (`routes.tsx:1268-1308`), queue required-skills and widening, and the live picker honours them (`backend-patches/queue-agent-service/patch_required_skills.py`, `patch_widen_skills.py`) |
| `adherence-summary` (`catalog.ts:220`) | Says *"No workforce-management schedules exist to measure adherence against."* They do: `src/pages/reports/workforce/{schedules,adherence,coverage,time-off}.tsx`, and `workforce/schedule/list`, `workforce/coverage`, `workforce/timeoff/decide` are all present in the live campaign-api bundle on 181 (control: an invented route name returns 0) |
| Why this matters | An honest "we can't" label that has gone stale is worse than a blank — it tells a supervisor to stop looking for something that is one screen away |
| Size | **S each** (half a day): point the rows at the readers that exist, or delete the stale sentence |

### N6. A client-controlled header can still satisfy the ADMIN gate
| | |
|---|---|
| Where | campaign-api `src/middleware/RequireAdmin.ts:6` — `const role = req.user?.role \|\| (req.headers["x-user-role"] as string);` |
| Live | The literal `x-user-role` is present in `/var/www/prod/campaign-api/dist/src/index.js` on 181 |
| What it gates | `queue/member/state` (suspend or restore another person on a queue) and `active/list` (`campaign-api/src/routes/api.ts:70,135`) |
| Control and the fix, in one file | `src/middleware/RequireSupervisor.ts` next door already says *"The role string set by Auth is the gate; there is no header fallback."* Copy that line |
| Size | **XS** (one line, plus a grep for the same pattern elsewhere). **Not tested with an attack** — that belongs to Security |

### N7. The 19 Performance reports cannot be emailed or scheduled
| | |
|---|---|
| Does anything act on it | Partly. Reports › Scheduled is real: `default-api/src/services/scheduledReportCore.ts:168` reads `report_schedules` every quarter hour and mails a CSV link. But its `REPORT_ENDPOINTS` map (same file, lines 30-40) holds **ten** server-side report types — of the Performance catalogue only `agent-day` and `agent-breaks` are reachable |
| Why | The other seventeen are built **in the browser** from fetched rows (`src/pages/performance/reports/builders.ts`), so the cron has nothing to call |
| What is missing | A server-side builder per report, or one generic "run this catalogue report" endpoint the cron can call |
| Size | **M–L**. Do it once, generically, not seventeen times |

### N8. Duty exists only for people who are on a queue
`agents-tab.tsx:35` renders "Not on a queue" when no duty row exists. Somebody who
only takes direct or campaign calls has no duty state, so no agent-day row, so no
occupancy and no break report. **Size S** — seed a duty row per licensed agent
rather than per queue membership. Worth a product decision first.

### N9. The live campaign-api is ahead of its own source
Not a feature, a production defect, and it undermines every row above. The
Bitbucket checkout on 215 (`/home/ucaas/UCAAS/mcm-repos/campaign-api`) contains
**no** agent-day and **no** workforce code; the running bundle on 181 contains
both. Control: `git log` in that repo returns five recent dialler commits, so the
repo is alive — it is simply not where those features live. The features were
applied as Python patches (`backend-patches/campaign-api/patch_agent_day_stageD.py`,
`patch_workforce_stage5.py`, `patch_workforce_stage5b.py`) straight onto the
bundle. The same is true of the picker: the repo's `backend-patches/queue-agent-service/running/queue_agent_service.py`
is 1,976 lines dated 9 Sep; the file actually running on 181 is 134 KB dated
13 Sep. **Anybody auditing from source will reach false conclusions.** Board P0-16.
**Size M** to reconcile; it is the precondition for trusting any future audit.

---

## 3. WORKING — proven, with the read named

| Capability | What exists here | Does anything act on it — the proof |
|---|---|---|
| Go on duty / on break with a reason / end shift | Header duty control (`src/components/custom/header/duty-control.tsx`), Performance › Agents duty cell, `src/lib/agent-duty.ts` | **Yes.** Live picker on 181, `/opt/queue-agent-service/queue_agent_service.py:1011` and `:1050` — a person on break is not offered a call |
| Duty change during a call is queued, not dropped | `pending_duty` | **Yes.** Live picker 2976–3005 applies it at call end and spreads it across every row |
| Supervisor sets or ends another person's duty | Popover on the agents list (`agents-tab.tsx:62-83`) | **Yes.** `duty.others` / `duty.own` present in the live campaign-api bundle on 181 |
| Break reasons, company-wide, with soft limits | `src/lib/break-reasons.ts`, Company settings section | **Yes.** `overBy(...)` turns the chip amber past the allowance (`agents-tab.tsx:37-38`); the picker spreads `break_reason` across rows |
| Missed too many calls stops the offers | picker `max_no_answer` | **Yes.** Live `missed_too_many(...)` at 766-793, surfaced on the agents list at `agents-tab.tsx:97` with a "Ready again" action |
| The four dialler timers are settings, not constants | Company › Campaign timers + per-campaign, `src/lib/campaign-timers.ts` | **Yes, and the old hard-codes are gone.** `grep -rn "WAIT_AFTER_CALL_MS\|CONTACT_RETRY_MS"` in `src/components/dialpad/` returns **nothing**; control — the two deliberate UI-settle constants at `dialpad-campaign-overview.tsx:61-62` are still found by the same search. `resolveCampaignTimer('wait_after_call'…)` at line 439, `'contact_retry'` at 441 |
| Queue wrap-up (ACW) | queue `wrap_up_time` | **Yes.** Live picker reads it at line 606 and holds the agent out of the ring for it |
| Listen / whisper / barge / takeover | `src/lib/monitoring-actions.ts` (`*87 *86 *88 *89`), Monitoring pages, Coaching page | **Yes, end to end.** Browser emits `call-monitor` → live `socket-api` on 181 forwards to `esl-manager` → `/opt/esl-manager/lib/index.js` (pid 292658, started 16:44:35, file mtime 16:41:55 — process newer than file) contains `eavesdrop_whisper_aleg`; control `zzznotamarker` = 0 |
| Coaching teams, and their recording rule | `src/pages/coaching/index.tsx` (**not a stub — 12.5 KB, real**), Admin › Coaching teams | **Yes.** `coaching_recording_mode` is present 3× in the live dialplan `/opt/fs-xml-api-1.2.5/dialplan_service.py` on 181; control `should_record` = 10 |
| Real-time supervisor dashboards | `use-live-contact-centre.ts`, Performance tabs, wallboard | **Yes, and they are not stale.** 2-second poll (`KPI_REFRESH_MS`) plus live sockets; the per-agent day totals deliberately run at 30 s with the reason written down. `dashboards-tab.tsx:19-30` fixed a real staleness bug (a date range evaluated once at page load) |
| Agent-day reports read real history | Performance › Reports › Agent Status Summary; Reports › Workforce | **Yes.** `agent_status_history` and `agent-day/summary` both present in the live campaign-api bundle on 181; control 0 |
| Workforce: schedules, adherence, conformance, coverage, time off | `src/pages/reports/workforce/*` | **Yes.** `workforce/schedule/list`, `workforce/coverage`, `workforce/timeoff/decide` all present live; the arithmetic is in `patch_workforce_stage5.py` on 215 |
| Recording *list* access policy | Admin › Company info › Policies | **Yes, server-side.** `RecordingAccessFilter` deployed on 181 (see N4 for the half that is still open) |
| The report catalogue is honest | `catalog.ts` | **Yes.** Reports with no source carry `unavailableReason` and render nothing rather than inventing figures. Two of those reasons have gone stale — N5 |
| Scheduled reports actually send | Reports › Scheduled | **Yes** for the ten types in `REPORT_ENDPOINTS`; see N7 for the rest |

---

## 4. IN PROGRESS (owner) — recorded, not audited

- AI sentiment — Performance › Speech & Text (`speech-text-tab.tsx`), Quality › Sentiment & Topics.
- Copilot — `src/pages/phone/console/copilot-*.ts`, summary pane.
- AI chatbot / Captain — CSAT figures inside those screens.
- Billing — **dependency to record:** Performance › Reports › Cost Summary and the DNIS cost column read billed charge. If billing's charge fields move, that report moves with them.

*(One production note that is ours, not theirs: `src/pages/phone/console/demo-data.ts`
ships placeholder customer intelligence with `DEMO_ENABLED = false`. It is off.
Worth keeping it that way through any Copilot work.)*

---

## 5. PHASE 2 — one line each, not specced

- Quality scoring / evaluation forms. Nothing exists (control: "wallboard" found in 3 files by the same search; "scorecard" found only in unrelated skill-rating code).
- Post-call CSAT / NPS survey for voice. Nothing exists outside the AI screens.
- Screen pop / CRM pop on an inbound call. Zero hits for `screenPop`/`popUrl`; control: "crm" found in 5+ files.
- Forecasting (volume forecast vs actual).
- Supervisor alerts: "nobody on duty", "agents logged out during business hours".
- Routing language as an interaction attribute.
- Per-agent timer overrides and supervisor "extend once" — deliberately not built; neither reference documents it.

---

## 6. Vocabulary mapping

Taken from `agent-workday-model/references/vocabulary.md` and still accurate
against the code. Their words stay out of the product; only research files hold
them.

| Reference idea | Our word | Where ours lives |
|---|---|---|
| Global status / presence | **Presence**: Available / Busy / Do not disturb | `src/hooks/use-my-presence.ts` — `online \| busy \| dnd`, and nowhere else |
| On duty / on queue | **On duty** | queue-agent row `status: 'Available'` |
| Off duty / off queue with a reason | **On break** + reason | `status: 'On Break'` + `break_reason` |
| Logged out / offline | **Off duty** ("End shift") | `status: 'Logged Out'` |
| Custom off-duty status / secondary status | **Break reason** (Lunch built in) | company `break_reasons` section |
| After-call work / ACW | **Wrap-up** | `wrapup_time`, `wrapup_mode` |
| Preview timer | **Preview time** | campaign `dialerSetting.preview_time` |
| Not responding / missed-calls limit | **Missed too many calls** | picker `missed_too_many` |
| Status timer | **Time in state** | agents-tab duty clock |
| Agent status summary / agent productivity | **Agent Status Summary** and **Agent day** | `catalog.ts`, Reports › Workforce |
| Contact centre | **Queue** | unchanged |
| Contact centre supervisor | **Supervisor** | role display names |
| Monitor voice › agents | **Performance › Agents** | `agents-tab.tsx` |

**The trap worth repeating:** our "Busy" means colleagues go to voicemail while
outside calls still ring. One reference uses "Busy" for *on another call*. Do not
let the two meanings merge — "on a call" is a live state, not a presence.

---

## 7. Regression, gap, or divergence

| Item | Which |
|---|---|
| N1 occupancy numerator | **Gap** — never counted queue legs |
| N2 disposition summary endpoints | **Regression.** The routes exist as commented-out lines with their validators and controller names intact on both 215 and 181. They worked, or were meant to, and were switched off. Cheapest item on the list because the specification is the comment |
| N3 queue wrap-up read | **Gap** |
| N4 media file auth | **Gap**, pre-existing, security |
| N5 stale catalogue reasons | **Regression of honesty** — the sentence was true when written and the platform moved past it |
| N6 `x-user-role` fallback | **Gap**, and the fix already exists one file away |
| N7 scheduling the catalogue | **Divergence** — we chose browser-built reports; the reference builds them server-side and can therefore mail any of them. Their judgement is better here |
| N8 duty per queue membership | **Divergence**, and a product decision, not a bug |
| N9 source behind the bundle | **Regression** in process, not product |

---

## 8. Build order

| # | Item | Size | Why here |
|---|---|---|---|
| 1 | **N1 — occupancy and on-call time include queue and direct calls** | M | The single highest-value item. Every agent report already exists and is already read; this is the one number in them that is confidently wrong, and it is wrong in the direction that makes the whole product look broken to an inbound contact centre |
| 2 | **N2 — Disposition Logs** | S–M | A routed screen that cannot work. Specification already written in the commented lines |
| 3 | **N6 — remove the `x-user-role` fallback** | XS | One line; the correct version is in the next file |
| 4 | **N5 — the two stale refusals** | S | Half a day to stop telling supervisors a capability does not exist when it does |
| 5 | **N3 — queue wrap-up read-back** | S | Agents are typing into a hole on every queue call |
| 6 | **N4 — media file authorisation** | M | Security's to drive; sequence it with P0-5 |
| 7 | **N9 — reconcile source with what runs** | M | Do this before the next audit, or the next audit is wrong too |
| 8 | **N7 — one generic server-side report runner** | M–L | Unlocks scheduling for all 19 at once |
| 9 | **N8 — duty for non-queue agents** | S | Ask the owner first |

---

## 9. What I could not check, and why

- **I did not run any attack.** N4 and N6 are recorded from code and from strings
  in the running bundles. Neither has a token-attack-plus-control proof, and
  board rows P0-5 / B-NEW-4 already say that proof is owed. It belongs to
  Security, not here.
- **I could not read whole live files.** Several `ssh` reads were refused by the
  sandbox; I worked with single-pattern `grep` and short `sed` ranges instead.
  That is enough to prove presence and absence with controls, but I have not read
  the live `agentDay` implementation end to end — so I can say the endpoint exists
  and reads `agent_status_history`, and I am relying on `src/lib/agent-day.ts`'s
  own comment for what the numerator contains. **That comment is the load-bearing
  evidence for N1 and someone should confirm it against the live bundle.**
- **No live data check.** I did not open a browser, sign in, or read a real
  company's figures. Every "WORKING" above means *the code path exists and runs*,
  not *I watched a supervisor use it*. Per the working agreement that is TESTED
  at best, never CONFIRMED.
- **No FreeSWITCH call trace.** Monitor / whisper / barge is proven as far as the
  eavesdrop variables inside the running esl-manager build. I did not place a
  call and listen.
- **socket-presence-api** — the idle sign-out sweep (S2.7) was built on 14 Sep
  with install and retest "pending the owner". I did not establish whether it is
  installed, so it is absent from both lists above rather than guessed at.
- **`fs-callcenter`** (Go, on 215) contains a second, differently-written agent
  selector whose eligibility filter is `status $nin [OnCall, Wrap-Up]` — which
  would *not* skip somebody on break. It is not running on 181 (not in pm2, not a
  container). I have left it out of the findings because it is not live, but if it
  is ever brought up it will contradict the Python picker. Worth someone settling
  what that repo is for.
