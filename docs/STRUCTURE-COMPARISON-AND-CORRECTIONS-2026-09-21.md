# How the reference platform is actually built — and five corrections to our own spec

**Date:** 21 September 2026 · **For:** the development team
**Companion to:** `docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md`
**Method:** read directly from the reference platform's **public API reference and OpenAPI schema**,
21 September 2026. That is a machine-readable contract, not a help article — it is the strongest
source available for this question, and it is the first time this project has read it for structure.

**Why this document exists.** Our spec was written from help-centre research done on 8 and 20
September. The API schema disagrees with it in five places. Three of those are our mistakes, one
resolves a contradiction another team left open, and one makes the work **easier** than we thought.

> **Naming.** The body of this document never names the platform. The source list at the end does,
> because a citation is useless without it. **That last section is internal only — do not copy it
> into the product, the code, a commit message or anything a customer sees.**

---

## 1. The finding that changes the most: it is not seven roles

**Our spec models seven flat roles on a person.** The reference platform does not. It uses **two
axes**, and the second one is the important one.

### Axis 1 — administration, stored on the person

Three fields on the user record carry the whole of company and office administration:

| Field | Type | What it means |
|---|---|---|
| `is_super_admin` | boolean | **The top person at ONE customer company** — our *account owner*. **Not** our platform super admin; see the note below the next table |
| `is_admin` | boolean | This person administers *something* |
| `admin_office_ids` | **array of office ids** | **Which offices** they administer |

That is all. There is no "role" string, no role table, no role tree at this level.

### Axis 2 — everything else is a role *on a membership*, not on a person

Each user carries a list of group memberships:

```
group_details: [
  { group_id, group_type, role, do_not_disturb },
  ...
]
```

- `group_type` says **what kind of group** — office, department, call centre, coaching team.
- `role` is an enum with exactly four values: **`admin` · `operator` · `supervisor` · `null`**

So the roles our spec calls Department Admin, Contact Centre Admin, Supervisor and Agent **are not
roles on a person at all.** They are one field on one row of a join table:

> **Before the table — one word means two different things.** Their `is_super_admin` is the top
> person at **one customer company**, because their product has no provider above the customer.
> **Ours is MyCountryMobile**, the platform, which sees every company. Their `is_super_admin` maps
> to our **account owner**, never to our super admin. Full note in the spec, §2.0.

| Our spec calls it | It is actually |
|---|---|
| Department Admin | `group_type = department`, `role = admin` |
| Contact Centre Admin | `group_type = callcenter`, `role = admin` |
| Supervisor | `group_type = callcenter`, `role = supervisor` |
| Agent | `group_type = callcenter`, `role = operator` |
| Main-line answerer | `group_type = office`, `role = operator` |
| Office Admin | `is_admin = true`, `admin_office_ids = [one id]` |
| **Regional Admin** | `is_admin = true`, `admin_office_ids = [several ids]` |
| Company Admin — our **account owner** | `is_super_admin = true`. Their whole account is one customer company |
| User | none of the above |

**Read that table twice.** It is the whole role model of a platform far larger than ours, and it is
two booleans, one array and one enum.

### Why this is better than what we specified

1. **Scope cannot be forgotten.** In our seven-role model, "Supervisor" is a role and *then*
   somebody has to remember to scope it. Here the scope **is** the row — you cannot be a supervisor
   without being a supervisor *of something*. That single property removes the entire class of bug
   our items C2, C3 and PE-5 exist to fix.
2. **"A Supervisor cannot be assigned to a Department" stops being a rule to enforce** and becomes
   a fact about the data: `role = supervisor` is only meaningful where `group_type = callcenter`.
3. **It is less work, not more.** We already have the join: people belong to ring groups and to call
   queues. What is missing is a `role` column on that membership and a `group_type` we respect.

### What this means for item C1

**C1 gets smaller and should be re-scoped before anybody starts it.** We do not need seven distinct
rows in a role table. We need:

- the two admin booleans and the office-id array on the person;
- a `role` enum on the existing group-membership record;
- and the permission tree kept for what it is genuinely good at — the fine-grained
  *can-this-person-press-this-button* checks, which the reference platform handles separately (see §4).

**Do not start C1 until this is re-scoped.** The per-company role-tree migration may still be worth
doing for the permission tree, but "make seven roles distinct" is the wrong target.

---

## 2. The shape of the hierarchy, as built

### 2.1 The tree

```
COMPANY
  │   is_super_admin on a person = account owner of THIS ONE COMPANY
  │   (MyCountryMobile, our platform super admin, sits ABOVE this — they have no such level)
  │
  ├── OFFICE  (is_primary_office marks the default one)
  │     │   administered by: is_admin + this office's id in admin_office_ids
  │     │
  │     │   THE OFFICE IS A PLACE AND A RULEBOOK. It carries, in one object:
  │     │     country · timezone · e911_address (street, city, state, zip)
  │     │     monday_hours … sunday_hours · availability_status
  │     │     phone_numbers  ← the office's own numbers ARE the main line
  │     │     first_action (menu | operators) · no_operators_action · ring_seconds
  │     │     routing_options — SEPARATE configs for open hours and closed hours
  │     │     office_settings — guest device login, caller-ID options,
  │     │                       recording permissions, IVR voicemail control
  │     │     voicemail_notification_emails · state
  │     │
  │     ├── DEPARTMENT          group_type = department
  │     │     office_id · country · timezone · phone_numbers
  │     │     hours_on · monday_hours … sunday_hours · availability_status
  │     │     first_action · no_operators_action · ring_seconds
  │     │     auto_call_recording · hold_queue · routing_options
  │     │     voice_intelligence · voicemail_notification_emails
  │     │
  │     ├── CALL CENTRE         group_type = callcenter
  │     │     everything a department has, PLUS:
  │     │       hold_queue.max_hold_count (1–1000, default 50)
  │     │       hold_queue.max_hold_seconds (30s–3h, default 900)
  │     │       announce_position · announce_estimated_wait_time
  │     │       allow_queue_callback · queue_callback_dtmf (default "9")
  │     │       stay_in_queue_after_closing
  │     │       max_wrap_up_seconds
  │     │       alerts — service-level thresholds, aimed at supervisors
  │     │       advanced_settings — recording and wrap-up
  │     │       per-operator SKILL LEVEL (its own endpoint)
  │     │       consumes a contact-centre LICENCE when someone is added
  │     │
  │     └── PERSON              office_id — exactly one, their home office
  │           extension · phone_numbers · license · state
  │           job_title · location · country · timezone · language
  │           international_dialing_enabled   ← per PERSON, not per company
  │           forwarding_numbers · voicemail
  │           is_on_duty · on_duty_status · duty_status_reason · do_not_disturb
  │           group_details[] ← every membership, each with its own role
  │
  ├── NUMBER — assigned to an office, a department, a call centre,
  │            a person, a room, or a call router
  │
  └── ROOM — a phone with no person behind it.
             **A room can be an operator of a group**, exactly like a person.
```

### 2.2 The five things this shape gets right that ours does not

| | What they do | What we do | Cost to change |
|---|---|---|---|
| 1 | **Open hours and closed hours are two separate routing configurations** on the same object (`routing_options`), not one config plus an exception | We store hours and hope the switch compares the clock | Medium. It is the single highest-value structural copy on this list |
| 2 | **A group's fallback is an explicit field** — `first_action`, then `no_operators_action` with 18 named destinations | Scattered across forwarding rules | Low |
| 3 | **A room is an operator like a person is** | Rooms and people are different things everywhere | Low, and it closes an open question — see §3.5 |
| 4 | **`is_primary_office`** is a flag, so anything unassigned has somewhere to fall back to | No default-office concept | Low |
| 5 | **Licence is a separate field from role**, and adding somebody to a call centre *consumes one and fails if none is free* | Licence and role are tangled | Low. We already decided to keep them separate — this confirms it |

---

## 3. Five corrections to our own spec

Each one names what we wrote, what is actually true, and what to change.

### 3.1 CORRECTION — "Regional Admin is a distinct access type" is **wrong**

**We wrote** (spec §4, row 2, and open question 2): *"Several offices, not all — a distinct access
type in its own right, **not** an Office Admin who happens to hold two offices."* And I recommended
building it as its own type.

**What is actually true.** The user record carries `admin_office_ids`, **an array**. An Office Admin
is that array with one entry. A Regional Admin is that array with several. There is no third flag,
no separate type, and nothing in the schema distinguishes them.

**Where the mistake came from.** A help article describes Regional Admin as its own *access type* in
the user interface. That is a product label on a screen. It is not a data model, and we read it as
one.

**Change.** Spec §4 row 2, and open question 2. **Build the array.** One admin flag, one list of
office ids. "Regional" is what you call it in the interface when the list has more than one entry.
This is cheaper than what I recommended and it is what the reference platform does.

### 3.2 CORRECTION — the contradiction another team left open is resolved, and it was a category error

**What was recorded** (`HANDOVER-REGISTER-2026-09-20.md`, §6 list 2): one page was fetched in full
and verified, naming the levels *"company, office, callcenter — **not user**"* and stating **no
precedence** — and it was recorded as **contradicting** our R-1 cascade of user over office over
company. It was "left unresolved deliberately."

**What is actually true: they are two different features, and both statements are correct.**

| Feature | What it is | Its levels | Precedence |
|---|---|---|---|
| **Access-control policy** | A named bundle of **contact-centre administration permissions**. You build it, point it at a company, an office or a call centre, then grant it to people | company · office · callcenter | None stated, and none needed — it is a grant, not a value |
| **User-settings policy** | The **settings cascade** — which settings a person may change | company · office · **user** | **User beats office beats company.** Stated explicitly |

The verified page was about the first. R-1 is about the second. **Our §3.1 cascade is correct and
stands.** Nothing needs to change in the spec except a note recording that this is now settled.

**The lesson, and it is the same one as the grep false-negatives:** two sources that use the same
word for different objects will look like a contradiction. Before recording one, check that both
sources are talking about the same thing.

### 3.3 CORRECTION — Departments *do* have a hold queue

**We wrote** (spec §5): the Department row shows **No** for queue treatment, and a call centre is
what adds it.

**What is actually true.** The Department object carries `hold_queue` and `routing_options` too. The
line between them is narrower and more specific than we said. What a call centre actually adds:

- caller position and estimated-wait announcements
- queue callback, with the key that requests it
- stay-in-queue-after-closing
- **wrap-up time** (`max_wrap_up_seconds`)
- **service-level alerts aimed at supervisors** (`alerts`)
- **per-operator skill level**, with its own endpoint
- and it **consumes a licence**

**Change.** Rewrite the §5 comparison table with that list. The headline — *departments for small
teams, call centres for teams managed as a queue* — survives. The detail was wrong.

### 3.4 CORRECTION — international dialling is a **person** setting

**We implied** it is a company/office rule (spec §3.1 uses it as the example of a company rule
cascading down).

**What is actually true.** `international_dialing_enabled` is a field **on the user object**.

**And this matches our own system.** Our board recorded that `international_calling` is *the only
per-person key the switch reads*, on 11 rows. We had the evidence and did not connect it.

**Change.** Keep the cascade example — a company *restriction* genuinely does cascade — but say
plainly that the enablement flag lives on the person. This matters for item C5: international
dialling is a good test case for "per feature, not global", because it is a feature where the
**person** level is the one that carries the value.

### 3.5 CORRECTION — a room can be an operator, which closes an open question

**What was open.** The handover register recorded one item as UNRESOLVED: *whether a room phone can
be a queue operator* — the database needed credentials that team did not have.

**What is actually true, for offices at least.** The office-operators endpoint returns **two**
arrays: `users` *and* `rooms` — *"a list of rooms that can currently act as operators for this
group."*

**What is still open.** I could not load the call-centre operators endpoint — it returned 404 to
four different URL spellings while the office one loaded cleanly, so this is a documentation-site
problem, not evidence of absence. **Do not record "rooms cannot be call-centre operators" from
this.** It is unproven either way, and a 404 is not a zero.

---

## 4. How their permission logic actually works, end to end

Three separate mechanisms, and keeping them separate is the point.

```
   ┌─ 1. AM I AN ADMIN, AND OF WHAT? ──────────────────────────────┐
   │                                                                │
   │   is_super_admin ──────────────────► this one company, entire  │
   │   is_admin + admin_office_ids[] ───────────► these offices     │
   │                                                                │
   │   Answers: may this person administer this OBJECT at all?      │
   └────────────────────────────────────────────────────────────────┘
                              │
   ┌─ 2. WHAT AM I INSIDE THIS GROUP? ─────────────────────────────┐
   │                                                                │
   │   group_details[] = { group_id, group_type, role }             │
   │   role ∈ admin | operator | supervisor | null                  │
   │                                                                │
   │   Answers: may this person administer, answer for, or watch    │
   │            over THIS PARTICULAR department or call centre?     │
   └────────────────────────────────────────────────────────────────┘
                              │
   ┌─ 3. WHICH SETTINGS MAY I CHANGE? ─────────────────────────────┐
   │                                                                │
   │   User-settings policy, set at company / office / user.        │
   │   USER beats OFFICE beats COMPANY.                             │
   │   Anything not selected is made READ-ONLY — that is the lock.  │
   │                                                                │
   │   Answers: may this person change this FIELD on this screen?   │
   └────────────────────────────────────────────────────────────────┘
```

**Note what is *not* here.** There is no single permission tree deciding everything. "Am I an
admin", "what am I in this group" and "which settings may I change" are three different questions
answered by three different mechanisms. **Our system tries to answer all three from one permission
tree**, which is why our scope enforcement keeps landing in the wrong layer.

**Two things worth knowing about mechanism 3 before anyone builds C5:**

- The lock is expressed as *"making unselected settings read-only to prevent unauthorized
  changes."* That is the **lock half only**, exactly as R-2 says. It confirms our model.
- It is a **premium, early-adopter feature** on their top plans, not baseline behaviour. So we are
  not behind the market by lacking it — we would be ahead of most of it by shipping it properly.

**A discrepancy to resolve, not to paper over.** Our earlier research recorded *15 settings across
3 levels*. The current source says *10 permission sets*. One of those is out of date and I do not
know which. **Whoever builds C5 should count them from the source, not from either document.**

---

## 5. What our spec got right, confirmed by the schema

So nobody re-opens settled questions:

| Our spec said | The schema confirms |
|---|---|
| Company → Office → User, most specific wins | **Yes**, explicitly, for user-settings policies |
| An office is a place *and* a rulebook — keep them fused | **Yes.** One object holds address, hours, numbers and routing |
| Do not build divisions in version one | **Yes** — there is no division-like object anywhere in their model |
| A person belongs to exactly one office | **Yes.** `office_id`, singular |
| A person may belong to many groups | **Yes.** `group_details` is an array |
| Keep licence separate from role | **Yes.** `license` is its own enum field |
| Split Departments from Contact Centres | **Yes.** Two different object types with different schemas |
| Ring groups = Departments, call queues = Contact Centres | **Yes**, structurally identical mapping |
| Default / Lock / Required-value are different instructions | **Consistent.** Their read-only mechanism is the lock half only |
| Only a Company Admin may grant Company Admin | **Yes**, stated in their help material |
| Emergency address belongs to the office | **Yes.** `e911_address` is an office field |
| A default office is needed | **Yes.** `is_primary_office` |

---

## 6. What to change, as a work list

| # | Change | Where | Size |
|---|---|---|---|
| **X1** | **Re-scope C1 before anybody starts it.** Two admin booleans, an office-id array, and a `role` enum on group membership — not seven distinct role-table rows | Spec §4, item C1 | Half a day of design, and it *removes* build work |
| **X2** | Correct Regional Admin: an array of office ids, not a distinct type | Spec §4 row 2, open question 2 | Text only |
| **X3** | Record the access-policy / settings-policy distinction and close the open contradiction | Spec §3.1, handover register §6 | Text only |
| **X4** | Rewrite the Department vs Contact Centre table with the real differences | Spec §5 | Text only |
| **X5** | Say that international dialling is enabled per person | Spec §3.1, item C5 | Text only |
| **X6** | Record that rooms can be operators of an office, and that the call-centre case is still unproven | Spec §10.8, handover register | Text only |
| **X7** | **Copy the open-hours / closed-hours split** — two routing configurations on one object. This is the highest-value structural idea in this document and it is not in our spec at all | New item. Suggest **C13** | Real work. Worth it |
| **X8** | Count the user-settings permission sets from the source before building C5 | Item C5 | An hour |

---

## 7. Honesty statement

**What I read myself, on 21 September 2026:** the reference platform's public API reference and
OpenAPI schema for the office, user, department and call-centre objects, and its office-operators
endpoint. These loaded cleanly and returned structured field lists. Everything in §1, §2 and §5 is
from that source.

**What I could not read.** The help centre returns **403** to automated retrieval, as it did for the
team on 20 September. The admin-type descriptions in §3.1 and the settings-policy precedence in
§3.2 and §4 come from **search-result extracts of those pages**, not from the pages themselves.
They are consistent with the schema and with each other, but they are second-hand. **Treat §3.2 and
§4 as strong inference; treat §1, §2 and §5 as read from the contract.**

**What returned 404 and is therefore unproven either way:** the call-centre operators endpoint, at
four URL spellings, while the office equivalent loaded. That is a documentation-site fault. It is
not evidence that rooms cannot be call-centre operators, and must not be recorded as one.

**What I did not do:** touch any live system, or verify any of this against our own database.
Nothing here is CONFIRMED.

---

## 8. Sources — INTERNAL ONLY

**Do not copy this section into the product, the code, a comment, a commit message, a branch name,
or anything a customer or a prospect sees.** It exists so the next person can check my work.

Read in full, 21 September 2026, HTTP 200:

- `https://developers.dialpad.com/reference/officesget` — Office schema
- `https://developers.dialpad.com/reference/usersget` — User schema, `admin_office_ids`, `group_details`, `license`
- `https://developers.dialpad.com/reference/departmentsget` — Department schema
- `https://developers.dialpad.com/reference/callcentersget` — Call Centre schema, hold queue, wrap-up, alerts
- `https://developers.dialpad.com/reference/officesoperatorsget` — operators return `users` **and** `rooms`; `role` enum = admin, operator, supervisor, null
- `https://developers.dialpad.com/docs/access-control-policies` — targets company, office, callcenter; 18 permission sets

Returned HTTP 403 to automated retrieval; used via search extracts only:

- `https://help.dialpad.com/docs/admin-types-in-dialpad`
- `https://help.dialpad.com/docs/user-settings-policies`
- `https://help.dialpad.com/docs/add-remove-user-permissions`

Returned HTTP 404 at four spellings while a sibling loaded — a site fault, not an absence:

- `…/reference/callcentersoperatorsget`, `…/callcentersoperatorspost`, `…/callcenteroperatorsget`, `…/callcenteroperatorspost`

Prior internal research, unchanged and still valid: `docs/company-structure-reference/`,
`docs/people-roles-audit-2026-09-09/`.
