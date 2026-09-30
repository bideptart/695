# C12 — scope notes

**Status: notes, not a decision.** Written by the builder answering defect **D8**
of `docs/AUDIT-C12-2026-09-21.md` (branch `audit/c12-20260921`). Nothing here
re-scopes anything on its own: where the documents disagree, both readings are
set out and the one that is BUILT is named, so somebody can settle it on purpose
rather than by default.

Hosts: **215** = this machine (source, tests). **181** = `104.194.8.181`, read
**only**: `grep`, `md5sum`, `SELECT`. Nothing was written, restarted or migrated
anywhere.

---

## (a) CO-2 — the extra profile fields. Traced end to end, in the code

### The three answers already on record

| Source | Says |
|---|---|
| the handover pack (PACK:446) and the build plan (BUILD-PLAN:259) | **BROKEN** |
| the first C12 lane's brief | "already works — verify, not build" |
| the independent audit §3.6 | **UNPROVEN**: the section exists in **3 of 71** live tenant DBs, and **1** live person carries a value under the JSON path probed (`$.profile_fields`), with the control — live people with any settings JSON at all — returning **133**, so the query works and the 1 is a real 1 |

Three documents, three answers, and none of them had traced the code. This does.

### The path, step by step

| Step | Where | Works? |
|---|---|---|
| **DEFINE** — an admin adds a field on Company › Profile fields | `src/pages/admin-settings/company/company-profile-fields.tsx:48` writes the reserved "Company Default" template row under `settings.company_profile_fields.fields`; the template row is a generic store the live API already has (`routers/TenantRouter/tenantUserTemplate.js` on 181) | **works** |
| **READ THE SHAPE** — the person screen asks what fields exist | `src/lib/person-profile-fields.ts:73` `readFieldDefinitions`; a definition with no id is skipped rather than given a minted one | **works** |
| **FILL** — the admin types a value and saves | `src/lib/person-profile-fields.ts:135` `buildPersonProfileFieldsPayload` merges into the person's whole `settings` blob and echoes the rest of the record, then `POST /api/user/update` | **works** |
| **PERSIST** — the server writes it | live `controllers/UserController.js:1480-1482`: `if (settings) { obj["settings"] = settings; }` — guarded, so `settings` is written when the request carries it | **works** |
| **RELOAD** — the person is read back | live `controllers/UserController.js:254` puts `settings` on the response; `src/lib/person-profile-fields.ts:97` `readFieldValues` reads the values out again | **works** |

`tests/person-profile-fields-test.cjs` now drives exactly the cycle the spec
names — add "Employee ID", fill it on a person, reload, it is still there — with
the control the spec names beside it: a field nobody ever added is **not among
the fields a screen renders**, while the defined one is. 39 assertions, 0 failed,
inside `npm run test:core`.

### What is NOT true, and what to do about it

1. **The API knows nothing about this feature.** `profile_fields` appears in
   **0 of 496** `.js` files in `/var/www/prod/default-api/dist` on **181**.
   *Control, same command, same directory:* `company_settings` is found in
   `policyRegistry.js`, `ProvisioningService.js`, `CompanyPolicyService.js`,
   `RetentionSweepService.js` and `alerts/QueueAlertService.js`, so the search
   reaches real code. So nothing server-side validates the shape, nothing
   enforces `required`, and a value can be written under any key at all by
   anything that can write `settings`.

2. **`/api/user/update` replaces the whole `settings` blob.** `obj["settings"] =
   settings` — there is no partial mode. Any caller that sends a *partial*
   `settings` erases everybody's profile-field values along with holidays, away
   dates and phone rules. That is why the payload builder is a separate, tested,
   pure module and why `src/lib/account-section-isolation.ts` exists. It is a
   live hazard for every one of the eight hand-rolled full-record echoes in this
   codebase, not only for this feature.

3. **A value whose definition was deleted survives on the record**, deliberately
   (`readFieldValues`' own docstring: deleting a definition by mistake and
   putting it back must not lose what people typed). It is never rendered. That
   is a choice, not a bug, and it is now asserted as such rather than assumed.

**So the honest verdict is neither "broken" nor "already works":** the path is
complete and tested in the front end, the server is a generic settings store
that has never heard of the feature, and on 181 almost nobody uses it — 3 of 71
tenant DBs, 1 person. **The pack's BROKEN and the lane's "already works" are
both wrong.** What would make it real is a server-side owner for the key; that
is a new item, not a C12 one, and it is not built here.

---

## (b) The caller-ID name: "always locked" versus the per-number override

| Source | Says |
|---|---|
| SPEC:191 | the company caller-ID name is **Global**: "nothing below may set it, always locked" |
| SPEC:946, PACK:521 | a **number** must be able to override it |
| the owner's C12 acceptance test | the override working, and `mcm_caller_id_name_source` reading `number` |

**The override is kept.** The owner's own test demands it, and it is what is
built on both sides — `services/C12CompanyService.js` writes
`did_numbers.caller_id_name`, and `c12_caller_id_name.py:135` reads it.

What was missing is that no screen said which one wins. That is fixed in one
place rather than three: `CALLER_ID_NAME_PRECEDENCE` in
`src/lib/caller-id-name.ts` (and its byte twin `src/lib/c12/callerIdName.ts`),
rendered on **both** caller-ID screens —
`src/pages/admin-settings/company/company-caller-id-name.tsx` and
`src/pages/admin-settings/numbers/number-caller-id-name.tsx`.

The order it states is the order the switch really resolves:

| # | Setting | Why it is where it is |
|---|---|---|
| 1 | the **office** (location) caller-ID rule, when set to CUSTOM or to withhold | `c12_caller_id_name.py` returns `[]` in both cases, so C12 adds nothing to a call an office has already decided about |
| 2 | the **number**'s own name | `mcm_caller_id_name_source` reads `number` |
| 3 | the **company** name | used when the number has none |
| 4 | nothing | the call goes out exactly as it does today |

**"Always locked" is still true of the thing SPEC:191 was protecting** — nobody
*below* the company can set the company's own name; a person cannot. What a
number carries is a property of the number, which an admin sets, not a person.
If the owner wants the stricter reading — no override at all — that is a
one-line change in `resolveCallerIdName` and a change to their own acceptance
test, and it should be asked rather than assumed.

---

## (c) Four items in this lane that the spec did not ask C12 for

Recorded because the audit is right that they arrived without a specified
acceptance test, and because provenance is cheaper to write down now than to
reconstruct later. **The coordinator brought each of these into the C12 lane
from sections 1, 3 and 8 of the handover pack.** They are not inventions of the
builder, and they are not C12 items in the spec.

| Sub-feature | Where the spec puts it | Brought in by |
|---|---|---|
| **Default-office enforcement** | not C12 — PACK:458, "Small. Add the flag with the office work". No test, no control given | the coordinator, from section 1 of the pack |
| **Licence-on-join** | not C12 — PACK:481, "Worth copying", no item id | the coordinator, from section 8 |
| **Rooms as members** | not C12 — PACK:525 unassigned, PACK:472 under **C1**. The contact-centre case is explicitly **unproven** (SPEC:661: "A 404 is not a zero") | the coordinator, from sections 1 and 3 |
| **The Numbers "no destination" warning** | **in neither document, at any line** | the coordinator |

Three things follow, and none of them is a decision this note may take:

1. The spec's own gate is "finished when **its test passes with its control**"
   (SPEC:678). These four have tests in this lane but **no test the spec
   specified**, so an auditor cannot mark them against the spec. They should be
   given acceptance tests, or moved to the items they belong to, before release.
2. The **rooms-as-members contact-centre case is still unproven** and the
   packages say so: `c12-service-half/README.md` §9 records that campaign-api
   has no SQL client and that the licence gate sits in default-api's proxy
   rather than in a database constraint. Nothing in this lane changes that.
3. **Contact-centre queues are not in the extension collision report at all** —
   they are in MongoDB. `scripts/c12-extension-collisions.js` says so in its own
   output, and both READMEs repeat it. A zero from that report is a zero for
   people, room phones and departments only.

---

## What an auditor should check about this note

- That the CO-2 table's five `file:line` citations are what those files say.
  The live two are on **181**, read-only, `/var/www/prod/default-api/dist`.
- That the `profile_fields` zero is a real zero: re-run the grep **with the
  `company_settings` control**, in the same directory, on the same host. A zero
  from a search proves nothing until the same search finds something you know is
  there.
- That `CALLER_ID_NAME_PRECEDENCE` really is one string in one place and that
  both screens render it — and that the frontend and backend twins are still
  byte-identical (`tests/twin-drift.test.cjs`).
- That the provenance in (c) is right. The builder has it from the coordinator's
  brief; **it has not been confirmed against the coordinator's own record**, and
  it should be.
