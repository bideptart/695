# Lane L — roles, permissions, admin scope and the contact-centre authorisation

**Work order items 2 and 8.** They are one lane because they are one question:
what may each role do, where, and what must it be blocked from.

**Builder:** Security Engineer.
**Branch:** `security/lane-l-roles-contact-center-20260920`, based on
`security/lane-g-role-model-20260920` (which already carries Lane C, `ae29c53`).
**Date:** 20 September 2026.
**Status: CLAIMED.** Nothing here is CONFIRMED — that is the Auditor's word.
**Nothing was deployed. Nothing was written to 104.194.8.181. No migration was
run. No call was made. No attack was fired.**

**Every host is named.** Runtime, database and route evidence is from
**`104.194.8.181`**, hostname confirmed `reliablesite`, running
`node /var/www/prod/default-api/dist/app.js` as **pid 3205044**, started
**Sun 20 Sep 2026 07:46:18 UTC**; campaign-api as **pid 3136907** started
06:41:19; socket-api as **pid 4109911**; esl-manager as **pid 292658**. Build and
test evidence is from **`134.119.214.215`**. **Nothing came from
`142.93.121.121`**, which the platform map records as retired.

---

## In plain English, first

Think of a contact centre as a team that answers the phone together. A
supervisor watches that team. An administrator sets it up.

We looked at whether the software actually checks who is allowed to do what to
a contact centre. It mostly does not.

There are twenty-five ways for the website to ask the server about a contact
centre. **Two of them check whether you are allowed. Two more pretend to check
and let everybody through. The other twenty-one only check that you are signed
in.**

The worst one is not in that list at all, because it does not go through the
normal door. Listening to somebody's live phone call, whispering to them while
they talk, joining the call, or taking it over — **none of those check who you
are beyond being signed in to the company.** The buttons are hidden in the
browser for people who should not have them, and hiding a button is not a lock.
Anyone who can open the developer tools on their own browser can do it.

The good news is that the software already gets this right in one place. The
part that controls starting and ending a shift is properly built, always on, and
double-checked by a second service. **We do not need to invent anything. We need
to copy that one pattern across the rest.**

One more thing worth saying plainly: **none of this crosses between companies.**
We checked. A person in one company cannot reach another company's calls,
queues or recordings. The problem is entirely inside a single company — one
colleague reaching another colleague's work.

---

## What is verified, what is inferred, what was not checked

Put first, because an assumption presented as a finding is the failure mode this
programme exists to catch.

| | |
|---|---|
| **Verified** | Everything about **this platform**. Every count carries a positive control that returned a non-zero answer and a negative control that returned zero. Every quotation was read from the running `dist` or the running bundle. |
| **Partly verified** | Everything about **the reference product**. See the box below — this matters and is not a formality. |
| **Not checked** | Whether `/api/media/*` scopes a recording to the caller's contact centre (board P0-5 proved tenant and permission, not queue). Whether `reports.agents.export` is wired to any route — searched, not found, and reported as unproven rather than absent. The Admin-scope **screen**: this lane read the server, not the UI. Whether MySQL accepts any of this — no migration was written and none was run. |

### ⚠️ The Dialpad sources are weaker than they look, and that is stated here rather than buried

**`help.dialpad.com` refused every direct fetch from this host: HTTP 403 to the
fetch tool and HTTP 403 to `curl` with a browser user-agent, on 20 September
2026.** The Dialpad wording quoted in this document therefore comes from
**search-engine extracts of those pages, not from opening them.**

That is a real limitation. It means: no page was read in context, so a sentence
could be a caption, a footnote, or about a different product tier. Anyone who
can open these pages should re-check them, and where they disagree with this
document, **the documentation wins and this document is wrong.**

The same limitation surfaced one concrete contradiction, recorded below as an
unresolved question rather than resolved by guesswork.

| Source | Accessed | Used for |
|---|---|---|
| `help.dialpad.com/docs/admin-permissions-in-dialpad` | 2026-09-20 (403, via extract) | The permission-type list |
| `help.dialpad.com/docs/admin-types-in-dialpad` | 2026-09-20 (403, via extract) | Company / Regional / Office admin |
| `help.dialpad.com/docs/working-as-a-contact-center-supervisor` | 2026-09-20 (403, via extract) | What a supervisor may do |
| `help.dialpad.com/docs/manage-a-contact-center` | 2026-09-20 (403, via extract) | Assigning admins and supervisors per contact centre |
| `help.dialpad.com/docs/real-time-contact-center-management` | 2026-09-20 (403, via extract) | Per-contact-centre scoping of live calls |
| `help.dialpad.com/docs/agent-state-behavior-change` | 2026-09-20 (403, via extract) | The grantable agent-status permission |
| `help.dialpad.com/docs/differences-between-departments-contact-centers` | 2026-09-20 (403, via extract) | Operators vs agents; departments vs contact centres |

---

## THE CORRECTION THIS LANE WAS BUILT ON — re-verified first-hand

Lane G concluded this platform has no contact-centre structure. **That was wrong
and is corrected on the board.** This lane did not take the correction on trust
either; it re-ran the checks.

Measured on 181, 20 Sep 2026:

| Probe | Result | Control |
|---|---|---|
| `dist/models/Queue*.js` | `QueueModel`, `QueueAgentModel`, `QueueMemberModel`, `QueueTierModel`, `QueueAlertEventModel` — **all present** | invented `ZzqqNotAModel.js` → absent |
| `dist/services/QueueMembershipService.js` | present | — |
| `dist/routers/callQueueRoute.js` | **25 live routes** | the commented-out previous generation in the same file was excluded — reading it as live would have produced a `/monitoring` route that does not exist |
| campaign-api `queue/*` endpoints | 27 distinct, incl. `queue/upsert`, `queue/member/state`, `queue/agent/duty` | `queue/upsert` → 2 (positive); `zzqqNotHere` → 0 (negative) |

**Why Lane G's zero was not proof.** It searched for a MySQL table named
`call_queues` and a static `callcenter.conf.xml`. The queues are in **MongoDB**
and the FreeSWITCH config is **generated from a template**. The control has to
be the right *shape*, not just the right string.

**And the reverse error was avoided here.** Lane G nearly reported an unguarded
people route as a live exposure and was saved by reading the handler. So this
lane read the handler too: `controllers/CallQueue/CallQueueControllerNew.js` is
a **pass-through proxy** to campaign-api. It forwards `request.auth` as identity
headers and makes no decision of its own. The first absence grep against it gave
0 for every role token — **and 0 for `company_uuid`, `req.auth` and `user_uuid`
as well**, so the controls failed and the absence was not claimed until the file
had been read line by line.

---

## THE HEADLINE — 🔴 a live exposure, flagged to the owner this session

**Live-call monitoring is enforced in the browser only.**

Listening to a colleague's live call, whispering to them, barging in, or taking
the call over has **no server-side role check anywhere on its path**. Any signed-in
person in a company can do it to any live call in that company.

This is the **same shape** as the recording-playback alarm (P0-5) and the
billing hole (Q-1): a control that exists on the screen and nowhere else. It is
reported the same session it was found, per the security lane's standing rule.

### The path, and where each check is and is not

```
browser  ── socket.io "call-monitor" ──▶  socket-api
                                            ├─ ensureVerifiedUser        ✅ authenticated
                                            ├─ domain + extension taken
                                            │  from the VERIFIED TOKEN,
                                            │  never from the browser     ✅ tenant-safe
                                            └─ role / permission / queue   ❌ NONE
                                                      │
                                       NATS "callcenter.monitor"
                                                      ▼
                                          esl-manager MonitorController
                                            ├─ proves the target channel's
                                            │  own X-Domain matches the
                                            │  caller's tenant, refuses a
                                            │  mismatch                    ✅ tenant-safe
                                            └─ role / permission / queue   ❌ NONE
```

### Evidence, with controls, on 181

`/var/www/prod/socket-api/dist/src/index.js`:

| Token | Count |
|---|---|
| `ensureVerifiedUser` | **4** (positive control — auth *is* checked here) |
| `supervisor_extension` | **5** (positive control — the monitoring code *is* in this file) |
| `SUPERVISOR` | **0** |
| `ADMIN` | **0** |
| `MANAGER` | **0** |
| `AGENT` | **0** |
| `permission` | **0** |
| `RequirePermission` | **0** |
| `role` | 4 — every one inside unrelated role-update forwarding routes, two of them commented out |
| `zzqqNotInHere` | **0** (negative control) |

The positive controls returned non-zero and the negative returned zero, so **the
absence discriminates**. This is the check Lane G's original search failed to
make.

`/opt/esl-manager/lib/index.js`, `MonitorController.monitorCall`, read in full:
it resolves the mode, requires a domain and a supervisor extension, finds the
target channel, then reads the channel's own `sip_h_X-Domain` and refuses when
it does not match the caller's domain — *"Monitor refused: tenant mismatch"*.
That is the whole of its authorisation. `SUPERVISOR` 0, `ADMIN` 0, `AGENT` 0,
`permission` 0 in that file, against positive controls `monitor` 22,
`eavesdrop` 10, `role` 25 and a negative control of 0.

### And the browser gate does not even hide it from an agent

Read from `mycountrymobile_db` on 181. All four PREDEFINED `roles` rows carry an
**identical** monitoring subtree:

```json
{ "access": { "ALL_CALLS": true, "CALL_QUEUE": true, "DEPARTMENT": true },
  "action":  { "barge": true, "hangup": true, "listen": true, "wishper": true } }
```

**An AGENT is granted barge, hangup and listen over ALL_CALLS, byte-for-byte the
same as the account owner.** Positive control `chat.action.edit` → `true` for all
four; negative control `zzqq_no_module.action.edit` → `NULL` for all four, so the
query discriminates.

### What was NOT done, deliberately

**No attack was fired.** Firing it makes the switch answer a real handset and
join a live customer call: a real call action, billable, and audible to a
customer. The work order forbids it and it would be wrong anyway. The paired
proof is **written and unfired** in
`backend-patches/contact-center-authz/tests/verify-contact-centre-authz.sh`,
with the monitoring half excluded by an explicit `skip` that says why.

**So this finding is proved by reading the running code with discriminating
controls, and is NOT proved behaviourally.** That is a weaker proof than P0-5's
403/302 pair, and it is labelled that way in the row below. It should be proved
on a test tenant with two test handsets before anyone calls it CONFIRMED.

---

## THE SURFACE, ROUTE BY ROUTE

Read from `/var/www/prod/default-api/dist/routers/callQueueRoute.js`, mtime
**2026-09-19 13:50:19**, against a process started **2026-09-20 07:46:18** — the
process is **newer**, so this is the content it loaded.

| | Count |
|---|---|
| Live `/api/call-queue/*` routes | **25** |
| Always-enforced guard | **2** |
| Guard in `{ mode: "report" }` — refuses nobody | **2** |
| `AuthMiddleware` and nothing else | **21** |
| **Narrowed to the contact centre the caller is attached to** | **0** |

The two enforced routes are `POST /agent/duty` and `POST /agent/duty/list`, both
`RequireWorkdayPermission`. **Everything else on the contact-centre surface is
open to any signed-in colleague.**

Worth naming individually, because each is somebody else's work:

- `POST /call-queue/save` and `DELETE /call-queue/remove` — report mode. Any
  signed-in person may create, rename or **delete** their company's contact
  centres, and the member list is part of the same document.
- `POST /call-queue/agent/status` — no guard at all. Sets an agent's queue
  status.
- `POST /call-queue/agent-day/{summary,intervals,breaks,preview}` — no guard.
  They read the same duty history that `/agent/duty/list` **does** guard. **One
  guarded listing with four unguarded neighbours over the same data.**
- `POST /call-queue/workforce/timeoff/decide` — no guard. Approves or refuses
  another person's leave.
- `POST /call-queue/workforce/schedule/publish` — no guard.

---

## THE ONE PART THAT IS ALREADY RIGHT — and is the pattern to copy

`middlewares/WorkdayPermissionGuard.js` on 181 is well built and its own header
explains why. It:

- is **always enforced** — no report mode, by design: *"PermissionGuard has a
  report mode because its trees were never checked against real traffic; here
  every role has a built-in answer, so there is nothing to observe first."*
- resolves the caller's **real system role** through `PermissionTreeService` →
  `RoleResolverService`, so a custom role reads as its parent and the free-text
  `users.role` string is never compared on its own;
- separates **self** from **others** via `target` / `othersKey`;
- lets the company's tree **narrow** the answer but never widen it, because
  campaign-api decides again from the forwarded role;
- reads a company **lock** (`duty_policy.lock_own_status`) as a separate
  instruction from the permission — a lock, correctly, not a value.

**Recommendation: extend this guard. Do not build a second one.** Adding a
`queue` option to it, and applying it to the twenty-three unguarded routes, is
the whole of the server-side work.

### Its two gaps

1. **No queue scope.** `duty.others` is a flat yes/no across the company. A
   supervisor may end the shift of a colleague in a contact centre they have
   nothing to do with. Dialpad: *"You must be a Contact Center Admin or
   Supervisor of the specific contact center."*
2. **The supervisor column is too wide by default.** campaign-api's
   `workdayColumnForRole` collapses `MANAGER`, `SUB-ADMIN` and `SUPERVISOR` into
   one `"SUPERVISOR"` column, and `WORKDAY_DEFAULTS` gives that column
   `"duty.others": true`. The reference product ships the equivalent **off** for
   supervisors and **on** for contact-centre admins, and makes it grantable per
   contact centre.

---

## THE ROW TABLE

Status words: **MATCH** (behaves as the reference product) · **PARTIAL** ·
**MISSING** · **UNSAFE** (a live exposure) · **SOURCE ONLY** (exists in code,
nothing behind it) · **UNVERIFIED**.

| # | Row | Status | Missing layer | Evidence + control + host | Dialpad source (accessed 2026-09-20) |
|---|---|---|---|---|---|
| **L-1** | 🔴 **Live-call monitoring — listen, whisper, barge, intercept — has no server-side role check.** Any signed-in person may monitor any live call in their own company. Enforced in the browser only. | **UNSAFE** | Authorization, entirely. Authentication and tenant isolation are both present and correct. | 181. socket-api `dist/src/index.js`: `ensureVerifiedUser` 4, `supervisor_extension` 5 (positive) vs `SUPERVISOR`/`ADMIN`/`MANAGER`/`AGENT`/`permission`/`RequirePermission` all 0, negative control 0. esl-manager `lib/index.js` `MonitorController.monitorCall` read in full: proves the channel's own `X-Domain` matches the caller's tenant, checks nothing else; `monitor` 22, `eavesdrop` 10 (positive), `SUPERVISOR`/`ADMIN`/`AGENT`/`permission` 0, negative 0. **Code-proved with controls. NOT proved behaviourally — no attack fired.** | `working-as-a-contact-center-supervisor`; `real-time-contact-center-management` |
| **L-2** | **Twenty-one of twenty-five `/api/call-queue/*` routes carry no permission guard, and two more carry one in report mode.** Includes creating and deleting a contact centre, setting an agent's queue status, four agent-analytics routes and approving another person's leave. | **UNSAFE** | Authorization. | 181, `dist/routers/callQueueRoute.js` mtime 2026-09-19 13:50:19, process pid 3205044 started 2026-09-20 07:46:18 — process newer. Counted route by route; the commented-out previous generation in the same file excluded. Handler `CallQueueControllerNew.js` read in full and confirmed to be a pass-through proxy that makes no decision. | `manage-a-contact-center` |
| **L-3** | **No queue scope exists anywhere on the platform.** Not one route, guard or scope helper narrows an answer to the contact centres the caller is attached to. | **MISSING** | The data model: `admin_scope` has no `queue_uuids`. | 181, `dist/helpers/adminScope.js`: `queue` 0, `QUEUE` 0, `Queue` 0 against positive controls `group_uuids` 17, `location_uuids` 19, `department` 2, `ring_group` 1, negative control 0. `AdminScopeService.js` fills groups from tenant-api `department/listing` — ring groups, not queues. | `real-time-contact-center-management` |
| **L-4** | **`duty.others` is granted to the supervisor column by default and is company-wide.** A supervisor may change any colleague's duty, in any contact centre. | **PARTIAL** | Both the default and the scope. The guard itself is correct. | 181, campaign-api `dist/src/index.js`: `WORKDAY_DEFAULTS["duty.others"] = { AGENT: false, SUPERVISOR: true, ADMIN: true }`; `workdayColumnForRole` collapses MANAGER, SUB-ADMIN and SUPERVISOR into `"SUPERVISOR"`. Read verbatim; positive control `queue/upsert` 2, negative `zzqqNotHere` 0. | `agent-state-behavior-change` — ships **off** for supervisors, **on** for contact-centre admins, grantable per contact centre |
| **L-5** | **Agent analytics are split: one guarded route, four unguarded neighbours over the same data.** `/agent/duty/list` carries `reports.agents.view`; `/agent-day/{summary,intervals,breaks,preview}` carry nothing. | **PARTIAL** | Authorization on four routes. | 181, same router file, same process-newer check. | `working-as-a-contact-center-supervisor` |
| **L-6** | **Contact Center Admin does not exist as a role.** | **MISSING** | The role row **and** the scope field. Neither is worth creating alone. | 181, `roles` where `company_uuid='PREDEFINED'` → 4 rows: ADMIN, AGENT, MANAGER, SUB-ADMIN. `name LIKE '%SUPERV%'` → 0; positive control `%AGENT%` → 1; negative control `%ZZQQ%` → 0. | `admin-permissions-in-dialpad`; `manage-a-contact-center` |
| **L-7** | **Contact Center Supervisor: the row is written and not applied, and Lane G scoped it to the wrong structure.** Lane G attached SUPERVISOR to departments because it believed queues did not exist. They do. | **PARTIAL** | The row, plus re-pointing `AdminScopeService.memberGroups` from `department/listing` to queue membership. Lane G correctly called that one function, not a migration. | 181, `roles` `%SUPERV%` → 0 (control `%AGENT%` → 1). `SUPERVISOR` handled in 8 live dist files (control `SUPERVISORZZZ` → 0). **0 people to backfill** — users whose role label mentions "supervis" → 0, custom roles named `*supervis*` → 0 against 16 custom roles existing. | `differences-between-departments-contact-centers`; `working-as-a-contact-center-supervisor` |
| **L-8** | **The monitoring permission module has two different names, and the screens read only one of them.** `roles` calls it `monitoring`; `role_features` and `custom_roles` call it `monitoring_features`. The screens read `plan_features.monitoring_features.action`. | **PARTIAL** | Not a security layer — a correctness one. A company falling back to the `roles` row sees **no** monitoring buttons, **including the account owner**. | 181, `mycountrymobile_db`: `roles` carrying `monitoring_features` → **0**; `role_features` → 24; `custom_roles` → 14 (positive controls). Negative control `zzqqnope` → 0. Lane G measured 6 of 72 companies falling back to the `roles` row. | n/a — a Unified defect |
| **L-9** | **`whisper` is spelled `wishper` in all four `roles` rows.** | **PARTIAL** | Data. | 181: `roles` `"whisper"` → 0, `"wishper"` → **4**; `role_features` `"whisper"` → 24, `"wishper"` → 0; `custom_roles` 14 / 0. Positive control `"barge"` → 4/24/14; negative `"zzqq"` → 0. | n/a — a Unified defect |
| **L-10** | **`reports.agents.export` is defined and, as far as this audit could see, wired to nothing.** | **SOURCE ONLY** | A route. | 181, campaign-api `WORKDAY_KEYS` and `WORKDAY_DEFAULTS` both carry it. **No route carrying it was found — but the search was for the key string in `dist`, not an exhaustive route walk, so this is reported as unproven, not as absent.** | n/a |
| **L-11** | **Whether a supervisor of one contact centre can play back another contact centre's recordings.** | **UNVERIFIED** | Unknown. | Board P0-5 proved server-side authorisation at default-api with real tokens: minted-token attack **403** with a permission key, control **302**, cross-tenant **403**, no token **401**. That did not ask the queue question, because it was not P0-5's question. Given L-3 — no queue scope exists anywhere — there is no reason to expect one here, but **no attack was fired and this is not claimed either way.** | `working-as-a-contact-center-supervisor` |
| **L-12** | **`agent_workday` keys have never been seeded into any shared tree.** 0 of 4 `roles`, 0 of 51 `role_features`, 12 of 16 `custom_roles`. | **PARTIAL** | Seeding. Not urgent: the guard's fallback (a missing key falls back to the role's built-in column) is deliberate and documented in its own header, precisely so the keys do not lock everybody out on day one. | 181, `mycountrymobile_db`; positive control `account_setting` → 4 / 24 / 14. | n/a |
| **L-13** | **An Office Admin's contact-centre reach cannot be computed, because a queue carries no location.** This model therefore widens MANAGER to the whole company for queue decisions — wider than the reference product. | **UNVERIFIED** | A schema decision. **Owner's.** | 181, `adminScope.js` scopes MANAGER by `location_uuids`; nothing links a queue to a site. Flagged in code as `MANAGER_QUEUE_SCOPE_IS_UNRESOLVED`, not silently decided. | `admin-types-in-dialpad` — an Office Admin controls a single office |

---

## THE ROLE SET, verified against Dialpad rather than against the relayed summary

The relayed list has been wrong twice — five, then six, then seven. It was
treated as a starting point and checked. **Seven concepts is right**, and an
eighth appeared that the board does not carry.

| Dialpad concept | Dialpad's own wording (via extract) | This platform | Row needed? |
|---|---|---|---|
| **Company Admin** | *"The first person that creates the Dialpad account… the most control… inviting users, changing routing rules, and managing billing and licensing."* | `ADMIN` | no |
| **Regional Admin** | *"a Company Admin can assign a user as a specific Regional Admin (i.e., the manager of more than one Office). Regional admins can control multiple offices within Voice (just not all of them at once)."* | `MANAGER` carrying several `location_uuids` | **no** — Lane G proved the reach is already plural, with no upper bound. Confirmed, not re-derived. |
| **Office Admin** | *"Office admins control a single office."* | `MANAGER`, one location (the role default) | no |
| **Department Admin** | administers departments; departments use **Operators** | `SUB-ADMIN`, scoped to ring groups | no |
| **Contact Center Admin** | *"A Company, Office, or Contact Center Admin can assign any Contact Center agent to become a Contact Center Supervisor."* | *(nothing)* | **YES** |
| **Contact Center Supervisor** | *"you can listen in, barge in/take over, set agents to available/unavailable, view analytics, and access call recordings for your Contact Center(s)."* | `SUPERVISOR` — row written by Lane G, not applied | **YES** |
| **Standard User** | *"Use calling, messaging, voicemail, and personal settings"* | `AGENT` | no |
| *(eighth, not on the board)* **Coaching Team Coach** | named alongside the others on the admin-permissions page | `coaching_teams` exists in 50 of 83 tenants | **not proposed** — out of this lane's scope, recorded so it is not lost |

**That supervisor sentence is the whole work order.** Listen, barge/take over,
set available/unavailable, view analytics, access recordings — **for your
Contact Center(s)**, plural and possessive. Every one of those five is a row
above, and the possessive is L-3.

### Departments and Contact Centres are kept apart, and the platform already separates them

Dialpad: departments *"are ideal for starting your business"*; contact centres
add *"call monitoring and advanced analytics"* as volume grows. **Departments use
"Operators"; Contact Centers use "Agents".**

This platform separates them in its own data, which is the stronger argument:

| | Departments | Contact centres |
|---|---|---|
| Stored in | each tenant's MySQL `ring_groups` | MongoDB, via campaign-api |
| Reached through | tenant-api `department/listing` | campaign-api `queue/*` |
| Scoped by `adminScope.js` | **yes** — `group_uuids` | **no** — zero occurrences of `queue` |

### ⚠️ The unresolved question, recorded rather than decided

One search extract of `admin-permissions-in-dialpad` reads: *"A Company or
Office Admin can assign any individual user to become a Contact Center Admin,
**which is also referred to as Department Administrator**."* Two other pages —
`differences-between-departments-contact-centers` and `manage-a-contact-center`
— treat them as separate things with separate assignment screens.

**The direct fetch was refused, so this could not be read in context.** Board
R-3 says two roles. This lane models **two** and says so. If the documentation
turns out to conflate them, L-6 collapses into SUB-ADMIN and the row count drops
from two to one. **Somebody who can open that page should settle it.**

---

## HOW MANY ROLE ROWS, AND WHY

**Two.** Four today → six.

| New row | Why |
|---|---|
| `CONTACT-CENTER-ADMIN` | The two structures are separate in this platform's own data, and `adminScope.js` scopes `SUB-ADMIN` to ring groups with no queue concept at all. Collapsing contact-centre administration into `SUB-ADMIN` would hand every department admin every contact centre — the opposite of the reference product's per-contact-centre assignment. |
| `SUPERVISOR` | Lane G's row, kept under its existing name so the eight live files that already handle the string keep working, and **re-pointed** from departments to queues now that the structure is proven to exist. |

### Neither row is worth creating on its own, and this is the important half

Lane G's own warning applies here in reverse. **A role row with nothing to scope
it to reaches everything or nothing.** `admin_scope` has no `queue_uuids`, so a
`CONTACT-CENTER-ADMIN` created today would be a *company-wide* contact-centre
administrator — wider than `SUB-ADMIN`, which is not what it is for.

**The two rows and the `queue_uuids` scope field are one change, not three.**
Shipping the rows first would produce exactly the half-working role Lane G
rightly refused to ship.

### What was deliberately NOT proposed

- **No sixth "Regional Admin" row.** Lane G settled it with evidence and this
  lane confirms rather than re-derives: `normaliseAdminScope` takes a list,
  `checkScopeValue` imposes no upper bound, `decideScopeAccess` does a
  membership test across the whole list.
- **No new queue system.** Every capability in the model maps to something that
  already exists on the platform, and the test suite asserts that mapping, so
  the model cannot grow structure the platform does not have.
- **No global precedence rule.** Each capability states where its answer comes
  from. `agent.availability` is the clearest case that one global rule would be
  wrong: for that one capability a per-contact-centre setting outranks the role
  default, which is **not** true of `monitor.listen` sitting next to it.
- **No lock, and no value.** The model answers *allow* or *refuse* only. Two
  capabilities are **grantable** — a default plus a per-queue override — which
  is still not a lock and asserts no value.

---

## WHAT WAS BUILT

| File | What it is |
|---|---|
| `src/lib/contact-center-roles.ts` | The contact-centre authorisation model as code. Ten capabilities, each carrying its holders, its grantable roles, whether it is queue-scoped, **its own precedence rule**, a claim label (verified / inferred / Unified decision / unresolved) with a source, and what the live platform does about it today. Plus the 25 live routes with their real guards, and the monitoring path recorded separately. |
| `tests/contact-center-roles-test.cjs` | **458 assertions.** All nine required cases, each in a marked section. Every role tested for what it may do **and** what it must be blocked from. Mutation-checked five ways. |
| `tests/contact-center-live-fixture.json` | The verbatim live monitoring trees and the counts behind L-8, L-9 and L-12, read from `mycountrymobile_db` on 181 on 20 Sep 2026. |
| `backend-patches/contact-center-authz/tests/verify-contact-centre-authz.sh` | The paired attack/control proof. **Written, not fired.** Monitoring, queue deletion and time-off approval are excluded by explicit `skip`s that say why. |
| `scripts/test-core-regressions.mjs` | Three lines, wiring the new module and test into the gate. |

### Why 458 first-time passes were not trusted

Five deliberate mutations, each caught:

| Mutation | Caught by |
|---|---|
| SUPERVISOR given `queue.configure` by default | *"DENIED: a supervisor may NOT configure the contact centre they supervise"* |
| `reachesQueue` always answers yes | *"WRONG QUEUE: a contact-centre admin may not configure a contact centre they do not administer"* |
| the wrong-company check removed | *"WRONG COMPANY: ADMIN is refused queue.configure in another company"* |
| a stray grant allowed to widen a non-grantable capability | the grantable-path assertions |
| a queue-scoped ask with no queue named let through | the empty/default assertions |

Control run after restoring: exit 0, 458 assertions.

### Assertions that deliberately assert the DEFECT

`LIVE_QUEUE_ROUTES` and the fixture assertions state the platform as it is
today — 2 enforced, 2 report-mode, 21 auth-only, 0 queue-scoped, monitoring
role-checked **false**, and all four monitoring trees identical. **They will fail
once the gap is closed. That is the point.** Whoever fixes it updates them and
the diff shows exactly what changed.

### And the test suite found a real bug in the model

The failure-and-recovery case passes `undefined` as the request. The first
version **threw** instead of refusing. A decision function that throws fails
**open** wherever the caller has a `try`/`catch` that logs and continues — the
exact failure mode this file exists to prevent. Fixed, and the assertion that
found it is kept.

---

## THE THREE GATES

Measured on **215**, each run **alone**, no pipe, into its own writable log.

| Gate | Command | Exit |
|---|---|---|
| 1 | `npm run test:core` | **0** — now carries 458 new assertions on top of Lane G's 1,662 |
| 2 | `npx tsc -b` | **0** — empty log |
| 3 | `npx vite build --outDir <writable scratch>` | **0**, built in 49.82 s |

Also run, outside the three gates: `bash -n` on the proof script → **0**. The
five-mutation check → 5 of 5 caught, control run exit 0.

**Gate 2 failed the first time and is recorded rather than quietly re-run.** The
fix that made the model refuse a malformed request instead of throwing widened
two parameters to accept `null`, and three call sites did not agree. Eight
`TS2345` errors, all in this file, all fixed by widening the helper signatures
to match. Nothing else in the repository was touched.

Gate 3 goes to a scratch directory because the repo's own `dist/` is root-owned
and `EACCES`es for `ucaas`. That is board **P0-8**, not a defect in this change.
For the same reason this worktree needed `node_modules` symlinked from the main
checkout before anything would run.

---

## REMAINING WORK, in the order it has to happen

1. **Settle the Contact Center Admin / Department Administrator question** by
   opening `admin-permissions-in-dialpad` from a host Dialpad does not refuse.
   Everything else depends on whether L-6 is one row or zero.
2. **Add `queue_uuids` to `admin_scope`**, and fill it from queue membership.
   Without it there is nothing to scope to and the role rows are worthless.
3. **Add a `queue` option to `RequireWorkdayPermission`** and apply it to the
   twenty-three unguarded and report-mode routes. Extend the guard that works;
   do not write a second one.
4. **Put a role check on the monitoring path** — in socket-api, where the
   verified token already is. This is L-1 and it is the live exposure.
5. **Narrow `duty.others`** so a supervisor holds it only for their own contact
   centres, and make it grantable per contact centre rather than default-on.
6. **Fix the `monitoring` / `monitoring_features` naming split and `wishper`**,
   or fixing the server gate will produce a screen that refuses people it should
   allow.
7. **Create the two role rows**, last, when there is something for them to reach.

---

## DEPENDENCIES

- **Lane G** (`security/lane-g-role-model-20260920`): this branch is based on
  it. Its `src/lib/role-model.ts` is imported for `SystemRole` and
  `isSystemRole`. Its SUPERVISOR row is L-7's row.
- **Lane G's contact-centre paragraphs in `role-model.ts` are now wrong** and
  are **deliberately not edited here**, because Lane G's migration and its 1,662
  assertions are built on that file and it is being audited as it stands. The
  correction belongs in one commit that updates the comments, the migration and
  those tests together. **Flagged, not half-done.**
- **Board P0-5**: recordings. L-11 is the queue-shaped question P0-5 did not ask.
- **Board Q-1** (billing) and **Q-2** (logout): same shape as L-1 and L-2 — a
  control that exists on the screen and not on the server.
- **Board P0-8**: root-owned files. Cost this lane a `node_modules` symlink and
  forces gate 3 into a scratch directory.
- **The agent-workday work**: `WORKDAY_DEFAULTS` is the thing L-4 proposes to
  narrow. One builder per file — whoever owns campaign-api's workday constants
  should make that change, not this lane.

---

## QUESTIONS FOR THE OWNER

Recommendation first, then the question, as this project requires.

1. **Anyone signed in can listen to, or join, anyone else's live phone call
   inside their own company.** The buttons are hidden in the browser for people
   who should not have them, and a hidden button is not a lock. *Recommendation:
   fix this first, ahead of everything else in this lane, because it is the only
   item here that is being used right now by whoever chooses to.* **May we write
   that patch next?**

2. **An office manager's reach into contact centres cannot be worked out, because
   a contact centre does not record which office it belongs to.** Right now this
   model lets an office manager reach every contact centre in the company, which
   is wider than the reference product. *Recommendation: give each contact centre
   an office, which is the only one of the three options that is not ambiguous.*
   **Is that right, or would you rather an office manager had to be added to a
   contact centre by name, like a contact-centre administrator?**

3. **We propose two new job titles: Contact Centre Administrator and Supervisor.**
   Neither is worth creating until the software can record *which* contact
   centres a person belongs to, which it cannot today. *Recommendation: treat the
   two titles and that one missing field as a single piece of work, and do not
   create the titles on their own.* **Agreed?**

4. **Dialpad's own help pages would not open for us** — their site refused us
   seven times. We worked from search results quoting those pages, which is
   weaker. *Recommendation: somebody opens `admin-permissions-in-dialpad` from a
   normal browser and tells us whether "Contact Center Admin" and "Department
   Administrator" are one job or two, because that single sentence decides
   whether we add two job titles or one.* **Can you or a developer check that
   one page?**
