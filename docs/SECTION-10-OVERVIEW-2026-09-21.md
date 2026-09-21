# Section 10 — AI, Reporting and CRM: how the three teams fit together

**For:** the owner, and the three development companies taking 10A, 10B and 10C
**Written:** 21 September 2026 · **Author:** Claude (lead agent), server 215
**Status of this document:** DRAFT FOR OWNER APPROVAL. Nothing here is CONFIRMED.
**Governing rules:** `docs/WORKING-AGREEMENT.md`, `docs/PLATFORM-MAP.md`,
`.claude/agents/_SHARED_RULES.md`.

| Sub-section | Document | Team shape |
|---|---|---|
| **10A — AI** | `docs/SECTION-10A-AI-ARCHITECTURE-AND-SCOPE-2026-09-21.md` | AI / ML platform engineering |
| **10B — Reporting** | `docs/SECTION-10B-REPORTING-ARCHITECTURE-AND-SCOPE-2026-09-21.md` | Data engineering |
| **10C — CRM, extension, APIs, Zapier** | `docs/SECTION-10C-CRM-EXTENSION-ZAPIER-ARCHITECTURE-AND-SCOPE-2026-09-21.md` | Integrations engineering |

### No dates, and no estimated durations

**The owner has asked, 21 September 2026, that no timeline or day estimate be
attached to this work.** These documents therefore give no deadlines, no
week counts and no "must land by day N". Work is ordered by **dependency and
priority** instead: P0 items block other people's work or block launch, P1
items are needed for the product to be credible, P2 items can wait. Where one
item must finish before another can start, the document says so explicitly and
says why. A vendor may attach its own estimates to this ordering; this project
does not supply them.

---

## 0. The one-page version, in plain English

Three teams, three separate jobs, and three places where they touch. Those three
places are the only things that must be agreed before anybody writes code,
because a mistake in one of them costs all three teams a rewrite.

1. **Everything that happened must be written down once, in one shape.** Today a
   phone call, an AI conversation and a CRM note are each recorded differently,
   by different services, and nothing joins them. The three teams share one
   event stream. 10B owns its shape. 10A and 10C publish into it.
2. **Everything that costs money must be counted once.** AI replies and AI
   minutes are already counted. Nothing else is. Section 9 owns the meter; 10A
   and 10C call it; 10B reads it.
3. **Every screen must be honest.** The product already has one way of saying
   "this is not active yet". All three teams use that one way. Nobody invents a
   second.

Everything else in the three documents hangs off those three sentences.

---

## 1. The three seams, specified

### Seam 1 — the interaction event stream

**Owner: 10B.** Consumers: 10A, 10C, Section 9.

Every interaction — voice call, queue call, chat, AI conversation, SMS — emits
events into one append-only stream with one envelope:

```
{
  event_id        uuid, unique, the idempotency key
  event_type      string, from a published enumeration
  occurred_at     RFC3339 with offset, from the emitting host's clock
  recorded_at     RFC3339, set by the collector
  tenant_uuid     the company; never inferred, never client-supplied
  interaction_id  joins every event about the same conversation
  actor           { kind: agent|ai|caller|system, id, display }
  payload         type-specific, schema-versioned
  schema_version  integer, monotonic per event_type
  producer        service name + build id
}
```

Three rules that are not negotiable:

- **`interaction_id` is allocated once, at the first touch, and carried
  everywhere.** A call that starts in the switch, is answered by an AI
  receptionist, is transferred to a human and is logged to HubSpot is **one**
  `interaction_id` with four producers. Today it is four unrelated records.
- **`tenant_uuid` comes from the verified session, never from a header a client
  can set.** 10C's document explains why this sentence exists.
- **Events are facts, not state.** No event is ever updated. A correction is a
  new event.

### Seam 2 — the usage meter

**Owner: Section 9.** Callers: 10A, 10C.

The meter already exists for two AI services and for texts. It is a row-locked,
idempotent, allowance-first counter, and it is the pattern every new counted
thing copies. `src/helpers/SmsAllowanceHelper.ts` in `default-api` is the
worked example; `AIController` is the original. Details and the exact call
contract are in 10A section 5, module A4.

The rule for both teams: **a unit is counted when it is delivered, not when it
is requested, and counting is idempotent on a caller-supplied key.** A failed AI
reply moves no counter. A retried AI reply moves it once.

### Seam 3 — the honesty label

**Owner: the existing codebase.** Users: all three teams.

`src/components/mcm/setting-card.tsx` carries the pattern and its reasoning;
about twenty-five files use it; `src/pages/settings/not-applied-note.tsx` is the
page-level form. The report catalog has its own version of the same idea —
`unavailableReason` in `src/pages/performance/reports/catalog.ts`.

**No team invents a second pattern**, and **no team removes a label in the same
change as the fix**. The label comes off in a separate change, after an
independent auditor has confirmed the behaviour.

---

## 2. Who owns what, so two teams never edit one file

| Area | Owner | Others may |
|---|---|---|
| `default-api/src/controllers/Ai/*`, `aiRoute`, `aiV2Route`, AI models | **10A** | read |
| `unified3-ai-service`, `asr-manager`, `call-transcribe`, `ai-central-consumer` | **10A** | — |
| `cdr-ingest`, `call_history`, the reporting store, `tenant-api` report routes | **10B** | read |
| `src/pages/performance/*`, `src/pages/reports/*` | **10B** | — |
| `crm-integration-api`, `default-api` `crmRoute`/`CRMController` | **10C** | read |
| `src/pages/integration/*`, `src/pages/crm-widget/*`, `src/pages/hubspot-dialer/*` | **10C** | — |
| The browser extension | **10C** | — |
| The public API, webhooks-out, API keys, Zapier | **10C** | 10A and 10B specify what it must expose |
| The meter | **Section 9** | 10A and 10C call it |
| The honesty-label component | shared, frozen | all use, none change |

Two teams needing the same file is a design smell. Raise it, do not fork it.

---

## 3. The one thing that must be settled first, for all three

**`unified3-ai-service` still has no git remote, measured again today.**

```
git -C /home/ucaas/UCAAS/mcm-repos/unified3-ai-service remote -v   → no output
```

Control: every other repository in `mcm-repos` returns a Bitbucket URL for the
same command; 27 of 29 do. So the empty result is real, not a broken command.

27 TypeScript files exist on exactly one disk. Board row **P0-18** is OPEN. Item
R3 in Section 1 pushes it. **10A does not change a line of that service until an
independent auditor confirms it has been pushed**, and 10B and 10C do not
schedule anything that depends on it.

---

## 4. Shared ground rules for all three vendors

These repeat the project's own rules. They are not this document's inventions.

1. **Commit, push, pull request, merge, deploy and live-verified are six
   different things.** Say which one. Only deploy reaches customers.
2. **Push to a named branch early.** Backup comes before testing.
3. **Nobody marks their own work CONFIRMED.** An independent auditor does, from
   the real files, the real commit, the real tests and the real live result.
4. **The owner's developer performs every deploy.** A vendor's work ends at a
   pushed branch and a written handover. Status ends at CLAIMED or TESTED.
5. **Every claim names the host its evidence came from.** Five tracker rows on
   this project were evidenced against a retired machine and thrown away.
6. **A zero proves nothing until the same search finds a control.**
7. **A patch on disk is not a patch in the running process.** Compare the file's
   modification time to the process start time; the process must be newer.
8. **Plain English to the owner**, and always end by asking.

---

## 5. What this document does not cover, and may get wrong

- Nothing here was re-tested through a screen or a phone call. Everything is
  read from source on **215** on 21 September 2026, or quoted from
  `docs/PROGRAM-BOARD.md` with its original control and date.
- The three sub-documents each carry their own "what I did not verify" section.
  Read it before relying on any number.
- No durations are given, at the owner's instruction. The **ordering** is a
  judgement about dependencies, and a vendor may disagree with it — but it
  should say which dependency it thinks is wrong, not simply re-order.
- Several items rest on board rows marked **CLAIMED** — a builder says done and
  nobody retested. They are flagged individually.
