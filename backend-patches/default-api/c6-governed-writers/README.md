# C6 — the writers C5 declared, closed; and C10's contact-centre retention

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing in this package has
been applied, installed, restarted or reloaded on any host. Every piece of
evidence below came from **181** (`ssh mcm-api-new`, 104.194.8.181), read-only,
on 21 September 2026, or from **215** (this machine).

Two separate deliverables share this directory because they share the patch kit:

1. **Part 1** — every writer of a governed value that C5 left `unaudited`.
2. **Part 2** — a standalone follow-on to `c10-voicemail-levels` that teaches
   the nightly purge to read a contact centre's own retention out of MongoDB.

---

## ORDER — read this before running anything

| File | Who patches it | C6's position | md5 C6 pins |
|---|---|---|---|
| `dist/controllers/DID/DidController.js` | `c5-settings-resolver/patch_c5_did_caller_id.py`, then C6 | **second** | `2e43cf0e816b67ae72f5c1293641e845` (post-C5) |
| `dist/controllers/DID/DidwwControllerOwn.js` | C6 only, in this programme | **first** | `30cf31b36b60f7b6cc8db5d45154b6c6` (original) |
| `dist/controllers/DID/DidwwController.js` | C6 only | **first** | `506e597b5d089ebc1b642591aae657fa` (original) |
| `dist/services/DeletedUserService.js` | C6 only | **first** | `5aa482d1d0080c5485ca901a376c6af1` (original) |
| `dist/services/RetentionSweepService.js` | `c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py`, then C6 | **second** | `f23492674a7a32f2294b4db78d8e8cc1` (post-C10) |
| `dist/helpers/CommonHelper.js` | three unpinned packages, then C6/R-1 | **last** | `5b4c2de0688aa3fe9ae815ab63a67000` (live today) |
| `dist/controllers/CronController.js` | five unpinned packages, then C6/R-1 | **last** | `1b62a0ce82c0f72fe50ab5a6b1a9e497` (live today) |

### The two R-1 files, and why "last" is the honest word

`patch_default_after_ring_voicemail.py`, `plans-billing/patch_sms_allowance.py` and
`renewal-price-lock/patch_default_api_renewal_honours_snapshot.py` all name
`CommonHelper.js`. `patch_did_renewal_never_deletes_included.py`,
`patch_auto_recharge_hardening.py`, `plans-billing/addons/patch_addon_cron.py`,
`own-plan-visibility/patch_default_api_storage_cron_own_plan.py` and
`signup-v2/patch_default_api_renewal_price_lock.py` all name `CronController.js`.
**None of the eight pins an md5**, so none of them can refuse and none can be
ordered against. The two R-1 patchers pin the bytes that are on 181 **today**,
which are already downstream of whichever of those eight has been applied. So
C6/R-1 is last in the chain on both files, and anything applied after it must
re-cut its own anchors.

```
# Part 1
python3 patchers/patch_c6_did_controller.py   --root /var/www/prod/default-api --apply   # AFTER c5
python3 patchers/patch_c6_didww_own.py        --root /var/www/prod/default-api --apply
python3 patchers/patch_c6_didww_provider.py   --root /var/www/prod/default-api --apply
python3 patchers/patch_c6_person_purge.py     --root /var/www/prod/default-api --apply

# Part 1b - RE-AUDIT R-1, the two doors neither sweep saw. Order-independent.
python3 patchers/patch_c6_common_helper_release.py --root /var/www/prod/default-api --apply
python3 patchers/patch_c6_cron_purge_release.py    --root /var/www/prod/default-api --apply

# Part 2 — AFTER c10-voicemail-levels
python3 patchers/patch_c6_queue_retention.py  --root /var/www/prod/default-api --apply
```

`--check` is the default on every one of them and writes nothing.

### The chain problem this package does NOT create, and does not hide

The release candidate records that `UserController.js` and `AuthController.js`
are each patched by several packages that all pin the ORIGINAL md5, so the
second to apply refuses. C6 patches neither of those files. It does share one
file with another un-applied package:

> `backend-patches/default-api/patch_tenant_scope_did_and_card.py` documents
> `DidwwControllerOwn.js` at md5 `30cf31b36b60f7b6cc8db5d45154b6c6` — the same
> original bytes C6 pins. Whichever of the two is applied second **will refuse**,
> correctly.

That is stated rather than worked around. There is no override flag in this
package. The operator picks an order and re-cuts the loser's anchors against the
bytes that are actually there, which is the only safe answer.

### The live bytes, and the restart

default-api on 181 restarted at **11:16:53 UTC on 21 September 2026** (pm2 id 23,
58 minutes' uptime when read at 12:15Z). That restart was not this programme's.
Every file this package patches was compared by **md5, not by pid**:

| File | md5 | mtime | Newer than the process? |
|---|---|---|---|
| `DidController.js` | `dc6853b4626485df58c47b2fa57bf53f` | 2026-09-15 11:01:11Z | no |
| `DidwwController.js` | `506e597b5d089ebc1b642591aae657fa` | — | no |
| `DidwwControllerOwn.js` | `30cf31b36b60f7b6cc8db5d45154b6c6` | — | no |
| `DeletedUserService.js` | `5aa482d1d0080c5485ca901a376c6af1` | — | no |
| `RetentionSweepService.js` | `a5a6899d99ba40c902a0b7999b9c4db6` | 2026-09-09 19:14:35Z | no |
| `CompanyPolicyLock.js` | `90de325bd57580f44f27b25389c52581` | 2026-09-17 13:53:43Z | no |

Every file is OLDER than the process start, so the running process holds exactly
these bytes. All five md5s C5 recorded are unchanged, so the restart reloaded
the same code rather than new code.

---

# PART 1 — the nine, which were fourteen

## The sweep was re-run, and it was wrong

C5's sweep (`c5-settings-resolver/live/user-record-writers.json`) was anchored on
`User_1.default.update({` with an **object literal**. That shape is blind to
four things this dist really does:

| Shape | Example | Found by C5? |
|---|---|---|
| a VARIABLE argument | `User_1.default.update(userCond, …)` | **no** |
| a different import binding | `User_2.default.update({ settings }, …)` | by luck, via the generic grep |
| `bulkCreate` | `User_1.default.bulkCreate(values, …)` | **no** |
| raw SQL | `sequelize.query("update users set …")` | **no** |

The re-run is `live/user-record-writers-c6.json`, with every grep, every exit
code and a control for each zero. It found **five writers C5 never listed**:

| New writer | Where | Why it matters |
|---|---|---|
| `did-unassign-caller-id` | `DidController.js:109` | **Writes BOTH homes of `display_number`** through a variable. Live: reached from `:995` and `:1046`. The most serious omission. |
| `bulk-create` | `UserController.js:1269` | `bulkCreate` of people with generated `call_forwarding`. |
| `profile-self-write` | `ProfileSelfService.js:192` | A raw `update users set`. No ORM grep can ever see it. |
| `scim-email` | `ScimService.js:127` | `User.update(fields)` — a variable. |
| `company-member-status` | `Admin/CompanyController.js:880,890` | `User.update(updated_data)` — a variable. |

The last three are confined to ungoverned columns, and the table now says so
with the evidence rather than by omission.

## Two of C5's nine are DEAD, not unaudited

`controllers/CRMController.js` is **a different file** from the
`controllers/CRM/CRMController.js` the router imports, and **nothing imports it
at all**.

```
grep -rnoE 'require\("[^"]*CRMController"\)' --include=*.js .   # on 181
  -> routers/crmRoute.js:8: require("../controllers/CRM/CRMController")
```

**The control:** the same grep finds the importer of the subdirectory file, so
the zero for the top-level file is a real zero and not a broken pattern. A
second control: `grep -rn 'controllers/CRMController'` excluding the file itself
exits 1, while the `CRM/` spelling exits 0.

So `crm-delete-caller-id` was one category too severe, and a second unreachable
writer in the same file (`:406`, which writes `settings` **and** `caller_id`)
was never listed at all.

## What the guard does, and what it deliberately does not do

`src/governedWriteGuard.ts` → `dist/services/governedWriteGuard.js`. It requires
**nothing**: three of the writers it closes run with no request and no signed-in
administrator, so the models, the policy read and the audit writer are handed to
it by the patched call site. That is also what makes it testable without a
database.

**It never refuses.** C5 settled this for number assignment and C6 applies the
same answer to the rest: assigning, releasing, importing or removing a number is
an admin act, and the admin is the person who set the lock. Refusing would break
number management for exactly the people using it. What changes is that the
write stops being silent.

It also fixes three things the guard could not work around:

1. **Two homes, one rule.** `users.caller_id` and
   `call_forwarding.outgoing_calls.default_caller_id` are both homes of
   `display_number` in the C5 feature table. Four of the live sites write only
   the first, so a person whose number is released keeps presenting it from the
   second. The guard writes both, preserving the rest of the blob.
2. **No tenant scope.** `DidController.js:883` and `:1091`,
   `DidwwController.js:506` and `DidwwControllerOwn.js:1454` all clear on
   `where: { caller_id: <number> }` across **every tenant**. On the last of
   those, the DID update on the line above **is** company-scoped and the user
   update is not. The guard scopes to a company whenever the call site knows one.
3. **No re-resolution.** The release paths always write `null`. The guard looks
   for a number the person still holds and re-points them at it.

## The table now ends with zero `unaudited` rows

`src/lib/settings-features.ts`, `SETTING_WRITERS`. Every row is one of:

| Guard | Meaning | Count |
|---|---|---|
| `lock-middleware` | refused with 403 before the controller runs | 5 |
| `policy-read` | reads the policy itself (C5's number assignment) | 1 |
| `admin-audited` | allowed, routed through `governedWriteGuard`, records a locked override | 10 |
| `not-governed` | cannot reach a governed home, with `confinedTo` to prove it | 8 |
| `dead` | unreachable, with `deadEvidence` carrying a grep AND a control | 2 |
| `unaudited` | **0** |

`unauditedWriters()`, `unguardedWriters()` and `unevidencedWriters()` all return
`[]`, and `tests/settings-features-test.cjs` pins that **together with three
controls** — a planted `unaudited` row is reported, a `dead` row with no
evidence is reported, a `dead` row whose evidence has no control is reported,
and a properly evidenced one is not. An empty list from a check that cannot fail
is worth nothing.

### One row is a judgement call, and it is flagged

`bulk-create` is `admin-audited` and **has no audit entry**, because creation has
no stored person value for a lock to protect; the company's rules are applied by
the seeder at creation instead. That is the honest classification available from
the three the brief names, and it is called out here rather than buried.

## The office tier is still ASSUMED

Unchanged from C5: `site_policy_sections` held **0 rows across all 82 tenants**
against a control of 111 live sites. No office has ever saved a policy, so no
office-level refusal has been exercised against anything real. **C4** is what
makes it exercisable.

---

# PART 2 — C10's contact-centre retention

**This is a standalone follow-on. It does not merge C10 and it cannot run
without it.**

C10's own module header states the gap:

> "Groups: the tenant's own `ring_groups`. A contact centre's queue lives in
> MongoDB and is not read here; its mailbox therefore resolves at the office or
> company level until that reader is added."

`src/queueMailboxRetention.ts` is that reader. It reads the `queues` collection
(`models/QueueModel.js` on 181, `mongoose.model("queues", …)`, carrying
`company_uuid`, `extension`, `site_uuid` and a `settings` object of the same
shape `ring_groups.settings` has), **once per company**, beside C10's four
queries.

A queue is folded in as the level **below the office**, which is where C10 puts
a department — so there is one precedence order, not two:

> company → office → department **or contact centre** → person,
> with a company or office LOCK stopping everything below it,
> and a legal hold beating all of it.

The deciding level is reported as `contact_centre` rather than `group`, because
those are different things to whoever reads the report.

### The selection cutoff had to change too

C10 selects on the **shortest** retention anybody set, because a level that
keeps less than the company would never reach the batch. A contact centre that
keeps less is exactly that case, so its rule joins the comparison. A contact
centre that keeps **more** cannot widen the selection and does not need to.

### Fail-safe — never purge on uncertainty

MongoDB is a second database and can be down while MySQL is up. When it cannot
be read:

- a mailbox that **is** a known person or ring group resolves normally. Mongo
  has nothing to say about it, so holding it would be superstition.
- **any other** mailbox might be a contact centre and nobody can say whose it
  is. It is kept at the **longest retention this company has anywhere** — every
  office's rule against the company's — and it is **not purged this run**, with
  the reason logged per mailbox.

Every office is considered rather than the mailbox's own, because the mailbox's
own office is precisely what cannot be known: C10 finds an office *through* the
person or the group, and an unresolvable extension has neither.

A message deleted because a database was briefly down cannot be brought back,
and the run that skipped it happens again in twenty-four hours.

### Dry run stays accurate

`RETENTION_SWEEP_MODE=dry-run` on 181 (`.env:107`, read 21 Sep 2026). This job
deletes nothing today. The report says what **would** be purged per mailbox with
the level that decided, and what would be kept and why, including every
fail-safe skip.

### The specification's test, with its controls

| | Result |
|---|---|
| company 30 days, one contact centre 365, message on day 31 | **kept**, source `contact_centre`, rule `days:365` |
| **CONTROL** — a personal mailbox, same company, same day 31 | **purged**, source `company` |
| a contact-centre message past 400 days | **purged** — it is not simply keeping everything |
| a legal hold on that contact centre | **kept**, source `hold`, naming the reason |
| **CONTROL** — the same message with the hold released | **purged** |
| Mongo unreachable, an unresolvable mailbox | **kept and skipped**, at the longest rule in the company |
| **CONTROL** — a known person while Mongo is unreachable | still judged, still **purged** |

---

## What is in here

| Path | What it is |
|---|---|
| `src/governedWriteGuard.ts` / `.js` | Part 1's module, and the CommonJS the patchers install |
| `src/queueMailboxRetention.ts` / `.js` | Part 2's module, and the same |
| `build-guard.sh` | esbuild, **per file**, not bundled — the modules require nothing |
| `patchers/_patchkit.py` | the safety contract every patcher shares |
| `patchers/patch_c6_*.py` | the five patchers |
| `live/*.live.js`, `live/MD5SUMS` | the deployed bytes each patcher was written for |
| `live/user-record-writers-c6.json` | the re-run sweep, with every grep and every control |
| `tests/patcher-contract.test.cjs` | the patchers driven end to end |
| `tests/governed-writers.test.cjs` | the guard, and the patched handler, executed |
| `tests/queue-retention.test.cjs` | the retention resolver against C10's real module |

All three suites are in `npm run test:core`.

## The patchers' contract, proven rather than described

`tests/patcher-contract.test.cjs` runs each of the four Part 1 patchers over
copies of the live bytes and asserts:

| | Result |
|---|---|
| `--check` (the default) | exit 0, and the whole target tree is byte-identical afterwards |
| **the control for that** | `--apply` on the same tree **does** change it |
| `--apply` | exit 0, backup taken in the same operation, every written file passes `node --check` |
| `--apply` again | exit 0, `already patched`, file unmoved, **no second backup** |
| `--rollback` | exit 0, md5 back to the original **and** the marker gone |
| a foreign file | **exit 3**, file untouched, nothing installed |
| C6 on the original `DidController.js` | **exit 3**, naming `patch_c5_did_caller_id.py` as the one to run first |
| **the control for that** | a first-in-chain patcher applies to the same unpatched tree |
| the static marker test | every patcher's `MARKER` is the one its rollback checks for and refuses to claim success while it is present |

`tests/queue-retention.test.cjs` proves the same for Part 2, plus that a rollback
leaves **C10's** marker and module in place while removing only C6's.

## The mutant

`tests/governed-writers.test.cjs` re-runs its whole suite against a guard with
one line broken — `call_forwarding.outgoing_calls` keeps its shape but the
caller id never lands in it, which is precisely the defect C6 exists to fix. The
mutant **must** fail, and the suite exits non-zero if it survives. It currently
fails 3 of 36 assertions.

---

**A patch on disk is not a patch in the running process.** Applying any of this
changes nothing until default-api is restarted, and that is a separate step that
needs the owner's approval. Deploy is not approved.
