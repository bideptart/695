# Independent audit — `security/api-guard-truth-20260921` (tip `be8e5c71`)

Auditor pass, 21 September 2026. Audit branch `audit/api-guard-truth-20260921`,
cut from the builder's tip.

**Freshness cutoff: 2026-09-21 09:45 UTC.** Nothing in this document was
re-checked after that time. Every live fact below came from **181**
(`ssh mcm-api-new`, `104.194.8.181`, hostname `reliablesite`), read-only, with the
running process `default-api` **pid 3205044, started Sun 20 Sep 2026 07:46:18 UTC**
— the same process the builder measured. The four dist targets still carry their
pre-patch md5s, and `find /var/www/prod/default-api -name '*.bak-apiguard-*'`
returns **0**: nothing from this lane has been applied to 181.

Local work was done on **215** (`134.119.214.215`,
`host-134-119-214-215.example.com`) in the audit worktree.

---

## The one sentence that matters most

The package's headline safety warning is **true and I reproduced it with a
control**: across all 34 branches of `/home/ucaas/UCAAS/mcm-repos/default-api`,
only the lane's own branch has `auth` on `POST /api/didw/order`,
`/reservation/general` and `/reservation/quantity`. A rebuild-and-deploy from any
other branch would remove authentication from a route that places a real carrier
order. The control (`/entitlement` carrying `auth` on 15 of those branches)
proves the search works.

The second sentence that matters: **the enforcement table in section 3-4 of the
builder's document undercounts the routes that refuse today.** I measure 20
enforce-mode call sites, not 14, and one of the six it misses —
`POST /api/user/list` — is recorded in the table as "report / no - logs only"
when it is in fact in enforce mode.

---

## Verdicts

| # | Claim | State |
|---|---|---|
| 1 | Env values, mtime-vs-start, `/proc` clean; 100 sites = 86 report / 14 enforce | **OPEN** (env half CONFIRMED, counts wrong) |
| 2 | 13 keys in a shape "no tree stores"; log arithmetic; 113 become passes | **OPEN** (arithmetic CONFIRMED, premise false) |
| 3 | `permission-key-shape-test.cjs` sweeps every guard key, proven able to fail | **OPEN** (fails correctly; sweep incomplete) |
| 4 | `ROUTE_PERMISSION_ENFORCE`, default report, behaviour unchanged | **CONFIRMED** |
| 5 | `auth` on `didw/list`; order/reservation restored in source; `PublicPlanFields`; `RequireAdminRole`; 23 of 26 sections | **CONFIRMED** |
| 6 | Patchers on local byte-identical copies | **CONFIRMED** (rollback script not testable — see A-6) |
| 7 | Ten rescued files re-hash; "44 files across 31 markers" | **OPEN** (md5s CONFIRMED, file count wrong) |
| 8 | Items recorded OPEN, evidence lines | **CONFIRMED** |
| 9 | `npm run test:core` 0, `npx tsc -b --force` 0 | **CONFIRMED** |
| adv-A | Does `RequireAdminRole` break a legitimate non-admin writer? | **OPEN** (no live break; latent, unrecorded) |
| adv-B | Does the key fix touch any enforce-mode call site? | **CONFIRMED** — it does not |
| adv-C | Does any webhook / cron / other service / mobile app call a route that gains auth? | **CONFIRMED** — none |

There is no state for "mostly". Every partial above is OPEN.

---

## Claim 1 — the environment and the mode split

### CONFIRMED half — host 181

```
$ stat -c '%n mtime=%Y (%y)' /var/www/prod/default-api/.env
/var/www/prod/default-api/.env mtime=1789890357 (2026-09-20 07:45:57.027951941 +0000)
$ date -d "$(ps -o lstart= -p 3205044)" +'proc_start=%s'
proc_start=1789890378                                    # 2026-09-20 07:46:18 UTC
```

**21 seconds.** The process is newer than the file it reads, so the running
service did load this `.env`.

```
$ grep -nE '^(PERMISSION_ENFORCE|COMPANY_POLICY_LOCK|ROUTE_PERMISSION_ENFORCE)=' .env
74:COMPANY_POLICY_LOCK=enforce
104:PERMISSION_ENFORCE=enforce
                                          # ROUTE_PERMISSION_ENFORCE absent — correct
$ grep -cE '^DB_HOST=' .env               # CONTROL that the grep and the file work
1
$ tr '\0' '\n' < /proc/3205044/environ | grep -cE '^(PERMISSION_ENFORCE|COMPANY_POLICY_LOCK|DB_HOST|DB_USER|JWT_SECRET)='
0
$ tr '\0' '\n' < /proc/3205044/environ | wc -l    # CONTROL: environ readable, non-empty
64
```

`PermissionGuard.js:131` reads `options.mode` first — CONFIRMED verbatim:

```js
const mode = options.mode || mcmPermissionModeStrict(process.env.PERMISSION_ENFORCE);
```

and `mcmPermissionModeStrict` (line 68) returns `"enforce"` for anything that is
not the literal `"report"`, so the env default is indeed enforce.

### The half that does not survive — defect A-1

I re-derived the counts with a brace-matching parser over the live compiled
routers on 181 (comments stripped, `siteRoute.candidate.js` excluded because
`app.js` does not require it — verified: `app.js` requires 44 router modules,
none of them the candidate):

| | Builder | This audit |
|---|---|---|
| call sites on mounted routers | 100 | **113** |
| report mode | 86 | **93** |
| enforce mode | 14 | **20** |

The six enforce-mode sites the table omits entirely:

```
routers/TenantRouter/tenantCompanySettings.js  "phone_system_action.action.edit"
routers/TenantRouter/tenantReportSchedules.js  "reports.action.call"
routers/TenantRouter/tenantUserTemplate.js     PHONE_SYSTEM_EDIT   (x2)
routers/userRoute.js                           `${PEOPLE}.view`    (POST /api/user/list)
routers/userRoute.js                           `${PEOPLE}.edit`    (assign bulk role)
```

The table's 111 rows cover 14 routers and no `TenantRouter/*` file at all.

**Defect A-1 (HIGH).** `docs/PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md:209`

```
| `userRoute.js` | POST | `/api/user/list` | yes | - | ``${PEOPLE}.view`` | report | no - logs only |
```

The live bytes, `dist/routers/userRoute.js:38` on 181:

```js
userRoute.post("/list", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${PEOPLE}.view`),
  (0, ScopeListFilter_1.ScopeListFilter)({ label: "people", mode: "report" }), (0, responseHelper_1.catchErrors)(Main.list));
```

`RequirePermission` is called with **one argument**. The `mode: "report"` on that
line belongs to `ScopeListFilter`, a different middleware. The route therefore
follows `PERMISSION_ENFORCE=enforce` and **does refuse** today. My scanner flagged
this as the only line-level trap of its kind in the whole dist:

```
LINE-GREP TRAPS:
routers/userRoute.js:35  mode:"report" is on the LINE but NOT inside the RequirePermission call
```

Reproduction: run the brace-matching extractor over `dist/routers/`, or read
line 38 of the live file. Control: the same extractor classifies all 93 genuine
`mcmShadow` / `{mode:"report"}` sites correctly, and the harness control
`liveGuardMode({}, {PERMISSION_ENFORCE:'enforce'})` returns `enforce`.

This matters because `POST /api/user/list` is the busiest route on the box
(190,213 hits in the retained nginx logs) and the document tells a reader it
cannot refuse anyone.

---

## Claim 2 — the 13 keys, the trees and the log

### Everything numeric reproduces exactly — host 181

`/root/.pm2/logs/default-api-error-23.log`, 410,846 lines, mtime 21 Sep 09:30 UTC:

```
$ grep -c 'permissionGuard: report mode' $L                        915
$ ... | grep -c '"reason":"missing"'                               113
$ ... | grep -c '"reason":"refused"'                               801
$ ... | grep -c '"reason":"scope"'                                   1      (113+801+1 = 915)

missing lines carrying an OLD-shape key                            113
missing lines carrying anything else                                 0      # the claim's control
refused lines carrying an OLD-shape key                              0
campaign.action.summary, by role                              789 AGENT      # 789+8+3+1 = 801
```

I then re-evaluated all 113 lines against the tree the guard actually chose,
using the `company_uuid`, `role_uuid`, `custom_role_uuid` and `tree_source`
**as logged** (74 `custom_role`, 39 `plan_role_feature`), against
`custom_roles.permission` and `role_features.permission` on 181:

```
groups: 29   unparsed lines: 0
TOTAL of the 113: pass=113 becomes-refused=0 other=0
```

**"After the fix, 113 become passes" is CONFIRMED.**

A correction to my own reasoning, recorded because a right answer from a wrong
check is worse than none: my first pass used each user's *current* `role_uuid`
and reported "2 become refused". That was my error — one of those users has been
moved from MANAGER to AGENT since the log line was written. Re-running against
the role as logged gives 113/113. The builder is right; my first reading was not.

Also CONFIRMED: `role_features` holds 17 rows per role for AGENT, MANAGER and
SUB-ADMIN with exactly 9 NULL and 8 trees each, all 8 distinct
(`COUNT(DISTINCT MD5(permission)) = 8` per role); ADMIN has no row.

### Defect A-2 — the premise "a shape no tree stores" is false

The trees are wrapped in `plan_features` (`helpers/permissionTree.js`,
`unwrapPlanFeatures`), so the real paths are `$.plan_features.<key>`. Probing
**every** tree source that `PermissionTreeService.decide()` lists as a candidate,
in its own order (`custom_role` → `plan_role_feature` → `system_role` →
`user` → `default_plan`):

| Tree source | `virtual_numbers.access.VIRTUAL_NUMBER.action.buy` | `phone_system_action.access.QUEUE.action.add` | `virtual_numbers.action.buy` |
|---|---|---|---|
| `role_features` (24 rows) | missing | missing (`…access.QUEUE` is a **boolean**, not an object) | present |
| `custom_roles` (16 rows) | missing | missing | present in 14 |
| **`roles.permission`** (all 4 roles) | **`true`** | **`true`** | **missing** |
| `users.permission` | 0 non-null rows | — | — |

`roles.permission` is candidate **3** in `PermissionTreeService.js:168`
(`{ source: "system_role", tree: … }`) and it stores **both** old shapes,
resolving them to `true` for ADMIN, AGENT, MANAGER and SUB-ADMIN — while storing
neither new shape (`$.plan_features.virtual_numbers` there has the single key
`["access"]`, no `action`).

So for any caller whose tree resolves from `roles.permission`, the "fix" turns a
**pass** into a **missing**, i.e. a refusal the moment enforcement is on. That is
the opposite direction from the one the document promises.

**Live exposure today is nil, and I proved it:** 0 companies sit on a plan whose
`role_features` row is NULL (control: 77 of 83 companies sit on a plan that has a
non-NULL row); the 6 companies with no `role_features` row for their plan have
**only ADMIN users** (control: the same join without the `NOT EXISTS` returns
MANAGER 4009, SUB-ADMIN 75, AGENT 19, ADMIN 83). ADMIN bypasses the tree.

Severity **MEDIUM, latent**. The conclusion holds for today's data; the stated
reason does not, and the reason is what the next person will rely on.
`docs/PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md` section 5 and
`tests/permission-key-shape-test.cjs:132-136` both assert the absolute form.
To the builder's credit, `tests/permission-trees-live-fixture.json` `_counts`
already records that the other candidates "are not captured here" — the fixture
is honest; the headline is not.

### Defect A-3 — "8 real trees" is per-role, not platform-wide

Across all three roles there are **24** non-NULL `role_features` rows and **13**
distinct trees, plus 4 `roles.permission` trees and 16 `custom_roles` trees. The
test fixture carries 24 trees and prints "24 real seeded trees", which is right;
the prose in the document and in the test header says "the 8 real trees", which
reads as a platform total. Severity **LOW** (wording), but it is the number a
reader will quote.

---

## Claim 3 — the key-shape test

### Proven able to fail — host 215, on sandbox copies, repo untouched

I copied the test, the fixture, the src-twin and `live-dist-keys.json` into a
scratch tree and mutated the copies. Baseline exit 0, 77/77.

| Mutation | Exit | First failing check |
|---|---|---|
| reintroduce an old key on `/create-order` in `didRoute.ts` | **1** | `FAIL virtual_numbers.access.VIRTUAL_NUMBER.action.buy (didRoute.ts) -- resolves in NO seeded tree` |
| typo a verb (`set_fowarding`) | **1** | `FAIL virtual_numbers.action.set_fowarding (didRoute.ts)` |
| inject `campaign.action.sumary` into the **live-dist** key list | **1** | `FAIL campaign.action.sumary (campaignRoute.js)` |
| point a known-broken key's `fixed_to` at nonsense | **1** | `FAIL -> patcher fix resolves: virtual_numbers.action.nonsense -- the correction is itself wrong` |

Restored after each mutation: exit 0. Both halves of the sweep (source twin and
compiled bytes) and both directions of the known-broken list bite.

### The `RequireInScope` exclusion is justified — host 181

`dist/middlewares/PermissionGuard.js:185-188`:

> *"The scope question alone, for routes that act on a person but have no tree
> key (restore, suspend, reactivate). `key` is only a label for the log and the
> 403."*

The function body never calls `decide()` or `readPermission` — it calls
`checkScope` only. Its live call sites confirm the labels are not dotted tree
paths: `person.suspend`, `person.reactivate`, `person.signout`.

### Defect A-4 — the sweep is not "every" guard key

`live-dist-keys.json` covers 16 router files and **no `TenantRouter/*` file**. My
own extractor over the same live dist finds one key the builder's list does not:

```
IN MINE NOT BUILDER: [ 'reports.action.call' ]     # TenantRouter/tenantReportSchedules.js:17
```

(The builder's list is more complete in the other direction — it resolves the
`mcmAddOrEdit(base, …)` wrappers that my extractor drops. That is a strength, not
a fault.)

`reports.action.call` does resolve and is granted somewhere, so nothing is broken
today — but it is a key on an **enforce-mode** guard covering five report-schedule
routes, and a typo there would never be caught. Five `TenantRouter` files with 8
guard call sites sit outside the sweep. Severity **MEDIUM**. Fix: add
`routers/TenantRouter/**` to the generator's file list.

---

## Claim 4 — `ROUTE_PERMISSION_ENFORCE` — CONFIRMED

Driven through the real switch (the `src-twin/routeGuardMode.ts` transpiled with
the repo's own TypeScript 5.8.3, not re-implemented) composed with the live
guard's own line copied byte-for-byte from `PermissionGuard.js:68` and `:131`,
with `PERMISSION_ENFORCE=enforce` as 181 has it:

```
ROUTE_PERMISSION_ENFORCE    numbers   contacts  sites     queues
UNSET                       report    report    report    report
EMPTY STRING                report    report    report    report
=report                     report    report    report    report
=enforce                    report    report    report    report
=all                        enforce   enforce   enforce   enforce
=numbers                    enforce   report    report    report
=numbers,sites              enforce   report    enforce   report
=inherit                    enforce   enforce   enforce   enforce
"yes please"                report    report    report    report
"  ,,, "                    report    report    report    report
"TRUE"                      report    report    report    report
"0"                         report    report    report    report

CONTROL  no options at all      -> enforce   (proves the harness is on the real line)
CONTROL  options.mode:"report"  -> report    (proves options.mode still wins)
```

**Unset, empty and garbage all resolve to report in all four areas: behaviour is
unchanged.** CONFIRMED. The four routers each take exactly one area
(`didRoute` numbers, `contactRoute` contacts, `siteRoute` sites, `callQueueRoute`
queues) and no hard-coded `mode: "report"` survives in the twin.

My harness exited 1 only because I had mislabelled `"ALL "` as garbage; it is
uppercase-plus-space and is correctly lowercased and trimmed. That was my test's
fault, not the switch's.

**Defect A-5 (MEDIUM).**
`backend-patches/default-api/api-guard-truth/src-twin/routeGuardMode.ts:26-30`.
`ROUTE_PERMISSION_ENFORCE=enforce` silently means **report** — "enforce" is not
`all`, not `inherit`, and matches no area name, so it falls to the final
`return wanted.includes(area) ? "enforce" : "report"`. An operator who sets a
variable called `..._ENFORCE` to `enforce`, restarts, and sees no change has no
way to tell the switch from a broken deploy. Reproduction: the `=enforce` row
above. Suggested direction (not applied): treat an unrecognised token as a
startup error, or accept `enforce` as a synonym for `all`.

---

## Claim 5 — the route changes — CONFIRMED

**`POST /api/didw/list` gains `auth`.** Live bytes on 181,
`dist/routers/didWRoute.js:18`, carry no auth middleware; the patched copy adds
`AuthMiddleware_1.default` and nothing else (full diff is one line). The source
twin has `didRoute.post("/list", auth, catchErrors(list))` at line 17.

**Order and reservation restored in source.** On 181 lines 31, 32 and 36 all
carry `AuthMiddleware_1.default` today. Across the default-api repo:

```
security/api-guard-truth-20260921  order_auth=1 reservation_auth=2 list_auth=1  CONTROL entitlement_auth=1
…every other branch (33 of them)   order_auth=0 reservation_auth=0 list_auth=0  CONTROL entitlement_auth=0|1
```

The control fires on 15 branches, so the zeros are real. CONFIRMED.

**`GET /api/plan/list` stays public, and the 12 fields are genuinely internal.**
Live, anonymous, from 215:

```
$ curl -s -o plan.json -w 'status=%{http_code} bytes=%{size_download}\n' https://api2.mycountrymobile.com/api/plan/list
status=200 bytes=41617          # 7 rows
hidden-list fields PRESENT today (pre-patch): 12   # all twelve are on the open internet now
kept fields present: [ 'uuid', 'plan_name', 'cost', 'tier' ]
CONTROL  POST /api/didw/create-order (no token)  -> 401
CONTROL  POST /api/user/list          (no token)  -> 401
```

Checked against both frontends: every literal use of the five rate-card ids is in
`src/pages/admin-settings/billing/plan/index.tsx` — an authenticated billing
screen. The apparent hits on `fax_countries` / `sms_countries` are substring
matches on `companyInfo.allow_fax_countries` / `allow_sms_countries`, different
fields on a different object. The other seven appear nowhere in either
`src/` tree. An authenticated caller is untouched: `PublicPlanFields` calls
`next()` before wrapping `res.json` when the bearer token verifies.

**`RequireAdminRole` on the save path.** Diff of the patched copy is exactly one
added `require` and one middleware inserted ahead of the existing guard — nothing
else changes.

**Section names and the 23-of-26 gap.** Re-derived from the real data on 181,
all 83 tenant databases, `company_settings.section` unioned: **26 distinct
sections, 343 rows**. `CompanySettingsSectionGuard.js:32` maps exactly three
(`campaign_timers`, `break_reasons`, `duty_policy`) and line 103 is
`if (!guard) return next();` — so **23 of 26 fall through**. The three real names
`company_calling_permissions` (4 rows), `voicemail_pin` (3), `company_ring_time`
(1) all exist in the data. Recorded, not invented. CONFIRMED.

Small drift worth a cutoff line in the document: three counts have moved since
the builder measured (`company_holidays` 21→22, `company_policies` 12→13,
`numbers` 5→6). The 26/3/23 split is unchanged.

**Defect A-8 (LOW).**
`backend-patches/default-api/api-guard-truth/README.md:170` says the attack half
of pair A "is 200 before". Measured today, anonymous:
`POST /api/didw/list` returns **422**, not 200 — the request reaches the body
validator, which is itself the proof that no auth gate fires first. An auditor
running the README verbatim after deploy would be looking for the wrong
before-value. Fix the expected value to 422.

---

## Claim 6 — the patchers — CONFIRMED

On **215**, against copies fetched from 181 and verified byte-identical
(all four md5s equal on both sides, and equal to the README's "before" column).

| Step | Command | Exit | Result |
|---|---|---|---|
| dry run is the default | `python3 patch_api_guard_truth.py <root>` | 0 | 4/4 "DRY RUN - nothing written"; sentinels 2/2, 2/2, 3/3, 3/3; `occurrences: exactly 11` and `exactly 5`; anchors matched once; md5s unchanged; no backup written |
| apply | `… --apply <root>` | 0 | four `.bak-apiguard-20260921-093811` written in the same step; `node --check: ok` on each |
| md5 after | — | — | `cf85185886a83799e53abb35bbe64350`, `cc0b09a92f9b652074f2c47cfd4be3f3`, `bb4c980d5106644712ba5c4250a8d7ee`, `15865394a855dbfe43b3081d83a0fe78` — **all four match the README exactly** |
| idempotent | `… --apply <root>` again | 0 | 4x "already patched (marker present) - nothing to do", md5s unchanged |
| refuses a foreign file | `… --apply --only didw-list <foreign>` | **1** | `REFUSED: expected unpatched md5 a6abd6de…`; file md5 unchanged; **no backup written** |
| undo | restore newest `.bak-apiguard-*` | — | all four md5s return to the "before" column and equal 181's current bytes |

The key fix changes only key strings — every patched line keeps its
`{ mode: "report" }` / `mcmShadow`. The `didw-list` and `settings-admin` diffs are
one line each plus one `require`. Guard count on `didRoute.js` is 11 before and
11 after (control: the untouched backup also reports 11).

**Defect A-6 (LOW).** `rollback-api-guard-truth.sh:11-14` hard-codes
`ROOT=/var/www/prod/default-api/dist` and reaches 181 over ssh on every line.
`HOST` is overridable, `ROOT` is not, so the script **cannot be exercised on a
local copy** and I could not verify the row of the README's proof table that says
"rollback proves its own undo". I verified the underlying mechanism by hand
instead (the backups do restore the exact original bytes), but the script itself
is untested. Running it against 181 issued only read-only commands
(`hostname; date -u`, then `ls` of non-existent backups) and it exited 1 at that
point, writing nothing — disclosed here for completeness.

---

## Claim 7 — the rescue

**CONFIRMED:** all ten files under
`backend-patches/default-api/rescued-dist-only-source/default-api-dist/` re-hash
identically to 181 today, including the two the manifest gives no mtime for:

```
a0da268b55075944c5b134a7b1d4bd13  helpers/permissionTree.js
2e017f013b293dc1c1be5f2bdc4b57fc  middlewares/CompanySettingsSectionGuard.js
ad7734faa4d653f00c0c49e30d3b0f13  middlewares/PermissionGuard.js
e409dee03a3ed6bf5bbe3fd772c090f4  routers/callQueueRoute.js
cfab70f66a38b9f5d351fc1d939d3123  routers/contactRoute.js
b6e56b547b736310cc0a9a8dc78c53cf  routers/didRoute.js
a6abd6de3db828d4736b3e1c794bb8f7  routers/didWRoute.js
5f7c90840131d2c2fe689ada194299c0  routers/planRoute.js
628695f002cbc64388e27a6b0134f9f0  routers/siteRoute.js
f4e1d0f0608908409aad6fab15b8f291  routers/TenantRouter/tenantCompanySettings.js
```

**Defect A-7 (LOW).** `MANIFEST-api-guard-truth.md:60` and README line 23 say
"**44 compiled files** carry an `MCM_*` marker". Recount on 181,
`/var/www/prod/default-api/dist`:

```
$ grep -rlE 'MCM_[A-Z0-9_]+' --include=*.js . | wc -l     52
$ grep -rhoE 'MCM_[A-Z0-9_]+' --include=*.js . | sort -u | wc -l     31
$ grep -rlE '/\*MCM_[A-Z0-9_]+' --include=*.js . | wc -l  39     # comment-form only
$ … | grep -vcE 'candidate|\.orig'                        51
```

**31 distinct markers reproduces exactly. 44 files does not** — I get 52, or 39
if only the `/*MCM_…*/` comment form counts, or 51 excluding `.candidate`. No
counting rule I tried yields 44. This understates the drift the warning is
built on, so it is worth correcting rather than dropping. Control that the
search works: `.bak*` files are excluded by `--include=*.js`, and the marker list
printed is the expected set (`MCM_PERM_SHADOW_V2` is present in
`callQueueRoute.js:9` as the document says).

---

## Claim 8 — the OPEN items — CONFIRMED

Every evidence line checks out against 181 today.

- `dist/routers/billingRoute.js:12` — `POST /api/billing/list` has
  `AuthMiddleware` only; `grep -c RequirePermission billingRoute.js` = **0**.
- `dist/routers/cardRoute.js:36-37` — set-default and delete carry
  `paymentActionGuard`, and `grep -c RequirePermission` = **0**.
- Contrast holds: `dist/routers/paymentRoute.js:39` carries
  `RequirePermission("billing.action.change_plan", mcmShadow)` — report mode.
- `dist/routers/mediaRoute.js:27` carries
  `RequirePermission("reports.action.call_recording_listen", { when: … })` — the
  options object has **no `mode`**, so it is genuinely one of the enforce-mode
  sites, exactly as recorded. Ownership remains a separate question.
- captain-api is outside this repo; nothing in the branch touches it.

`GET /api/did/list` (document line 466, owned by
`security/lane-u-did-list-auth-20260920`) is recorded accurately and is **still
open today**:

```
$ curl -s -w 'status=%{http_code} bytes=%{size_download}\n' https://api2.mycountrymobile.com/api/did/list
status=200 bytes=100703            # real DID inventory, no token
CONTROL  POST /api/user/list (no token) -> 401
```

The control proves the API does refuse where auth is wired, so the 200 is real.

---

## Claim 9 — the tests — CONFIRMED

Host 215, audit worktree, `node_modules` symlinked to the main checkout
(read-only use). Exit codes taken from redirected files, never through a pipe.

```
$ npm run test:core   > testcore.out 2>&1 ; echo $?     0
    … "Core regression gate passed against freshly compiled source."
    … permission-key-shape: 77/77 checks passed
$ npx tsc -b --force  > tsc.out 2>&1 ; echo $?          0     (0 lines of output)
```

Both new tests are registered in `scripts/test-core-regressions.mjs` at lines 42
and 46.

---

## Adversarial checks

### adv-A — does `RequireAdminRole` break a legitimate non-admin writer?

`helpers/roleGuard.js:65` — `ADMIN_ROLES = ["ADMIN", "MANAGER", "SUB-ADMIN"]`.
`SUPERVISOR` is deliberately excluded (line 59-61). `AGENT` and `SUPERVISOR` are
refused; **MANAGER and SUB-ADMIN pass**, so "group admins" in this vocabulary are
not locked out.

The three sections that have their own key are gated by
`constants/workdayPermissions.js`, where `workdayColumnForRole` maps
MANAGER and SUB-ADMIN to the **SUPERVISOR** column, and the defaults for
`breaks.reasons.manage`, `campaign.timers.manage` and `duty.lock` are
`{ AGENT: false, SUPERVISOR: false, ADMIN: true }`. An explicit tree box overrides
the default. So the only way to be broken is to hold a role whose workday column
is AGENT *and* an explicit tree grant.

I looked for exactly that on 181:

```
custom_roles granting agent_workday.action.breaks_reasons_manage = true, parent role AGENT:
  23a5749d-8f4e-4502-b117-6584d0ff4465  "hjbfnvcj"   users = 0
  d7cffa32-5465-44dd-a729-cf43b3479d3e  "kjhfgffv"   users = 0
CONTROL  the same join for custom roles that DO have users:  12, 5, 4, 2, 2, 2
CONTROL  agent_workday present in 12 of 16 custom-role trees; 0 of 24 role_features rows
CONTROL  users on a SUPERVISOR system role: 0 (the roles table holds only ADMIN/AGENT/MANAGER/SUB-ADMIN)
```

**No live regression: both risky roles have zero users.** The website side agrees
— every caller of `saveSection` / `saveCompanyDefaults` lives under
`src/pages/admin-settings/`, and the same grep over the rest of `src/pages/`
returns nothing. Live traffic is browser-only (1,562 hits on
`company-settings/save`, all refered from `unified.mycountrymobile.com`, 106 of
them already 403).

**Defect A-9 (MEDIUM, latent) — the risk is real and unrecorded.** The moment a
person is put on an AGENT-parent custom role that ticks "May add, rename and
remove the company's break reasons", the Roles screen promises a permission the
gateway will refuse with "Only an administrator can do this." Nothing in the
package says so. State **OPEN** — it needs a sentence in the document, or the
guard needs to sit after the section guard for the three keyed sections.

### adv-B — does the key fix touch any enforce-mode call site?

**No.** The key fix targets `didRoute.js` and `callQueueRoute.js` only, and the
full-dist scan shows both are `[report, enforce] = [11,0]` and `[2,0]`. Every
changed line in the diff retains its `{ mode: "report" }` or `mcmShadow`. The 20
enforce-mode sites live in files the key fix never opens
(`userRoute`, `sipDeviceRoute`, `auditRoute`, `mediaRoute`, `TenantRouter/*`).
`tenantCompanySettings.js` *is* touched, but by the separate `settings-admin` fix,
which inserts a middleware and changes no key and no mode. CONFIRMED.

### adv-C — does anything without a token call a route that gains auth?

Only `POST /api/didw/list` gains auth in the dist patcher.

```
$ zgrep -c 'didw/list' /var/log/nginx/*access*.log*          0
CONTROL, same logs, same grep shape — other didw routes:
    218  GET  /api/didw/group-types
    187  POST /api/didw/region-list
     86  POST /api/didw/group
     61  POST /api/didw/nanpa/prefix
     32  POST /api/didw/available
      6  POST /api/didw/create-order
      2  POST /api/didw/reservation/general
```

The control fires, so the zero is a real absence, not a wrong path. Both
frontends have the `/api/didw/list` constant commented out and use
`/api/numbers/list` instead (`src/services/api/routes.tsx:319` here,
`web-portal/src/services/api/routes.tsx:228`). No other repo under
`/home/ucaas/UCAAS/mcm-repos` references it outside default-api itself.

Non-browser callers do exist on this API — `python-httpx` (1,826),
`curl` (1,239), `python-requests`, `axios` — but they hit `/api/socket-verify`,
`/api/internal/captain/*`, `/api/login`, `/api/admin/*`, `/api/user/list`,
`/api/did/inventory/available` and **`GET /api/plan/list` (45 times)**. None of
them touches `didw/list`. The plan-list traffic is the reason the source change
narrows that route rather than gating it — that decision is correct and the
dist patcher rightly leaves it alone. CONFIRMED.

---

## Defect list

| Id | Severity | Where | What |
|---|---|---|---|
| A-1 | HIGH | `docs/PERMISSION-ENFORCEMENT-STATUS-2026-09-21.md:209`, vs live `dist/routers/userRoute.js:38` | `POST /api/user/list` recorded as report mode; it is **enforce**. The `mode:"report"` on that line belongs to `ScopeListFilter`. Totals are 113/93/20, not 100/86/14; six enforce sites (all of `TenantRouter/*` plus two `userRoute` rows) are missing from the table |
| A-2 | MEDIUM (latent) | doc section 5; `tests/permission-key-shape-test.cjs:132-136` | "a shape no tree stores" is false — `roles.permission` stores both old shapes as `true` for all four roles and stores neither new shape. Zero live exposure today (proved), but the fix inverts for any caller resolving to that candidate |
| A-3 | LOW | doc section 5; `tests/permission-key-shape-test.cjs:14-15` | "8 real trees" is 8 **per role**; the platform has 24 rows / 13 distinct, plus 4 `roles` and 16 `custom_roles` trees |
| A-4 | MEDIUM | `backend-patches/default-api/api-guard-truth/live-dist-keys.json` | The sweep covers 16 routers and no `TenantRouter/*`; it misses `reports.action.call` (`tenantReportSchedules.js:17`), a key on an **enforce**-mode guard |
| A-5 | MEDIUM | `src-twin/routeGuardMode.ts:26-30` | `ROUTE_PERMISSION_ENFORCE=enforce` silently means **report** — no error, no log, indistinguishable from a failed deploy |
| A-6 | LOW | `rollback-api-guard-truth.sh:11-14` | `ROOT` hard-coded to 181, so the rollback script cannot be exercised locally; the README's "rollback proves its own undo" row is unverified (mechanism verified by hand) |
| A-7 | LOW | `MANIFEST-api-guard-truth.md:60`, `README.md:23` | "44 compiled files carry an `MCM_*` marker" — I measure **52** (31 distinct markers reproduces exactly) |
| A-8 | LOW | `README.md:170` | Pair A's stated before-value is wrong: anonymous `POST /api/didw/list` returns **422** today, not 200 |
| A-9 | MEDIUM (latent) | package-wide, unrecorded | `RequireAdminRole` would refuse an AGENT-parent custom role explicitly granted `breaks.reasons.manage`. Two such roles exist on 181 (`hjbfnvcj`, `kjhfgffv`), both with **0 users** — so no live break, but the Roles screen would promise what the gateway refuses |

Nothing above was fixed. I changed no application source, no patch, no config.

---

## The post-deploy curl pairs, with the corrections this audit found

Run after deploy and after `pm2 restart default-api`, and only then. Use a
disposable test account for every attack half.

### A. `POST /api/didw/list`

```bash
# ATTACK — no token. Must be 401 after the patch.
# Baseline measured 21 Sep 09:44 UTC on 181: 422, NOT 200 (README says 200 — wrong).
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api2.mycountrymobile.com/api/didw/list

# CONTROL 1 — sibling that already required auth. Must still be 401.  (measured: 401)
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://api2.mycountrymobile.com/api/didw/create-order

# CONTROL 2 — catalogue route the sign-up reads with no token. Must still be 200.
curl -s -o /dev/null -w '%{http_code}\n' https://api2.mycountrymobile.com/api/didw/country-list

# CONTROL 3 — the same call WITH a valid token. Must be 200, not 401.
# Without this a 401 might only mean the route is dead.
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "Authorization: Bearer $TOKEN" \
     https://api2.mycountrymobile.com/api/didw/list
```

### B. `POST /api/tenant/user/company-settings/save`

```bash
# ATTACK — signed-in AGENT (disposable). Must be 403, and say which layer refused.
curl -s -w '\n%{http_code}\n' -X POST -H "Authorization: Bearer $AGENT_TOKEN" \
     -H 'Content-Type: application/json' -d '{"section":"company_ring_time","settings":{}}' \
     https://api2.mycountrymobile.com/api/tenant/user/company-settings/save

# CONTROL 1 — same request as an ADMIN of the same company. Must be 200.
# CONTROL 2 — same request as a MANAGER of the same company. Must ALSO be 200:
#             MANAGER is in ADMIN_ROLES, so this is the row that proves the gate
#             did not over-tighten. (roleGuard.js:65)
# CONTROL 3 — reading is unaffected for the AGENT:
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "Authorization: Bearer $AGENT_TOKEN" \
     -H 'Content-Type: application/json' -d '{}' \
     https://api2.mycountrymobile.com/api/tenant/user/company-settings/list
```

tenant-api already answers 403 for some non-admin role strings, so the attack may
have been 403 before. **Record which layer refused**, or the pair proves nothing.

### C. `GET /api/plan/list` must stay public and lose exactly 12 fields

```bash
# CONTROL — anonymous must still be 200 with rows.  (measured today: 200, 7 rows)
curl -s https://api2.mycountrymobile.com/api/plan/list \
 | python3 -c 'import json,sys
r=json.load(sys.stdin)["data"]["result"]["rows"][0]
H=["inbound_ratecard_uuid","outbound_ratecard_uuid","sms_rate_card_uuid","mms_rate_card_uuid",
   "fax_rate_card_uuid","fax_countries","sms_countries","free_outbound_fax","free_outbound_mms",
   "number_of_agents","tollfree_did_count","tollfree_rates"]
print("hidden ok:", [k for k in H if k in r] == [])      # today this prints all 12 — pre-patch
print("kept ok  :", all(k in r for k in ("uuid","plan_name","cost","tier")))'

# CONTROL — the SAME call with a valid token must still carry all 12.
curl -s -H "Authorization: Bearer $TOKEN" https://api2.mycountrymobile.com/api/plan/list | …

# CONTROL — load https://unified.mycountrymobile.com/pricing logged OUT and confirm prices render.
```

### D. The key fix — by reason code, on 181

```bash
L=/root/.pm2/logs/default-api-error-23.log
# Baseline at 21 Sep 09:31 UTC: 915 lines = 113 missing + 801 refused + 1 scope.
grep 'permissionGuard: report mode' $L | grep -c '"reason":"missing"'

# After restart, exercise Numbers and Call queues as a MANAGER. NEW "missing" lines must be 0.
# CONTROL — "refused" lines must keep appearing, or the absence proves only that the guard died.
grep 'permissionGuard: report mode' $L | tail -200 | grep -c '"reason":"refused"'

# CONTROL — old shape gone, guard count unchanged:
grep -c 'virtual_numbers.access.VIRTUAL_NUMBER' /var/www/prod/default-api/dist/routers/didRoute.js  # 0
grep -c 'RequirePermission' /var/www/prod/default-api/dist/routers/didRoute.js                      # 11, same as before
```

### E. The switch must still be off, and the process must be newer than the files

```bash
grep -c ROUTE_PERMISSION_ENFORCE /var/www/prod/default-api/.env       # expect 0
stat -c '%n %Y' /var/www/prod/default-api/dist/routers/didWRoute.js
date -d "$(ps -o lstart= -p $(pgrep -f 'default-api/dist/app.js' | head -1))" +%s
# the process epoch MUST be larger. Today it is 1789890378 against a .env of 1789890357.
```

---

## Scope discipline — what I touched

I fixed nothing. I changed no application source, no patch script, no config, no
tracker row belonging to anyone else. Two things I did do, disclosed rather than
folded in:

1. On **215**, I created `node_modules` as a symlink to the main checkout inside
   my own audit worktree so `npm run test:core` and `tsc` could run. That is my
   workspace, not product code.
2. On **181**, a `head` in my own pipeline killed a script before its cleanup
   line and left `/tmp/.mcmaudit_triples.316146`. I removed it. 181 is otherwise
   untouched: 0 `.bak-apiguard-*` files, the four target md5s equal the README's
   "before" column, and the process is still pid 3205044 from 20 Sep 07:46:18.
   Running the builder's rollback script sent two read-only commands to 181
   (`hostname; date -u`, then an `ls` that found nothing) and exited 1 without
   writing.

All mutation testing was done on copies in a scratch directory. The repository
working tree is unchanged apart from this file.
