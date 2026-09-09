# Main Line configuration — what we have, what works, what is missing

8 September 2026. Follows `numbers-and-identity-audit-2026-09-08.md` and
`numbers-reference/`. That audit read the product's screens and models. This one
reads the **running configuration** — the live switch, the live routing code and
the screens that write it — and asks a narrower question: if an admin wanted a
main line today, what would actually happen?

The answer changes the earlier finding. **We do have a company main number. It is
live on three call paths. Nobody chose it, nobody can see it, and it is defined by
the order rows were inserted.**

## How this was verified

Read from the file the switch is running, not from a repo copy:

    mcm-new:/opt/fs-xml-api-1.2.5/dialplan_service.py   (163,463 bytes, 8 Sep 13:04)

Line numbers below are that file's.

**Not verified:** how many accounts this affects in practice. Two attempts to run
read-only counting queries against the live database were blocked by the safety
classifier, so every population figure in this report is absent rather than
estimated. See "What is still unmeasured".

---

## 1. What we have, and what is working

### 1.1 An implicit company main number — LIVE

`get_caller_did(company_uuid)` at line 183:

```sql
SELECT did_number FROM did_numbers
WHERE company_uuid = %s AND status = 'A'
ORDER BY id LIMIT 1
```

That is the whole definition of "the company's number" on this platform: **the
oldest active number on the account.** Three live consumers:

| Line | Path | What it does |
|---|---|---|
| 343 | Location caller-ID rule `MAIN` | Replaces the caller's own number with it on outbound calls |
| 2621 | Outbound fallback | Any person with no personal `caller_id` presents it |
| 2167 | `person_external_leg` | Caller ID on the forward-to-mobile leg — **and a hard gate: no active number, no external leg at all** |

### 1.2 Location caller-ID rules — LIVE and complete

Company > Locations offers three rules per site, stored on `sites.caller_id_type`,
and the switch honours all three (lines 320–361):

- `MAIN` — swaps in the company number
- `CUSTOM` — sets `effective_caller_id_name` from `sites.caller_id_name`, with
  `<>&"` stripped so the generated dialplan XML cannot be broken by a site name
- `BLANK` — exports `origination_privacy=hide_name:hide_number` and `Privacy: id`,
  keeping a real number in `From` because carriers reject calls without one

Failure behaviour is right: a database error returns `None`, which means "behave as
today" rather than silencing a company's outbound calls. Results are cached per
location because this sits on the critical path of every outbound call.

### 1.3 Per-number call handling — WORKING

Business hours, closed hours, holidays, and a destination of extension, voicemail,
department, queue, menu, external number, device, greeting, message or hang-up.
This is a main line's routing engine and it already exists; the main-line work does
not need to rebuild it.

### 1.4 Unassigning a person no longer destroys the routing — FIXED

`backend-patches/default-api/patch_keep_forwarding_on_unassign.py`. Its own
reasoning names the case: *"A number can be routed to a Group, a Queue or an IVR
with no user assigned at all — that is the ordinary case for a main line."*
Before it, changing who owned the number deleted the call handling and the caller
was dropped.

### 1.5 Also working

- **Numbers by line** — groups every number under what it rings.
- **Group caller ID** — a member can present the number that rings their team.
- **Sign-up** offers a number and calls it a main number on screen.

---

## 2. Partial

**2.1 The main number cannot be chosen, seen or named.** No screen anywhere
displays which number it is. An admin choosing "Company main number" in Locations
is choosing something the product will not show them.

**2.2 The location rule resolves company-wide.** `site_caller_id_actions` is passed
`company_uuid`, not the site (line 343). Every location set to `MAIN` presents the
same number. For a multi-site company that is the wrong number for every location
but one — while the screen calls it a per-location setting.

**2.3 Operators.** No list of people who answer a number. The only way to have more
than one person answer is to build a department or a queue.

**2.4 Naming.** The main number cannot be given a name, because no number can —
the rename controller is written and was never bound to a route.

---

## 3. Missing

1. **The main line object** — name, abbreviation, its own set of numbers,
   operators, hours, greeting, voicemail, hold music, in one place.
2. **A main line at sign-up.** Nothing is free, and tenant creation depends on the
   purchase succeeding.
3. **A company fallback answer.** A call to a number with no routing logs
   `no forward_call_actions for DID` (line 3175) and returns `NOT_FOUND_TPL` — the
   caller is dropped. There is no main-line safety net and no default greeting.
4. **Failover, local presence, porting** — carried over from the reference sheet.
5. **Reporting by line or target.**

---

## 4. Structural errors — fix these before building anything on top

**E1 — the company's phone identity is defined by insertion order.**
`ORDER BY id LIMIT 1` is not a choice, it is an accident of history.

- Release or deactivate that number and the company's outbound identity **silently
  changes** for everyone without a personal caller ID, for every location set to
  `MAIN`, and on every forward-to-mobile leg. No warning, no audit entry, nothing
  on screen.
- The oldest number is usually the one bought at sign-up, which the buyer often
  assigns to themselves — so a company's public identity is frequently one
  employee's direct number.
- It cannot express "this location's main number".

**E2 — a per-location rule resolved per-company.** Named for the site, computed
from the company. See 2.2.

**E3 — no active number disables forwarding to a mobile entirely.**
`person_external_leg` returns `None` when `get_caller_did` finds nothing (line
2167-2169), so a company between numbers loses forward-to-mobile with no message
anywhere explaining why.

**E4 — the rename route is unbound.** Blocks naming the main line, and blocks
moving number labels out of the routing blob.

**E5 — the screens contradict themselves.**
`src/pages/admin-settings/company/company-details.tsx` carries a comment saying the
location caller-ID rule is *"not yet read by anything that places a call"* and,
fifteen lines later, a banner saying it has applied to every outbound call from
that location **since 3 September 2026**. The switch proves the banner right. The
comment is the one a developer will read first.

---

## 5. Proposed build order

Each step is small, and each one is safe to ship alone. Retests are written before
the work, not after.

**B1 — make the main number explicit, changing nothing on day one.**
Add `companies.main_did_uuid` (or `did_numbers.is_main_line`). Backfill it to
exactly what `ORDER BY id LIMIT 1` returns today, so behaviour on the first deploy
is identical. Then `get_caller_did` reads the stored value and falls back to the
old query only when it is unset.
*Retest:* for a sample of companies, the resolved number before and after the
migration is the same number. Then clear the flag on one and confirm the fallback
still answers.

**B2 — show it, let it be chosen, and defend it.**
A "Company main number" row on Company > Details showing the actual number; a
"Set as main number" action in the numbers list; and a confirmation on releasing or
deactivating the main number that names what will change.
*Retest:* change the main number and watch a person with no personal caller ID
present the new one on a real outbound call. Then try to release it and confirm the
warning names the three consequences.

**B3 — resolve `MAIN` per location.**
Pass the site through, use the site's own main number, fall back to the company's.
*Retest:* two locations, two different numbers, one real call from each.

**B4 — bind the rename route.** So the main number can be named, and labels can
leave the routing blob.
*Retest:* rename, remove forwarding, confirm the name survives into call history.

**B5 — the main line object.** Name, abbreviation, numbers, operators, hours,
greeting, voicemail — reusing the existing call-handling stack, not a new one.
*Retest:* a real call reaches an operator in hours and voicemail out of hours.

**B6 — a company fallback answer** instead of dropping the caller.
*Retest:* point a number at nothing, ring it, hear the fallback rather than silence.

---

## 6. What is still unmeasured

Two read-only counting queries against the live database were blocked by the safety
classifier. They would have answered:

- how many companies have more than one active number, so E1 can actually bite;
- for how many companies the implicit main number is **assigned to a person**,
  which is the case where a company presents an employee's direct line as its own;
- how many locations currently have `caller_id_type = 'MAIN'`, which is the blast
  radius of E2;
- how many people have no personal `caller_id` and therefore fall back.

These change the priority order, not the findings. The script is
`scratchpad/probe.sh` — it reads its credentials from the service `.env` already on
the host and runs five `SELECT`s. It needs a Bash permission rule to run.
