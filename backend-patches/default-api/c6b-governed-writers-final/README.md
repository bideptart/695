# C6b — the last open writers of a governed value, and the sweep that found one more

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing in this package has
been applied, installed, restarted or reloaded on any host. Every piece of
evidence below came from **181** (`ssh mcm-api-new`, 104.194.8.181), read-only,
on 21 September 2026, or from **215** (this machine).

## Read this first

C6 left five writers of a governed value recorded `unaudited`, which is the
defect category. **All five are closed here.** A fourth sweep was then run,
because three sweeps in a row had each believed they were complete, and **it
found a sixth door that none of the three could see.**

That sixth one was **recorded OPEN first**, and that is worth saying plainly
rather than tidying away: closing it meant changing `governedWriteGuard`, a
module another lane had already delivered and tested, and a guessed clearance is
worse than an honest open row. The coordinator then gave an explicit go-ahead to
close it **additively**, and it is closed — see
[§6](#6-person-delete-routing-clear--delete-apiuserdeleteuuid). The sweep file
records both states in order.

Two of the five also turned out not to be the class the brief assumed, and the
live bytes are what settled it. Those differences are written down here rather
than smoothed over.

---

## ORDER — what a release engineer needs

Two files are patched. Every md5 below was read off 181 today or produced by
running the upstream patchers over a copy of those bytes on 215.

Two files are patched, and **`UserController.js` is patched TWICE by this
package, at two different points in one chain.** Every md5 below was read off
181 today or produced by running the upstream patcher over a copy of those bytes
on 215.

| File | Who patches it, in order | C6b's position | md5 C6b pins |
|---|---|---|---|
| `dist/controllers/UserController.js` | eleven unpinned packages → **C7** (`c7-delete-keeps-routing`, RC2 §3 Step 5b) → **C6b/user** → **C6b/routing** (both Step 7) | **two rungs: straight after C7, and last** | `d30bd3c62170185e8edf1d673e73007d` (post-C7) and `21c49b549b22d642db3b8271cc277a3e` (post-C6b/user) |
| `dist/controllers/DID/DidController.js` | `c5-settings-resolver/patch_c5_did_caller_id.py` → `c6-governed-writers/patchers/patch_c6_did_controller.py` → **C6b/did** | **third** | `0e895ba5c57236e7a3a20cb92ccedb1f` (post-C6) |

The md5 set for `UserController.js`, in order — **none of it guessed**, each one
read off the result of running the previous patcher over a copy on 215:

```
b346ec0601c72e79bf94fdd17a98aa4d   live on 181 (mtime 2026-09-18 13:37:57Z)
d30bd3c62170185e8edf1d673e73007d   after c7-delete-keeps-routing          <- C6b/user pins this
21c49b549b22d642db3b8271cc277a3e   after patch_c6b_user_controller.py     <- C6b/routing pins this
616da3ecdf7aa43cbec9e2079bcef4b2   after patch_c6b_person_delete_routing.py
```

In the consolidated deploy order, with D-1 and `account-people-truth` in front,
the same ladder reads `fbf01b0c` → C7 `739699b9` → C6b/user `1accce1e` →
C6b/routing `4f182a38`. Both sets are in the patchers.

**C7 COMES FIRST, AND THIS SECTION USED TO SAY THE OPPOSITE.** It said C6b/user
had to precede C7 because C6b/user pinned the whole file while C7 only printed
a NOTE on a whole-file mismatch. C7 stopped printing a NOTE in RC2 phase 3 and
started REFUSING against a set of its own — a set that named C6b/user as its
predecessor, while C6b/user's named the bytes before C7. No single ordering
satisfied both, and **Stage 1 stopped at Step 5b on 22 September 2026** with C7
exiting 3 against the live file.

Both sets are re-cut to RC2 §3's order: C7 at Step 5b, both C6b rungs at Step 7.
**No anchor was re-cut.** C7's anchor block (the delete block at :817-898) and
C6b/user's five anchors (the require line, `update-caller-id`, `update-status`
and the two bulk-role sites, all past :2300) are disjoint regions, each still
matching by content exactly once either way round, and the two orders converge
on the same bytes — which is why C6b/routing's pins did not move. C6b/routing
is LAST of the three either way: its anchor is C7's output and its require line
is C6b/user's output, and it refuses by name without either.

The three patchers install two modules —
`dist/services/governedFieldGuard.js` (the first two) and
`dist/services/governedWriteGuard.js` (the third, if C6 has not already put it
there). Installing either twice is harmless: the bytes are the same, and a
rollback of the patcher that installed it removes it.

```
# 1. C7's own patcher runs FIRST — RC2 section 3 Step 5b, see
#    backend-patches/default-api/c7-delete-keeps-routing/

# 2. UserController.js — straight after C7. Refuses the three pre-C7 positions
#    by name, so a wrong order reads as a wrong order.
python3 patchers/patch_c6b_user_controller.py --root /var/www/prod/default-api --apply

# 3. UserController.js again — LAST. Refuses a tree where C7 has not run and
#    says so by name before it looks at any md5.
python3 patchers/patch_c6b_person_delete_routing.py --root /var/www/prod/default-api --apply

# DidController.js — THIRD in its own chain. Refuses the original bytes and the
# post-C5 bytes, each time naming the patcher to run first.
python3 patchers/patch_c6b_did_controller.py --root /var/www/prod/default-api --apply
```

`--check` is the default on all three and writes nothing anywhere under the
target.

**C6b/routing has a dependency of C7's to satisfy too.** C7 refuses unless
`dist/models/DIDNumber.js` contains `exports.__mcmOwnerFromRouting` exactly
once. On 181 today it does — checked, count 1, md5
`c090b57dc8d88dda3e1841aaae17f295`, installed by
`backend-patches/default-api/patch_number_one_owner.py`.

### The DidController chain, and why the third md5 is not a guess

```
live on 181   dc6853b4626485df58c47b2fa57bf53f
after C5      2e43cf0e816b67ae72f5c1293641e845   patch_c5_did_caller_id.py
after C6      0e895ba5c57236e7a3a20cb92ccedb1f   patch_c6_did_controller.py   <- C6b pins this
```

`0e895ba5…` was produced on 215 by running C5's and then C6's patcher over a
copy of the live bytes, and reading the md5 off the result. Handed either of the
two earlier md5s, `patch_c6b_did_controller.py` exits **3** and prints which
patcher to run first. `tests/c6b-patcher-contract.test.cjs` drives both of those
refusals, with the control that the *other* C6b patcher applies happily to the
same tree — so the refusal is about the chain, not about a broken suite.

### The UserController chain, and why "last" is the honest word for the second rung

`account-people-truth/apply-dist.sh`, `c1-guard-dist`, `c1-settings-privilege`,
`central-identity`, `central-office-policy`, `c7-delete-keeps-routing`,
`patch_info_via_email_tenant_scope.py`, `patch_outside_number_rows.py`,
`patch_people_stage1.py`, `patch_people_stage2_auth.py`,
`patch_user_update_preserve_profile.py` and `person-office-transfer` all name
this file. **Not one of them pins an md5**, so none can refuse and none can be
ordered against. C6b pins the bytes that are on 181 **today**, which are already
downstream of whichever of them has been applied. So C6b is last on this file,
and anything applied after it must re-cut its own anchors. That is stated rather
than worked around; there is no override flag in this package.

### The live bytes, and the restart

default-api on 181 restarted at **11:16:53 UTC on 21 September 2026**. That
restart was not this programme's. Both files were compared by **md5, not by
pid**, and both are OLDER than the process start, so the running process holds
exactly these bytes:

| File | md5 | mtime (181) | Newer than the process? |
|---|---|---|---|
| `controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` | 2026-09-18 13:37:57Z | no |
| `controllers/DID/DidController.js` | `dc6853b4626485df58c47b2fa57bf53f` | 2026-09-15 11:01:11Z | no |
| `routers/userRoute.js` | `ac41dd7ede656e708d5925be91fea952` | 2026-09-15 17:34:22Z | no |
| `routers/didRoute.js` | `b6e56b547b736310cc0a9a8dc78c53cf` | 2026-09-14 14:10:45Z | no |

---

## The five, one section each

### What the guard does, and why it is a second module rather than a bigger C6

C6's `governedWriteGuard` answers the **admin** question: the write is allowed,
so record it. Three of these five are a **person** changing their own displayed
number from their own session, and a person is exactly who a lock is against. An
audit entry is the wrong answer there; a refusal is the right one.

`src/governedFieldGuard.ts` → `dist/services/governedFieldGuard.js`. It requires
**nothing**; every model, service and reader is handed in by the patched call
site, which is what makes all of it testable without a database.

**It holds no second opinion about what a lock is.** It asks the two services
the deployed `CompanyPolicyLock` middleware asks — `CompanyPolicyService
.lockedViolations` and `SitePolicyService.lockedViolations` — and it asks them
the question the middleware asks: *would this save change a locked rule?* It
asks by handing them the stored settings blob and the stored blob with one key
replaced by a sentinel, and reading which features come back. Two sentinels of
different shapes are tried, because one of them could happen to read as the
stored value through a material reader.

The consequence is the property worth having: **this guard refuses exactly when
that middleware would refuse.** If a lock is one the middleware cannot see, this
cannot see it either, and the two are wrong together rather than disagreeing on
the same screen. It copies the middleware's other three decisions too — an
ADMIN is not subject to the lock (`CompanyPolicyLock.js:63-64`), `role` is never
enforced (`.filter(field => field !== "role")`, twice in the same file), and the
enforce/report split comes from `COMPANY_POLICY_LOCK` (default `report`) and
`OFFICE_POLICY_LOCK` (default `enforce`).

It **fails open and says so**: a policy read that throws does not take the
caller-id page down, but it comes back `known: false` rather than "not locked".

### 1. `user-update-caller-id` — `POST /api/user/update-caller-id`

`UserController.js:2463`, route `userRoute.js:67`, middleware
`validate(updateCallerId)` then `AuthMiddleware`. **No `CompanyPolicyLock`, no
role guard, no permission guard.** Reachable by any signed-in person.

An endpoint whose whole job is writing BOTH homes of `display_number` —
`users.caller_id` and `call_forwarding.outgoing_calls.default_caller_id` — with
nothing standing between it and a lock. The widest of the five.

- **Self-only, and it always was.** The uuid comes from `req.auth` and never
  from the body or the URL. That was checked rather than assumed, and a pair
  test sends a victim's uuid in the body and asserts the write still names the
  token's uuid. C6b adds a company scope to the read and the write as defence in
  depth, so a future body field cannot widen it silently. No admin-targeting was
  added: the endpoint has no target parameter and inventing one would be new
  surface, not a fix.
- **Now passes the lock decision.** Locked and changing → **403** with
  `locked_fields: ["display_number"]` and the column unchanged. Unlocked → saved
  (the control). A save that moves nothing is never refused, whatever the lock
  says, which is what keeps a locked person's own page saveable.
- **THE SEPARATE FINDING, AND IT IS FIXED.** Nothing checked that the number
  belongs to the person. `sanitizePhoneNumber` was the only thing standing
  between `req.body.caller_id` and both homes, so **any signed-in person could
  present any number on every outbound call**, including a number belonging to
  another company. `setDefaultDid` on this same platform already asks the right
  question, so C6b applies that endpoint's own rule here: the number must be one
  of the company's DID rows, and if that row is assigned to somebody it must be
  assigned to this person. A save that does not move the stored value is still
  allowed, so a person whose number predates the DID table is not locked out by
  a check that did not exist when their number was set. An unreadable DID table
  **fails closed** for a changing value.
- It also stops throwing a 500 for every person whose `call_forwarding` blob has
  no `outgoing_calls` node: the live line assumed one existed.

### 2. `did-set-default` — `POST /api/did/set-default-did`

`DidController.js:1124`, route `didRoute.js:49`, **`AuthMiddleware` only**.

**A correction to the brief, from the live bytes.** The brief describes this as
an ADMIN/system number action whose caller id is a side effect, to be allowed
and audited. It is not. It takes `const { uuid } = req.auth`, it has no role
guard, and it already checks `DIDNumber where did_number and user_uuid = uuid`.
It is a **person setting their own displayed number** — the same class as
`update-caller-id`. So it gets the same answer: the lock decision and a 403,
not an audit entry.

It also wrote **one home of two**. `users.caller_id` moved and
`call_forwarding.outgoing_calls.default_caller_id` did not, so the two declared
homes of `display_number` drifted apart on every single use. Both are written
now, company-scoped.

### 3. `did-buy-virtual` — `POST /api/did/buy-virtual-did`

`DidController.js:1921`, route `didRoute.js:42`, middleware `RateLimit` then
`signupPurchaseAuth`.

**A second correction, and a reassurance.** `company_uuid` and `uuid` arrive in
the **body**, which looks alarming. `signupPurchaseAuth`
(`middlewares/SignupTokenAuth.js:94-107`) binds both of them to the token and
returns 403 otherwise — that was read, not assumed. And the `existingDid`
refusal at the top confines the whole handler to a company that has never held a
number. So it is a **first-number creation path**, self-only and company-bound.

It is admin/system class and is **not refused**: a carrier order has already
been placed, and a 403 after the money has moved would be the wrong answer.
Instead:

- It runs `CompanyPolicyService.seedNewUserSettings` over its generated
  `settings` blob before writing — which is exactly what `addMember` does at
  `UserController.js:1331` and this path never did, so a company's rules are no
  longer skipped by whoever happens to buy the first number. Fails open to the
  generated blob, which is what this path wrote before.
- When the company has **locked** the displayed number and the requested caller
  id differs from the stored one, it **keeps the stored value** and records the
  attempt.
- It writes the second home consistently and scopes the write to the company.

### 4. `user-status-call-forwarding` — `POST /api/user/update-status`

`UserController.js:2423`, route `userRoute.js:66`, `AuthMiddleware` only.

**Which sub-paths it touches, precisely: one.** It reads the person's whole
`call_forwarding` column, sets `.status` from a validated `socket_status`, and
writes the whole column back. It carries no caller-supplied value into any
governed node.

So it is **not-governed**, `confinedTo: ["call_forwarding:status"]` — but only
once that claim is true by construction rather than by luck. The read and the
write are separated by two MongoDB round trips and there is no transaction, so a
number release landing in that window was silently undone and the person went on
presenting a number the company no longer held. C6b re-reads the row immediately
before the write and re-imposes the two governed sub-paths
(`outgoing_calls.default_caller_id` and `incoming_calls.closed_hour_action`).
The pair test drives exactly that race; the control proves the rest of the blob,
governed and ungoverned alike, still survives an ordinary call.

### 5. `user-bulk-role-settings` — `POST /api/user/assign-role-bulk-users`

`UserController.js:2320`, route `userRoute.js:55`, middleware `AuthMiddleware` +
`RequireAdminRole` + `RequirePermission(people.edit, target = body.users)` +
`validate`. Already company-scoped on both the read and the write, and already
running `decideRoleChange` per target before anything is written.

**The brief's premise does not hold on the live bytes, and that matters.** It
describes "a bulk role change that applies a role's settings template". The live
server applies **no template at all**: the only key it moves in the `settings`
blob is `settings.role`. There is nothing for a skip rule to skip today.

And the contradiction R-1 named is resolved rather than restated. The
`role-starter-template` row claimed starter settings are saved through
`user-update` and inherit its refusal. That was **right about the website and
silent about the server** — `src/lib/role-templates.ts` really does save through
`POST /api/user/update/:uuid?`, which carries `CompanyPolicyLock`; this endpoint
does not go near that route. Both rows now say which half they are about.

`role` itself is **not** lock-checked here, and that is the platform's own
answer rather than a new one: `CompanyPolicyLock` filters `role` out of both its
enforce and report lists, twice in the same file, because a person's settings
page has no role control and the ids the screens post could not be matched.

What C6b adds:

- **The website's rule, mirrored on the server.** Every governed settings value
  the person holds is re-imposed from their stored blob, so a bulk role change
  can move `role` and nothing else. If a template is ever applied here, it
  already cannot overwrite a value the person chose.
- `applyStarterSettings` is the server twin of `offerStarterOnRoleChange`, with
  R-9's ordering: **the lock is asked FIRST, before "does the person hold a
  value"**, because under a valueless lock the person holds nothing, which is
  exactly the state the fill branch treats as safe. The test runs both
  implementations over the same six cases and compares them.
- **One audit entry per run**, with counts (`applied` / `skipped_locked` /
  `skipped_chosen`). The two skip counts are **zero today and should be** — see
  above. The suite proves the rule really keeps a value when there is one to
  keep, so that zero means "nothing to skip" rather than "the check does
  nothing".

### 6. `person-delete-routing-clear` — `DELETE /api/user/delete/:uuid`

`UserController.js:881` (and, after C7, the same statement inside the re-ordered
block), route `userRoute.js:43`, middleware `AuthMiddleware` +
`RequireAdminRole` + `RequirePermission(people.delete, target = params.uuid)`.

**This is the door the fourth sweep found, and it was open for most of this
lane's work.** A raw `UPDATE users SET call_forwarding` whose verb and table
name sit on different lines, inside a template literal, inside a transaction —
which is why C5, C6 and R-1 all missed it.

It writes the governed sub-path `call_forwarding.incoming_calls
.closed_hour_action`, the second declared home of `business_hours`:
`helpers/removalRouting.js:183-185` rewrites that node to the colleague's own
voicemail when it pointed at the person being removed.

**THE WRITE IS RIGHT AND IS NOT TOUCHED.** Removing somebody has to be able to
re-point routing that named them, or the company is left ringing a person who is
gone. It is admin-only and company-scoped. What was wrong is the **silence**: a
company that LOCKED `business_hours` had no record the lock was overridden.

**The extension to `governedWriteGuard` is ADDITIVE, and checkably so.**
`noteRoutingRewrite` and `GOVERNED_ROUTING_ACTIONS` are new exports. Nothing
above them in that file changed — the action name is a separate const rather
than a new key on `GOVERNED_WRITE_ACTIONS`, so even that export's *value* is
untouched — and C6's own suite still passes at 36/36 with its own mutant still
failing 3. `tests/settings-features-test.cjs` checks the five earlier exports
are still there by name, with the control that the check can fail.

**It takes the lock answer rather than reading one.** Everything else in
`governedWriteGuard` reads the policy through `deps.readPolicy` and
`deps.lockedFieldsIn`, both of which only ever ask about `display_number`.
Widening those would have changed delivered behaviour. Instead the call site
wires `isFeatureLocked` to C6b's `governedFieldGuard.lockDecisionFor`, which
asks the two services the deployed middleware asks. So there is still exactly
one opinion in the platform about what a lock is.

**The audit row**, action `person.remove.locked_routing_rewritten`:

| | |
|---|---|
| who | `actor_uuid` — the administrator doing the removal |
| whose | `entity_uuid` — the **colleague** whose rule moved, not the leaver |
| which rule | `changes.locked_rule` and `changes.slots` |
| old → new | `changes.destination[slot].from` / `.to` |
| whose removal | `changes.removed_person` |
| how sure | `changes.lock` — `locked`, or `unknown` when the policy could not be read |

**Redaction is the platform's own.** `AuditLogService.record` runs
`redactAuditValue(event.changes)` on the way in (`AuditLogService.js:109` on
181), so these values go through exactly the same rules as every other audit
row. This module redacts nothing a second time.

Records **nothing** when the rule is not locked — that silence is the control
the pair harness is built on. Never throws: an audit writer that rejects is
swallowed and the removal still completes.

---

## HOW TO RE-RUN THIS SWEEP

**This is the method, written down so the next person can argue with it rather
than repeat it.** The sweep output is `live/user-record-writers-r2.json`.

Three sweeps in a row each believed they were complete, and each was defeated by
the same mistake: **they described what a write looks like and then searched for
that description.** C5 anchored on `User_1.default.update({` with the payload on
the same line. C6 widened it to every import binding, every verb, `bulkCreate`
and raw SQL — and still read the payload from the same line. R-1 widened it to
the *next* line. Each time the population was "lines that look like this", which
is a guess about the code dressed up as a search.

R-2 never matches a payload. Run each step over `ssh mcm-api-new` with the
script fed over **stdin**, so nothing is left on the host:

```bash
ssh mcm-api-new 'bash -s' < your-script.sh
```

**Step 0 — the population, and its control.** Count the `.js` files in
`/var/www/prod/default-api/dist` (496), then the files that BIND the User model
under any name at any relative depth:

```bash
grep -rlE 'require\("[./]*(\.\./)*models/User"\)' --include=*.js .
```

52 files. *Control:* the same pattern finds
`const User_1 = __importDefault(require("../models/User"))` at
`controllers/UserController.js:15`, a binding whose line number was already
known.

**Step 1 — every write verb on those bindings, whatever the payload.** For each
of the 52 files, extract the binding names from that file's own require lines,
then match every verb on each name. **No payload is ever matched**, which is why
no payload shape can hide:

```bash
for f in $(grep -rlE 'require\("[./]*(\.\./)*models/User"\)' --include=*.js .); do
  bindings=$(grep -oE 'const [A-Za-z0-9_]+ = [^=]*require\("[./]*(\.\./)*models/User"\)' "$f" \
             | sed -E 's/^const ([A-Za-z0-9_]+) .*/\1/' | sort -u)
  for b in $bindings; do
    grep -nE "\b${b}(\.default)?\.(update|save|upsert|bulkCreate|create|increment|decrement|destroy|set)\(" "$f"
  done
done
```

63 sites.

**Step 2 — instance style.** A row fetched, mutated, then saved: match
`<anything>.save(` and `<anything>.update(` and filter to person-ish names.

**Step 3 — raw SQL, ACROSS LINE BREAKS.** This is the step that found the thing
three sweeps missed, because `UPDATE` and `users` sit on different lines inside
a template literal:

```bash
grep -rniE '(update|insert +into|replace +into)[[:space:]]+`?(users|user_template|company_settings)`?\b' --include=*.js .
```

*Control:* the same pattern finds `ProfileSelfService.js:192`, the raw write the
table already carried.

**Step 4 — the company-level stores.** No file in default-api's dist binds a
`UserTemplate` or `CompanySetting` model at all. *Control for that zero:* the
identical model-binding pattern finds `models/User` in 52 files, so the absence
is real. Step 7 explains it.

**Step 5 — crons and workers.** Every file whose name says
cron/worker/job/sweep/purge, plus every `cron.schedule` and `setInterval`.
`CronController.js` is the only one that writes the `users` table.
*Control for that zero:* `CronController.js` **is** found by step 1, so a cron is
visible to the search that reported none of the others.

**Step 6 — routes to handlers.** 907 route declarations under `routers/`; trace
every step-1 site in a controller back to its route and middleware chain. **Note
for whoever re-runs this:** `routers/` also holds `.bak-*` files from earlier
patches. Express does not load them and they must be excluded, or the same route
appears eight times.

**Step 7 — tenant-api.** 45 distinct endpoints are called from default-api. Two
write a governed COMPANY-level home: `user/template/upsert` and
`user/company-settings/save`. That is why step 4's zero is real rather than
worrying — default-api reaches those stores through tenant-api, never directly.

**Step 8 — every other service on the host.** Twelve service roots under
`/var/www/prod` hold `DB_NAME=mycountrymobile_db`: calendar-api, campaign-api,
chat-api, contact-api, crm-integration-api, default-api, security-api, sms-api,
socket-api, socket-presence-api, tenant-api, video-api. Nothing under `/opt` has
a `.env` naming this database. Each was grepped for a User model binding, for
raw SQL against the three stores, and for an ORM write on a user/template/
company-settings binding. **Eleven of the twelve write nothing to any of the
three.** tenant-api is the one that does, and it owns the company-level stores
behind `TenantAuthMiddleware`, ADMIN only. *Control for those eleven zeros:* the
identical three greps run against default-api return 52, 2 and 63.

### What it found, and what is still open

| | |
|---|---|
| writers enumerated | 50 |
| new rows this sweep added to the table | 16 |
| still `unaudited` | **1** |

**`person-delete-routing-clear` — `UserController.js:881`. OPEN, AND NAMED.**

A raw `UPDATE users SET call_forwarding` inside `delete(req, res)`, reached from
`DELETE /api/user/delete/:uuid` (`userRoute.js:43`, `AuthMiddleware` +
`RequireAdminRole` + `RequirePermission(people.delete, target)`). Its verb and
its table name are on different lines, inside a template literal, inside a
transaction — which is exactly why C5, C6 and R-1 all missed it.

It writes the governed sub-path `call_forwarding.incoming_calls
.closed_hour_action`, the second declared home of `business_hours`:
`helpers/removalRouting.js:183-185` rewrites that node to the colleague's own
voicemail when it pointed at the person being removed.

The write itself is right — routing aimed at a removed colleague must not
dangle — and it is company-scoped and admin-only. What is missing is that a
company which **locked** `business_hours` has no record the lock was overridden.

Closing it properly means generalising C6's `noteGovernedOverwrite` from
`display_number` to any feature: its action table, its `displayNumberLocked`
read and its `changes` payload are all caller-id shaped. That is a change to a
module another lane has already delivered and tested, not the small shape this
lane closed five of. So it stays open, named, with its evidence.

---

## What is in here

| Path | What it is |
|---|---|
| `src/governedFieldGuard.ts` / `.js` | the module, and the CommonJS the patchers install |
| `build-guard.sh` | esbuild, **per file**, not bundled — the module requires nothing |
| `patchers/patch_c6b_user_controller.py` | three writers, five block-scoped edits |
| `patchers/patch_c6b_did_controller.py` | two writers, five block-scoped edits |
| `patchers/patch_c6b_person_delete_routing.py` | R-2's own finding, three block-scoped edits, chained after C7 |
| `live/DIDNumber.live.js` | the dependency C7 checks for, as it is on 181 |
| `live/user-record-writers-r2.json` | the fourth sweep, with every step and every control |
| `tests/governed-field-guard.test.cjs` | the five handlers lifted and executed, plus the mutant |
| `tests/c6b-patcher-contract.test.cjs` | the patchers driven end to end, every refusal in the chain proven with an acceptance beside it |
| `tests/person-delete-routing.test.cjs` | the colleague loop lifted from the fully chained bytes and executed |

The safety contract is **C6's `patchers/_patchkit.py`, imported rather than
copied**, so the two packages cannot drift apart on what `--check` means.

All three suites are in `npm run test:core`.

## The patchers' contract, proven rather than described

`tests/c6b-patcher-contract.test.cjs`, 71 assertions:

| | Result |
|---|---|
| `--check` (the default) | exit 0, and the whole target tree is byte-identical afterwards |
| **the control for that** | `--apply` on the same tree **does** change it |
| `--apply` | exit 0, backup taken in the same operation holding the original bytes, every written file passes `node --check` |
| `--apply` again | exit 0, `already patched`, file unmoved, **no second backup** |
| `--rollback` | exit 0, md5 back to the original, the marker gone, **and the module it installed removed with it** |
| a foreign file | **exit 3**, file untouched, nothing installed |
| C6b on the ORIGINAL DidController bytes | **exit 3**, naming `patch_c5_did_caller_id.py` |
| C6b on the POST-C5 DidController bytes | **exit 3**, naming `patch_c6_did_controller.py` |
| **the control for both** | the other C6b patcher applies to the same tree |
| C6b/routing on unpatched bytes | **exit 3**, naming `c7-delete-keeps-routing` and printing the whole ORDER, before it looks at any md5 |
| C6b/routing after C6b/user but before C7 | **exit 3**, still naming C7 |
| **the control for both** | after C6b/user AND C7 it applies, all three markers present, and a rollback puts back the post-C7 bytes exactly while leaving C7's marker alone |
| module load | the installed `governedFieldGuard.js` is **loaded from the bytes that land under the target** and its exports are called |
| the static marker test | every patcher's `MARKER` is the one its rollback checks for — and it is **not C6's**, because C6 patches one of the same files and a shared marker would make whichever ran second a silent no-op |

## The mutants

`tests/governed-field-guard.test.cjs` re-runs its whole suite against a guard
with three lines broken — the refusal never fires, the second home never lands,
and the preserved sub-paths are dropped. It fails **9 of 78** assertions.

`tests/person-delete-routing.test.cjs` re-runs its suite with the audit call
**deleted from the patched bytes**. It fails **4 of 15** assertions.

Both files exit non-zero if their mutant survives.

## What was NOT executed, and why

`buyVirtualDid` places a carrier order and opens a database transaction before
it writes, so the whole handler is not run. It is covered two ways instead: the
patched bytes are asserted to carry each of the three changes, and the decision
those changes insert is driven directly with the same locked/unlocked pair as
the others. That is weaker than the other four and it is said here rather than
implied.

The **office tier** is still ASSUMED, unchanged from C5 and C6:
`site_policy_sections` held 0 rows across all 82 tenants against a control of
111 live sites. No office has ever saved a policy, so no office-level refusal
has been exercised against anything real — including the ones in this package,
whose office cases are driven with a fake policy service. **C4** is what makes
it exercisable.

---

**A patch on disk is not a patch in the running process.** Applying any of this
changes nothing until default-api is restarted, and that is a separate step that
needs the owner's approval. Deploy is not approved.
