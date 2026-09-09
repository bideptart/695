# Reporting data model & governance

Companion write-up to `performance-reporting-billing-reference.xlsx`. Everything here is
sourced in sheets **2 Data model** and **13 Governance**; this document is the narrative
version for someone who will not open a spreadsheet.

All figures captured 2026-09-08.

---

## 1. The pipeline

```
                 ┌─────────────────────────────────────────────────────────┐
   media /       │  STAGE 1  PLATFORM EVENT STREAM                         │
   routing  ────▶│  ringing · answered · held · transferred · agent state   │
   layer         │  sub-second · NOT RETAINED by any of the three          │
                 │  exposed as: websocket topics, AudioHook, webhooks       │
                 └───────────────────────────┬─────────────────────────────┘
                                             │
                 ┌───────────────────────────▼─────────────────────────────┐
                 │  STAGE 2  INTERACTION / CONVERSATION RECORD             │
                 │  one row per customer contact                           │
                 │    └── participants[]     (customer, agent, IVR, super)  │
                 │          └── sessions[]   (one leg on one media type)    │
                 │                └── segments[]  (talk, hold, ACW, alert,  │
                 │                                 queue, BILL TIME)        │
                 │                └── metrics[] · mediaEndpointStats[]      │
                 │  complete at wrap-up · 90 days – 5 years                 │
                 └──────────────┬───────────────────────┬──────────────────┘
                                │                       │
        ┌───────────────────────▼────────┐   ┌──────────▼────────────────────┐
        │ STAGE 3  CDR / USAGE RECORD    │   │ STAGE 4  INTERVAL AGGREGATE   │
        │ one row per billable leg       │   │ SUM/COUNT per queue per bucket│
        │ bill-seconds + rounding        │   │ 15 min – 30 min – 1 hour      │
        │ EU 1 yr · US/AP 5 yr (Genesys) │   │ 13 months (Five9 Analytics)   │
        │ survives content deletion      │   │ 30 days (Dialpad runtime)     │
        └───────────────┬────────────────┘   └──────────┬────────────────────┘
                        │                               │
                        ▼                               ▼
              rating → invoice                dashboards · wallboards
              spend controls                  scheduled reports · exports
              cost allocation                 aggregate & detail APIs
                                              bulk jobs · BI connectors

   Hanging off the interaction record, inheriting its retention ceiling:
     recordings ──▶ transcripts ──▶ topics & sentiment ──▶ QM evaluations
     (delete a recording and, on Genesys, the whole chain deletes with it)
```

**The one design decision that matters most.** The interaction record must be *one row per
customer contact*, not one row per leg. Our CDR is currently leg-shaped, and the
2026-09-07 direction backfill was the symptom: an agent's own outbound leg was filed as an
inbound missed call, so 99 rows across 8 tenant databases showed false "Missed" until they
were corrected. An interaction layer above the CDR is the prerequisite for queue reporting
anyone can trust.

**The second decision.** Put `bill_seconds` on the interaction record as a first-class
segment, the way Five9 does (its segment list is *"bill time, call time, talk time... "*).
That is what lets a campaign manager see cost per contact without a finance request, and
it stops billing and reporting drifting apart because they read different sources.

---

## 2. Retention at each stage

| Stage | Genesys | Dialpad | Five9 |
|---|---|---|---|
| Raw events | Not retained | Not retained | Not retained |
| Interaction record | 90 days – 5 years; default *undefined*; one-way ratchet once set | Until deleted, or per policy; 1-day minimum increments; 180 days after cancellation | **NOT PUBLISHED** ("reach out to your account manager") |
| CDR / usage | **EU 1 year, US and AP 5 years** (fixed) | Call-log row survives *Remove Content*; deleted only by *Remove content and PII* | NOT PUBLISHED |
| Aggregate | Bound by interaction retention | 30 days for runtime dashboard data | 13 months (Five9 Analytics) |
| Voice recordings | No upper limit, capped by interaction retention | Per policy; **access** window 45 days (Essentials/Advanced) or 1 year (Premium) | NOT PUBLISHED |
| Screen recordings | **365 days maximum** | **365 days**, and explicitly *outside* the retention policy | NOT PUBLISHED |
| Transcripts | Follow the recording; delete cascades to topics and sentiment | Follow the policy; cannot be deleted separately from audio | **60 days default, 1–60 configurable per domain** |
| SIP diagnostics (PCAP) | **21 days** | NOT DOCUMENTED | NOT DOCUMENTED |
| Audit data | **365 days**, JSON via EventBridge | NOT DOCUMENTED as access audit | Audit Viewer exists; scope unclear |

Three things worth carrying forward:

1. **Genesys makes the tenant retention setting a one-way ratchet that overrides
   everything beneath it** — *"Even recordings that are not related to any QM policy are
   deleted when their date is beyond the specified maximum interaction data retention
   time"* — and refuses to save a QM policy that conflicts with it. That is a structural
   guarantee rather than a validation message, and it is the right shape.
2. **Dialpad separates retention from access.** Data you are paying to store becomes
   unreachable after 45 days on the two lower contact-centre tiers unless you buy more.
   It is defensible (hot retrieval genuinely costs more) and it reads badly, and it
   complicates a subject access request, because the data exists and the customer cannot
   reach it.
3. **Genesys publishes an age-tiered retrievability ladder** — the Analytics Details API
   answers for data under 1.5 years and returns nothing beyond it, even though the data
   survives five years. *Retention and reportability are two different numbers and a
   procurement checklist should ask for both.*

---

## 3. Every export surface

| Surface | Genesys | Dialpad | Five9 |
|---|---|---|---|
| Live | Observation query API | Dashboard / Statusboard | Supervisor Plus |
| One record | `getAnalyticsConversationDetails` | Call log CSV | Call Log report |
| Grouped | `postAnalyticsConversationsAggregatesQuery` | BI add-on | Reports UI / Five9 Analytics |
| Bulk async | `.../aggregates/jobs`, `.../details/jobs` (detail jobs *"Populated Nightly"*) | NOT DOCUMENTED | NOT DOCUMENTED |
| Scheduled | Run Once / Recurring, expiring, with a **static pull link** | Daily / weekly / monthly by emailed link | Email or **FTP** (credentials stored inline in the schedule) |
| Formats | CSV, PDF, JSON, PCAP, OGG_OPUS/MP3/WAV/WEBM, Terraform | CSV, PDF | CSV/XLS; HTML/PDF on the Aceyus add-on |
| Warehouse | **A3S — Snowflake on AWS with SQL access, JDBC/ODBC**, plus a data lakehouse | None | None |
| Row limits | **NOT PUBLISHED** | **NOT PUBLISHED** | NOT PUBLISHED for core VCC |
| API rate limit | Documented but the page renders client-side — **NOT VERIFIED** | 20 req/s per company; 5 calls/min per user target | **5 rps per user, 5 parallel users** |

**Nobody publishes a row limit for their core report export.** That is the most
consequential undocumented number in this whole exercise — it is discovered when a
month-end export silently truncates.

**Never copy the Five9 schedule format.** It stores the FTP password in plaintext inside
the schedule definition:
`mail2ftp:{transport:'FTP', host:'...', login:'myusername', password:'mypassword1234', ...}`.
Delivery credentials belong in a secret store, referenced by handle.

---

## 4. The access-control model

The single most useful control in reporting is **separating aggregate from detail
permissions**, and only Genesys has it. It is the only clean way to give a team leader
performance data without giving them customer phone numbers.

Genesys splits export alone into six permissions: `Data Export > All / Publish (to email
addresses) / Schedule / View / Edit / Delete`, plus `Data Export Static Link > View` and
`Custom Participant Attributes > view`. The one that matters most is **Publish** — it
separates *"can run a report"* from *"can mail data outside the platform"*, which is the
boundary that matters for exfiltration.

Genesys also **hides surfaces rather than disabling them**: *"If the user does not have
permissions to query interactions, Genesys Cloud hides the interactions tab."* That
removes a whole class of support ticket.

Dialpad's model is scope-based and reads more naturally — you see what you administer,
with company / office / department / contact-centre / user levels — and it is applied
*consistently across analytics, retention and billing*, so an admin learns one model.
It cannot, however, express "totals but not numbers".

Five9 grants permissions per feature as group/subset pairs, which is granular, but its
billing portal allows **cascading delegation** (admins enable users, who can enable
others), so nobody can easily answer "who can see our invoices".

### Recommended

| Permission | Default for |
|---|---|
| View aggregate | Supervisor, team lead |
| View interaction detail | Contact-centre admin only |
| Build reports | Analyst |
| Schedule | Analyst |
| Export | Analyst |
| **Publish externally** | Named individuals, granted deliberately |

Scope at the **data** layer by office and queue, with a per-interaction restriction
attribute for sensitive records (Genesys's `accessAttributes`). A shared dashboard is
scoped to the **viewer's** permissions, never the author's.

---

## 5. PII and retention per data type

| Data type | PII content | Where it must be controlled |
|---|---|---|
| Interval aggregate | **None** | Safe to expose widely — this is why the aggregate/detail split works |
| Interaction record | ANI, DNIS, remote party name, external contact ID, email addresses, callback numbers | Detail permission; scoping; retention |
| CDR | Full called and calling numbers | Longer retention than analytics, by design — invoices get disputed after reports are purged |
| Recording | Everything said, including card numbers and health information | Consent capture, PCI pause/resume, redaction, encryption, retention |
| Transcript | Full text of the above | Dies with the recording (Genesys cascade) |
| Topics / sentiment | Inferences about an identified person — personal data under GDPR | Deleted with the transcript |
| Screen recording | Whatever was on the agent's desktop, including their own data | 365-day cap, agent indicator |
| Evaluation | Employment record about a named individual | Retained indefinitely on Genesys; disclosable in a dispute |
| Agent state timeline | Individual performance data; custom not-ready reasons can carry personal information | Keep the reason vocabulary fixed and neutral |
| Alert body | Whatever you put in it — and it leaves by email and SMS | Metric, entity and value only. No customer identifiers |
| Export file | Everything in the source report, permanently, in someone's inbox | Signed expiring links; PII-suppressed variant as the default |

### Three concrete defects worth not reproducing

- **Dialpad's filters do not reach the export.** *"only the Users/Groups (aka
  Multi-Target) filter, and the Date filter will apply to the exported data."* A user who
  narrows a report on screen and exports it can receive data they were deliberately
  filtering away, with no warning. **Every filter on screen must apply to the export.**
- **Five9's abandon threshold is overridable in report criteria.** Two correct runs of the
  same report by two people return different abandon counts. **Thresholds belong in
  configuration, never in report criteria.**
- **Nobody watermarks an export, and only Genesys expires a schedule.** An expiry date
  with a renewal reminder is the only published control that forces periodic review of a
  recurring data feed, and it is a good one.

---

## 6. Deletion, DSAR and the warehouse boundary

The published deletion cascade to copy is Genesys's: **delete recording → delete
transcript → delete topic and sentiment events**, with overall sentiment score and
acoustics surviving *"until all the recordings with related transcripts are deleted"*.
Make it a documented contract, not an implementation detail.

The most useful action taxonomy is Dialpad's three modes, because they map to three
genuinely different legal positions:

| Mode | Recordings | Transcripts | Messages | Call log PII |
|---|---|---|---|---|
| Cleanup and archive | Hidden | Hidden | Hidden | Hidden |
| Remove Content | Deleted | Deleted | Deleted | **Retained** |
| Remove content and PII | Deleted | Deleted | Deleted | **Deleted** |

Retroactive cleanup is opt-in and *"irreversible"*, and unavailable at office level above
30 sub-targets.

**On DSAR, none of the three ships a per-subject workflow.** Five9 documents the
obligations best and gives supervisors an *Exporting or Deleting Interaction Data*
function. Genesys has the strongest machinery (bulk job APIs, per-record access
attributes, published cascade) and the weakest published workflow. Dialpad's answer is
retention policy, which is a blunt instrument for a per-person request — and its honest
timing note (*"removal of content (or deletion) could take several days, even weeks"*)
sits uncomfortably against a one-month statutory deadline.

**The unstated risk nobody addresses.** Genesys is the only vendor that hands customers
their own copy of the data (A3S / data lakehouse) — its biggest advantage — and no vendor
says what happens to deletion obligations across that boundary. If we ever offer an
extract path, state in the documentation that exported data falls outside our retention,
deletion and DSAR guarantees, and give the customer a **deletion feed** (tombstone
records) so their warehouse can honour a deletion we process.

---

## 7. Access audit

Only Genesys logs **read** access to a recording. Configuration audit is common; access
audit is rare, and it is the one that matters after an incident:

> *"The Audit Trail tab displays a history of how users accessed or changed the
> interaction, including access to the recordings or changes to annotations, evaluations,
> and calibrations."*

Retained 365 days, exportable as JSON via EventBridge, gated on a separate `Audits`
permission domain.

Dialpad documents change *notification* instead (company admins are emailed whenever a
retention policy changes) and candidly discloses an exception to its own deletion
guarantees: *"user PII, such as user name, may be retained in Dialpad's internal
changelogs for later diagnostic purposes."*

**Recommended:** log read access to recordings, transcripts and interaction detail — not
just configuration changes — with 365-day retention and export, surfaced per interaction.
*"Who has listened to this call"* should be one click from the call.

---

## 8. Encryption and residency

Genesys is alone in offering **customer-managed keys**, and offers them separately for
recordings and for conversation data — two scopes with different access patterns and
different sensitivity. It is also alone in publishing residency behaviour: CDR retention
varies by region (EU 1 year, US/AP 5 years), recording storage can be pinned to a local
region, and the analytics add-on can be Genesys-hosted or customer-hosted.

Five9 lists SRTP inside the VCC seat. That is a **media-encryption** claim, not a
key-management one, and the two are routinely conflated in evaluations. Neither Dialpad
nor Five9 publishes where the analytics store physically lives.

For anyone selling into the EU, this is a procurement question that only one of the three
answers in public.
