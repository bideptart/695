# Contact centre features we could add — what exists, what is open source, who already has it

Research note. 21 September 2026. **Research only — nothing here is built, claimed or promised.**
No code was changed to produce this document.

> **Correction, same day.** The first draft of this note said "no WFM anywhere". **That was wrong.**
> A workforce layer already exists in this repository — schedules, adherence, coverage and time off —
> and the audit trail says the endpoints are live on 181. Section 10 and the recommendation in
> section 11 have been rewritten. The open-source findings in sections 2–9 are unaffected.

Rival names appear in this file because it is an internal study note. They must never
appear in product UI text, code comments or customer-facing docs.

---

## 1. Plain English first

A phone system answers calls. A **contact centre** is the layer on top that answers three
harder questions:

1. **Are the right people working right now?** That is **Workforce Management (WFM)**.
   Guess how busy tomorrow will be, work out how many agents that needs, build the rota,
   and watch during the day whether people are actually doing what the rota says.
2. **Was the conversation any good?** That is **Quality Management** and **speech analytics**.
   Record it, write down what was said, score it, spot the angry ones.
3. **Can a computer do part of the work?** That is the **AI** layer. A bot that answers,
   a helper whispering to the agent mid-call, and a robot that writes the summary afterwards.

Almost every big vendor now sells all three as one bundle and calls it
**WEM — Workforce Engagement Management**.

### How big is this, really?

Genesys Cloud's own public API (already studied in `docs/genesys-cloud-reference.md`) shows the
shape of it. Counting API operations as a proxy for how much product sits in each area:

| Area | Operations in their API |
|---|---|
| Workforce Management | **341** |
| Knowledge (for AI answers) | 127 |
| Analytics | 125 |
| Journey | 92 |
| Gamification | 78 |
| Quality | 76 |
| Recording | 57 |

**Workforce Management alone is bigger than their entire routing engine.** This is not a
small bolt-on. Anyone who says "we'll add WFM next sprint" has not looked at it.

---

## 2. The honest headline about open source

There is a hard split, and it is the single most important finding here:

| | Open source gives you… |
|---|---|
| **Voice, queues, dialling, recording** | A **finished product**. Asterisk, FreeSWITCH, VICIdial, Kamailio. Battle-tested for twenty years. |
| **AI (speech-to-text, bots, summaries, sentiment)** | **Excellent parts**, close to commercial quality. Whisper, Pipecat, LiveKit, Chatwoot, Llama-class models. You assemble them, but the hard science is done and free. |
| **Workforce Management** | **Only maths libraries.** There is no open-source WFM product. Nothing self-hosted does forecasting + rota + adherence + intraday the way NICE or Genesys do. You get the solver and the queuing formula, and you build the product. |

So: **AI features are cheap to add and WFM is expensive to add.** That is the opposite of
what most people assume, because AI sounds harder.

---

## 3. Workforce Management — the feature list

| # | Feature | What it does in plain English | Open-source building block | Licence | Who already sells it |
|---|---|---|---|---|---|
| W1 | **Volume forecasting** | Predicts how many calls/chats arrive, usually in 15-minute slots | Nixtla StatsForecast, Prophet, Darts, statsmodels | Apache-2.0 / MIT | Dialpad WFM, Genesys, Amazon Connect, NICE, Five9, Talkdesk |
| W2 | **Erlang staffing maths** | Turns "400 calls an hour" into "we need 23 agents to hit 80/20" | **pyworkforce** (Erlang A/B/C) | open source — confirm licence | All of the above |
| W3 | **Shift / rota building** | Assigns real humans to real shifts, respecting skills, contracts, law | **Timefold Solver** (ex-OptaPlanner), **Google OR-Tools CP-SAT** | Apache-2.0 both | All of the above |
| W4 | **Capacity planning** | Long-range "how many people must we hire?" with attrition and shrinkage | OR-Tools + spreadsheets; no product | — | Genesys, Amazon Connect, NICE |
| W5 | **Real-time adherence** | Live "is this agent on the call they are rostered for?" | **Nothing.** You already have the raw signal (agent status events) | — | Genesys, NICE, Dialpad WFM, Five9 |
| W6 | **Intraday management** | Mid-day re-forecast and re-plan when volume surprises you | Nothing | — | Genesys, Amazon Connect, NICE |
| W7 | **Shift bidding / swapping / time-off** | Agents request leave, swap shifts, bid on rotas; manager approves | Gauzy, Horilla, TimeTrex CE, Frappe HR, Odoo CE — **HR tools, not contact-centre tools** | mixed, several **AGPL** | Genesys, NICE, Dialpad WFM, Calabrio, Assembled, injixo |
| W8 | **Shrinkage & occupancy tracking** | Proves how much paid time is not spent on customers | Nothing off the shelf | — | All |
| W9 | **Schedule adherence reporting** | Historical "who kept to the plan last month" | Nothing | — | All |

**Reality check on W5/W6/W9:** these need no clever maths at all. They need the agent status
event stream, stored, and compared to a rota table. If the rota exists, these are the cheapest
wins on this page — **and on this platform the rota already exists.** See section 10.

**Reality check on the "AI forecasting" marketing:** Dialpad, Genesys and Amazon Connect all
advertise ML forecasting. The open-source forecasting libraries above are the same class of
model. This is not a moat.

---

## 4. AI that talks to the customer

| # | Feature | Plain English | Open-source building block | Licence | Who already sells it |
|---|---|---|---|---|---|
| A1 | **Voice bot / AI receptionist** | Robot answers the phone and handles the call | **Pipecat** (BSD-2), **LiveKit Agents** (Apache-2.0), **Vocode** (MIT), jambonz | permissive | Dialpad AI Agent, Genesys, Amazon Connect, Five9, Talkdesk |
| A2 | **Chat bot on web/WhatsApp** | Same, in text, across channels | **Chatwoot** + its Captain AI; **Rasa** | MIT / Apache-2.0 | Dialpad, Genesys, Intercom, Zendesk |
| A3 | **Speech-to-text (live)** | Turns speech into words fast enough to act on | **faster-whisper**, whisper.cpp, Vosk, NVIDIA Parakeet | MIT / Apache-2.0 | All |
| A4 | **Text-to-speech** | Gives the bot a natural voice | **Piper** (MIT), **Kokoro** (Apache-2.0), Chatterbox (MIT) | see warning below | All |
| A5 | **Knowledge-grounded answers (RAG)** | Bot answers from *your* documents, not from imagination | LlamaIndex, Haystack, LangChain + pgvector/Qdrant | Apache/BSD/PostgreSQL | All |
| A6 | **Guardrails** | Stops the bot promising refunds it cannot give | **NeMo Guardrails**, Llama Guard | Apache-2.0 | Genesys, Dialpad |
| A7 | **Warm handover to a human** | Bot gives up gracefully and passes context to an agent | Built into Pipecat / LiveKit / Chatwoot | permissive | All |

> **Licence warning:** Coqui **XTTS-v2** is a superb voice model under **CPML — non-commercial only.**
> It cannot be used in a paid product. Several "open source TTS" blog lists get this wrong.
> Same care needed with Llama model weights (Meta community licence, not OSI-approved).

---

## 5. AI that helps the human agent

| # | Feature | Plain English | Open source | Who already sells it |
|---|---|---|---|---|
| B1 | **Live agent assist / coaching cards** | Suggests the answer while the call is happening | faster-whisper streaming + RAG + an LLM. No packaged product. | Dialpad Ai Agent Assist, Genesys Agent Assist, Amazon Q in Connect |
| B2 | **Real-time transcript on screen** | Agent sees the words as they are said | faster-whisper / WhisperX | Dialpad, Genesys |
| B3 | **Auto call summary / wrap-up notes** | Writes the after-call note so the agent does not have to | Whisper + any LLM. Genuinely easy. | Dialpad Ai Recaps, Genesys, Five9, Zoom |
| B4 | **Auto disposition** | Picks the outcome code from the conversation | LLM classification | Dialpad, Genesys |
| B5 | **Next-best-action** | Tells the agent what to do next | Nothing packaged | Genesys, NICE Enlighten |
| B6 | **Live sentiment / escalation alert** | Warns a supervisor a call is going badly, *while* it is going badly | HuggingFace classifiers, SetFit; wire it yourself | Dialpad, Genesys, NICE |
| B7 | **Real-time translation** | Agent and customer speak different languages | Whisper + NLLB / SeamlessM4T | Genesys, Talkdesk |

**B3 is the best value item on this entire page.** It is a few hundred lines over a
transcript, every vendor charges for it, and agents feel it on day one.

---

## 6. Quality, recording and conversation intelligence

| # | Feature | Plain English | Open source | Who already sells it |
|---|---|---|---|---|
| Q1 | **Call recording** | Keep the audio | Asterisk MixMonitor, FreeSWITCH, **Oreka GPL** | everyone |
| Q2 | **Screen recording** | Record what the agent's screen did | **Nothing credible open source** | NICE, Verint, Genesys, Calabrio |
| Q3 | **Bulk transcription** | Every call written down and searchable | **WhisperX** (Whisper + word timestamps + diarisation) | Dialpad, Genesys, Amazon Connect |
| Q4 | **Speaker separation (diarisation)** | Knows who said which line | **pyannote 3.1** (MIT code, gated weights), NeMo Sortformer | all vendors |
| Q5 | **Manual QA scorecards** | Supervisor scores a call against a form | Nothing; simple CRUD to build | Genesys Quality, NICE, Calabrio, Playvox |
| Q6 | **AI auto-scoring of 100% of calls** | Machine scores every call, not a 2% sample | LLM + rubric over transcript. Very achievable. | Dialpad AI Scorecards, Amazon Connect Contact Lens, Genesys, NICE Enlighten |
| Q7 | **Topic & trend mining** | "Why are people calling this week?" | BERTopic, embeddings + clustering | Dialpad, Genesys, Amazon Connect |
| Q8 | **Compliance / keyword spotting** | Did the agent read the legal script? Did they say a forbidden word? | Transcript + rules. Easy. | Genesys, NICE, Amazon Connect |
| Q9 | **PCI / PII redaction** | Bleep the card number out of the recording | Presidio (MIT) + transcript timestamps | Amazon Connect, Genesys, NICE |
| Q10 | **Call quality / MOS monitoring** | Was the audio actually any good? | **VoIPmonitor** (GPL), **Homer/HEP** (AGPL) | Genesys, Dialpad |

---

## 7. Reporting and analytics

| # | Feature | Plain English | Open source | Who already sells it |
|---|---|---|---|---|
| R1 | **Live wallboard** | Big screen of what is happening now | Grafana (**AGPL-3.0**), or build it | all |
| R2 | **Historical report builder** | Users build their own reports | Metabase (**AGPL**), Superset (Apache-2.0) | all |
| R3 | **Fast analytics store** | Millions of call records queried in a second | **ClickHouse** (Apache-2.0), TimescaleDB | all |
| R4 | **"Ask your data" in English** | "Why did abandon rate jump on Tuesday?" typed as a sentence | LLM + text-to-SQL over ClickHouse | Dialpad, Genesys, Amazon Connect |
| R5 | **Automatic anomaly alerts** | System notices the spike before you do | Prophet / statsmodels residuals; Prometheus alerting | Genesys, NICE |
| R6 | **AI executive summary** | A paragraph of English explaining the week | LLM over the report data | Dialpad, Genesys |
| R7 | **AI observability** | Watch what your own bots are costing and getting wrong | **Langfuse** (MIT), Ragas, DeepEval | Genesys, Dialpad (internal) |

> **AGPL warning:** Grafana, Metabase, Homer and VICIdial are AGPL. For a hosted SaaS this is a
> real legal question, not a footnote — AGPL reaches across the network. Superset (Apache-2.0)
> and ClickHouse (Apache-2.0) do not have this problem. Get advice before embedding an AGPL tool.

---

## 8. Employee engagement

| # | Feature | Plain English | Open source | Who already sells it |
|---|---|---|---|---|
| E1 | **Gamification — scorecards, leaderboards, contests** | Points and league tables to motivate agents | **Nothing.** Pure CRUD, no maths | Genesys (78 API operations), NICE, Five9 |
| E2 | **Coaching workflow** | Supervisor assigns a coaching session off a bad call | Nothing | Genesys, NICE, Calabrio |
| E3 | **Learning / development modules** | Training assigned and tracked | Moodle (GPL) | Genesys, NICE |
| E4 | **Agent surveys / eNPS** | Ask agents how it is going | LimeSurvey, Formbricks | Genesys |
| E5 | **Customer surveys (CSAT/NPS)** | Ask the customer after the call | Formbricks (AGPL), LimeSurvey (GPL) | all |

---

## 9. Who has what — the short vendor picture

| | Dialpad | Genesys Cloud CX | Amazon Connect | NICE CXone |
|---|---|---|---|---|
| WFM forecasting & scheduling | Yes — **Dialpad WFM**, from the Surfboard acquisition; 15-minute interval forecasts | Yes — the biggest WFM in the study (341 API ops) | Yes — ML forecasting, capacity planning, scheduling | Yes — the market leader in WFM specifically |
| Adherence / intraday | Yes | Yes | Yes | Yes |
| Gamification | Limited | Yes, deep | Limited | Yes |
| Auto QA scoring | Yes — AI Scorecards | Yes | Yes — Contact Lens evaluation forms | Yes — Enlighten |
| Live agent assist | Yes | Yes | Yes — Amazon Q | Yes |
| AI voice agent | Yes — AI Agent v2, agentic WFM allocating AI agents alongside humans | Yes | Yes | Yes |
| Screen recording | No | Yes | No | Yes |

**The thing to notice:** Dialpad's 2026 direction is *treating AI agents as staff in the rota* —
the WFM layer allocating work across humans and bots by skill and demand. That is where the
category is going, and it only works if you have both a WFM layer and an AI agent layer.

---

## 10. What this platform already has — **unverified**

Screens and backend patch folders exist for several of these areas. **Folders existing is not the
same as features working.** Nothing below is CONFIRMED; it is a map of where to look.

### Workforce — more built than expected

This is the correction. A workforce layer is already in the tree and wired to hooks, not stubbed:

| File | What it does | Maps to |
|---|---|---|
| `src/pages/reports/workforce/schedules.tsx` (240 lines) | Build, save and **publish** rotas; shift templates; per-person blocks like `09:00-12:30 On queue; 12:30-13:00 Lunch` | W3 |
| `src/pages/reports/workforce/coverage.tsx` (98 lines) | Half-hour coverage against need, forecast as *average of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target*. Handle time and occupancy are user-adjustable | W1, W4 |
| `src/pages/reports/workforce/adherence.tsx` (146 lines) | Adherence **and conformance** percentages per agent-day, with exceptions | W5, W9 |
| `src/pages/reports/workforce/time-off.tsx` (187 lines) | Request, approve and decline leave | W7 |
| `src/lib/workforce.ts` (149 lines) | The shared maths and parsing | — |
| `src/hooks/use-workforce.ts` | `useSchedules`, `useCoverage`, `useTimeOff`, `useSaveSchedules`, `usePublishSchedules`, `useRequestTimeOff`, `useDecideTimeOff` | — |

`docs/CC-AUDIT-AGENT-REPORTING.md` records `workforce/schedule/list`, `workforce/coverage` and
`workforce/timeoff/decide` as present in the live `campaign-api` bundle on **181**, control 0, with
the arithmetic in `patch_workforce_stage5.py` on **215**. That is someone else's evidence, not mine —
**it has not been retested in this session.**

The screens are also already honest: adherence says *"Needs schedules"* rather than inventing a number.

**What is genuinely still missing on the workforce side:** proper Erlang staffing maths (W2 — the
current forecast is a four-week weekday average, not Erlang A/B/C), constraint-solved rostering
(W3 — rotas are typed in, not optimised), intraday re-forecasting (W6), and shrinkage reporting (W8).

### AI and quality — partly present

- `src/pages/admin-settings/captain/` — assistants, guardrails, scenarios, playground, voice calls,
  documents, FAQs, response guidelines. A Chatwoot-Captain-shaped surface. Covers §4 (A1, A2, A5, A6).
- `src/pages/admin-settings/knowledge-base/` — `ai-agent`, `ai-receptionist`, `ai-bot-session`,
  `AI-settings`, `playground`.
- `src/pages/performance/speech-text-tab.tsx` — already reads **live sentiment** over a socket
  (`aiLiveWallboardData`). That is §5 B6 on the screen side.
- `backend-patches/call-transcribe/` — transcription, sentiment on the call list, recording upload.
- `backend-patches/voicemail-transcription/`, `backend-patches/ai-central-consumer/`.
- **Piper TTS is already installed on the build box** (`~/piper-models`, `~/piper-venv`) — §4 A4.
- `src/hooks/use-disposition-save.ts` — a disposition save path exists to hang auto-disposition on.
- `src/pages/coaching/index.tsx` — one file. §8 E2 territory.

### Still absent entirely

- Manual QA scorecards (Q5) and AI auto-scoring (Q6).
- Auto call summary / wrap-up notes (B3) and auto disposition (B4).
- Gamification (E1) — nothing.
- Screen recording (Q2), PII redaction (Q9).

An auditor would have to retest every line above against the live system before any of it counts.

---

## 11. Recommendation

Revised after finding the existing workforce layer.

1. **Retest the workforce screens against 181 before building anything near them.** Four screens
   and seven hooks exist. If they work, the expensive part of WFM is already paid for and the
   remaining work is small. If they do not, that is a very different plan. This is a day, not a week,
   and every other decision depends on it.
2. **AI call summary and auto-disposition (B3, B4).** `backend-patches/call-transcribe/` already
   produces transcripts and `use-disposition-save.ts` already saves outcomes. This is joining two
   things that exist with an LLM in between. Every vendor charges for it; agents feel it day one.
3. **AI auto-scoring of every call (Q6).** Same transcript, a rubric, an LLM. Replaces the
   2%-sample QA that every contact centre hates. Needs the scorecard CRUD (Q5) built first.
4. **Upgrade the coverage forecast to real Erlang maths (W2).** The current four-week weekday
   average is a reasonable first cut; `pyworkforce` gives Erlang A/B/C properly, including
   abandonment. Small, contained, and it makes the coverage screen defensible.
5. **Constraint-solved rostering (W3) after that** — Timefold or OR-Tools, so rotas are generated
   rather than typed.
6. **Gamification (E1) last.** Genesys has 78 API operations of it, it is all plain CRUD, it sells
   well — but nothing breaks without it.

Do **not** start with a voice AI agent. It is the most demanding thing on this page to make
reliable, and the Captain surface already partly exists but is unproven.

---

## Sources actually read

- Dialpad WFM — https://www.dialpad.com/features/workforce-management-software/ and https://help.dialpad.com/docs/wfm
- Dialpad agentic AI / AI Agent v2 — https://www.softwarereviews.com/research/dialpad-expands-into-autonomous-cx-with-agentic-ai-platform-launch
- Genesys WEM — https://www.genesys.com/capabilities/wem-workforce-engagement-management and https://help.genesys.cloud/articles/about-workforce-engagement-management-wem/
- Genesys API operation counts — this repo, `docs/genesys-cloud-reference.md`
- Amazon Connect forecasting/scheduling — https://aws.amazon.com/products/connect/customer/optimization/
- Amazon Connect Contact Lens evaluations — https://www.cxtoday.com/contact-center/aws-adds-wfm-qa-and-conversational-analytics-features-to-amazon-connect/
- pyworkforce — https://github.com/rodrigo-arenas/pyworkforce
- Timefold Solver (Apache-2.0 Community Edition) — https://solver.timefold.ai/
- Pipecat / LiveKit Agents / Vocode licences — https://soniox.com/wiki/voice-agent-frameworks
- WhisperX — https://github.com/m-bain/whisperx
- pyannote / NeMo diarisation — https://www.assemblyai.com/blog/top-speaker-diarization-libraries-and-apis
- Chatwoot (MIT) — https://github.com/chatwoot/chatwoot
- Open-source scheduling projects (Gauzy, Horilla, TimeTrex, Staffjoy) — https://github.com/ishandutta2007/Awesome-Shift-Scheduling-Platform
- OrecX / Oreka GPL — https://sourceforge.net/articles/qa-orecx-call-recording-contact-centers-open-source/

Licences marked "confirm" have not been read from the repository's own LICENSE file. Do that
before any of these is used in the product.
