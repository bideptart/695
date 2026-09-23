# Re-audit — account/people fixes and the role screens (21 September 2026)

**Auditor.** Independent. Built nothing, fixed nothing, changed no product source,
patch or config. Nothing was written to any host. Every patcher exercise ran on
local copies under the session scratchpad; **181 was never a target**.

**Subjects.**
* Part A — `build/account-people-audit-fixes-20260921`, tip **d3996805**
  (MA-1/3/5/6, PE-4, PE-7 after the first audit's bounces).
* Part B — `build/c1-screens-wiring-20260921`, tip **0cc79002** (first audit).

**Freshness cutoff: 2026-09-21 14:10 UTC.** Every reading below was taken
between 12:05 and 14:10 UTC. Anything older is called out where it matters.

**Hosts.**
* `215` (`134.119.214.215`) — this machine. All builds, all tests, all patcher runs.
* `181` (`104.194.8.181`, `hostname` = `reliablesite`, confirmed by `hostname -I`)
  — live API. **Read-only throughout**: `cat`, `sed`, `grep`, `md5sum`, `SELECT`,
  and two scanner scripts piped to `node -` over stdin. Nothing created, nothing
  restarted, nothing left behind.
* default-api on 181 is pid **475745**, started **11:16:53 UTC today** (pm2
  restart by somebody outside this programme). Per the brief I compared **md5s,
  not pids** — see §1.

---

## 0. The one sentence worth reading first

**Both lanes did the work, and the fixes hold up: 8 of the 9 prior defects are
FIXED-CONFIRMED and every Part B claim I could reach is CONFIRMED.** The two
things worth a builder's attention are not regressions in the ordinary sense —
they are the same *shape* of error PE-7 was opened for, surviving in a narrower
form. One area on the Roles screen still says a lock is there when it is not
(§3), and the patcher's epilogue tells an operator the deploy is complete when a
partial `--only` run has left it half done (§6).

---

## 1. The control under everything: the fixtures are 181's live bytes

Taken **after** the 11:16:53 restart, so the reading survives the pid moving.

| file (`/var/www/prod/default-api/dist/`) | 181 today | `tests/fixtures/MD5SUMS` |
|---|---|---|
| `controllers/UserController.js` | `b346ec06…8aa4d` | same |
| `routers/authRoute.js` | `278d6d8d…d40c8` | same |
| `routers/inviteRoute.js` | `02c5e801…1189f` | same |
| `routers/userRoute.js` | `ac41dd7e…a952` | same |
| `validators/AuthValidator.js` | `555b3abb…0a43c` | same |

All five match. So every fixture-derived reading below is a reading of the bytes
181 is running.

**Gates** (215, both worktrees, real `node_modules` symlinked to
`/home/ucaas/mycountrymobile-web/node_modules`, exit codes read from redirected
files and never through a pipe):

| Branch | `npm run test:core` | `tsc -b --force` | `vite build --mode unified` |
|---|---|---|---|
| A (`d3996805`) | **0** | **0** (zero bytes of output) | **0** |
| B (`0cc79002`) | **0** | **0** (zero bytes of output) | **0** |

**Control for the compiler** — a fetched `tsc` exits 0 against nothing.
`./node_modules/.bin/tsc --noEmit --strict` on a planted
`const n: number = "not a number";` returned
`error TS2322: Type 'string' is not assignable to type 'number'.`, **exit 2**,
`tsc` 5.8.3 local. The compiler that returned 0 is the compiler that catches errors.

---

## 2. Part A — prior defects, retested

| Prior defect | Verdict | Evidence |
|---|---|---|
| **PE-7-a** enforcement wording overstates | **FIXED-CONFIRMED, one new defect** | Labels now computed from the census; 5 false areas gone. New: §3 |
| **MA-5-c** missed hand step / 422 trap | **FIXED-CONFIRMED** | Validator edit is *inside* the `version` step; refusal proven twice (§4) |
| **MA-5-a** array reorder loses the other tab | **FIXED-CONFIRMED** for live shapes, **one latent defect** | §5 |
| **MA-5-b** normalised key clobbers silently | **FIXED-CONFIRMED** | §5 |
| **MA-3-a** Video row gated on wrong object | **FIXED-CONFIRMED** | Single gate `src/lib/feature-gate.ts`, 18 tests, drives the real `adminSettingArr` |
| **PE-4-a** dangling `backend-patches/` paths | **FIXED-CONFIRMED** | `tests/backend-patch-paths-test.cjs`: 24 references, 28 checks, 0 failed; planted-path control fails it (§7) |
| **PE-4-b** revoke has no scope check | **FIXED-CONFIRMED** | `RequireInScope` + audit on the inserted route |
| **MA-6-a** pronouns missing from the card | **FIXED-CONFIRMED** | `favourites.tsx` now carries `pronouns` |
| **PATCH-a** rollback restores partially | **FIXED-CONFIRMED** | Two-phase, proven by tamper (§6) |

### The callQueueRoute dispute — the lane is right, the previous audit was wrong

The lane disputed the first audit's 120 call sites, saying `callQueueRoute.js:17,20`
sit inside a block comment → 118. **Confirmed, and the previous auditor (my own
predecessor in this role) was wrong.** `sed -n '14,30p' callQueueRoute.js` on 181
shows `/*` opening at line **16** and `*/` closing at line **26**; the two
`RequirePermission` calls at :17 and :20 are inside it, dead. My own
comment-masking scanner, written independently, flagged exactly
`callQueueRoute.js:17` and `callQueueRoute.js:20` as guard tokens present in the
raw bytes and absent from the masked bytes. The live pair below the comment is
`/save` (via an `mcmAddOrEdit` factory) and `/remove` — 2 rows, report mode. The
first audit's "callQueueRoute 4/4" double-counted the dead block.

---

## 3. PE-7 — the fixture is sound, the derivation is sound, one label still overstates

### Provenance: verified, with a control

`fixtures/live-dist-routes-20260921.json` is **byte-identical** to
`origin/security/api-guard-truth-20260921:backend-patches/default-api/api-guard-truth/live-dist-routes.json`
at commit `12cbb1c5` — `cmp` reports no difference, md5
`16bbdf999afa4dbdbd1264ab91f5253f` matches the documented value, sha256
`5de0db4c…7df5`. **Control**: appending one space to a copy changes the md5 to
`4a91352f…3ca1`, so the digest really discriminates.

### I re-measured 181 myself, and the numbers hold

A scanner I wrote (string- and comment-aware, bracket-balancing, resolving the
file-level `const mcmShadow = { mode: "report" }` passed by variable) piped to
`node -` on 181.

**My first run returned 0 call sites. That proved nothing and I nearly had a
finding out of it.** The compiled form is `(0, PermissionGuard_1.RequirePermission)(…)`,
so the literal `RequirePermission(` never appears, and the keys are template
literals. **Control**: `grep -c require userRoute.js` → 14, and
`grep -rhoE '[A-Za-z_$][A-Za-z0-9_$]*Permission[A-Za-z0-9_$]*'` → `RequirePermission` 256×.
The zero was my pattern, not an absence. Corrected scanner:

| | fixture / module | my live re-measure |
|---|---|---|
| router files with the guard | 21 | **21** |
| route × guard rows | 117 (90 report / 27 enforce) | 115 (88 / **27**) |
| files with ≥1 enforcing row | 7 | **7 — identical set** |
| distinct permission keys | 47 | 47 (fixture), 48 raw (ternary labelling) |

The 2-row gap is **my** undercount: my scanner does not resolve the
`mcmAddOrEdit(base, has)` factory, so `callQueueRoute` and two `TenantRouter`
files lose a row each. All are report-mode; none can move a label. **Enforce rows
agree exactly at 27.**

**Three areas recomputed from the live dist, against the module's hand-grouped counts:**

| area | module says | fixture gives | my live scan |
|---|---|---|---|
| People | 13 enforce / 3 report | 13 / 3 | **13 / 3** |
| Numbers | 0 / 13 | 0 / 13 | **0 / 13** |
| Call reports | 8 / 0 | 8 / 0 | **8 / 0** |
| *(4th, for free)* Call recordings | 1 / 0 | 1 / 0 | **1 / 0** |

Exact. `deriveAreaStatus` is computed, never typed, and the test fails an area
labelled "refused" with no enforce row to cite. The method is right.

### Every sentence the screens can produce — read in full

I bundled the module and printed all of them. `PERMISSIONS_ARE_CHECKED_NOTE`
leads with the limit ("…most of it was set to WRITE DOWN a refusal rather than
make one: of 117 guarded routes, 90 record and 27 refuse"), names People and
Phone system as *partly*, and lists the nine recorded-only areas explicitly.
`ADMIN_SCOPE_RECORDED_NOTE`, `TAKES_EFFECT_AFTER_RELEASE` and
`INVITE_RESEND_WHERE` are accurate. This is a large improvement and the
withdrawn claims are kept in-file so a search finds them.

### Defect PE-7-b (medium) — "Call reports: refused by the server today" is not true of call reports

`src/lib/server-enforcement-truth.ts:207–215` and the status derived at `:324–327`.

The Call reports area holds one key, `reports.action.call`, with 8 enforce rows
and 0 report rows, so `deriveAreaStatus` returns `refused` and the screen says
**"refused by the server today"**. On 181:

* `reports.action.call` has exactly **one** call site in the entire live dist —
  `TenantRouter/tenantReportSchedules.js:17`, `const canReport = RequirePermission("reports.action.call")`,
  reused on the 8 **report-schedule management** routes (`/report/schedules/types`,
  `/list`, `/get`, …).
* Every route that actually returns call-report data carries `AuthMiddleware` and
  **no permission guard at all**: `tenantRoute.js:32` `/call-history`, `:34`
  `/report/call-list`, `:35` `/report/phone-call-list`, `:36` `/report/call-analytics`,
  `:37` `/report/inbound-calls`, `:38` `/report/call-volume`, `:41` `/report/call-queue`,
  `:46` `/report/history/:uuid`, `:73` `/xml/call-logs`. Two of them
  (`:39`, `:40`) carry `ScopeListFilter({mode:"report"})`, which refuses nobody.
* **Control**: the same grep *does* find the guard at `tenantReportSchedules.js:17`,
  so the scope and the reader work and the absence is real.
* **Control 2**: `reports.action.call` appears nowhere else in the frontend —
  `grep -rn 'reports\.action\.call\b' src/` returns only
  `server-enforcement-truth.ts:210` itself. The comparison key
  `reports.action.call_recording_listen` returns 5 hits including
  `src/router/index.tsx:1965` and a dedicated `use-recording-access.ts`. So the
  grep discriminates, and this key gates nothing an administrator sets.

**The generalisable fault: an unguarded route contributes no row, so it cannot
pull a status down.** `enforceRows > 0 && reportRows === 0` → "refused" is a
statement about the *guarded* routes in an area, rendered as a statement about
the area. Severity **medium**: it is 1 of 13 areas, the surrounding sentence is
honest and leads with the limit, and 90/117 is stated up front — but an
administrator who reads "Call reports: refused by the server today" and removes
that permission will believe the call-report screens are closed. They are not.

**Call recordings, by contrast, holds and I am not raising it.** Its one enforce
row is `mediaRoute.js:27` with `when: params.type === "recording"`, and the UI
builds recording URLs as `/api/media/${company_uuid}/recording/${file}` — the
predicate matches. The unauthenticated `/direct/` route restricts itself to
`DIRECT_PUBLIC_TYPES = {fax, video_recording}` and the file's own comment records
that recordings were deliberately closed off.

**Reproduce:** open Roles → capability matrix as an administrator; the Call
reports row reads "refused by the server today". Then
`POST /api/tenant/report/call-list` as a user whose role tree has
`reports.action.call` removed — it answers 200 with data.
**Fix shape (not made):** either count unguarded routes in an area as report
rows, or narrow the wording to "refused on the routes that are guarded".

---

## 4. MA-5-c — FIXED-CONFIRMED, both server states tested

* **Capability, not inference.** `VERSION_CAPABILITY_KEY = 'supports_if_updated_at'`;
  `sendableRecordVersion` returns **null** when the flag is absent *even though a
  version is present* — I asserted this directly:
  `sendableRecordVersion({updated_at:'x'})` → `null`. So the 422 trap the first
  audit found is closed at the source.
* **Byte-identical body.** `buildBody` at
  `src/pages/settings/notification/index.tsx:58`, `general/index.tsx:109` and
  `:131` is `{ key, value, ...(version ? { if_updated_at: version } : {}) }`.
  With `version === null` the spread contributes nothing, so the field set is
  exactly `{key, value}` — the same two fields `origin/main` sends
  (`updateUserSettings({key:'settings', value:…})`). **The `value` itself
  intentionally differs**: it is rebased onto the fresh record, which is MA-5
  working. "Byte-identical" is true of the envelope, not of the payload, and the
  README should not be read as claiming otherwise.
* **The patcher refuses `version` unless the validator takes the key**, proven twice
  on local copies:
  * validator file deleted → **exit 1**, `REFUSED: … The validator edit is PART of
    this step and cannot be skipped. … Nothing was written.` Tree md5 unchanged.
  * `updateUserSettingValidation` renamed → **exit 1**, nothing written.
  * **Control**: on an intact tree, `--only version --apply` exits 0 and
    `grep -c if_updated_at AuthValidator.js` → **1**, `supports_if_updated_at` in
    `UserController.js` → **1**; a key known absent returns 0.
* **Both server states.** Capability absent → no field sent, no retry. A 422
  naming the field → `decideRetry` returns `retry:true, dropVersion:true,
  reread:false`, and the hook resends the same plan with `version = null`. A 422
  *not* naming the field → not retried. A 500 → not retried.
* **I recorded a wrong reading of my own here.** I first called the retry bound
  broken because `decideRetry(err, 0)` and `(err, 1)` both return `retry:true`.
  The hook increments `attempts` *before* the send (`use-rebased-save.ts:162`),
  so it passes 1 then 2 and stops — **2 sends, as documented**. My call was
  0-based; the code is not. No defect.

---

## 5. MA-5-a / MA-5-b — FIXED-CONFIRMED, with one latent defect

I bundled `src/lib/account-concurrency.ts` with the project's esbuild and ran an
adversarial harness. **Control first** (two tabs, different keys): both survive.

* **MA-5-b, the first audit's exact case** — loaded `transcription:"true"`, fresh
  `"false"` (other tab turned it off), proposed `true` (form rehydrated):
  `edited: []`, and the other tab's `"false"` **survives**. Fixed.
* **MA-5-a on the shape 181 really has** — `international_calling.countries`
  reordered while the other tab added `IN`: `IN` survives, `overwritten: []`.
  Removal is respected too (this tab drops `US`, other tab adds `IN` → `["GB","IN"]`).
* **A genuinely lost owned key is now REPORTED** — two tabs writing different
  voicemail PINs gives `overwritten: ["voicemail_pin"]` and it reaches
  `changedElsewhere`. That was the first audit's core complaint and it is closed.
* **Deliberate clear** — `null` is an edit and is sent; an *absent* key is not an
  edit and leaves the stored value alone; and a tab that rehydrates a value the
  other tab cleared does **not** resurrect it (`value.away === null`). *(I
  asserted this should be reported; preserving it is better, and my assertion was
  wrong.)*
* **Same-second saves** — `SHOW COLUMNS` on 181 confirms `updated_at` is
  `datetime` with no fractional seconds, so two writes in one second are
  indistinguishable and `sameVersion` fails **open**. Correct direction for a
  concurrency check, and no screen calls it a lock.

**The "no bare array on 181" claim — verified independently, with both controls.**
SELECT-only on 181: a `JSON_TABLE` walk over every top-level key of `settings`,
`notification_settings`, `call_forwarding` and `greetings` looking for
`JSON_TYPE = 'ARRAY'` returns **nothing**. **Control 1**: the identical walk for
`'OBJECT'` returns `role`, `group`, `recording`, `voicemail_pin`,
`display_number`, `operational_hours` at **4,170 rows each** — the walk works.
**Control 2**: `international_calling` is an `OBJECT` whose `countries` is an
`ARRAY` on **12 rows**. (The lane recorded 4,169 and 11; live rows have been
added since. Same conclusion.)

### Defect MA-5-d (medium, latent) — a bare array under a dotted set path is destroyed, not merged

`src/lib/account-concurrency.ts:493–502` (`setAt`) with `:574–578`.

The first audit's *original* reproduction shape — `international_calling` as a
bare top-level array — now loses **everything**, not just the other tab's addition:

```
loaded   international_calling = ["GB","US"]
fresh    international_calling = ["GB","US","IN"]
proposed international_calling = ["US","GB"]     // reorder only
→ value = { international_calling: { countries: [] } }
```

`setPathsUnder('international_calling')` yields `international_calling.countries`
because `SET_PATHS` declares it; `at(loaded, '…countries')` on an array is
`undefined`, `mergeSet` returns `[]`, and `setAt` replaces the array parent with
`{}` because `!Array.isArray(node[k])` fails. GB, US and IN are all gone and the
type changes from array to object.

**It cannot fire on today's live data** — I verified the shape does not exist on
181 with the controls above, and the lane says so honestly at `:79–97`. It **is**
reported (`overwritten: ["international_calling"]`), so the person is warned
something was overwritten, though not that the value was emptied. A milder
variant fires silently: `international_calling: {allowed:false}` edited to
`{allowed:true}` gains an invented `countries: []` with `overwritten: []` — zero
rows on 181 today (all 12 have `countries`).

**Control that the surrounding design is sound:** the declared *bare* keys work
correctly — `group_uuids` with both tabs adding gives `["a","b","c","d"]`, and a
reorder-only change is not counted as an edit at all.

**Severity medium, not high**, purely because the live shape does not exist. It
is worth fixing because it is strictly worse than the bug it replaced on the
exact case that was reported.

*Noted, not raised:* `serverSupportsVersions` accepts the **string** `"true"` as
a yes (`:247`), where Part B's `readRoleModelCapability` requires `v === true`.
Two lanes, two philosophies. Part A's 422 belt-and-braces catches the difference,
so this is a consistency remark, not a defect.

---

## 6. The patcher — FIXED-CONFIRMED, and one operator hazard

All probes on local copies of the live bytes. **181 was never a target.**

| probe | result |
|---|---|
| default `--check` | exit 0, "16 change(s) to make. Nothing was written." Tree md5 **unchanged** |
| `--apply` | exit 0; `node --check` clean on all touched/created files |
| re-apply | exit 0, tree md5 identical — idempotent |
| `--rollback` | exit 0, tree restored **byte-exact** to the pristine (= 181) md5; the three new files removed |
| lane's own `tests/patcher.test.cjs` | **105 passed, 0 failed** |

**Two-phase rollback — CONFIRMED.** Tampering the **last** manifest entry
(`validators_AuthValidator.js`):

```
Verifying every backup in …/20260921T140157Z before touching anything
  verified routers/inviteRoute.js
  verified controllers/UserController.js
  verified routers/authRoute.js
  verified routers/userRoute.js
REFUSED: 1 backup(s) … did not verify. NOTHING WAS RESTORED and no file was changed:
  MD5  validators/AuthValidator.js has 44a71fb3…, manifest says 555b3abb…
```

Exit 1, tree md5 **unchanged**. The first audit's PATCH-a is closed.

**Two-phase apply — CONFIRMED, and not merely the `version` pre-flight firing.**
I broke a *late* step's block anchor (renamed `User_1.default.findAndCountAll(`,
which the pronouns step needs and the version guard does not check):
exit 1, `REFUSED: … has 0 copies of the block …`, tree md5 **unchanged**, and the
three new files were **not** created. **Control**: the identical run on an
unbroken tree exits 0 and creates `IfUpdatedAt.js`, `PendingRoleGuard.js` and
`inviteRevoke.js`.

**The md5 pin does refuse split invocations**, as the lane documents at
`apply-dist.sh:231–236`: after `--only pending --apply`, a following
`--only version --apply` exits 1 with
`REFUSED: routers/userRoute.js line 53 has md5 e990ba3c…, this patcher is pinned to 0c261345… — that line has been changed since this patch was written.`

### Defect PATCH-b (medium) — the epilogue tells a partial run it is finished

`backend-patches/account-people-truth/apply-dist.sh:524–533`. The closing block
is printed unconditionally, with no reference to which steps ran. After
`--only pending --apply` — which does **not** apply the joi key — the operator is told:

> ONE THING LEFT, AND IT IS THE ONLY ONE:
>   * pm2 restart default-api
>
> **There is no hand edit to make. The joi key and all three route lines are
> applied above.**

That is false. Then the `--only version` they run next is refused with a message
about the line "having been changed since this patch was written", which reads as
drift or tampering on the live host rather than as the consequence of their own
previous command. **So: no, it is not documented loudly enough.** The hazard is
explained in a source comment at `:231–236` that an operator running the script
will never see, and the README's `--only` section (`README.md:16`, `:148`) does
not mention it. Answering the brief's question directly: an operator who splits
the deploy is stranded with `pending` applied, `version` unreachable, and an
epilogue that told them they were done.
**Fix shape (not made):** gate the epilogue on the selected steps, and have the
md5 refusal name "a previous `--only` run on this host" as the first likely cause,
with `--rollback` then a full `--apply` as the recovery.

### `patch-guard.sh` — a real deploy hazard on the release candidate

At **d3996805** — the tip I was asked to audit — `apply-dist.sh` is fully
self-contained: `HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"` at `:77`,
and nothing outside the package is sourced (`grep` for `source `, `../`,
`patch-guard`, `MCM_PATCH_DRY` returns nothing but the package's own paths).

**Answering the added question:** yes, that would be a deploy defect. `set -euo
pipefail` is in force at `:57`, so a `source` that cannot resolve its file aborts
the script immediately with a non-zero exit. The README's own instruction is
`bash apply-dist.sh /var/www/prod/default-api` (`README.md:146–149`), run from
wherever the package was unpacked on the target host — and the package is
`backend-patches/account-people-truth/`, which does **not** contain
`backend-patches/patch-guard.sh`. Walking up from the script's directory to find
it only works where the whole repo is present. On 181 it is not. The patcher
would refuse to start on the only host it exists for, and it would do so before
printing anything about steps, so the failure would look like a broken script
rather than a missing file. *I did not audit the release candidate's bytes; this
is reasoning about the change as described.*

---

## 7. Declared gaps — both closed, both with controls

**Self-contained source bundle — CLOSED.** `git bundle verify` → exit 0, "records
a complete history", ref `refs/heads/account-people-truth-20260921` at `1214f9bc`.

**But `git bundle verify` is weak evidence and should not be cited alone**: a copy
truncated to 60% of its bytes **also** verifies "okay", exit 0. The real control
is the clone. `git clone -b account-people-truth-20260921 <bundle>` succeeds and
produces a genuine backend tree — 472 files, 389 `.ts`, including
`src/middlewares/IfUpdatedAt.ts`, `src/middlewares/PendingRoleGuard.ts` and
`src/services/inviteRevoke.ts`. **Control**: cloning the truncated copy fails,
exit 128, `fatal: early EOF / index-pack died`.

**In-process Express test — CLOSED.** `tests/express.test.cjs` exits 0,
"mounted on real express, listening on 127.0.0.1:33727", **31 passed, 0 failed**.
**Mutation control**: on a copy of the package I changed the single
`res.status(409)` in `dist/middlewares/IfUpdatedAt.js` to `res.status(200)`; the
suite then exits **1** with `200 !== 409` on "3.8 the same guard is live on
/api/user/update too" — 29 passed, 2 failed. The tests genuinely drive the real
middleware, not a reimplementation.

**PE-4-a control.** `tests/backend-patch-paths-test.cjs` checks 24 references,
28 checks, 0 failed, and is in `test:core`. Planting a reference to a
non-existent `backend-patches/` directory fails it.

---

## 8. Part B — the role screens, first audit

| Claim | State | Evidence |
|---|---|---|
| Feature detection via `GET /api/meta/role-model`; absent/404 → all false | **CONFIRMED** | 16/16 in my own harness (§8.1) |
| Strict-boolean capability parsing | **CONFIRMED** | `"true"`, `"yes"`, `1`, `"1"` all → false; only `true` enables |
| Honesty label + a sentence naming what the live server does instead | **CONFIRMED** | Quoted verbatim in §8.2 |
| `/admin-scope`: explicit "All offices", empty = "covers nobody", no-office people flagged | **CONFIRMED** | `office-scope-card.tsx` `describe()` |
| Grant-width refusal via `decideAdminFlagGrant` | **CONFIRMED** | `office-scope-card.tsx:181`, `:248`; `mayChange` at `:187` |
| `is_admin` NOT sent; scope write sends `{admin_office_ids}` only | **CONFIRMED** | §8.3 — both save functions checked |
| `/roles` copy-on-write / reset / "N changes from the default" badge | **CONFIRMED** | `company-role-tree-panel.tsx`, `role-difference-badge.tsx`; `per-company-role-tree-test.cjs` in `test:core` |
| Reserved names refused where a name is saved | **CONFIRMED** | `src/lib/reserved-role-names.ts`, `RESERVED_ROLE_NAMES` + `canonicalRoleName` |
| Inert rename box hidden behind `showRename` | **CONFIRMED** | `role-tree-editor.tsx:55,68,147` — defaults `false`, rendered only `showRename && !readOnly` |
| Membership-role cell as ONE added column; Supervisor absent on a department | **CONFIRMED** | `c6-label-sweep-test.cjs` §4, 20 checks; picker reads `rolesOfferedFor` and hard-codes no list |
| Rooms Operator/None with `member_type:'room'` | **CONFIRMED** | `membership-role-cell.tsx:143` sends it only for a room; optional in the API signature |
| `SupervisorDutySwitch` default OFF | **CONFIRMED** | `supervisor-duty-card.tsx:41`, `defaultValue: false` |
| C6 wording sweep, no route/identifier renamed | **CONFIRMED** | 20 checks pass, each "word is gone" paired with a control finding a word known present |
| Contract test pins field names against the server lane | **CONFIRMED by cross-run** | §8.4 |
| No honesty label removed anywhere | **CONFIRMED** | `UNAVAILABLE_LABEL` present and rendered; `coming-soon` status on every unenforced card |

### 8.1 Capability parsing

Bundled `src/lib/role-model-capability.ts` and drove every branch: undefined, `{}`,
a 404 body and a thrown probe all give `NO_ROLE_MODEL`; `nothingEnforcedYet` is
true. `isYes = (v) => v === true` — string `"true"`, `"yes"`, `"1"` and number `1`
are all **false**. **Controls that the reader is not simply broken**: a present
server *is* read at the top level and at the full axios depth
(`data.data.result.capabilities.role_model`), and a partial block leaves unnamed
features false. `403` is a refusal, `404` is not.

### 8.2 The honesty label, verbatim from `office-scope-card.tsx:150–157`

> **Available after the next release.** This is the office list the role model
> moves to, and the live server does not store or read it yet, so it is shown
> here and cannot be changed. The card above it edits the scope the live server
> does store. Nothing on this card will pretend to save until the server can obey it.

### 8.3 The "looks saved" hunt — nothing found, and here is why

This was the sharpest thing to look for, because `setPersonOfficeScope` posts to
`PERSON_SCOPE_SET`, a route that **already exists** on 181 and will answer 200
while ignoring `admin_office_ids`. A 200 with nothing stored is exactly the "looks
saved" trap, and `hideToastOnError: true` would hide the opposite failure.

It is not reachable. `mayChange = enforced && grant.ok && person.isAdmin`
(`:187`) and the Change button is `disabled={!mayChange || isPending}` (`:208`),
so with the capability absent the editor never opens and `apply()` is never
called. And when it *is* reachable, the optimistic entry is dropped in `onError`
(`:110–117`) — rolled back "to whatever the server last told us, not to the
draft". The file's own comment at `:22` is the right instinct: *"a disabled
button is a courtesy, never a guard."*

I found **no** control that can look saved in the API-absent state, **no** toast
on a swallowed 404, and **no** hidden button standing in for a permission.

### 8.4 The two lanes' contract tests, run against each other

* **B's contract test at its own tip**: exit **0**, **66 checks**. It cannot be
  run standalone — it needs three esbuild artefacts (`role-model-capability.build.cjs`,
  `account-role-model.build.cjs`, `room-membership-rule.build.cjs`) that
  `test:core` generates first. Worth knowing before anyone reports it as failing.
* **The server lane's own contract test** (`backend-patches/c1-settings-privilege/tests/contract-app-test.cjs`
  at `origin/security/c1-c2-c3-audit-fixes-20260921` **1147e3b1**), which stands up
  a **real Express app**, run against **B's current frontend at 0cc79002**:
  exit **0**, **60 checks, 0 failed** — including "8.f all 16 group_type × role
  combinations agree", "8.d its refusal wording is the server's, word for word",
  and the control "8.e an invented message is not in the website's copy".
* The server lane's other three suites at 1147e3b1 also pass against B:
  `capability-contract-test` 24 checks, `settings-privilege-test` 38,
  `monitor-scope-test` 39 — all exit 0.

The two lanes agree on `user_uuid`, on `member_type` being optional and sent only
for a room, and on `{queue_uuid, enabled}`.

**One drift worth a line:** B's contract test header
(`tests/role-model-contract-test.cjs:4`) cites the server lane at **e74daa06**,
while the current tip is **1147e3b1**. The cross-run above shows they still agree,
so this is a stale citation and not a stale contract — but the comment should be
refreshed, because the next person will check the wrong commit.

---

## 9. Browser check — NOT RUN to completion

Playwright chromium **is** installed on 215 (`npx playwright --version` → 1.63.0,
`~/.cache/ms-playwright/chromium-1187`), and both branches built cleanly
(`vite build --mode unified`, exit 0 each, to `scratchpad/distA` and `distB`).

**I did not obtain usable screenshots and I am not going to present the ones I
have as evidence.** Two capture runs were made. The only artefacts produced are
`A-account-notifications` at 375×667 and 1280×800, and their own JSON records
`"rendered": false`, empty `mainText`, zero controls, a Tab-walk that never leaves
`BODY`, and four `net::ERR_FAILED` console entries — the app hangs fetching
third-party scripts (Stripe.js among them) with the network intercepted. The
second run was still working when this report was written.

So, plainly: **`/roles`, `/admin-scope`, the department and contact-centre member
editors, Preferences, Profile and the People table with an "Invited &lt;date&gt;"
row were not seen in a browser by me.** Everything in §8 is a source reading and
a harness result, not a live-render check. Overflow at 375px, keyboard
reachability and aria on the new controls are therefore **UNVERIFIED**, and the
first audit's 375px reading of the People table remains a CSS reading too.
Artefacts, such as they are:
`/tmp/claude-0/-home-ucaas-mycountrymobile-web/c51856cb-f6b6-4531-abb6-f0a66a42ff3e/scratchpad/shots/`.

**What an auditor should run next:** the same capture with a `page.route('**/*')`
handler that aborts every non-same-origin request *before* any API mocking, which
is what defeated both attempts here.

---

## 10. `COMPANY_LOCK_WORDING` — which home is the right one

On d3996805 the constant has two definitions and **the strings are identical**:
`'Set by your company, so you cannot change it here.'` at
`src/lib/company-policy.ts:56` and at `src/lib/settings-lock.ts:218`, the latter
commented "Kept identical to the wording already shipped in `company-policy.ts`,
so the two never disagree on screen."

**`settings-lock.ts` is the correct home.** It is the only one that knows a lock
has tiers: it also defines `OFFICE_LOCK_WORDING` ("Set by your office…") and
`LOCK_WORDING: Record<LockTier, string>` mapping `company` and `office`, with a
comment explaining that telling somebody to ask the wrong person wastes a support
round trip. `company-policy.ts` holds the older single-tier copy, and the two live
consumers still import from it (`src/pages/settings/greetings/personal-greetings.tsx:26,79`
and `src/components/common-settings/index.tsx:8,99`).

So a merge should keep `settings-lock.ts`'s `LOCK_WORDING` map and have
`company-policy.ts` re-export from it — never the reverse, because collapsing onto
`company-policy.ts` loses the office wording and an office-locked control would
either say "your company" or say nothing about why. That second outcome is
consistent with the release candidate's journey `04-company-rule-blocks-a-person`
failing on "a locked greeting no longer says WHY it is locked", since
`personal-greetings.tsx:79` sets `lockNote` only when `isSlotLocked` is true and
passes `COMPANY_LOCK_WORDING` explicitly — if the merge repointed that import at a
tier-aware resolver without supplying the tier, `lockNote` goes undefined and the
greeting is greyed out with no reason. **I did not audit the release candidate's
bytes and did not run that journey; this names the mechanism to check, not a
confirmed cause.**

---

## 11. Scope

No scope drift. I fixed nothing, including the one-line `setAt` guard in §5 and
the epilogue in §6, which were the most tempting. Every file I created is under
the session scratchpad except this document. Nothing was written to 181: all
patcher exercises ran against local copies, and every database access was
`SELECT`/`SHOW`. I corrected two of my own wrong readings in place (§3 the
zero-result scanner, §4 the retry bound) and one wrong assertion (§5 the
deliberate clear), because a right conclusion reached by a bad check will be
trusted next time, when it is wrong.

## 12. What the builders should do next

1. **PE-7-b** — count unguarded routes in an area, or narrow the wording. One area.
2. **PATCH-b** — gate the epilogue on the selected steps; name a previous `--only`
   run as the first likely cause in the md5 refusal.
3. **MA-5-d** — make `setAt` refuse to replace an array parent, or drop the dotted
   set path when the value is a bare array.
4. **patch-guard.sh** on the release candidate — keep the package self-contained,
   or ship `patch-guard.sh` inside it.
5. **Part B** — refresh the `e74daa06` citation to `1147e3b1`.
6. **Browser** — capture the eight screens with third-party requests aborted first.

## 13. What an auditor must still run after a deploy

1. `POST /api/tenant/report/call-list` with `reports.action.call` removed from the
   role tree. *Control: the same person against `/api/tenant/report/schedules/list`,
   which must refuse.* This is PE-7-b's live test.
2. `POST /api/update-user-setting` with `if_updated_at` immediately after the
   `version` step. *Control: the same body without the field → 200.*
3. `/admin-scope` against a server that answers `role-model` — the Change button
   must become live, and a refused save must roll the row back.
4. A room membership set to Operator. *Control: the same body with `supervisor`
   must be refused 422 with the server's wording.*
