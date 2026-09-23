# Lane R — connecting Supervisor and Contact Center Admin permissions

**Status: TESTED.** Automated checks pass. Nothing here is CONFIRMED, and the
live-call monitoring exposure in particular **must not be called CONFIRMED** —
it needs independent reproduction and a real 403/200 pair that nobody has fired.

| | |
|---|---|
| Repository | `bideptart/mycountrymobile-web` (GitHub, `origin`) |
| Branch | `security/lane-r-contact-center-authz-20260920` |
| **Base commit** | **`2a5a7e4`** — lane L's tip, which already contains lane G (`438fa93`) and lane C (`f01817c`) |
| **Feature commit** | **`e28df08e`** — the connection layer and its tests |
| **Feature commit** | **`27165344`** — the role rows and the migration plan |
| Docs commit | this file, committed separately |
| Pushed | yes, to `origin`, after every commit |
| Evidence host | **`104.194.8.181`** ("181"), hostname `reliablesite` — read-only throughout. Reads from the source checkout on `134.119.214.215` ("215") are labelled as such wherever they occur. |

Everything measured below was measured on **181** unless it says 215. That
matters: five tracker rows on this project were once evidenced against a
retired machine and had to be thrown away.

---

## 1. What this lane was asked to do, and what it did

Lane L produced the model and the measurement. Lane R was asked to **connect
it** — not to diagnose it again.

Connected:

- **The queue scope field.** `queue` as a fourth scope level, shaped to be
  merged into `helpers/adminScope.ts` rather than to live beside it.
- **The guard wiring.** Every one of the live routes now has a named
  permission key, a stated way of reading the queue, and a one-sentence reason
  a reviewer can disagree with. `RequireWorkdayPermission` gains a `queue`
  option; no second guard was written.
- **The monitoring decision** — the one with no server-side check at all.
- **The two role rows**, with the scope field, as one change.

Not connected, and each said out loud in the code rather than only here:

- **Recordings.** See §5. Assertion `9.42` is what proved it.
- **The queue half of monitoring.** See §4.
- **MANAGER's office scope over queues.** See §6.

---

## 2. Three corrections to lane L

Each was re-measured before it was made. They are recorded **beside** lane L's
text rather than by editing it, so the record of what was believed when stays
readable.

### 2.1 "No queue scope exists anywhere" is too wide

Lane L's measurement of `helpers/adminScope.js` is exactly right and was
reproduced here, and holds in the TypeScript source on 215 too:

| | 181 `dist/helpers/adminScope.js` | 215 `src/helpers/adminScope.ts` |
|---|---|---|
| `queue` / `QUEUE` / `Queue` / `queue_uuids` | **0** | **0** |
| `group_uuids` (positive control) | 17 | 21 |
| `location_uuids` (positive control) | 19 | 15 |
| `department` / `ring_group` (positive controls) | 2 / 1 | — |
| `zzqqnotathing` (negative control) | 0 | — |

But widening that to the whole service is wrong. Across
`/var/www/prod/default-api/dist`, ignoring `.bak-*` files:

| Term | Files |
|---|---|
| **`queue_uuids`** | **6** — *more than either control* |
| `group_uuids` (positive control) | 10 |
| `location_uuids` (positive control) | 4 |
| `zzqqnotathing` (negative control) | 0 |

The six are `services/alerts/QueueAlertService.js`,
`services/alerts/queueAlertRules.js`, `models/QueueAlertEventModel.js`,
`controllers/Tenant/TenantController.js`, `validators/QueueAlertValidator.js`
and `validators/TenantValidator.js`. In every one, `queue_uuids` is **a list
the browser sends**, never a list the server holds about the caller:

```
QueueAlertValidator.js:40   queue_uuids: joi.array()...max(200).default([])
TenantController.js:606     const wanted = new Set((body.queue_uuids || [])...)
```

**The vocabulary already exists on the request side and is missing on the
decision side.** That is sharper than an absence and it changed the fix: reuse
the field name already in the data, and intersect it with what the caller may
reach rather than inventing a parallel name.

The clearest case is `TenantController.callQueueSeries`:

```js
QueueModel.find({ company_uuid, type: "QUEUE" })      // every queue
  .filter(row => row.uuid && (!wanted.size || wanted.has(row.uuid)))
```

**An empty `queue_uuids` returns every queue in the company, to any signed-in
caller.** That one expression is the whole of the analytics scope gap.

### 2.2 The live surface is 32 routes, not 25

Lane L walked `/api/call-queue/*` and found 25. **Seven more live routes serve
the same six areas from two other routers**, and a walk of one prefix cannot
see them. Mount prefixes confirmed in `dist/app.js` (`/api/tenant` line 211,
`/api/call-queue` 223, `/api/campaign` 225). Every one carries `AuthMiddleware`
and nothing else:

| Route | Area |
|---|---|
| `POST /api/tenant/report/call-queue` | analytics |
| `POST /api/tenant/report/call-queue/list` | analytics |
| `POST /api/tenant/report/call-queue/series` | analytics — the one above |
| `POST /api/tenant/queue-alerts/rules` | analytics |
| `POST /api/tenant/queue-alerts/save` | configuration |
| `POST /api/tenant/queue-alerts/history` | analytics |
| `POST /api/campaign/queue/public-info` | configuration (read) |

So the headline number becomes **2 enforced of 32**, not 2 of 25, and **28**
carry `AuthMiddleware` alone. This is the project's own named failure mode —
*a claim true of one file read as true of everywhere* — caught inside a report
that was hunting for exactly that.

### 2.3 Two of lane L's `liveState` sentences overstate the gap

An overstated gap is as damaging as a missed one: it spends review attention
in the wrong place and it makes the rest of the report harder to trust.

**(a) `workforce.decide` is not unenforced.** True of the gateway; not of the
service behind it. In the live campaign-api bundle (`dist/src/index.js`, mtime
2026-09-20 06:40:26), `WorkforceRepository.saveSchedules`,
`publishSchedules` and `decideTimeOff` each open with:

```js
if (isAgentOnly(auth)) throw new HttpException(403, "Your role does not allow this.");
```

where `isAgentOnly` is `workdayColumnForRole(auth.role) === "AGENT"`. **An
AGENT is already refused.** What is missing is that MANAGER, SUB-ADMIN and
SUPERVISOR all hold it **company-wide**. It is a scope gap, not an absence.

**(b) The supervisor `duty.others` default is written and undeployed, not
unwritten.** The `default-api` source on **215**
(`src/constants/workdayPermissions.ts`, mtime 9 Sep 18:37) already carries
`isSupervisorRole` and the company switch
`duty_policy.supervisor_may_change_duty`, which **ships OFF** and gates a
SUPERVISOR's `duty.others` *before* the tree is read. The deployed bundle does
not:

| File | `supervisor_may_change_duty` | `isSupervisorRole` | Controls |
|---|---|---|---|
| 181 `dist/constants/workdayPermissions.js` (mtime 9 Sep **14:34**) | **0** | **0** | `workdayColumnForRole` 4, `lock_own_status` 1, `zzqq` 0 |
| 181 campaign-api `dist/src/index.js` | **0** | **0** | `workdayColumnForRole` 2, `duty.others` 4, `zzqq` 0 |
| 215 `src/constants/workdayPermissions.ts` (mtime 9 Sep **18:37**) | present | present | — |

The source is four hours newer than the bundle. **Somebody already fixed this
and it was never built.** That is a different and much cheaper problem than the
one the work order described, and it should be checked before anybody writes
the fix again.

What is still missing either way: that switch is **company-wide**, and the
reference product's is **per contact centre**. This lane adds the per-queue
grant on top of it rather than replacing it.

---

## 3. The per-row table

`admin_scope` reach, per role, once `queue_uuids` exists.

| Role | Queue reach | Set how | `queue.view` | `queue.configure` | `duty.others` | `workforce.decide` | `reports.agents.view` | `monitor.listen` | `monitor.intervene` | `recordings.team` |
|---|---|---|---|---|---|---|---|---|---|---|
| **ADMIN** | every queue in their company | role default; a stored row is ignored | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **MANAGER** | every queue in their company ⚠️ | role default — **see §6** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **SUB-ADMIN** | none (departments, not contact centres) | n/a | ❌ | ❌ | ❌ | ❌ | own day | ❌ | ❌ | ❌ |
| **CONTACT-CENTER-ADMIN** *(new row)* | the queues on their stored scope; **none if nothing stored** | written by an Office or Company Admin | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **SUPERVISOR** *(lane G's row, re-pointed)* | the queues they **belong to** | derived from membership, never written by hand | ✅ | ❌ | ❌ *grantable* | ❌ *grantable* | ✅ | ✅ | ✅ | ✅ |
| **AGENT** | none | n/a | ❌ | ❌ | ❌ | ❌ | own day only | ❌ | ❌ | ❌ |

*grantable* = off by default, and an Office or Company Admin may switch it on
**for one contact centre**. A default plus an override — never a lock, and it
asserts no value.

**The two rows and the scope field are one change.** `admin_scope` has no
`queue_uuids`, so a `CONTACT-CENTER-ADMIN` created today has no level that
fits it: it would fall through the last branch of `effectiveScope` and reach
nobody, or be written a company scope and reach everybody — **wider than
SUB-ADMIN**, which is the opposite of what the role is for.

### Are these two separate roles? — labelled INFERENCE

Dialpad's documentation distinguishes *"As a **Department** Administrator, you
can control… your **Department(s)**"* from *"As a **Contact Center**
Administrator, you can control… your **Contact Center(s)**"*, each assigned
independently by a Company or Office Admin.

**This is a search extract, not a page read in context.** `help.dialpad.com`
returns HTTP 403 to this host — to the fetch tool and to curl with a browser
user-agent alike, on 20 September 2026. Sources and access date:

- `help.dialpad.com/docs/admin-permissions-in-dialpad` (accessed 2026-09-20, via search extract; direct fetch 403)
- `help.dialpad.com/docs/admin-types-in-dialpad` (accessed 2026-09-20, via search extract; direct fetch 403)
- `help.dialpad.com/docs/working-as-a-contact-center-supervisor` (accessed 2026-09-20, via search extract; direct fetch 403)

Lane L recorded that the same admin-permissions page **also** appears to say a
Contact Center Admin "is also referred to as Department Administrator", which
contradicts the separation. That could not be read in context either. **The
extracts disagree with themselves.** This lane models two roles, on the
platform-side evidence that the two structures are genuinely separate here —
ring groups in each tenant's MySQL, call queues in MongoDB and campaign-api,
and `adminScope.js` scoping the first and having no concept of the second.
Anyone who can open those pages should re-check and correct this.

---

## 4. The six areas — connected versus still open

### 4.1 Queue membership

| | |
|---|---|
| **Connected** | `queue.membership` decided by role and queue. `/role-based-queue` and `/queue-involvement` planned as `queue.view` + `filter`, so a supervisor sees their own contact centres and an agent sees nothing. |
| **Still open** | Membership is written through `POST /call-queue/save`, so it inherits that route's guard and cannot be split without splitting the handler. Deliberate — splitting them would let somebody edit the member list of a queue they may not open. |

### 4.2 Monitoring — listen, whisper, barge, take over, hang up 🔴

**This is the live exposure.** Re-measured independently of lane L on
`/var/www/prod/socket-api/dist/src/index.js` (mtime 2026-09-15 11:41:53; pm2
id 9, up 5 days, so the process is newer than the file):

| Term | Count |
|---|---|
| `SUPERVISOR`, `ADMIN`, `MANAGER`, `AGENT` | **0, 0, 0, 0** |
| `permission`, `RequirePermission` | **0, 0** |
| `ensureVerifiedUser` (positive control) | 4 |
| `call-monitor` (positive control) | 3 |
| `supervisor_extension` (positive control) | 5 |
| `callcenter.monitor` (positive control) | 2 |
| `zzqqnotathing` (negative control) | 0 |

> Lane L reported `call-monitor` **2** where this lane reads **3**. The
> difference is `grep -c`, which counts **lines**, against `grep -o | wc -l`,
> which counts **occurrences**, in a bundle that is one enormous line. Not a
> disagreement about the finding — recorded so a third party re-running either
> does not conclude one of us was wrong.

**What is already checked, and is not the finding:** the tenant. socket-api
takes the domain and the supervisor's extension from the verified token and
never from the browser; esl-manager proves the target channel's `X-Domain`
matches before it acts. **Within a company, not across.** That is the
difference between a serious internal exposure and an emergency.

And the permission tree **grants** it. All four PREDEFINED `roles` rows carry
`action: { barge, hangup, listen, wishper }` over `ALL_CALLS`, byte-identical
across ADMIN, AGENT, MANAGER and SUB-ADMIN.

| | |
|---|---|
| **Connected** | `decideMonitorAccess` — an AGENT is refused outright, on every one of the five modes, with a 403 and a named reason. It **fails closed**. The wiring reuses the round trip socket-api already makes to default-api's `socket-verify`, so there is no second auth system and the decision still happens where the role tree is. |
| **Still open** | **The queue half.** A supervisor of one contact centre can still monitor a call in another, because socket-api is not told which queue the target channel is in. esl-manager must return it on `callcenter.monitor` — switch-side work, VoIP lane. |
| **Still open** | **Nothing was fired.** The work order forbids it and is right to: it joins a real call on a real handset. |

**Why fail closed here and fail open in the workday guard.** Deliberate.
`WorkdayPermissionGuard` falls back to the role string when a tree lookup
fails, and it is right to — a database hiccup must not lock a whole company
out of their own shift buttons. Losing the ability to barge for a few minutes
costs nobody anything; letting an agent barge into a colleague's call because
a lookup failed is the whole finding.

**What is owed before anybody writes CONFIRMED:**

| | |
|---|---|
| **Attack** | An AGENT's real token emits `call-monitor` against a colleague's live call → expect a refusal |
| **Control** | A SUPERVISOR of that contact centre emits the same event against the same call → expect it to connect |
| **Why** | Without the control, a refusal only proves the event stopped working |
| **Needs** | Two handsets on a disposable tenant, and the owner's approval to place a call |

### 4.3 Analytics

| | |
|---|---|
| **Connected** | `queuesToAnswerAbout()` — the intersection, written once and tested 12 ways. **Narrow reach and no filter now means *their* queues, not every queue.** That one line is the fix for `callQueueSeries`. All four unguarded `agent-day/*` routes gain the `reports.agents.view` key their guarded neighbour `agent/duty/list` already carries. |
| **Connected** | `[]` and `null` are kept apart and tested apart. `null` means every queue; `[]` means **none**. A handler that treats them as the same reopens the whole gap. |
| **Still open** | The three `/api/tenant/report/call-queue*` routes and the three `queue-alerts` routes are planned but **not** in the first patch application, deliberately — a first application should be as small as it can be. `patch_queue_scope_guard.py` lists them under "NOT DONE BY THIS SCRIPT". |

### 4.4 Recordings — **nothing connected, and this is the honest answer**

Assertion `9.42` is what established it: **not one route on the 32-route
contact-centre surface serves a recording.** Playback is `/api/media/direct/`
on default-api and media-api — a different surface with its own findings
(board **P0-5**, **B-NEW-3**).

So lane L's position stands unchanged and unimproved: server-side authorisation
holds at default-api with real tokens (P0-5: minted-token attack 403, control
302, cross-tenant 403, no token 401), and **whether a supervisor of one contact
centre can play back a recording from another contact centre in the same
company is unproven either way. No attack was fired by this lane.**

Queue-scoping a recording is real work in another lane. The test asserts the
absence so that if a recording route ever appears on this surface, it fails and
somebody has to decide on purpose.

### 4.5 Agent availability

| | |
|---|---|
| **Connected** | `POST /call-queue/agent/status` — which sets an agent's queue status and carries **no guard at all** today — is planned to carry the duty route's guard exactly: `duty.own` / `duty.others` / `target` / `queue`. It is the duty route's twin and should never have differed. |
| **Connected** | The four-column split. `duty.others` is **false** for SUPERVISOR and **true** for CONTACT-CENTER-ADMIN, grantable per contact centre. |
| **Still open** | campaign-api still ships `duty.others: true` for the folded SUPERVISOR column. Changing it is a **behaviour change on a live platform** and belongs to the owner — see §7. |

### 4.6 Administrative controls (configuration changes)

| | |
|---|---|
| **Connected** | Create, change and delete a contact centre move from a **report-mode guard that refuses nobody** to `queue.configure`, required-queue. A supervisor and an agent are both blocked, and tested for being blocked. |
| **Connected** | `queue.timers` stays deliberately **not** queue-scoped: break reasons that differed per contact centre would make agent reports incomparable. It is the one capability where the company level wins outright, which is why precedence is per feature and not global. |
| **Still open** | `/api/tenant/queue-alerts/save` is planned but not in the first application. |

### 4.7 Office and company scope over all of it

See §3 and §6.

---

## 5. What the tests prove, and what they cannot

**Nine categories, and every capability tested twice** — a role that MAY, and a
role that MUST BE BLOCKED. Blocks are asserted on their **reason**, not merely
on `ok === false`: a refusal for the wrong reason is a test that passes by
accident and would keep passing after the rule it checks was deleted.

| Gate on 215, run alone, no pipe, writable log | Result |
|---|---|
| `npm run test:core` | **0** — 361 new checks; lane L's **458** and lane G's **1,662** untouched and still passing |
| `npx tsc -b` | **0**, empty log |
| `npx vite build` | **0**, 49.67 s, **as `ucaas`** into a writable outDir — not as root |

> The build was run as `ucaas`, per the register's withdrawal of the earlier
> root-build guidance. It proves nothing about this lane's modules: `vite`
> tree-shakes `src/lib/contact-center-roles.ts` out because no screen imports
> it. It proves only that nothing else was broken. Same limitation the register
> records for lane B.

**Two test expectations the code corrected**, kept as comments rather than
quietly fixed:

1. A filter made only of non-uuids becomes **no filter**, which under narrow
   reach still means the caller's own queues — not an empty set that would read
   as "you have no contact centres". The assertion was written the other way
   round first and the code was right.
2. Three route justifications were too thin for a reviewer to disagree with.
   The sentences were rewritten; the threshold was **not** lowered.

**A real bug the rehearsal caught.** `/agent/status` matched **twice** in the
route patcher. The second match is the commented-out previous generation of the
routes at the top of `callQueueRoute.js`, whose lines still begin with
`callQueueRoute.`. It survived only because the dead copy has no
`AuthMiddleware` to anchor on — **luck, not design** — so the comment block is
now tracked explicitly. This is the same trap lane L avoided by reading the
file rather than grepping it.

**Patch rehearsal**, on copies proven byte-identical to 181 by md5:

```
guard  0eb09c61fb9004fa7c607b3429a58760   route  e409dee03a3ed6bf5bbe3fd772c090f4
```

`--check` (default, nothing written) → `--apply` (backups taken, `node --check`
clean) → second `--apply` → **ALREADY APPLIED, md5 unchanged** → rollback →
**byte-identical to the original md5s above**.

> `node --check` needs its temp file to end in `.js` or it refuses to parse and
> reads as a syntax failure. Lane H hit exactly that and reported it as a
> refusal to write. It is handled here rather than rediscovered.

**What the tests cannot prove:** that any of this works on the live system.
Nothing was applied, nothing was restarted, nothing was deployed. A patch on
disk is not a patch in the running process.

---

## 6. Still open after this lane

| # | What | Why it is not closed here |
|---|---|---|
| R-1 | **Monitoring is narrowed by role, not by queue** | socket-api is not told which contact centre the target channel is in. esl-manager must return it on `callcenter.monitor`. VoIP lane. |
| R-2 | **The monitoring fix is unfired** | Firing it joins a real call on a real handset. Needs two handsets on a disposable tenant and the owner's approval. **Do not mark CONFIRMED.** |
| R-3 | **Recordings are unscoped and untested by this lane** | No recording route exists on this surface at all (§4.4). Separate lane. |
| R-4 | **MANAGER reaches every queue in the company** | A call queue carries **no location**, so "the queues in my offices" cannot be computed. Widened **visibly** rather than guessed narrow and wrong. Three ways out, none chosen: give a queue a `site_uuid`; derive it from members' locations; or require a MANAGER to be attached like a contact-centre admin. **The owner's call, and the single biggest open question in this lane.** |
| R-5 | **`admin_scope` is written on not one of 4,185 users** | Measured with a control of the same shape (§7). Every MANAGER and SUB-ADMIN runs on role defaults today. Not this lane's to fix, but it means the scope mechanism has never been exercised in production. |
| R-6 | **The migration SQL has never met a MySQL server** | No sandbox; rehearsing on 181 would have broken read-only. The **read** half was run against 181 and is where every number here comes from; the **write** half is unrehearsed and labelled as a draft in its own output. |
| R-7 | **Seven routes are planned but not in the first patch** | A first application should be as small as it can be. Listed in the patch script's own output under "NOT DONE". |
| R-8 | **The monitoring naming split** | `roles` rows call the module `monitoring` and spell whisper **`wishper`**; `role_features` and `custom_roles` call it `monitoring_features` and spell it `whisper`. The screens read `monitoring_features`. A company falling back to the `roles` row sees **no monitoring buttons at all, including the owner**. Not a security finding — the server does not consult these keys — but whoever fixes the server gate and not the naming will build a screen that refuses people it should allow. Lane L's finding, repeated because it is easy to drop. |

---

## 7. The `admin_scope` finding, and how a control caught it

Worth its own section because **the first measurement was wrong and a control
is what found it.**

The first probe asked `JSON_EXTRACT(settings,'$.admin_scope.level') = 'queue'`
and got **0** — with a positive control, *any* `admin_scope` level at all, that
**also returned 0**. A zero beside a zero proves nothing. Re-run as a raw text
search with a control of the same **shape**:

| Measure | Value |
|---|---|
| `users.settings` column type | `json` |
| users total | **4,185** (positive control) |
| users with a non-empty `settings` blob | **4,166** (positive control) |
| `settings LIKE '%admin_scope%'` | **0** |
| `settings LIKE '%queue_uuids%'` | **0** |
| `settings LIKE '%zzqqnothing%'` | **0** (negative control) |

**`admin_scope` is written on not one of 4,185 users on 181.** Two
consequences:

1. **Adding `queue_uuids` costs no DDL and no backfill.** `settings` is a JSON
   column and there is nothing stored to migrate. The scope field is a **code
   change** — `adminScope.ts` and the guard — and nothing else. "The two rows
   and the scope field are one change, not three" is truer than it looked: one
   row insert plus a code change.
2. 26 KB of `adminScope.js`, 17 `group_uuids` and 19 `location_uuids`
   references, and **zero live rows behind any of it**.

---

## 8. Correction note for `src/lib/role-model.ts` — **not applied, by instruction**

`src/lib/role-model.ts` and lane G's migration are **under independent audit
and were not opened or edited by this lane.** Lane G's contact-centre comments
are known stale after lane L's correction. Written out here so whoever owns
that branch can apply it **in one commit alongside its migration and its 1,662
assertions, after the audit.**

**File:** `src/lib/role-model.ts` **Lines:** the header block at **125–175**,
and the SUPERVISOR section it points to (`the SUPERVISOR section near the
bottom`, from ~line 673).

**What lines 134–158 say now:**

```
 *   Supervisor              SUPERVISOR                 **YES — the missing row**
 *   Contact Center Admin    *(nothing)*                **BLOCKED — see below**
 ...
 * **TWO OF THE SEVEN HANG OFF A STRUCTURE THAT DOES NOT EXIST HERE.**
 * ... there is no contact-centre structure in this platform's data at all —
 * no `call_queues` table in any of the 83 tenant databases (control:
 * `ring_groups` 83, `call_history` 83), no queue membership routes in
 * tenant-api ... and no `callcenter.conf.xml` in FreeSWITCH ...
 *
 * So Contact Center Admin is not a missing row; it is a missing *structure*,
 * and adding a role row for it would produce a role that reaches nothing.
 ...
 * Supervisor is different only in degree: ... it will reach departments until
 * contact centres exist. That is a stated divergence, not a silent one.
```

**Why it is wrong.** The three searches were each correct and each looked in
the wrong place. The structure was never stored the way they assumed:

- Queues are in **MongoDB**, not a per-tenant MySQL `call_queues` table.
  `QueueModel.js`, `QueueAgentModel.js`, `QueueMemberModel.js`,
  `QueueTierModel.js`, `QueueAlertEventModel.js` and `QueueMembershipService.js`
  are all live under `default-api/dist` on 181 (negative control
  `ZzqqNotAModel.js` absent).
- Queue routes are on **`callQueueRoute.js` (25 live) and campaign-api (27)**,
  not tenant-api.
- The FreeSWITCH configuration is **generated from a template**, which is
  exactly why no static `callcenter.conf.xml` exists. `callcenter` appears
  **57×** in the running `fs-configuration-manager` binary (control `ivr.conf`
  → 2).

**What it should say:**

```
 *   Supervisor              SUPERVISOR                 **YES — the missing row**
 *   Contact Center Admin    CONTACT-CENTER-ADMIN       **YES — the second row**
 ...
 * **BOTH OF THESE HANG OFF A STRUCTURE THAT EXISTS AND IS DEPLOYED.**
 * An earlier reading of this file said the contact-centre structure was
 * absent. That was wrong, and the three searches behind it were each correct
 * and each looking in the wrong place: the queues are in MongoDB and in
 * campaign-api, not in a per-tenant MySQL `call_queues` table; the routes are
 * on callQueueRoute.js and campaign-api, not tenant-api; and the FreeSWITCH
 * configuration is generated from a template, which is why no static
 * callcenter.conf.xml exists. Verified on 181, 20 Sep 2026 — see
 * src/lib/contact-center-roles.ts, which carries the file-by-file evidence.
 *
 * So Contact Center Admin IS a missing row, and it is worth creating — but
 * only together with the `queue` scope level, because `admin_scope` has no
 * `queue_uuids` and a row without it would reach everybody or nobody.
 *
 * Supervisor's reach likewise moves from departments to contact centres. That
 * is the correction, not a divergence.
```

**What must move with it, in the same commit:** the SUPERVISOR section near the
bottom (which restates the three absences as evidence), lane G's migration
where it derives SUPERVISOR's reach from departments, and whichever of the
1,662 assertions assert the stale claims. **This lane did not touch any of
them.**

---

## 9. Files

All paths relative to the repository root, on branch
`security/lane-r-contact-center-authz-20260920`.

| File | Commit | Lines |
|---|---|---|
| `src/lib/contact-center-roles.ts` | `e28df08e` | +813 (extended; lane L's 886 untouched) |
| `tests/contact-center-connect-test.cjs` | `e28df08e` | +621 (361 checks) |
| `scripts/test-core-regressions.mjs` | `e28df08e` | +1 line, registering the new test |
| `backend-patches/contact-center-authz/patch_queue_scope_guard.py` | `e28df08e` | the `queue` option and the routes |
| `backend-patches/contact-center-authz/patch_socket_monitor_authz.py` | `e28df08e` | the monitoring gate, both halves |
| `backend-patches/contact-center-authz/rollback-queue-scope-guard.sh` | `e28df08e` | rollback, proven byte-identical |
| `backend-patches/contact-center-authz/migrate-contact-centre-roles.cjs` | `27165344` | plan only; no `--apply` exists |
| `docs/LANE-R-CONTACT-CENTER-AUTHZ-2026-09-20.md` | this file | |

Lane L's `backend-patches/contact-center-authz/tests/verify-contact-centre-authz.sh`
is inherited from `2a5a7e4` and remains **deliberately unfired**.

---

## 10. What was not done, stated plainly

- **Nothing was deployed.** Nothing was restarted. No process on 181 is running
  any of this.
- **No migration was executed.** The migration script has no `--apply`.
- **Nothing was written to 181.** Read-only throughout — file reads, `grep`,
  and `SELECT`.
- **No role or permission was created, changed or assigned**, on 181 or
  anywhere else.
- **No user's role assignment was touched**, and no test account was created,
  because no live test was run.
- **No monitoring test was fired.** It joins a real call on a real handset.
- **No destructive or cross-tenant test was run.**
- **`src/lib/role-model.ts` and lane G's migration were not opened or edited.**
  Their correction is written out in §8 for their owner.
- The patch scripts were rehearsed on **copies**, never on the live bundle.

**Status: TESTED.** A second party confirms; this lane does not confirm itself.
