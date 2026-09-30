# Part 6 — Company structure, roles, permissions and the contact-centre model

**Team profile:** Full-stack with a security-minded lead, 2–3 people
**Starts:** Day 1. **Feature freeze:** Day 5.
**Parts 5 and 10 depend on this team's role model.** Publish it by Day 2.

The nine ground rules in section 6 of `docs/LAUNCH-PLAN-2026-10-01.md` apply to
every item. Read `docs/roles-templates-and-locks.md`,
`docs/people-and-teams-sheet.md` and `docs/company-settings-review.md` first.

---

## The goal in one sentence

A company can describe its real shape — head office, branches, departments,
contact centres — give each person exactly the access their job needs, and the
system actually enforces it.

---

## The rules this area is built to, already researched

These were settled on 20 September against the reference product's own
documentation. **Do not re-derive them and do not re-argue them.** They are
written in full in `docs/PROGRAM-BOARD.md` under "THE REFERENCE MODEL GOVERNS".

**R-1. Settings cascade: Company → Office → User. Most specific wins.**

**R-2. Default, Lock and Required-value are three different instructions**, and
conflating them produces a control that does not do what the admin thinks:

| Instruction | Means | Does **not** mean |
|---|---|---|
| Default | use this unless an allowed exception exists | anyone is prevented from changing it |
| Lock | the person cannot change this | any particular value is in force |
| Required value | this setting must be ON | exceptions are prevented |

**A lock does not assert a value — it freezes whatever is in force.** An admin
who wants everyone recorded needs *two* instructions: a value at company or
office level, **and** a lock. A lock with no value behind it freezes each person
on whatever they already hold. **Model and test that case explicitly.** It is the
one admins are most surprised by.

**R-2b. Precedence is per feature, not global.** User-level permission policies
assigned by an administrator can override office and company policy, and the
rules differ by feature. In your report, say which features you **verified** and
which you **assumed**. An assumption presented as a finding is the specific
failure this project keeps making.

**R-3. Seven roles.** Company Admin · Regional Admin (multiple offices, not all —
a distinct access type, not an office admin with several offices) · Office Admin
· Department Admin · **Contact Center Admin** · Supervisor · User.

Only a Company Admin may grant Company Admin. That is **already enforced** in
`decideRoleChange` — do not rebuild it.

**R-4. Departments and Contact Centres are different things.** Departments suit
smaller operations; contact centres add call monitoring and advanced analytics.
**Supervisor and Contact Center Admin both hang off the contact-centre side.**
Unified already has both underneath — **ring groups** and **call queues**. Split
them in the model; do not merge them into one "Groups" concept.

---

## What exists today — measured, not assumed

**The contact-centre structure exists.** This was reported missing and the report
was wrong — the fourth naming/shape false negative on this project. It is not a
MySQL `call_queues` table and not a static `callcenter.conf.xml`; it lives in
**MongoDB queue collections** and in API models, and the FreeSWITCH config is
**generated from a template**, which is exactly why no static file exists.

Verified on both hosts: `QueueModel`, `QueueAgentModel`, `QueueMemberModel`,
`QueueTierModel` and `QueueMembershipService` are all deployed under
`default-api/dist` on 181; `/call-queue/*` routes are live (control: an invented
prefix → 0 hits); `callcenter` appears **57 times** in the running
`fs-configuration-manager` binary (control: `ivr.conf` → 2); and
`fs-configuration-api/templates/callcenter.conf.xml` exists on 215 beside
`ivr.conf.xml`. `campaign-api` carries matching queue models.

**So this is an authorisation and scoping job, not a new data model, and
0 people need backfilling.**

**The permission data cannot express the role model.** This is the core problem:

| Fact | Evidence |
|---|---|
| The `roles` table holds **4 rows, all `company_uuid = 'PREDEFINED'`** — one shared set every company uses | Read from 181 |
| **AGENT, MANAGER and SUB-ADMIN are byte-identical.** ADMIN differs from MANAGER in **2 leaves** | Same |
| Per-company variation lives in `custom_roles` (**16 rows**) and `role_features` (**51 rows**), not in `roles` | Same |
| An earlier "17 of 82 companies" framing was **misleading and is corrected**: this is not a property of 17 companies, it is one shared definition affecting all of them | Board, parity corrections |
| **Enforcing report-mode guards cannot work until the shared trees are migrated** | Board |
| Custom roles have a **ceiling of 50** | Lane C |

**Admin scope** — scoping an administrator to one location — is board row
**P1-4**. An earlier claim that it has no persistence anywhere was **withdrawn as
an error**: the scope *is* stored. Whether it is *enforced* is the open question.
`backend-patches/admin-scope/` exists.

**Office Policy is a whole screen almost nothing has ever used.** It is built,
deployed and reachable at `locations/:locationId/policies`, covering six policy
sections. It **is** linked — two links, one in the deployed production chunk; an
earlier "unreachable" was wrong. But:

- `site_policy_sections` has `AUTO_INCREMENT=4` on **0 rows**. A raw scan of the
  MySQL binlogs on 181 — which reach back past the table's own `CREATE` — found
  **zero row events for it, ever**. Controls: `company_profile_history` shows
  exactly its three INSERT events, and a deliberate proof row appeared as one
  INSERT plus one DELETE. So those three allocated ids are **three save
  transactions that rolled back — the saves FAILED.**
- The office branch has **never executed**: `operational-hours policy resolved`
  **0** and `display-number policy resolved` **0** over 14 days and 282,749 log
  lines, against a control of **130,192**.

**A fix was deployed. A successful save after that fix has never been tested.**
That test is item C4 below and it is a one-hour job with enormous value.

**Main Line is PARTIAL and must not be read as finished.** Ownership rules,
location-then-company resolution and 55 assertions are built and wired into
`test:core`. **Not built:** the `main_lines` table (DDL written, never run), the
`/api/main-line/*` routes, the deletion guard, and the screen.

**And there is a live data-loss bug underneath it.** Deleting a person runs
`DIDNumber.update({user_uuid:null, type:"P", forward_call_actions:null,
settings:null})` at `UserController.js:820`, which nulls the number's **entire**
routing record — hours, holidays, greeting, hold music, voicemail, recording
rules and destination. **35 of 47 live numbers carry a `user_uuid`.** Four of the
five companies that declared a main number declared one belonging to a person,
three of them to their own ADMIN on extension 1000. `removalRouting.ts` was
written to prevent exactly this and **excludes the very numbers it was meant to
protect**, because it runs after the blanket update has already nulled them.

---

## Items to build

| ID | What is wrong today | What to build | Where | The test that proves it |
|---|---|---|---|---|
| **C1** | One shared `roles` definition for all companies; three roles byte-identical | Migrate to per-company role trees, seeded from the predefined set, then make the seven roles of R-3 distinct. **This gates C2 and C5** | `default-api`, `roles`/`custom_roles`/`role_features` | Two companies' role trees can differ. Control: today they cannot — all 4 rows are `PREDEFINED`. Then AGENT and MANAGER differ in at least one leaf that changes behaviour. |
| **C2** | Supervisor and Contact Center Admin are not proven to be scoped correctly | Audit and build the attachment of Supervisor and Contact Center Admin to **queue membership, monitoring, analytics, recordings, agent availability and administrative controls**. 8 live files already implement the behaviour | `default-api`, `campaign-api` | A Supervisor of queue A gets **403** on queue B's monitoring, analytics and recordings. Control: queue A returns 200, and a Contact Center Admin gets both. |
| **C3** | Admin scope is stored but enforcement is unproven | Prove whether a location-scoped admin is actually confined. If not, enforce it server-side | `backend-patches/admin-scope/`, `default-api` | A location-scoped admin calling an API for a different location gets **403**. Control: their own location returns 200. **Enforce in the API, not the screen.** |
| **C4** | Office Policy has never successfully saved, ever | Test a save through the deployed fix, end to end, and fix whatever is still wrong | `locations/:locationId/policies` | A save produces a row in `site_policy_sections` **that survives** (control: the binlog shows an INSERT with no rollback), and the switch log shows `operational-hours policy resolved` **at least once** — today it is 0 over 282,749 lines. |
| **C5** | Lock, default and required value are conflated | Implement the three instructions of R-2 as three separate things, per feature, with the cascade of R-1. **Include the lock-with-no-value case** | `default-api`, company/office/user settings | For one named feature: a company value with no lock is overridable by a user; a lock with a value is not; a lock with no value freezes each person on what they hold. Three tests, three results. |
| **C6** | Departments and contact centres are merged in the product's language | Split them in the UI and the model. Ring groups = Departments. Call queues = Contact Centres. Supervisor appears only on the contact-centre side | `src/pages/departments/`, `src/pages/admin-settings/phone-systems/call-queue/` | A Supervisor role cannot be assigned to a Department. Control: it can be assigned to a Contact Centre. |
| **C7** | Deleting a person destroys a number's entire routing record | Guard the assignment at `UserController.js:820` so it nulls **only** ownership, never routing. Fix `removalRouting.ts` so it runs **before** the blanket update, not after | `UserController.js:820`, `removalRouting.ts` | Delete a user who owns a number in a **disposable test company named in advance**; the number keeps its hours, greeting, voicemail and destination. Control: the same flow today loses all of them. |
| **C8** | Main Line is half-built and could be mistaken for finished | Either finish it — run the `main_lines` DDL, implement `/api/main-line/*`, add the deletion guard and the screen — or **label the branch PARTIAL and leave it out of the release**. My recommendation: **leave it out of version one**, because C7 removes the data-loss risk that made it urgent | — | Either an end-to-end main-line call, or a written decision to defer plus proof the branch is not in the release. |
| **C9** | The audit trail records successes only | `AuditTrail.js:49` returns early outside 2xx and `company_audit_logs` has **no outcome column** (control: 13 columns). Add the column and record failures | `AuditTrail.js` | A refused action appears in the audit log with a failure outcome. Control: today the one audited read logged **0** rows against **661** 302-redirects. |

---

## Must land by Day 5

C1, C2, C3, C7. **C1 first — C2 and C5 cannot be right until it lands.**
C7 is a live data-loss bug and is cheap.

## Must land by Day 9

C4, C5, C6, C9. C8 is a decision.

---

## What this team must NOT do

- **Do not rebuild the contact-centre data model.** It exists, in MongoDB and
  the API models, and is deployed on both hosts. Rebuilding it would waste the
  whole ten days.
- **Do not rebuild `decideRoleChange`.** "Only a Company Admin may grant Company
  Admin" is already enforced there.
- **Do not change "apply to everyone".** Applying a setting without locking it
  reaches only people who never chose for themselves. The owner has confirmed
  that is correct and stays — it matches the reference product. Lane B has three
  tests protecting this behaviour. **Leave them alone.** What is missing is the
  *lock*, which is C5.
- **Do not remove an honesty label** from a screen before an independent auditor
  confirms the behaviour, and never in the same change as the fix.
- Do not touch billing permissions — that is Part 3, item S7.
- Never write the reference product's name into the product, a comment or a
  branch name.

## What I did not verify

Nothing here was re-tested by me today. R-1 to R-5 are quoted from research done
on 20 September against the reference product's published documentation; the
researcher's own note says the role list **has been wrong twice** and should be
treated as a starting point to verify, not an authority. The database counts (4
roles, 16 custom roles, 51 role features, 35 of 47 numbers) were read from 181 by
others on 20 September. Re-read them with a control before you migrate anything.
