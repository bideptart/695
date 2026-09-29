# Build brief — AI wrap-up, auto disposition and call scoring

Written 21 September 2026 from `docs/CONTACT-CENTRE-FEATURE-RESEARCH-2026-09-21.md`.
**Nothing in this brief has been built. Nothing here is CLAIMED, TESTED or CONFIRMED.**

Read first, in this order:
1. `docs/WORKING-AGREEMENT.md` — binding.
2. `backend-patches/call-transcribe/README.md` — the transcription and recap engine that
   items A1–A3 all sit on. **Most of this brief is finishing that, not starting something new.**
3. `docs/CC-AUDIT-AGENT-REPORTING.md` — the workforce evidence behind item W0.

---

## Ground rules — read every item against these

1. **The builder never marks their own work CONFIRMED.** Report CLAIMED. An auditor retests
   from the live system, with a control, and only they may write CONFIRMED.
2. **Do not ship a control without its consumer.** A "Suggest a label" button that suggests
   nothing is worse than no button, because it looks finished. Either ship the behaviour in the
   same batch, or ship the control wearing the honest "not active yet" label this codebase
   already uses — find it, reuse it, do not invent a second one.
3. **Never write a rival's name into the product.** Not in UI text, not in a code comment, not
   in a migration name. Say "established platforms" or describe the behaviour.
4. **Settings are read through `companyRuleFlags`.** Company apply+locked beats the person;
   apply means the person's own when set, else the company's; otherwise the person's own from
   `users.settings.<key>`. Every new AI toggle in this brief follows that, without exception.
   `backend-patches/call-transcribe/README.md` documents it.
5. **Merge, never replace, on `users.settings` and the company settings blob.** Several screens
   write to the same object. A read-modify-write of the whole blob deletes what its neighbours own.
6. **Transcripts and recaps are customer conversation content.** Every new endpoint is tenant
   scoped. `src/hooks/use-recording-access.ts` already exists for recording access — read it and
   follow the same gate rather than writing a second one.
7. **Cost is a first-class requirement.** Every LLM call in this brief must record which model ran,
   the token counts and the cost against the company, or none of it can be billed or capped.

---

## Item W0 — GATING. Retest the workforce layer before anything else

**Classification: already built, unverified. Do not build. Audit only.**

| | |
|---|---|
| **Today** | `src/pages/reports/workforce/{schedules,adherence,coverage,time-off}.tsx`, `src/lib/workforce.ts` and `src/hooks/use-workforce.ts` all exist and are wired. `docs/CC-AUDIT-AGENT-REPORTING.md` records `workforce/schedule/list`, `workforce/coverage` and `workforce/timeoff/decide` as live in the `campaign-api` bundle on **181** with the arithmetic in `patch_workforce_stage5.py` on **215**. **None of that was retested in this session.** |
| **Do** | Nothing. Hand to the auditor. |
| **Files** | the four screens above; `src/hooks/use-workforce.ts` |
| **Data** | `ScheduleRow`, `ScheduleBlock`, `CoverageBucket` in `src/lib/workforce.ts` |
| **Test** | On **181**: publish a rota for one real agent for tomorrow, then read `workforce/schedule/list` back. Control: request an invented route name and prove it returns 0 where these return rows. Then have that agent go on and off duty against the published rota and check the adherence figure moves. Name the host on every line of evidence. |

**Why this gates the rest:** if the workforce layer works, item 4 of the research recommendation
is a small upgrade. If it does not, it is a quarter of work. Nobody should plan past this.

---

## Item A1 — Finish the AI wrap-up note

**Classification: partly built. This is a gap on top of working machinery, not a new feature.**

| | |
|---|---|
| **Today** | A recap engine already runs. `/api/internal/call-monitor` in `default-api` (controller `CallTranscribe`, method `monitor`) is called by `/opt/call-transcribe.py` after a recording is stored and linked; it writes the recap to **`ai_call_recaps`** and `call_history.sentiment` / `sentiment_score`. `src/pages/phone/transcript-info.tsx` already opens the transcript document from the call log. **What does not exist: the agent never sees a recap during wrap-up, and it is not offered as the call note.** |
| **Do** | Show the recap on the ended-call/wrap-up screen as soon as it lands, editable, with one button to save it as the call note. While it has not arrived, show a waiting state — not an empty box that looks like the recap is blank. |
| **Files** | `src/hooks/use-disposition-save.ts` (the wrap-up save path both the Dispositions tab and the wrap-up timer already call); the ended-call screen that hosts the wrap-up timer; `backend-patches/call-transcribe/CallTranscribe.js`; `src/pages/phone/transcript-info.tsx` for the existing document shape |
| **Data** | Read `ai_call_recaps` keyed the same way `transcript-info.tsx` keys it. The saved note goes with the disposition payload in `useDispositionSave.save` — **add a field, do not repurpose `script_answers`** |
| **Must not** | Do not block the disposition save on the recap. A recap that has not arrived, or was skipped, must still allow a normal save. The wrap-up timer already auto-saves when it runs out (live test, 9 Sep) and that behaviour must survive unchanged |
| **Test** | Make a recorded call on **181** as a person whose company rule has Transcription and Call monitoring on. Within the wrap-up window the recap appears; edit one word; save; reopen the call under Reports › Call logs and the edited text is the note. Control: a second call made with the company rule **off** must show no recap and no waiting state, and must still save its label normally |

> **Known limit, must be stated on screen, not hidden:** `call-transcribe.py` skips audio over
> **15 MB (~15 minutes at 8 kHz)**. Long calls get no transcript and therefore no recap. The
> waiting state must resolve to an honest "too long to transcribe" message, not spin forever.

---

## Item A2 — Suggest the disposition

**Classification: gap. Never existed.**

| | |
|---|---|
| **Today** | The agent picks a label by hand. `sessionDispositions(session)` in `src/hooks/use-disposition-save.ts` already returns exactly the labels this call is allowed — the campaign's on a campaign leg, else the queue's, with the `x-forwardtype` override. Nothing suggests one |
| **Do** | Pass the transcript plus that allowed list to the model and pre-tick the best match, clearly marked as a suggestion and freely changeable. **Suggest only; never save a label the agent did not confirm** |
| **Files** | `src/hooks/use-disposition-save.ts`, the Dispositions tab, `backend-patches/call-transcribe/CallTranscribe.js` |
| **Data** | Model returns `{ disposition_id, confidence }` where `disposition_id` **must** be one of the `_id` values from `sessionDispositions`. Reject anything else rather than free-texting a label. Record the suggestion and whether the agent kept it — that is the only way to measure whether this is any good |
| **Must not** | Do not let a suggestion satisfy the callback rule. `callbackRequirement` exists because on 11 Sep two leads were labelled "Call Back Later" with no time booked, saved, and were retried two minutes later. A suggested callback label must still demand the time |
| **Test** | On **181**, run a campaign call whose transcript plainly matches one label; the suggestion pre-ticks that label and the agent can change it. Control: a call whose transcript matches nothing must leave **no** label ticked, not a random one. Then force the model to return an id that is not in the list and prove the save refuses it |

---

## Item A3 — Scorecards, then AI scoring

**Classification: gap. Never existed. Two items, in order — do not merge them.**

### A3a — Manual scorecards first

| | |
|---|---|
| **Today** | Nothing. There is no quality scoring anywhere in the product |
| **Do** | Ordinary CRUD: a supervisor builds a form of weighted criteria, opens a call, scores it, and the agent can see their score. No AI in this half |
| **Files** | new, under `src/pages/performance/` beside the existing reports; `src/pages/coaching/index.tsx` is the natural place for an agent to read their own |
| **Data** | `qa_scorecards` (the form) and `qa_evaluations` (one filled form against one call). **Name the migration convention from a recent real example in this repo and follow it** — do not assume models auto-sync to storage |
| **Test** | Two companies on **181**: company A builds a form and scores a call; company B must not see A's form or A's evaluation through any endpoint. Control: an invented scorecard id returns 0 where a real one returns the form |

### A3b — Then AI scoring on top

| | |
|---|---|
| **Today** | Blocked by A3a — there is no rubric to score against |
| **Do** | Run the same form against the transcript automatically, writing an evaluation marked `source: ai`, which a supervisor can override. **An AI score must never silently replace a human one** |
| **Files** | `backend-patches/call-transcribe/CallTranscribe.js` (it already runs after the transcript links — extend it rather than adding a second pipeline) |
| **Data** | `qa_evaluations` gains `source: 'human' \| 'ai'`, the model name, and the cost |
| **Must not** | **Do not advertise this as "scores 100% of calls."** It cannot. Calls over ~15 minutes have no transcript (see A1) and calls made with the company rule off have none either. Say "scores every call we can transcribe" and show the ones it could not |
| **Test** | On **181**, score one call by hand and let the AI score the same call; both rows exist, both are labelled, the human one wins on display. Control: a >15-minute call produces an honest "not transcribed" row, not a zero score |

---

---

## Change Cards for the owner

The plain-English version, one per item, in the shape `docs/WORKING-AGREEMENT.md` section 4 asks for.

### W0 — Check the staff rota screens are real

> **What:** Test the four staff-rota screens that already exist — rotas, adherence, coverage, time off.
> **Why:** They were built earlier and written up as working, but nobody has re-tested them. Everything else we plan around staffing depends on whether they are real.
> **Where:** Staging server 181. No branch — nothing is being changed.
> **Customer effect:** None. This is looking, not touching.
> **Risk:** Low.
> **Testing:** Publish a rota for one agent, have them go on and off duty, and see if the adherence number moves. Also test a made-up screen name to prove the test can tell the difference.
> **Saving:** Nothing to save. The result goes in the tracker.
> **Release:** Not applicable — audit only.

### A1 — Show the agent the AI note after a call

> **What:** The system already writes an AI summary of each call, but the agent never sees it. Put it on the screen during wrap-up, let them edit it, and let them save it as the call note with one button.
> **Why:** The work is already being done and thrown away. Agents currently type the note by hand.
> **Where:** Branch `feat/ai-wrapup-note`. Website plus the existing call-monitor service.
> **Customer effect:** Agents finish calls faster. Customers notice nothing directly.
> **Risk:** Low — the note is a suggestion, and saving a label works exactly as it does today if the summary never arrives.
> **Testing:** Make a real recorded call on staging, watch the summary appear, edit a word, save, reopen it. Then make a second call with the setting turned off and prove nothing appears and the call still saves normally.
> **Saving:** Pushed to GitHub on that branch before any testing.
> **Release:** Saved only, until an auditor confirms it.

### A2 — Suggest the call label

> **What:** After a call, pre-tick the most likely outcome label from the list that call is already allowed to use. The agent can change it.
> **Why:** Picking the label by hand is the slowest part of wrap-up.
> **Where:** Branch `feat/ai-disposition-suggest`. Website plus the call-monitor service.
> **Customer effect:** None directly. It affects reporting accuracy, so it must be a suggestion only.
> **Risk:** Medium. A wrong label that saves itself would poison the reports, so nothing saves without the agent confirming.
> **Testing:** A call that clearly matches one label gets that label pre-ticked. A call that matches nothing gets **no** label ticked — that is the control. Then force a bad answer out of the model and prove the save refuses it.
> **Saving:** Pushed to GitHub on that branch before any testing.
> **Release:** Saved only, until an auditor confirms it.

### A3 — Call scoring, in two halves

> **What:** First, a form a supervisor fills in to score a call by hand. Then, second, the same form filled in automatically from the transcript, which a supervisor can overrule.
> **Why:** We have no call quality scoring at all. Every competitor sells it.
> **Where:** Branch `feat/qa-scorecards`. Website, plus new storage, plus the call-monitor service for the second half.
> **Customer effect:** None. This is internal to the contact centre.
> **Risk:** Medium — it is new storage holding conversation content, so one company must never see another's scores.
> **Testing:** Two companies on staging; company B must not be able to reach company A's forms or scores by any route. Then score one call by hand and by machine and check both rows exist and are labelled which is which.
> **Saving:** Pushed to GitHub on that branch before any testing.
> **Release:** Saved only, until an auditor confirms it.

> **One honesty point for A3:** we must not say this "scores 100% of calls". Calls longer than
> about fifteen minutes are never transcribed, so they can never be scored. The screen has to
> show those as "not transcribed", not as a zero.

---

## Do not rebuild these

- **The transcription and recap pipeline.** `backend-patches/call-transcribe/` is applied and has
  26 passing checks recorded in its README. Extend it; do not write a second transcriber.
- **The wrap-up auto-save.** `useDispositionSave` exists precisely because the tab's Save button
  was the only way a label could be saved and the timer lost it. Leave that behaviour alone.
- **The script-answer and callback guards** in the same hook. Both were written after live
  failures. Do not relax them for a suggested label.
- **The workforce screens.** Item W0 is an audit. Nobody builds there until it returns.
- **`src/hooks/use-recording-access.ts`.** Reuse it. Do not write a second access gate.

---

## What I did not verify

Observed directly, in this working tree on branch `chore/repo-cleanup-20260920`:
the four workforce screens and their hooks; `src/lib/workforce.ts`;
`src/hooks/use-disposition-save.ts` in full; `src/pages/performance/speech-text-tab.tsx`;
the file listings under `captain/` and `knowledge-base/`; `backend-patches/` folder names;
Piper installed at `~/piper-models` and `~/piper-venv`.

**Taken from documents, not retested by me:**
- That the transcription and recap pipeline is applied and working on **181**. That comes from
  `backend-patches/call-transcribe/README.md`, written by whoever applied it.
- That the workforce endpoints are live on **181** and the arithmetic sits on **215**. That comes
  from `docs/CC-AUDIT-AGENT-REPORTING.md`.

**Not looked at at all:** the `campaign-api` and `default-api` source as it actually runs on 181;
the `ai_call_recaps` table contents or schema; whether `ai-central-consumer` overlaps any of this;
the LLM currently behind the recap engine, its model and its cost.

A builder should expect at least one item in this brief to be wrong about the live system,
because most of the live-system claims above are second-hand.
