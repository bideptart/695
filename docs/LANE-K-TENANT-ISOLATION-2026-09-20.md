# Lane K — tenant isolation and security boundaries

**20 September 2026. Branch `security/lane-k-tenant-isolation-20260920`, commit `11ad259`.**

**Status of everything below ends at CLAIMED or TESTED. Nothing here is CONFIRMED.**
That word belongs to the Auditor, from the real files, the real commit and the
real live result. Nothing in this lane has been deployed, no service has been
restarted, and no cross-tenant proof has been fired against a live account.

---

## In one page, for the owner

Think of the platform as 82 separate customers sharing one filing cabinet. Most
drawers are already labelled with the customer's name, and a fix to check that
label was built for the **offices** drawer and the **company settings** drawer by
earlier work. Nobody had opened the **phone numbers** drawer.

In the phone numbers drawer, **five different buttons in the product will act on
any customer's number, not just your own**, if you know that number's id. The
worst of the five lets someone point *your* phone number at *their* AI
receptionist — so your incoming calls would ring at their robot, not at your
people. The others wipe out where your calls are sent.

There is also a sixth thing that needs no attack at all. When a number is
released, the system clears the caller ID of **every user on the whole platform**
whose caller ID is those digits — not just that customer's users. I checked the
live database: right now **one** phone number is held that way by two different
customers, so this can already happen by accident.

I have written the fix, tested it against the real compiled program with a
control that proves the test can fail, and pushed it. **It is not installed.**
Installing it and restarting the service is your developer's job and needs your
say-so.

Separately, and this one worries me more: **the fixes already installed on the
live server do not exist in the source code on the build machine.** If anyone
rebuilds the API from source, it would quietly undo the phone-number fix from 15
September and the logout fix your board records as done and confirmed. I have
not touched that — it is bigger than this lane — but it needs a decision.

**My recommendation:** install lane K's numbers fix and restart, after an auditor
checks it; and put the source-versus-live mismatch on the board as its own urgent
item before anyone rebuilds anything. Shall I ask the auditor to start?

---

## 1. What was already built — verified, not rebuilt

The work order named four branches. I read each one and confirmed what it covers
before writing a line of my own. **I rebuilt none of it.**

| Already built | Where | State I found it in |
|---|---|---|
| `SiteController` cross-tenant **update, delete and duplicate-check** | `fix/tenant-scoping-site-and-company-settings` `7b1f8ba`, `backend-patches/default-api/patch_site_tenant_scope.py` | Built and documented. **Not in the running build.** |
| Company-settings read guards, redaction by shape | same branch, `patch_company_settings_read_guard.py`, `middlewares/CompanySettingsReadGuard.ts` | Built. A `CompanySettingsReadGuard` file **is** present in the deployed tree. |
| `POST /api/user/info/via/email` — no auth, returns tenant `db_name` | `security/lane-c-people-access-20260920` `ae29c53`, `patch_people_access_holes.py` | Built. Not deployed. |
| tenant-api binds `*:3001` and authenticates nobody; correct order is default-api sends the header first | `security/service-hardening-20260920` `7bef619`, `patch_tenant_client_auth_header.py` | Built. **Not in the running build.** |
| `DELETE /api/site/delete/:uuid` — proposed as board row G-1 by lane G, "not yet built" | — | **The work order is wrong on this one, in the lane's favour.** It IS built: `patch_site_tenant_scope.py` covers the duplicate check, the update **and** the delete. I did not build it again. |

### The one correction this section forces

**The work order says "`DELETE /api/site/delete/:uuid` … Proposed as board row G-1
by lane G, not yet built." That is not what the branch contains.** The site patch
on `fix/tenant-scoping-site-and-company-settings` already handles the delete, and
its own docstring quotes the deployed line `:100 Site.destroy({ where: { uuid } })`
as one of the three anchors it fixes. Building a second patch for it would have
produced two patchers fighting over the same file. Reporting it as "still to do"
would have been wrong in the other direction.

### None of that tenant-scoping work is running

Read from the deployed tree on **181 (`104.194.8.181`, hostname `reliablesite`)**,
`/var/www/prod/default-api/dist`:

| Marker | Files containing it | Meaning |
|---|---|---|
| `MCM_SITE_TENANT_SCOPE_V1` | **0** | the site patch is not applied |
| `MCM_TENANT_CLIENT_AUTH` / `x-mcm-internal` | **0** | the tenant-api header is not applied |
| `MCM_NUMBER_POOL_V1` | **3** | *positive control* — a marker that IS applied |
| `MCM_LOGOUT_PRIVILEGE_GATE_V1` | **1** | *positive control* — Q-2's gate, applied |
| `MCM_NO_SUCH_MARKER_ZZZ` | **0** | *negative control* — an invented marker |

The two zeros mean something only because the two positive controls are non-zero
and the invented control is zero, in the same tree, in the same command.

A second, independent corroboration: the deployed `SiteController.js` has md5
`8cb9768767e92020f6e18a276e8d2362`, which is **the exact md5 the prior lane
quoted in its own patch docstring** when it read the vulnerable version. The file
has not changed since they read it.

**So the `sites` hole — one central table, 98 live offices — is open on the live
system right now, with a written, tested, undeployed fix sitting on a branch.**
That is a deployment decision, not a build gap, and it is the single most
valuable thing in this report that costs nobody any new engineering.

---

## 2. How the sweep was done, and why its zeros can be trusted

Not by grepping for a phrase. The established shape of this bug is *a handler
that resolves by `uuid` alone while its sibling list route scopes correctly*, and
a naive grep for `where: { uuid }` produces both false positives and false
negatives on this codebase.

**Step 1 — narrow to the shape that CAN be mis-scoped.** The platform has one
central MySQL database plus one database per tenant (87 databases, 82 tenants).
A missing `company_uuid` is only a defect on a **central** table that **has** a
`company_uuid` column. Classifying all 85 model files: 62 bind to the central
`sequelize` connection, and **26 of those carry a `company_uuid` column**. Those
are the only candidates. A per-tenant model is already isolated by its database
and is a different shape entirely — counting it would have inflated the finding.

**Step 2 — find the mutations.** 180 `update` / `destroy` / `upsert` /
`bulkCreate` calls on those 26 models. 117 carried no `company_uuid` anywhere in
the call.

**Step 3 — discard the shapes that do not apply.** Cron jobs, carrier webhooks
and the super-admin console have no tenant caller, so "no company scope" is
correct there, not a defect.

**Step 4 — bind every survivor to a real route.** 779 routes were extracted from
`app.ts` plus the 47 mounted routers and joined to the handlers, so no finding
rests on a function that nothing calls.

**Step 5 — and this is the step that changed the answer — re-read every survivor
in the DEPLOYED build, not the source.** The source repo on 215 is behind the
running build (§5). Doing this discarded one finding and confirmed the rest.

**Step 6 — read each survivor by hand.** This removed `setDefaultDid`, which
matches `where: { uuid }` exactly and is **safe**, because its `uuid` comes from
`req.auth`, not from the request body. It is kept as the control in the test
table for precisely that reason.

### The controls, in the required strengthened form

For every absence claimed below there is a control **that shares its shape** —
same file, same model, same ORM operation, same request object — and is present:

| Claimed absent | Shape-matched control present |
|---|---|
| `DidController.release` — `DIDNumber.update where {uuid}` | `DidController.undoRelease` :439 — `DIDNumber.update where {uuid, company_uuid}` |
| `DidController.callForwarding` — unscoped | `DidController.update` :460 — `DIDNumber.update where {uuid, company_uuid}` |
| `DidController.removeForwardCallAction` — unscoped | `DidController.setDefaultDid` :1124 — same `where: { uuid }` text, **safe**, keyed on `req.auth` |
| `AIController.addDidToReceptionist` — number unscoped | the **agent** in the same handler IS scoped: `AiMongoService.findAgent(userData, …)` |
| `CardController.deleteCard` — `Card.destroy where {card_id}` | `CardController.setDefaultCard` :185 — `Card.update where {card_id, company_uuid}` |
| `SiteController.rDelete` — `Site.destroy where {uuid}` | `SiteController.list` :32 and `siteUserList` :113 — both scoped |

---

## 3. The findings

Host for every piece of evidence below: **181 — `104.194.8.181`, hostname
`reliablesite`**, tree `/var/www/prod/default-api/dist`.

**Disk is what is running.** `default-api` is pid **3205044**, started **Sun 20 Sep
2026 07:46:18 UTC**. Every file quoted has an mtime earlier than that
(`DidController.js` 15 Sep 11:01:11, `AIController.js` 3 Sep 11:51:25,
`CardController.js` 5 Sep 07:47:58, `SiteController.js` 3 Sep 11:51:25), so the
bytes read are the bytes serving traffic.

---

### K-1. `GET /api/numbers/release/:uuid` erases any company's call routing

- **Status: UNSAFE → fix CLAIMED + TESTED** (table test passes; no live proof)
- **Missing layer: tenant isolation**
- **Route guards:** `AuthMiddleware` only. No permission check of any kind.

`DidController.release` :483 —
`DIDNumber.update({ forward_call_actions: null }, { where: { uuid } })`.
`did_numbers.uuid` is global across all 82 tenants.

**Evidence + control.** Quoted above from the running file. The control is
`undoRelease` at :439 in the same file: `DIDNumber.update({ deleted_at: null },
{ where: { uuid, company_uuid }, paranoid: false })` — same model, same
operation, scoped. The difference is real.

---

### K-2. `POST /api/did/call-forwarding` rewrites any company's call routing

- **Status: UNSAFE → fix CLAIMED + TESTED**
- **Missing layer: tenant isolation**
- **Route guards:** `AuthMiddleware` + `RequirePermission(..., { mode: "report" })`.
  **Report mode records and does not refuse**, so it is not a guard.

`DidController.callForwarding` :871 — the ownership read is
`DIDNumber.findOne({ where: { uuid } })` and the write is
`DIDNumber.update(..., { where: { uuid } })`.

The handler **already holds the answer**: two lines above the write it passes
`oldRecord.company_uuid` into `sharedLineCapRefusal`. It reads the owning company
and does not compare it to the caller's. The fix is one comparison.

---

### K-3. `POST /api/did/remove-forward-call-actions` clears any company's call routing

- **Status: UNSAFE → fix CLAIMED + TESTED**
- **Missing layer: tenant isolation**
- **Route guards:** `AuthMiddleware` + report-mode `RequirePermission`.

`DidController.removeForwardCallAction` :1063 —
`DIDNumber.findOne({ where: { uuid: uuid } })` with `uuid` straight from
`req.body`, then `findDid.forward_call_actions = null; await findDid.save()`.

---

### K-4. `POST /api/ai/receptionist/add-did` redirects another company's incoming calls

- **Status: UNSAFE → fix CLAIMED + TESTED. The sharpest of the five.**
- **Missing layer: authorization + tenant isolation**
- **Route guards:** `AuthMiddleware` only.

`AIController.addDidToReceptionist` :4996 —
`DIDNumber.update({ forward_call_actions: <caller's AI agent> }, { where: { uuid: did_uuid } })`.

The other four break a victim's routing. **This one takes it over**: the number
is pointed at an AI agent belonging to the attacker's company, so the victim's
live inbound calls are answered by the attacker's robot. Calls on this platform
are real calls through real carriers.

**Evidence + control.** The control is inside the same handler: the AI agent is
resolved through `AiMongoService.findAgent(userData, "call", { uuid: agentId })`,
which takes the caller's identity. The agent is scoped. The number is not.

**A correction I had to make to myself:** the route table generated from source
showed two routes reaching this handler, `/receptionist/add-did` and
`/chat-agent/add-did`. In the **deployed** router the second is commented out.
There is **one** live route, not two. Reported as one.

---

### K-5. Releasing a number empties caller IDs in other companies — no attack needed

- **Status: UNSAFE → fix CLAIMED + TESTED**
- **Missing layer: tenant isolation**
- **Reachable by:** ordinary, legitimate use.

Three writes, all `User.update({ caller_id: null }, { where: { caller_id: <digits> } })`
with no company scope, in `DidController.callForwarding` :883,
`DidController.removeForwardCallAction` :1091 and
`DidwwControllerOwn.deleteDIDNumber` :1454.

They match on the digits of a phone number across the **whole** central `users`
table (4,185 rows). Nobody needs a uuid, and nobody needs to attack it: a
customer releasing their own number clears the caller ID of anybody in any other
company holding those digits.

**Measured on the live database, read-only, with its control:**

| | |
|---|---|
| `users` rows | **4,185** |
| rows with a non-empty `caller_id` | **39** |
| distinct digit-strings among them (**control** — proves the grouping works) | **38** |
| **digit-strings held by users in MORE THAN ONE company** | **1** |

So the collision is not hypothetical. There is exactly one today.

**A partially-fixed sibling, which is why this was missed before.**
`DidwwControllerOwn.deleteDIDNumber` had its `DIDNumber.update` scoped on **15
September 2026** — the deployed file still carries the comment: *"Scoped to the
caller's company (15 Sep 2026): matched on the number alone, a known number could
be released from any account."* The `User.update` three lines below it was left
unscoped. Half the fix landed.

---

### K-6. `POST /api/card/delete` destroys by `card_id` with no company

- **Status: PARTIAL → fix CLAIMED + TESTED. Defence in depth, not an open door.**
- **Missing layer: tenant isolation (write side only)**

`CardController.deleteCard` :245 — `Card.destroy({ where: { card_id: card_id } })`.

**This is deliberately NOT reported as exploitable.** The `Card.findOne` directly
above it *is* scoped by `company_uuid` and refuses a card the caller does not own,
so the destroy is only reached for a card they do own. It is fixed because a
`destroy` keyed on a value that is not unique across tenants must not be the last
word, and because `setDefaultCard` two methods up already scopes the identical
shape — the correct pattern was available and this one write missed it.

Live size: the central `cards` table holds **1** row. Blast radius today is
negligible; the shape is what matters.

---

### K-7. `sites` — already built by another lane, open on the live system

- **Status: SOURCE ONLY** — built on a branch, **not in the running build**
- **Missing layer: deployment**
- **Nothing for lane K to build. This is a deploy decision.**

Deployed `SiteController.js`, md5 `8cb9768767e92020f6e18a276e8d2362`:

| Line | Handler | Scoped? |
|---|---|---|
| :32 | `list` | **yes** — control |
| :62 | `upsert` duplicate check `where {name, address, postal_code}` | no |
| :78 | `upsert` update `where {uuid}` | no |
| :100 | `rDelete` destroy `where {uuid}` | no |
| :113 | `siteUserList` | **yes** — control |

98 live offices across the tenants. The fix exists at
`fix/tenant-scoping-site-and-company-settings` `7b1f8ba`.

---

### K-8. No source checkout on 215 carries the fixes that are live on 181

- **Status: UNSAFE (process, not code). Not fixed by this lane.**
- **Missing layer: source of truth / release process**
- **This is the finding with the longest reach, and it is not mine to close.**

Checked on 215, three checkouts, each with its own control:

| Checkout | `MCM_NUMBER_POOL_V1` | `MCM_LOGOUT_PRIVILEGE_GATE_V1` | **control** `deleteDIDNumber` |
|---|---|---|---|
| `/home/ucaas/UCAAS/mcm-repos/default-api/src` | **0** | **0** | 5 files |
| `/home/ucaas/UCAAS/mcm-backend/default-api/src` | **0** | **0** | 5 files |
| `/home/ucaas/votaal/ucaas/default-api/src` | **0** | **0** | 5 files |

The same two markers are present in the deployed tree (3 and 1), against an
invented marker returning 0 there. The control — `deleteDIDNumber` found five
times in every checkout — proves the search reaches the files, so the zeros are
real absences and not a wrong path.

Read the same divergence in one handler:

| | `DidwwControllerOwn.deleteDIDNumber` |
|---|---|
| **Deployed on 181** | `where: scopeCompany ? { did_number, company_uuid: scopeCompany } : { did_number }` |
| **Source on 215** | `where: { did_number }` — the hole as it was before 15 Sep |

**What this means in plain terms.** A build from today's source would re-open the
cross-tenant number release closed on 15 September, and would remove the logout
privilege gate that the board records as **Q-2, CONFIRMED, the only thing a
customer can exploit today**. Q-2 is live only as compiled bytes.

Written up in full at
`backend-patches/default-api/SOURCE-TWIN-tenant-scope-did.md`, including why lane
K deliberately did **not** ship a TypeScript twin diff: a diff generated against
a source tree that is behind the running build would look authoritative and
would quietly revert someone else's shipped fix.

---

## 4. What was built

**Branch:** `security/lane-k-tenant-isolation-20260920`
**Commit:** `11ad259` — pushed to `origin` before any testing, as the working
agreement requires.
**Base:** `e7723f0`, the tip `main` is merged to. `main` was not moved and
nothing was force-pushed.

| File | What it is |
|---|---|
| `backend-patches/default-api/patch_tenant_scope_did_and_card.py` | The patch. 9 anchors across 4 compiled files. |
| `backend-patches/default-api/apply-tenant-scope-did-and-card.sh` | Applies it on 181. Prints md5 before and after, names the running pid, syntax-checks the result, **and does not restart anything.** |
| `backend-patches/default-api/rollback-tenant-scope-did-and-card.sh` | Restores the newest `.bak-tenantscopedid-*` set. |
| `backend-patches/default-api/tests/tenant-scope-did.table.test.cjs` | The behavioural table. 22 assertions, all nine categories. |
| `backend-patches/default-api/tests/verify-tenant-scope-did.sh` | The live attack/control proof. **Written UNFIRED.** |
| `backend-patches/default-api/SOURCE-TWIN-tenant-scope-did.md` | K-8, and the TypeScript change for whoever reconciles source with dist. |

### What the patch deliberately does not do

- **It does not touch any guard mode.** The report-mode `RequirePermission` on
  these routes is left exactly as it is. Turning report into enforce changes who
  may do what, and that is the owner's decision.
- **It adds no `RequireAdminRole` anywhere.** Same reason. Note the prior lane
  established that **all four predefined roles, AGENT included, hold the SITE
  edit permission today**, so tightening a permission is a bigger change than it
  looks.
- **It changes no schema, runs no migration, and reads no customer data.**
- It leaves `deleteDIDNumber`'s existing 15 September number scope alone and
  fixes only the caller-id half that was missed.
- It leaves `setDefaultDid`, `undoRelease` and `update` alone — already correct.

### Safety properties, tested

| Property | How it was checked | Result |
|---|---|---|
| Refuses to write unless every anchor matches exactly once | ran `--check` against a byte-for-byte copy of the live files | 9/9 matched once, exit **0** |
| Idempotent | ran twice against the same tree | second run: `ALREADY APPLIED`, **all four md5s unchanged**, exit **0** |
| Output is valid JavaScript | `node --check` on each of the four patched files | exit **0** on all four |
| Backs up before writing | backup md5s printed and match the pre-patch md5s | yes |
| Refuses a half-applied tree | marker found in some files but not all → exit 3 | coded and reviewed, not exercised |

### The precondition the patch recorded as owed — now done, and it passes

The docstring recorded a database check as **owed rather than assumed**. It has
since been run, read-only, on 181:

| Query | Result |
|---|---|
| `SELECT COUNT(*) FROM did_numbers WHERE company_uuid IS NULL AND deleted_at IS NULL` | **0** |
| **control** `SELECT COUNT(*) FROM did_numbers WHERE deleted_at IS NULL` | **47** |
| distinct companies owning them | **44** |

Zero orphans against a control of 47 live numbers. **Nothing becomes unreachable
to its owner under this patch.**

---

## 5. Tests and exit results

### The behavioural table — all nine categories

`backend-patches/default-api/tests/tenant-scope-did.table.test.cjs` does **not**
restate the rule and then assert its own restatement. It loads the **real
compiled controllers** out of a dist tree, replaces every module they require
with a recording stub, calls the handlers the way Express calls them, and asserts
on the `WHERE` clause each handler actually handed to Sequelize.

| Category | Row |
|---|---|
| allowed action | `release`: the caller's own number is still updated |
| denied action | `release`: another company's number gets no write at all |
| **wrong company** | `release`, `callForwarding`, `removeForwardCallAction`: the read and the write both carry the caller's company |
| **wrong office or group** | `removeForwardCallAction`: the caller-id wipe stays inside one company |
| missing permission | `addDidToReceptionist`: a number outside the caller's company is not attached to their AI agent |
| stale / concurrent save | `deleteCard`: the destroy carries the company, not only a `card_id` that is not unique across tenants |
| empty / default state | `setDefaultDid` **as the control** — same `where: { uuid }` shape, safe, must read identically in both trees |
| failure and recovery | `release`: the handler looks before it writes, so a refusal is visible instead of a silent success |
| audit evidence | the marker is present in the patched tree; **an invented marker is absent** |

Every row proves both halves the owner asked for: what a caller **may** do (the
control rows return 200-shaped behaviour) and what they must be **blocked** from
(the attack rows produce no write).

| Run | Exit |
|---|---|
| patched tree vs **unpatched** control tree | **0** — 22 passed, 9/9 categories |
| **meta-control:** patched tree in BOTH slots | **1** — exactly the 8 discriminating rows FAIL |

**The meta-control is the important line.** It proves the table is not vacuous:
point it at the same tree twice and the rows that are supposed to distinguish
patched from unpatched do exactly that, and fail. An assertion that cannot fail
is not evidence, and four findings on this project have been withdrawn for
missing that.

### The live proof — written, NOT RUN

`backend-patches/default-api/tests/verify-tenant-scope-did.sh` pairs an **attack**
(expect 404) with a **control** (expect 200) for each of K-1 to K-4, adds a
negative control (an invented route must 404, so a 404 is not just "everything
404s"), a row proving the victim company can still use its own numbers
afterwards, and the SQL for the caller-id side effect with its own before/after
control.

**It has not been run, on purpose.** Every request in it is a cross-tenant write
and needs two disposable accounts in two companies, approved and named in
advance. None has been approved. **Do not read lane K as proven live.** This is
the same discipline lane C used.

### The repository build gates

Each measured **alone**, no pipe, into a writable log, per the work order:

| Gate | Exit |
|---|---|
| `npm run test:core` | **0** |
| `npx tsc -b` | **0** |
| `npx tsc -b --force` (control: proves the 0 above is not an incremental no-op) | **0** |
| `npx vite build --outDir <scratch>` | **0** |

The repo's own `dist/` is root-owned and `EACCES`es, so `vite build` was pointed
at a writable scratch directory. Lane K changed no file under `src/`, so these
gates confirm nothing was broken rather than confirming anything was fixed.

---

## 6. Reference rules — what I checked, and what I did not

Labelled as the work order requires.

- **Unified-specific decision.** A cross-tenant refusal returns **404, not 403**.
  A caller who does not own a number should not have its existence confirmed.
  This matches the choice the prior tenant-scoping lane made for `sites`, and it
  is followed here for consistency across the boundary rather than re-decided.
- **Unified-specific decision.** The pre-read plus scoped `WHERE` pattern, rather
  than testing Sequelize's affected-row count. The reason is technical and
  checked: MySQL reports **changed** rows, not **matched** rows, unless the
  connection sets `foundRows`, and `src/config/database.ts` does not set it. An
  affected-row test would wrongly refuse a legitimate no-op save.
- **Reasonable inference.** That a phone number belongs to a company and not to
  the platform. `did_numbers` carries `company_uuid` on every one of its 47 live
  rows and the neighbouring handlers already scope by it.
- **Unresolved question, and I am not going to pretend otherwise.** I did **not**
  research the reference product's documentation for how **number management**
  precedence works between company, office and user. Board rule R-2b is explicit
  that precedence is per feature and must not be assumed globally.

  This lane does not need that answer and does not touch it: **tenant isolation is
  the boundary between two different customers, which is not a precedence
  question at all.** Office-level and user-level precedence inside a company is
  untouched by every line of this patch. If someone later builds office-scoped
  number permissions, that is when the reference product needs reading, and it
  should be recorded with its source URL and access date then.

- **No product decision in this lane required reference research, so there are no
  source URLs to record.** Saying so plainly is better than attaching citations to
  a change that did not come from them.

---

## 7. Remaining work and dependencies

| # | What | Depends on | Who |
|---|---|---|---|
| **1** | **Deploy the `sites` fix (K-7).** Built, tested, not running. Nothing to engineer. | owner's approval; the developer performs the deploy | owner + developer |
| **2** | Apply lane K's patch and restart `default-api`. The patch changes files on disk only; until the process restarts, the old bytes serve traffic. | owner's approval; auditor first | owner + developer |
| **3** | Run `verify-tenant-scope-did.sh` after the restart. | **two approved disposable accounts in two different companies**, each with a disposable number, named in advance; an AI agent in company A for the K-4 rows | owner names the accounts |
| **4** | **Put K-8 on the board as its own row.** Source and live have diverged; a rebuild reverts Q-2. | owner's decision | owner |
| **5** | Decide whether the report-mode `RequirePermission` on the numbers routes becomes enforce mode. Not a tenant-isolation question — it changes who may do what. | owner; interacts with the role-model migration on lane G | owner |
| **6** | Audit the remaining central models. Lane K covered `did_numbers`, `sites` and `cards`. **Not yet swept to the same depth in the deployed build:** `sip_devices`, `omni_channels`, `retention_policies`, `custom_roles`, `user_invites`, `company_addons`. | nothing | next security lane |
| **7** | Not lane K's, and not closed: billing has no server-side permission check (Q-1), and recording playback is browser-enforced only. Both remain OPEN. | owner's ordering | — |

### Known limits of this report, stated rather than left to be found

- **Nothing here is live-proven.** Every finding is read from the deployed bytes
  with controls; no request was fired at a live endpoint with a real token.
- **The sweep covered `default-api` only.** The other 14 services were not swept
  for the same defect class. `campaign-api`, which carries matching queue models,
  is the obvious next one.
- The route table was generated from source `app.ts`. Where it disagreed with the
  deployed routers, **the deployed router won** — that is how the second
  `/chat-agent/add-did` route was discarded.
- **A finding I found and then withdrew, recorded rather than deleted.**
  `src/controllers/CRMController.ts` contains an unscoped
  `User.destroy({ where: { uuid } })` with `uuid` straight from `req.params` — a
  cross-tenant deletion of a person, which would have been the worst thing in
  this report. **It is dead code and is not a finding.** Nothing imports it, in
  either tree, and both zeros carry controls:

  | Tree | importers of the top-level `CRMController` | controls in the same command |
  |---|---|---|
  | source on 215 | **0** | `SiteController` 1, `UserController` 3 |
  | deployed on 181 | **0** | `SiteController` 2, `CRM/CRMController` 1 |

  The live CRM routes are served by a **different file**, `controllers/CRM/CRMController`,
  which is imported once. Two files one directory apart with the same name is
  exactly the shape that has produced four withdrawn findings on this project, so
  it was checked against the deployed tree before being written down, not after.

---

## 8. Status, in the project's own words

| Item | Status |
|---|---|
| K-1 … K-6 fix written, anchors verified against live bytes, table test green | **CLAIMED + TESTED** |
| Pushed to `origin/security/lane-k-tenant-isolation-20260920` `11ad259` | **pushed — which is not tested and not live** |
| Applied to 181 | **no** |
| `default-api` restarted | **no** |
| Live cross-tenant proof fired | **no** |
| Independently verified | **no — this is the Auditor's word, not mine** |

**Nothing in this lane is CONFIRMED, MERGED, DEPLOYED or LIVE VERIFIED.**
