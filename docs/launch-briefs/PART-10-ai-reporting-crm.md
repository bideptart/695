# Part 10 — AI, reporting and CRM integrations

**Team profile:** Full-stack with data and integration experience, 2–3 people
**Starts:** Day 1. **Feature freeze:** Day 5.

The nine ground rules in section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to
every item. Read `docs/performance-reports-research.md`,
`docs/CC-AUDIT-AGENT-REPORTING.md` and `docs/queue-stats-backend-plan.md` first.

---

## The goal in one sentence

Every report shows a real number or honestly says why it cannot, the chatbot and
AI receptionist work for a new customer out of the box, and a customer's calls
appear in their CRM.

---

## Part A — Reporting

### The one root cause behind most broken reports

**`cdr-ingest` throws the queue agent away.** The merge that builds a call record
drops the queue-agent association, so every report that asks "which agent handled
this queue call" gets nothing. Board row **CC-1** describes it as three layers
deep, and the root cause is worse than the symptom.

**Three separate "broken report" findings are all this one bug:**

| Row | Symptom |
|---|---|
| **CC-1** | Occupancy is wrong |
| **CC-17** | `tenant-api /report/agents` is **blind to queue calls** for the identical root cause. It already reads `call_history` and already fills "time on call" — it simply never sees queue calls |
| **CC-16** | **Wrap-up time is not recorded anywhere on the platform.** Four candidate stores checked, each with a control. Part 8 owns the fix (M8); you own consuming it |

**Fix CC-1 first.** CC-17 may close for free when it lands. Do not build three
separate workarounds.

### Two reports that refuse for reasons that stopped being true

**CC-4.** Two report rows decline with "no skills model" and "no WFM schedules".
**Both now exist and are live.** The refusals are stale. Removing them is
probably a small change — but prove the underlying data is real before you do,
because a report that returns confident zeros is worse than one that refuses.

### A dead report with a missing gateway line

**CC-14.** `call-script/answers-report` is live in `campaign-api` with **16
hits** and has **no gateway line**. Control: an invented route → 0. **Part 8
owns this (M9)** — listed here so you do not duplicate it.

---

## Part B — AI

### What exists

This is a real AI surface, not a stub:

- **Knowledge base**, AI agents, **AI receptionist**, chatbot agents, a
  **playground**, and AI settings — all in
  `src/pages/admin-settings/knowledge-base/`
- `asr-manager`, `call-transcribe` and voicemail transcription in
  `backend-patches/`
- **`ai-central-consumer`**, running on `:3035`. It verifies the dispatcher's
  **HMAC signature** and a consumer header, validates tenant, aggregate, event
  and **monotonic version** contracts, reads the authoritative SQL owner and
  **rejects an event if the owner is behind or disagrees at the same version**,
  and stores only a version/integrity receipt. It does not copy editable values.
  This is careful work — do not weaken it.
- `unified3-ai-service` on 215 — 27 TypeScript files

### The problem you must check first

**`unified3-ai-service` has no git remote.** Git is initialised; it has never
been pushed anywhere. **It exists on exactly one disk.** Board row **P0-18**.
Part 1 item R3 pushes it. **Confirm that has happened before you change a line
of it** — otherwise your work can be lost, and this project has already lost the
source of five running services once.

### The AI allowances are not counted

AI voice minutes and AI replies are on every plan and **nothing counts them**.
There is a wallet check that returns 402, but it reads the **wallet**, not the
allowance. **Part 9 owns the meter (P1, P2); you own making the AI services call
it.** Without that, the AI allowances on all three plans are decoration.

---

## Part C — CRM integrations

### What exists

More than you would expect:

- **`crm-integration-api`** on 215, actively maintained — its latest commit is
  **19 September 2026**: *"Restore Zoho datacentre support and contact dedupe
  from production"*. It has controllers, cron jobs, middleware and helpers
- `src/pages/integration/crm/` — a list and a configuration screen
- `src/pages/crm-widget/` — a widget shell with **adapters for Zoho and HubSpot**
- `src/pages/hubspot-dialer/` — a dedicated HubSpot dialler with its own bridge
- `crm-options.ts` wires CRM choices into the AI agent and receptionist screens
- Salesforce, HubSpot, Zoho and Pipedrive are all named somewhere in the frontend

**So this is a "finish and prove two integrations" job, not a "build CRM
integration" job.**

### The security decision already made

**D-2, decided by the owner 20 September: a colleague may NOT see or disconnect
another person's CRM integration.** Built in lane H.

**Note the sting in that row:** the real hole turned out to be a **write, not a
read**, and **it crosses tenants**. Re-test the write path specifically. A read
being locked down does not mean the write is.

---

## Items to build

| ID | What to build | Where | The test that proves it |
|---|---|---|---|
| **X1** | **Fix `cdr-ingest` so it keeps the queue-agent association** | `backend-patches/cdr-ingest/` | A queue call placed today appears in `call_history` **with its agent**. Control: a call from before the fix has none. |
| **X2** | Re-test CC-17 after X1. If occupancy and `report/agents` now see queue calls, close both | `tenant-api` | `report/agents` returns non-zero time-on-call for an agent who took only queue calls. Control: today it returns zero for that agent while direct calls show correctly. |
| **X3** | Remove the two stale refusals in CC-4 — **but only after proving the skills and WFM data is real** | reports | Each report returns real rows. Control: an agent with no skills assigned still produces an honest empty result, not a fabricated one. |
| **X4** | **Audit every report on the platform** and label each: real / partly real / refuses honestly / **lies**. The last category is the only emergency | `src/pages/performance/`, `src/pages/reports/` | A table, one row per report, published by **Day 3**. Anything in the "lies" column is fixed or labelled honestly before launch. |
| **X5** | Make the AI services call Part 9's meter, so AI voice minutes and AI replies are counted against the plan | AI services, `default-api` | One AI reply moves the counter. Control: a failed reply does not. |
| **X6** | **Prove the AI receptionist and chatbot work for a brand-new company** with no manual setup | knowledge base, AI agent screens | A company created through public sign-up gets a working AI receptionist by following only on-screen instructions. |
| **X7** | **Pick two CRMs for version one and make them work end to end.** My recommendation: **HubSpot and Zoho**, because both already have adapters and HubSpot has a dedicated dialler. Defer the rest and label them honestly | `crm-integration-api`, `src/pages/integration/crm/` | For each: connect, make a call, and the call appears against the right contact in the CRM. Click-to-call from the CRM works. Control: a disconnected integration writes nothing. |
| **X8** | **Re-test the CRM write path across tenants.** D-2 locked the read. The hole was a **write**, and it crossed tenants | `crm-integration-api` | A user in company A cannot write to, modify or disconnect company B's CRM connection. Control: they can still manage their own. |
| **X9** | Label every AI and CRM control that is not active yet, reusing the honesty-label pattern already in the codebase. Roughly 25 files already do this — **do not invent a second pattern** | `src/` | No screen in this area promises something the backend cannot do. |

---

## Must land by Day 5

X1, X4, X7. **X4 is the cheapest and most valuable** — knowing which reports lie
is worth more than fixing any one of them.

## Must land by Day 9

X2, X3, X5, X8, X9. X6 depends on Part 5's item A6.

## Explicitly out of version one

Custom report builder, scheduled report delivery, AI model tuning, and any CRM
beyond the two chosen in X7. Say no and put them in phase two.

---

## What this team must NOT do

- **Do not touch `unified3-ai-service` until Part 1's R3 is confirmed.** It
  exists on one disk.
- **Do not weaken `ai-central-consumer`'s checks.** The HMAC verification,
  version contracts and owner-disagreement rejection are deliberate.
- **Do not build a second honesty-label pattern.** One exists; reuse it.
- **Do not remove an honesty label** before an independent auditor confirms the
  behaviour, and never in the same change as the fix.
- **Do not make a report return a confident zero** where it currently refuses. A
  refusal is honest; a fabricated zero is a defect that will be believed.
- Part 8 owns CC-14 and CC-16. Part 9 owns the meter. Coordinate; do not
  duplicate.

## What I did not verify

**This is the second least-researched brief.** I read the CRM and AI directory
listings and the `crm-integration-api` and `ai-central-consumer` commit messages
and READMEs today. I did not open a screen, run a report, or connect a CRM. The
reporting findings (CC-1, CC-4, CC-16, CC-17) are quoted from
`docs/PROGRAM-BOARD.md`, where CC-1, CC-2, CC-3 and CC-4 are all **CLAIMED, not
CONFIRMED** — a builder says they are fixed and nobody has retested. X4 exists
because nobody has ever audited the reporting surface as a whole, and I expect it
to change this brief.
