# Lane I — making the Location tier act. 20 September 2026

**Builder: VoIP Engineer. Status of everything here: TESTED at most.**
Nothing is CONFIRMED, nothing is deployed, no service was restarted, and **no
call was placed.**

Every measurement below names its host. **`104.194.8.181` ("181", hostname
`reliablesite`) is the runtime** — the switch, the API and the databases.
`134.119.214.215` ("215") holds source and this repo. `142.93.121.121` was not
touched.

**181 was read-only except for one named, reversible write**, described and
accounted for in §3. No tenant's policy value was changed, no service restarted,
no file on 181 modified.

---

## The short answer

The chain has **two** breaks, not one, and neither is the resolver.

| Link | State |
|---|---|
| Office Policy screen | **Works.** Built, deployed, linked, and careful — it refuses to create a row from an untouched draft |
| `POST /site/policy/save/:site_uuid` → `site_policy_sections` | **Broke on 17 September. Fixed in the deployed build on 18 September. Never exercised since.** Three save transactions rolled back; none ever committed |
| `site_policy_sections` → `site_policy_section()` on the switch | **Works. Proven live today** with a real row and two negative controls |
| `effective_policy_node()` → `resolve_policy_node()` | **Works, including the office lock.** Not changed |
| Resolver → the call | **Breaks for business hours.** An office schedule can never close a call, because the timezone it needs is structurally excluded from the section it lives in |
| Resolver → the call | **Dangerous for recording.** The first office row — including a lock-only one the screen will save — silently stops recording for **8 of 83 tenants** |

The last two are what I built against. Both are switch-side, both are one
patch, and **that patch changes nothing on the platform today, by
construction**: it only acts once an office row exists, and there are none.

**The three "deleted rows" were never rows.** See §2 — that finding rewrites
what this project currently believes about why the tier was abandoned.

---

## 1. Proving the running code is the code I read

| Check | Result |
|---|---|
| `systemctl show fs-xml-api` | `ExecStart=/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`, `MainPID=3104258` |
| Process start | `Sun 2026-09-20 06:10:37 UTC` |
| File mtime | `2026-09-20 06:08:29` — **the process is 128 seconds newer than the file**, so the running code is the file on disk |
| md5 on 181 | `390acb4386a1696ad8fb7ade24bd4449`, 6,755 lines |
| md5 of my local copy | `390acb4386a1696ad8fb7ade24bd4449` — byte-identical |

This is the P1-9 build, the one deployed at 06:10 UTC. Everything below was read
from it.

### The office tier has still never executed — re-measured, not quoted

`journalctl -u fs-xml-api --since "14 days ago"` on 181: **282,924 lines.**

| Marker | Count |
|---|---|
| `operational-hours policy resolved` | **0** |
| `display-number policy resolved` | **0** |
| `recording policy resolved` | 5 |
| — *positive controls, same journal* — | |
| `voicemail light answered` | 130,329 |
| `display-number rule applied` | 551 |
| `personal hours closed` | 35 |
| `outside opening hours` | 282 |
| `central office policy lookup failed` | 264 |
| `ZZINVENTEDMARKERZZ` (negative control) | 0 |

All five `recording policy resolved` lines are the P1-9 person tier running,
and all five read `"source": "company", "locked_by": "company"`. They are one
tenant (`97c247e7…`), one site, one person, between 06:16 and 07:22 UTC today.
**The person tier is alive; no person's own preference has yet decided a call,
and the office tier has still never run.**

---

## 2. The three rows were never rows — they were three rolled-back saves

This project believes `site_policy_sections` "held three rows that were created
and deleted", read from `AUTO_INCREMENT = 4` on an empty table. **That reading
is wrong, and the correction matters because it changes the diagnosis from
"somebody changed their mind" to "the save failed".**

MySQL on 181 has `log_bin = ON`, and the binary logs reach back to
**10 September 13:35** — earlier than the table itself, which was created by a
Sequelize migration recorded *inside* `binlog.000003`.

Counting the table name in the raw binlogs (the ROW-format `Table_map` event
carries it in plain text):

| Binlog | `site_policy_sections` | `site_policy_history` | control: `company_profile_history` |
|---|---|---|---|
| `binlog.000001` | 0 | 0 | 0 |
| `binlog.000002` | 0 | 0 | 0 |
| `binlog.000003` | 6 | 4 | 4 |
| `binlog.000004` | 0 | 0 | 3 |
| `binlog.000005` (before my write) | 0 | 0 | 0 |
| `ZZNOSUCHTABLEZZ` (negative control) | 0 | — | — |

All ten occurrences in `binlog.000003` were located by byte offset and read.
Every one is DDL: `CREATE TABLE` plus three index `ALTER`s from the migration,
and two `ALTER TABLE … CONVERT TO CHARACTER SET utf8mb4 COLLATE
utf8mb4_unicode_ci` at **17 Sep 12:51:40**. **Not one row event, ever.**

**The control that makes that zero mean something.** Decoding `binlog.000004`
finds three `### INSERT INTO mycountrymobile_db.company_profile_history` row
events, matching that table's three rows exactly. And after my own write in §3,
`binlog.000005` contains one `### INSERT INTO` and one `### DELETE FROM` on
`site_policy_sections`. **The binlog does record row events on this exact table.
It has simply never had one to record before mine.**

So the `AUTO_INCREMENT` counters record **allocations, not rows**. InnoDB burns
an auto-increment value on a failed insert and does not give it back on
rollback. Three section ids (1, 2, 3) and two history ids (1, 2) were allocated
and every transaction rolled back.

### What rolled them back

`SitePolicyService.save()` writes the section row, then a
`site_policy_history` row, then a `domain_outbox` event, in one transaction.
The two builds present on 181 from 17 September —
`SitePolicyService.js.bak-central-media-20260917-1225` and
`SitePolicyService.js.bak-20260917-2045-central-office-management` — bind the
raw ISO-8601 timestamp straight into `site_policy_history.created_at`, a
`DATETIME`:

```js
        correlationId,
        current ? JSON.stringify(current) : null,
        JSON.stringify(saved),
        occurredAt,                      // "2026-09-17T12:45:33.123Z"
```

`@@sql_mode` on 181 includes `STRICT_ALL_TABLES`. Reproduced on 181 in a
session-local `TEMPORARY` table, with a positive control first:

```
--- CONTROL: the form the CURRENT build binds (occurredAtSql) ---
2026-09-17 12:45:33                                     accepted

--- THE 17 SEPTEMBER FORM: raw ISO-8601 with T and Z ---
ERROR 1292 (22007): Incorrect datetime value: '2026-09-17T12:45:33.123Z'
                    for column 'created_at' at row 1
```

The **current** deployed build (`SitePolicyService.js`, 18 Sep 13:27) fixes it,
and says so in its own comment:

```js
/* MySQL DATETIME does not accept the ISO `T`/`Z` form in strict mode.
   Keep ISO-8601 in the event contract, but bind the same UTC instant
   in the database's accepted millisecond DATETIME representation. */
const occurredAtSql = occurredAt.slice(0, 23).replace("T", " ");
```

`occurredAtSql` appears **2×** in the current build and **0×** in both
17 September builds.

**What I can and cannot claim.** I can claim: three save transactions allocated
ids and none committed; the code deployed that day contained a defect that
would do exactly that; the defect is fixed in the build running now. I **cannot**
date the three attempts — a rolled-back transaction leaves no binlog trace — and
I cannot prove that this particular defect, rather than the collation fault
below, was what rolled back each one. Two of the three got as far as allocating
a history id, which is consistent with the `created_at` failure; one did not,
which is not.

**The collation fault, dated.** The 264 `central office policy lookup failed`
errors run from **17 Sep 12:02:20 to 12:51:16** and stop 24 seconds before the
`ALTER … CONVERT` at 12:51:40. They are the switch's own `JOIN sites`, which
threw `1267 Illegal mix of collations` while the policy tables were
`utf8mb4_0900_ai_ci` and `sites` was `utf8mb4_unicode_ci`. That fault is fixed
and does not reproduce — §3 proves the same JOIN now works on a real row.

**So the honest sentence is:** on 17 September somebody used the Office Policy
screen, three times, and every save failed. The two faults they would have hit
are both repaired in the code running today. **Nobody has tried since.**

---

## 3. The chain, proven live, with a row that no longer exists

The permitted experiment. **Tenant `e4f936d2-4219-4b45-8b00-76e57581b384`,
site `4bbd4300-ae29-4291-a633-6df366431eab` ("Test Location", created
11 Sep).** Chosen because it has **0 users and 0 numbers** — controls run first,
against a live site that returned 2 users — so no call path on the platform can
reach it. `site_policy_section()` is only ever called with a site taken from a
user row or a DID row.

One row inserted, read back through **the switch's own `SELECT`, copied
verbatim from `dialplan_service.py:1804-1811`**, then deleted:

```
id  uuid                                  section            version  updated_by_name
 4  1a11e11a-1a11-4a11-8a11-1a11e11a1a11  operational_hours        1  LANE-I chain proof

--- THE SWITCH QUERY, VERBATIM ---
{"type": "weekly", "apply": true, "value": {"monday": {...}}, "locked": false}

--- NEGATIVE CONTROL: same query, wrong tenant       -> no rows
--- NEGATIVE CONTROL: right tenant, unsaved section  -> no rows
--- REMOVING THE PROOF ROW ---
rows_after_cleanup  0
```

**Result: the database link and the switch's read are sound on today's schema,
and tenant isolation holds in both directions.** The collation fault does not
return.

**Disclosed side effect.** The proof row took `id 4` — which independently
confirms the counter was genuinely at 4 — and deleting it left the counter at
**5**. `site_policy_sections` and `site_policy_history` are both back to **0
rows**, `domain_outbox` still holds **0** `office.policy.*` events against a
control of **4** `company.profile.updated.v1`. Nothing else on 181 was written.

**What this does NOT prove:** that the API's save route works today. I did not
authenticate to it, and the fixed build has never been exercised. That is the
first item of the handover in §7.

---

## 4. Break one — a location's business hours can never close a call

This is the break that matters most for the owner's sentence *"each location
owns its timezone, business hours…"*, and it fails silently rather than
erroring.

`business_hours_state()` (line 2203) reads its clock from **inside** the hours
node:

```python
tz_name = str((_as_object(_as_object(settings.get("regional")).get("timezone"))).get("value") or "").strip()
```

and for a `weekly` schedule, line 2265:

```python
    if tz is None:
        return OPERATIONAL_HOURS_UNKNOWN
```

Unknown never diverts. And an **office** hours node can never carry `regional`:

- the deployed contract `OFFICE_POLICY_CONTRACTS["operational_hours"]`
  (`dist/services/policyRegistry.js`) allows only `type`, `value`, `holidays`,
  `closed_hour_action` plus `apply`/`locked`/`override`. Anything else is a
  **400**;
- the screen strips it on purpose — `office-policy.tsx:104`, *"the location
  record owns the timezone"*;
- the registry agrees: `definition("regional", …)` puts the office clock at
  **`sites.timezone`**, not in the section.

So a location could save 09:00–17:00, the switch would log
`operational-hours policy resolved`, and every call would still be judged
**unknown**. Only `24_hours` (always open) and holidays (which fall back to UTC
dates) would do anything at all.

**The data is there and the query already joins the table.** All **98** live
locations on 181 have a valid IANA timezone in `sites.timezone` — 91
`Asia/Kolkata`, 2 `America/New_York`, and one each of `America/Bogota`,
`Africa/Lagos`, `America/Mexico_City`, `Europe/Paris`, `America/Toronto`.
`site_policy_section()` already does `JOIN sites s`. It selects `p.settings`
and nothing else.

**FIX A** selects `s.timezone` too, and fills in `regional.timezone.value` for
the `operational_hours` section only, when the node does not already carry one.

---

## 5. Break two — the first office row would change people it says nothing about

This is the trap the brief named, and it is the same class that stopped P1-9
from simply deleting its gate. It is bigger than that one was.

`_rule_flags()` (line 398) defaults `apply` to **False** for a node with no
`apply`/`locked`/`override` boolean, and `resolve_policy_node()` ignores a node
whose apply is False. **The legacy readers do not consult `apply` at all:**
`company_recording_policy()` (3296) reads `automatic.enabled` directly, and the
legacy hours branch ORs the company schedule with the legacy `site_hours` block.

So the instant *any* office row exists for a location, the decision moves from a
flag-blind legacy reader to a flag-strict resolver — and every company whose
node has no `apply: true` loses its setting. The live Office Policy screen will
create such a row from **one tick**: it requires `apply` **or** `locked`
(`office-policy.tsx:227`), so **lock only** is reachable.

### Measured on all 83 live tenants, by running the real functions

Every distinct company `recording` shape on 181 — 13 of them, covering all 83
tenants — run through the extracted `effective_recording_policy`:

| Tenants | Company shape | today | with a lock-only office row |
|---|---|---|---|
| 6 | `enabled: true, value: all`, **no flags** | `all` | **`off`** |
| 1 | `override: false`, `enabled: true` | `all` | **`off`** |
| 1 | `apply: false, locked: false`, `enabled: true` | `all` | **`off`** |
| 75 | everything else | — | unchanged |

**8 of 83 tenants silently stop recording**, named:
`mcm_1785312032037`, `mcm_1787814329776`, `mcm_1788355756574`,
`mcm_1789459816142`, `mcm_1789460911794`, `mcm_1789463982955`,
`mcm_1789464230809`, `mcm_1789467766626`.

**And it is not only the 12 people who have no saved preference.** Lines 5759,
5807 and 5849 call `effective_recording_policy(db_name, company_uuid,
did_row.get("site_uuid"))` with **no user and no extension** — the queue, IVR
and other non-person inbound routes. Those resolve with `user_node = None` too,
so **every inbound call arriving on that location's numbers** flips. Recording
is the one setting in this file whose own comment says uncertainty must mean
*do not*; this would make it mean *do not* for a company that said *do*.

The same shape applies to hours: an office hours row that applies nothing drops
the company schedule **and** the legacy `site_hours` block in the same instant,
and a company that shuts at night starts ringing empty desks all night.

**FIX B**: when the resolver claims nothing at all — `node is None` for
recording, `{}` for hours, which happens **if and only if** `source == "none"` —
use the pre-office answer instead of the resolver's empty one. An office rule
then changes exactly the calls it speaks about.

This is the same principle the reference model states for locking: a rule that
does not assert a value does not erase one.

### Why `node is None` is exactly `source == "none"`

`resolve_policy_node()` only ever assigns `value` from a node it has already
tested `is not None`. So the value is None precisely when no tier claimed it.
And after the P1-9 gate, `user_node is None` can only reach the resolver when an
office row exists. **The fall-back is therefore unreachable on today's
platform**, which is why the patch is provably inert until the first save.

---

## 6. What I built

| File | What |
|---|---|
| `backend-patches/fs-xml-api/patch_office_tier_safe_activation.py` | The three edits, `--check` by default |
| `tests/office-tier-activation-test.py` | Real function bodies, before and after |

### The patch, exercised end to end against a byte-identical copy

```
1. DRY RUN (the default)      anchors found, 10 assertions hold, md5 unchanged
2. APPLY                      390acb43… -> 898293fedd937bf0624e213113cae008
3. SECOND APPLY               ALREADY APPLIED - nothing written, md5 unchanged
4. ROLLBACK                   restored to 390acb43…, marker absent - undo proven
5. SECOND ROLLBACK            ALREADY ROLLED BACK - nothing written
```

It refuses any file whose anchors are not present **exactly once**, `py_compile`s
the candidate before going near the file and the file after, writes its backup in
the same operation as the rewrite, and **never restarts `fs-xml-api`**. Ten
assertions run on the patched text before it is allowed to be written, including
that `resolve_policy_node`, `_rule_flags` and `display_number_caller_id` are
still present unchanged and that the P1-9 gate survived.

### The test — what stays identical is the point

```
1. THE UNTOUCHED FUNCTIONS - byte-identical source in both files
   resolve_policy_node IDENTICAL   _rule_flags IDENTICAL
   _masking_of IDENTICAL           _recording_mode IDENTICAL
   company_recording_policy IDENTICAL  effective_policy_node IDENTICAL
   business_hours_state IDENTICAL  display_number_caller_id IDENTICAL

2. RECORDING - 13 real company shapes x 4 person shapes x 4 office rows
   198 combinations byte-identical, 10 changed.
   52 of the identical ones have NO office row - that is every call on
   the platform today, because site_policy_sections holds 0 rows.

3. THE REGRESSION THIS PATCH EXISTS TO PREVENT
   6 x ON all, NO flags                    today=all before-fix=off after-fix=all OK
   1 x ON all, override:false only         today=all before-fix=off after-fix=all OK
   1 x ON all, apply:false locked:false    today=all before-fix=off after-fix=all OK
   8 of 83 tenants would have lost recording on the first lock-only
   office row. After the patch, none of them do.

4. THE OFFICE CLOCK
   07:30 Asia/Kolkata, office shut   before=unknown  after=closed
   11:30 Asia/Kolkata, office open   before=unknown  after=open
   CONTROL a location with no timezone stays unknown             (both files)
   CONTROL a node with its own regional keeps America/New_York   (not overwritten)
   CONTROL recording / display_number / voicemail_pin            (untouched)

5. DISPLAY NUMBER - deliberately not edited
   72 combinations, all byte-identical.

6. THE OFFICE LOCK
   office applied + locked, person has a value    source=office  locked_by=office
   office applied, NOT locked, person has a value source=user    locked_by=None
   office LOCK ONLY, person has a value           source=user    locked_by=office
   office LOCK ONLY, person has nothing           source=none    locked_by=office
   company locked beats an applied office rule    source=company locked_by=company
```

The 13 company shapes are not invented — they are every distinct shape of the
`recording` node on 181, read the way `company_section()` reads it
(`company_settings` first, then the `Company Default` `user_template` row), and
the count beside each is how many of the 83 tenants have it.

### The coordinator's question: does the office lock outrank the person?

**Yes, and it already does, implemented identically to the company's.** Section
6 above is the running proof, and it needed no change:

- `office_apply=True, office_locked=True` → the person is overridden,
  `source=office`, `locked_by=office`.
- `office_locked=True` **without** apply → the person's own stored value is
  **kept** and merely marked read-only (`source=user`, `locked_by=office`). That
  is the reference product's "making unselected settings read-only" semantics
  exactly, and nothing in this lane overwrites a person's stored value.
- A company lock still outranks an applied office rule.

**One gap in that picture, and it is on the screen, not the switch.**
`src/lib/company-policy.ts` resolves company → person only, with no office
argument, so an office lock would be invisible on a person's own settings page:
they would be invited to change something the switch will override. Lane B built
`src/lib/effective-policy.ts` for exactly this and it is not yet wired to a
screen. Not mine, named so it is not lost.

---

## 6a. A separate defect, reported and deliberately NOT fixed

`_rule_flags()` maps the legacy `"override": false` to **`apply=False,
locked=True`**, and `resolve_policy_node()` short-circuits the whole office
branch when the company is locked:

```
company {"override": false, automatic.enabled: true}
  company flags (apply, locked) = (False, True)
  office  {"apply": true, ...}  flags = (True, False)
  -> source=none/user, locked_by=company     the office node is never consulted
```

So on tenant **`mcm_1787814329776`**, an administrator can save an office rule,
see *"1 office rule saved and versioned"*, and the switch will ignore it
forever — because a legacy `override: false` that nobody typed as a lock is
being read as one.

**I did not fix this**, for three reasons: `_rule_flags` is mirrored in the
deployed API (`dist/services/settingsHierarchy.js`), so changing one side
desyncs the screen from the switch; the coordinator's instruction is that the
resolver is not the thing to change; and what `override: false` *means* is a
product decision about existing customer data, which belongs to the owner. It is
one tenant today. **It will be every tenant that ever saved a company rule
through the old screen.** Raise it as its own row.

---

## 7. Deploy handover — for a developer who was not in this conversation

**Nothing here is deployed. Do not deploy any of it without the owner's explicit
approval, and never while another agent is deploying.**

### 7a. What is on the branch

| | |
|---|---|
| Branch | `build/lane-i-location-tier-20260920` (pushed; **not merged, not deployed**) |
| Patch | `backend-patches/fs-xml-api/patch_office_tier_safe_activation.py` |
| Test | `tests/office-tier-activation-test.py` |
| Target | `104.194.8.181:/opt/fs-xml-api-1.2.5/dialplan_service.py`, md5 `390acb4386a1696ad8fb7ade24bd4449` |
| Result md5 | `898293fedd937bf0624e213113cae008` — predicted; if `--apply` produces anything else, stop |

No frontend file was touched in this lane, so there are no `test:core`, `tsc -b`
or `vite build` exit codes to report for it. The three gates were failing before
this lane started, on `src/lib/billing-money.ts`, which is another lane's
uncommitted work — see `docs/SHEET-LANE-B-COMPANY-2026-09-20.md` §13.

### 7b. Do this first, before the patch is even considered

**Prove the API save works on the fixed build.** It has not run since 18
September and three earlier attempts failed.

1. Sign in as an admin of a staging tenant and open
   `/admin-settings/company/locations/<a location>/policies`.
2. Tick **Apply** on **Business hours** only. Save.
3. Expect *"1 office rule saved and versioned."*
4. On 181, confirm behaviourally, not by the toast:
   ```sql
   SELECT id, company_uuid, site_uuid, section, version FROM mycountrymobile_db.site_policy_sections;
   SELECT COUNT(*) FROM mycountrymobile_db.site_policy_history;
   SELECT event_type, status FROM mycountrymobile_db.domain_outbox WHERE event_type LIKE 'office.policy%';
   ```
   All three must be non-empty. If the section row is absent but the counter has
   moved again, the transaction rolled back again — capture the API error and
   stop.
5. **Do not pick a tenant from the eight named in §5** for this, and do not pick
   `mcm_1787814329776`. Pick one whose company recording node is `enabled:
   false`, so a mistake cannot start or stop a recording.

If step 4 fails, **the patch is not the problem and must not be deployed as a
fix for it.** The break is API-side and belongs to the full-stack lane.

### 7c. Then, and only then, the switch patch

```bash
# 1. Dry run. This is the default and writes nothing.
python3 patch_office_tier_safe_activation.py /opt/fs-xml-api-1.2.5/dialplan_service.py

# 2. Write the file, with its backup, in one operation.
python3 patch_office_tier_safe_activation.py /opt/fs-xml-api-1.2.5/dialplan_service.py --apply

# 3. Prove it is idempotent before you go near the service.
python3 patch_office_tier_safe_activation.py /opt/fs-xml-api-1.2.5/dialplan_service.py
#    -> ALREADY APPLIED - nothing written, md5 unchanged
```

**The patch does not restart anything, and writing the file is not deploying
it.** Until `fs-xml-api` is restarted the running process keeps its old code in
memory. That restart is a separate decision, needs the owner's approval, and
must be taken at a quiet hour: it is the process that answers every dialplan
request on this platform.

After a restart, confirm the running code is the file:
```
systemctl show fs-xml-api -p ExecMainStartTimestamp -p NRestarts
ls -l --time-style=full-iso /opt/fs-xml-api-1.2.5/dialplan_service.py
```
The process must be **newer** than the file, and `NRestarts` must be 0.

### 7d. The real-call verification still owed — this is the part nobody has done

A passing test means least here. **Five calls, in this order.** Every one needs
a journal line, a `call_history` row, and the two of them agreeing.

1. **The office clock, the point of the whole lane.** A location with a weekly
   schedule saved and applied, and a timezone in `sites.timezone` that is
   *currently outside* those hours. Call a number routed to an extension at that
   location. Expect `operational-hours policy resolved … source=office` — **a
   marker that has appeared 0 times in 14 days and 282,924 lines, so its first
   appearance is itself the proof** — followed by `outside opening hours` with
   `closed_by="resolved company/office/user policy"`, and the caller diverted.
2. **The control that proves it is the office and not the company.** The same
   call during those hours. Expect `operational-hours policy resolved` and **no**
   `outside opening hours`. The call connects.
3. **The regression control, and it is the one that matters legally.** A tenant
   from §5 — company recording `enabled: true` with no `apply` — with a
   **lock-only** office row saved on a location, and a person there who has saved
   no recording preference. Call them. Expect `recording policy resolved …
   mode=all`, **a recording file, and `recording_duration > 0`**. Before the
   patch this call records nothing. If it records nothing after it, roll back.
4. **The do-nothing control.** Any location with **no** office row at all.
   Expect behaviour identical to today and **no** `operational-hours policy
   resolved` line. If that line appears for a location that saved nothing, the
   gate was widened too far and the patch is wrong.
5. **The person still wins when nobody locked them.** A person with recording
   explicitly **off**, at a location whose office row applies recording but does
   **not** lock it. Expect `source=user mode=off` and no recording. The office
   must not overwrite a person's own choice — that is the reference model's rule
   and the owner has confirmed it.

CDR rows for all five. Until calls 1 and 3 exist, this is **CLAIMED**, not
CONFIRMED, and the Location tier is still a screen.

### 7e. Rollback

```bash
python3 patch_office_tier_safe_activation.py /opt/fs-xml-api-1.2.5/dialplan_service.py --rollback
```
It restores the backup, re-checks the md5, and fails loudly if the marker
survives. Then restart `fs-xml-api` — the rollback alone does not undo a
restart. Office hours go back to answering "unknown", and the pre-office
recording fall-back goes away. Since no office row can exist unless somebody
saved one, **deleting that row is also a complete rollback** and does not need a
restart at all; it takes effect within the 60-second policy cache.

### 7f. What must NOT be done

- **Do not seed `site_policy_sections`.** A migration that invents office policy
  for 98 locations writes rules no administrator authored, and §5 shows what the
  first row does. The tier is designed to activate on a real first save. Both
  earlier audits reached the same conclusion independently.
- **Do not "fix" `_rule_flags` to make `override: false` mean unlocked** without
  changing `dist/services/settingsHierarchy.js` in the same release. The screen
  and the switch would disagree about who is locked.
- **Do not deploy 7c before 7b passes.** The patch protects an activation that
  cannot happen yet.

---

## 8. What I did not establish

- Whether the API's save route works today. The code defect that broke it is
  fixed in the deployed build; **nobody has run it since**, and I did not
  authenticate to it. §7b is that test.
- Which of the two 17 September faults rolled back each of the three attempts. I
  can date the window and name both faults; I cannot attribute them per attempt,
  and a rolled-back transaction leaves nothing to attribute from.
- Anything by real call. No call was placed. That is §7d and it belongs to a
  deploy, not to a build.
- `voicemail_pin`, `transcription` and `ai_call_monitoring` at office level.
  They are resolved outside the dialplan, in the API's post-call path. Out of
  scope here and untouched.
- I could not find `docs/PROGRAM-BOARD.md`'s "THE REFERENCE MODEL GOVERNS"
  section on any branch visible from this worktree (`origin/main`,
  `origin/integration/all-lanes-20260920`,
  `origin/build/lane-b-company-locations-20260920`,
  `origin/lane-f-foundations-20260920` all return 0). I worked from the
  coordinator's quotation of it and have said so rather than implying I read the
  board.

---

## 9. State

| Thing | State |
|---|---|
| §1-§5, the diagnosis | **OPEN** — evidence only, no auditor has retested it |
| The chain proof in §3 | **TESTED** — a real row, real controls, removed |
| The patch and test | **TESTED** — apply, re-apply, rollback, re-rollback all exercised; 6 sections, 0 failures |
| Live behaviour | **OPEN** — no call has been placed, and the office tier has still never run |
| Merge | not requested |
| Deploy | **not done, and not to be done without the owner's explicit approval** |

Per the working agreement I am the builder here and **may not mark my own work
CONFIRMED.** This goes to the Auditor as **CLAIMED**, with §7d's five real calls
as the retest.
