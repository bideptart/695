# Numbers & identity — parity audit and fix plan

8 September 2026. Companion to `docs/company-structure-reference/`, using the same
benchmark row set. Area 1: Numbers & identity.

Every claim below resolves to a file in this repo, a file in `/root/UCAAS/mcm-repos`,
or a live-system note already recorded in memory. Where nothing supports a claim the
line reads NOT VERIFIED rather than a guess.

Vendor names appear in the *comparison* text only. Nothing in the "Fix" text is
lifted from a competitor's wording, and no proposed UI string names one.

---

## The one structural finding

**We have no company main number.**

The codebase already says so, in the file that had to work around it:

> Nothing in this product models "the company main number", and no group owns a
> number as a field on the group. The binding runs the other way, from the number.
> — `src/hooks/use-group-caller-id-options.ts:16`

`did_numbers` (`/root/UCAAS/mcm-repos/default-api/src/models/DIDNumber.ts`) carries
`company_uuid`, `site_uuid` and `user_uuid`. There is no `owner_type`, no
`is_main_line`, no line id. A number's relationship to a department, queue or menu
lives inside a JSON blob — `forward_call_actions.call_handling.business_hours`
`{type, value}` — which is the *routing* record, not an ownership record.

Three shipped features are built by reading that relationship backwards:

| Feature | What it has to do because there is no main line |
|---|---|
| Numbers by line (`src/pages/admin-settings/numbers/by-line/index.tsx`) | Regroups every number by its forwarding target to answer "what rings Support" |
| Group caller ID (`src/hooks/use-group-caller-id-options.ts`) | Reconstructs group ownership, and has to index every queue under `uuid`, `_id` **and** `id` because the three screens that write the target disagree on which id to store |
| Number labels (`src/lib/number-labels.ts`) | Stores the label inside the routing blob, so it is destroyed by Remove forwarding and by Release |

`/api/did/set-default-did` sounds like the missing object and is not: it writes
`users.caller_id` (`DidController.ts:1086-1114`) — one person's outbound default.

Signup does show *"Choose a main number for your account"*
(`src/pages/signup/phone-lines.tsx:523`), and then nothing records which number that
was. The wording promises an object the data model does not have.

---

## Row-by-row comparison

Benchmark: Dialpad Main Line (help centre), Genesys DID → DIDPool → IVR_CONFIG →
Architect flow (platform API spec). Both captured 2026-09-08.

### 1. The main-line object

- **Them (Dialpad):** a first-class, un-deletable Main Line per office with its own
  name, abbreviation, number list, operators, room phones, hours, routing, ring
  duration, hold queue, welcome greeting, voicemail greeting, hold music and
  advanced settings — one screen.
- **Them (Genesys):** no such object; a DID whose `ownerType` is `IVR_CONFIG` points
  at an Architect flow. Owner may also be `USER`, `PHONE` or `GROUP`.
- **Us:** neither. A number can be owned by exactly one **user** (`user_uuid`), and
  everything else is expressed as forwarding.
- **Verdict:** GAP — structural. Everything else in this area follows from it.

### 2. Free main number at sign-up

- **Them:** "we automatically give you a free local Main Line number which cannot be
  removed." Additional numbers are chargeable.
- **Us:** every number is chargeable. `DID_NUMBER_PRICE_LIST`
  (`src/pages/admin-settings/numbers/all-numbers/constants.ts`) is $10–$25/month.
  The plumbing for a free one already exists and is unused for this:
  `did_numbers.type` is `ENUM("F","P","A")` — F = FREE — and
  `POST /api/did/buy-trial` (`didRoute.ts:85`) is bound.
- **Extra risk:** the number purchase is also the step that creates the tenant
  database. A failed purchase leaves a paid account with no phone identity at all.
- **Verdict:** GAP, and it compounds an existing reliability defect.

### 3. Who a number can belong to

- **Them:** user, managed phone, IVR, group, campaign.
- **Us:** user only. The assign screen (`src/pages/admin-settings/numbers/assign-did/index.tsx`)
  lists people and nothing else.
- **Consequence:** no "numbers owned by Support" query, no ownership column in
  reporting, and ownership disappears the moment forwarding is removed.
- **Verdict:** GAP.

### 4. Renaming a number

- **Them:** rename and abbreviation on the main line; per-number label in the numbers
  table.
- **Us:** **a number cannot be renamed.** `did_name` (VARCHAR 30) is written once at
  purchase. The handler that would change it — `DidController` `update` — is written
  and correct and is *never bound to a route*; `didRoute.ts` has no PUT or PATCH on a
  number. The Set Forwarding drawer shows a "Name" field, accepts it, and the endpoint
  ignores it (`src/lib/number-labels.ts:10-27`).
- **Verdict:** REGRESSION-CLASS DEFECT. Cheapest fix on this page.

### 5. Operators

- **Them:** a named list of people (and room phones) who answer the main line.
- **Us:** no operator concept for a number. Nearest equivalent is department or queue
  membership, which is a different object with different permissions.
- **Verdict:** GAP, blocked on #1.

### 6. Emergency address (E911)

- **Us:** one company-wide address, stored as JSON on a reserved `user_template` row
  named "Company Default" (`src/pages/admin-settings/company/company-emergency-address.tsx`).
  The screen validates properly — rejects PO boxes, validates postcodes per country —
  and then writes `routed: false`, documented in the file as
  *"ALWAYS false - nothing consumes this yet"*.
- **Missing:** per-location, per-user and per-device dispatchable address; anything on
  the switch that reads it; a compliance report.
- **`src/lib/location-readiness.ts:110` already lists both "Emergency address (E911)"
  and "Main line number" as known platform gaps shown to admins.**
- **Verdict:** GAP with regulatory exposure (Kari's Law, RAY BAUM'S Act §506).
  Our own company-structure sheet found that *neither* benchmark vendor ships the
  compliance report — so the report is a differentiator, but only after the address
  actually routes.

### 7. Regulatory identity and verification — **we are ahead here**

- **Us:** Identities / Addresses / Verification tabs, personal vs business identity,
  proof upload with type taxonomy, supporting documents, per-country
  `needs_registration` requirements, and `verification_status`
  (`awaiting|pending|rejected|approved`) on the number row itself.
- **Them:** number regulatory compliance is largely handled off-product by support.
- **Verdict:** STRENGTH. One caveat: the product says "address" for two unrelated
  things — the regulatory holder address and the emergency dispatch address. Admins
  will conflate them.

### 8. Caller ID

- **Them:** office-wide toggle "allow team members to use the office number or group
  numbers for which they are a member as caller ID".
- **Us:** the same permission key exists — `company_calling_permissions.caller_id.allow_office_or_group_number` —
  and was stored for months doing nothing, because the picker was fed only by numbers
  assigned to that one person. It works now, by reconstruction. **There is still no
  office number to offer**, because of #1.
- **Verdict:** PARTIAL.

### 9. Reporting on numbers

- **Us:** two reports — `dnis-performance` (grouped on `via_did`) and `cost-summary`
  per DID (`src/pages/performance/reports/catalog.ts:69,75`).
- **Missing vs the benchmark call-log export:** `target_kind`, `target_id`,
  `entry_point_target_id`, and the open/closed `availability` flag; per-number daily
  statistics; scheduled reports; per-target retention policy in 1-day increments;
  a real-time view filterable by number.
- **Verdict:** THIN.

### 10. Purchase and lifecycle reliability

- Add Number is capped at 2 numbers per order (`GETSCHEMA` step 1).
- The area-code dropdown is capped at 100 entries and the selection is ignored.
- Several DIDWW v3 endpoints (reservation, release, order, list) still speak the old
  dialect; the user-facing "timeout" is a hardcoded string in a bare catch — the
  failures return in under 400ms.
- Released-numbers archive exists and is correct.
- **Verdict:** MIXED. These are tracked defects, not model gaps.

### 11. Security, residency, certifications

- **Them:** published — encryption in transit and at rest, US residency on GCP,
  transient data ≤72h, ISO 27001:2022 / 27017 / 27018 certified annually, HIPAA-ready
  with one-click BAA, GDPR retention + DSAR portal.
- **Us:** NOT DOCUMENTED. No published equivalent statement.
- **Verdict:** GAP — programme and documentation, not code. Enterprise buyers ask for
  this on the first call.

---

## Fix plan

Ordered by (unblocks-other-work ÷ cost). Each item names its retest.

### Tier 1 — small changes that remove workarounds

**F1. Bind the number-rename route.**
The controller is already written. Add `PATCH /api/did/:uuid` to `didRoute.ts`, wire
the existing `update`, and make Set Forwarding's "Name" field write `did_name` instead
of being dropped. Then migrate labels out of `forward_call_actions` into the column,
and delete the blob fallback in `src/lib/number-labels.ts`.
*Retest:* rename a number, remove its forwarding, confirm the name survives and shows
in call history and the softphone.

**F2. Give `did_numbers` real ownership.**
Add `owner_type ENUM('user','group','queue','ivr','main_line','unassigned')` and
`owner_uuid`. Backfill from `forward_call_actions.call_handling.business_hours`,
resolving the queue-id disagreement (`uuid` vs `_id`) once, in the migration.
*Retest:* Numbers by line and group caller ID both read the column directly; delete
the three-way id indexing in `use-group-caller-id-options.ts` and confirm no
behaviour change.

### Tier 2 — the main line

**F3. Add a main line per site.** Name, short name, its own number list, an operator
list, hours, routing, greeting, hold queue and voicemail. **Reuse the existing
call-handling stack** (`set-number-forwarding/call-handling/*`) — this is a new owner
object over proven routing, not new routing.
*Retest:* a call to the main-line number reaches an operator during hours and the
voicemail greeting outside them, proven on a real call, not a config read.

**F4. Every account gets a main line before it gets a bill.**
Create the main line at sign-up and attach a `type: 'F'` number to it through
`/api/did/buy-trial`, *before* the paid purchase step. This also fixes the case where
a failed purchase leaves an account with nothing.
*Retest:* sign up, deliberately fail the card, confirm the account still has a main
line and a working inbound number.

### Tier 3 — compliance

**F5. Make the emergency address route.** Per-location and per-user dispatchable
address plus callback number; pass it to the switch on an emergency dial; flip
`routed` to true only when the switch is proven to consume it.
*Retest:* place a test emergency-services call in a lab context and confirm the
address on the wire.

**F6. Emergency-address compliance report.** Every user and device, their current
dispatchable address, and which level decided it. Neither benchmark vendor ships this.

**F7. Split the two "address" words in the UI.** "Regulatory identity" for the DIDWW
holder record, "Emergency address" for dispatch. No shared vocabulary between them.

### Tier 4 — reporting

**F8.** Add `target_kind`, `target_id`, `entry_point` and open/closed `availability`
to the call record; per-number daily statistics; scheduled exports; per-target
retention policy.

### Tier 5 — trust

**F9.** Publish a security and data-residency statement, and decide the certification
roadmap. No code.

---

## What this does not cover

Porting, number reservations held across sessions, SMS/fax number capability
management, and DID cost/margin reporting. Each deserves its own row set.
