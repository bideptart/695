# Lane O — Company rules: wiring lane B, and the three instructions verified separately

**Status: CLAIMED.** Automated gates passed, so the narrower word **TESTED**
applies to the gates themselves. Nothing here is CONFIRMED — that is the
Auditor's word, not mine — and nothing is deployed.

| | |
|---|---|
| Repository | `bideptart/mycountrymobile-web` |
| Branch | `build/lane-o-company-rules-20260920` |
| Base commit | `3fe5044f` (merge of `build/lane-b-company-locations-20260920` @ `fc56532` and `build/lane-h-apply-and-crm-20260920` @ `a5d8440`) |
| Feature commit | **`caea2e08`** — the whole change, one commit, no docs in it |
| Docs commit | this file, committed separately |
| Pushed to | `origin/build/lane-o-company-rules-20260920` |
| URLs in scope | `/admin-settings/company`, `/admin-settings/company/phone-rules` |
| Host for every live figure | `104.194.8.181` (`reliablesite`) — **see the honesty note below** |

---

## Read this before any figure in this document

**Production reads were denied to this lane by the permission system.** SSH to
`104.194.8.181` succeeded and returned `hostname: reliablesite`, and every
attempt to read a file or a configuration value on it was refused with
`[Production Reads]`. I did not work around that.

So **every number quoted here about 181 is second-hand.** It was read by lanes B
and H on 20 September 2026 and is carried in this repository, in
`tests/settings-lock-test.cjs`, `tests/recording-policy-test.cjs`,
`docs/SHEET-LANE-B-COMPANY-2026-09-20.md` and
`docs/BUILD-APPLY-AND-CRM-2026-09-20.md`. The record shapes my new code is
written against are those fixtures. That is weaker evidence than a fresh read
and it is labelled that way in every row below.

**What IS first-hand in this lane:** every search over this repository, every
import count, every gate exit code, and every string found in the bundle this
lane built. Those were measured here.

---

## The short answer

Two things were built and neither was connected.

1. Lane B's three modules had **172 assertions and zero importers**. Vite
   tree-shook all three out of every build, so a green build proved nothing
   about them. All three now reach a screen and reach the bundle.
2. On `/admin-settings/company/phone-rules`, **a lock and a value are two
   instructions and the page treated them as one.** Its own footer described a
   switch that no longer exists and asserted the opposite of what happens. The
   combination an admin reaches for when a rule matters copies the value onto
   nobody.

---

## Per-row findings

### Row 27 — Personal preferences / effective-setting metadata

| | |
|---|---|
| **URL** | `/admin-settings/company/phone-rules`, and every person's own settings page |
| **Original finding (lane B)** | "`company-policy.ts` decides editability from the company record alone, so a location lock reads as editable on a person's settings page." |
| **Current verified finding** | **Already fixed by lane H before this lane started, and the brief's statement of it is now stale.** `company-policy.ts` on `a5d8440` calls `resolveFieldLock` from `settings-lock.ts`, which resolves BOTH tiers via `resolvePolicyNode`. What was still broken is narrower and was not on anybody's list: `useCompanyPolicy` never passed the **person's own settings** into `resolveFieldLock`, so `freezesOwnValue` could never be `true` and `source` could never be `user`. The one case that most needs explaining — a lock that freezes somebody's own choice rather than replacing it — was computed, returned, and unreachable by every caller. |
| **Verdict** | **PARTIAL → closed for the frontend.** The tier resolution was already right; the wording and the person's own blob were not. |
| **Missing layer** | The screen, and one unpassed argument in the hook. |
| **Evidence + control + host** | This repository, first-hand. `grep -rn "lib/effective-policy'" src/` → **0**. Control of the same shape in the same tree: `lib/company-settings-save'` → **14**, `lib/company-policy'` → **4**. After the change, the built bundle at `assets/company-policy-D1BT4RXv.js` contains `so your saved choice stays as it is`. Control for that search: `Set by your office, so you cannot change it here.` — a sentence of the same shape I know is present — is found; `ZZNOSUCHWORDINGZZ, so you cannot change it here.` is found **0** times. |
| **Files** | `src/lib/effective-policy.ts`, `src/lib/company-policy.ts`, `src/components/common-settings/index.tsx` |
| **Remaining work** | The endpoints `POST /site/policy/effective` and `POST /site/policy/effective/user/:uuid` exist and return exactly this shape. **No screen calls them**: `grep -rn "policy/effective" src/` → **0**, against a shape-matching control of `listOfficePolicies` → **5** and `saveOfficePolicy` → **3** in the same `site-policy-api` family. I deliberately did not wire them — see "What I did not do" below. |

### Row 27a — The two cascade implementations

| | |
|---|---|
| **Original finding** | Not raised. Found in this lane. |
| **Current verified finding** | `resolveEffectivePolicy` (lane B) and `resolvePolicyNode` (lane H, the line-for-line mirror of the switch's `resolve_policy_node`) are **two implementations of one cascade** in one repository. The screens use the second. A second copy of the rule that decides call recording is a second thing to keep in step, and this project has already lost a week to exactly that. |
| **Verdict** | **MATCH, and now pinned.** |
| **What I did** | Not deleted either. Lane B's three tests pinning `else if (userHasValue)` protect correct reference-matching behaviour and are **untouched**, per the brief. Instead all **72** combinations of both tiers' flags (silent / apply / lock / apply+lock / legacy-true / legacy-false, squared) against a present and an absent person value are asserted to give the same `source` and `lockedBy` from both. `effective-policy` now contributes only the half `settings-lock` lacks — the wording — via `describeFieldLock`, which takes an already-resolved lock rather than re-deriving one. |
| **Control** | A conformance group that can only pass proves nothing. The control is a case where the two genuinely disagree: this module reads a value by path and treats a stored `null` as present, `resolvePolicyNode` is handed a node and treats `null` as absent. The assertion that they differ there is what shows the 72 agreements were measured. |
| **Files** | `tests/effective-policy-test.cjs` (83 → **235** assertions) |

### Row 24 — Locations and time zones

| | |
|---|---|
| **URL** | `/admin-settings/company` (Location Management) |
| **Original finding (lane B)** | "The switch never reads `sites.timezone`. 15 people have no location clock and run on UTC; 4 more disagree with their location's clock." |
| **Current verified finding** | Confirmed as far as this lane could check it, **and the screen was asserting the opposite in its own words**. The "Right now" row said company hours are "judged on the location's timezone rather than yours". That is the product's intention, not the platform's behaviour. |
| **Verdict** | **PARTIAL.** The screen now stops making the claim, and the bulk timezone change forecasts what it will and will not do. The switch still does not read `sites.timezone` — that reader lives on the switch and belongs to the VoIP Engineer. |
| **Missing layer** | The switch (`dialplan_service.py`), unchanged and out of this lane's scope. |
| **Evidence + control + host** | **Second-hand**, from lane B's read of 181: `dialplan_service.py` selects from `sites` twice — line 523 for `caller_id_type`/`caller_id_name`, line 1809 for tenant ownership — and takes `timezone` in neither. Lane B's control: `caller_id_type` appears twice in that file, `site_uuid` 52 times, an invented marker 0. Of 146 people with a location: 131 carry a clock, 127 match, 4 do not, 15 carry none and run on UTC. **First-hand here:** `location-clock` had 0 importers and now has 2, and the built bundle contains a chunk named `assets/location-clock-ClwBq_zQ.js`. |
| **Files** | `src/lib/location-clock.ts`, `src/pages/admin-settings/company/location-management.tsx`, `src/components/common-settings/index.tsx` |
| **Honesty limit designed in** | The forecast is computed from the headcount already on the screen (one `limit: 1` request per location, because the directory endpoint caps at 200 rows against 4,000+ users). **A headcount that failed to load reads as unknown, never as zero** — an unloaded list reading as an empty one is how a safeguard becomes a rubber stamp. Asserted in `tests/location-clock-test.cjs`. |
| **Remaining work** | Two separate jobs, both out of scope here: the switch reading `sites.timezone`, and a one-off migration for the 15 people on UTC. Neither is started and no migration was executed. |

### Row 28 — Greetings and media

| | |
|---|---|
| **URL** | `/greetings` and its type routes |
| **Original finding (lane B)** | "No in-use safeguard. One IVR already points a key at a recording absent from its tenant's library." |
| **Current verified finding** | Confirmed as stated by lane B. Deleting a recording asked nothing and checked nothing at either end. |
| **Verdict** | **MISSING → built.** |
| **Missing layer** | The screen, and the tenant API. This lane built the screen half only. |
| **Evidence + control + host** | **Second-hand**, from lane B's read of 181: `IvrFilesRepository.deleteGreeting` runs an ownership check and destroys the row, with no query against `ivrs`, `queues`, company settings or anybody's settings. 16 references across 13 tenants, one already dangling — IVR "akash" in `mcm_1787814329776` sends key 1 to a file absent from that tenant's 31 library rows. **First-hand here:** `greeting-in-use` had 0 importers and now has 1; the built bundle contains `Delete and leave those silent` in `assets/index-JxlZ9pKl.js`. |
| **Files** | `src/pages/greetings/greetings-content/index.tsx` |
| **Design decisions worth reviewing** | Deletion is **never refused** — an admin replacing a recording deletes the old one a moment later and is right to, and a product that forbids it gets worked around by leaving dead rows forever. Friction is the button label and the list of what stops working, and only when a real caller would meet silence. **People's own voicemail greetings are not scanned, and the dialog says so.** A safeguard that overstates what it looked at is worse than none. |
| **Remaining work** | The server-side check in `IvrFilesRepository.deleteGreeting` is **not built**. No dist patch was written for it — see "What I did not do". A determined caller can still delete a greeting an IVR depends on by going straight to the API. |

### Row L-1 — Lock, default and required value on Phone rules

| | |
|---|---|
| **URL** | **`/admin-settings/company/phone-rules`** |
| **Original finding** | Stated in the brief as a general principle. Found here as a **specific live defect on this exact page.** |
| **Current verified finding** | The page draws two switches per rule — "Give this to everyone" (`apply`) and "Lock it" (`locked`) — and **nothing said what the pair means.** Worse, the page's own footer still described the single "Let people change this themselves" switch they replaced, and asserted the opposite of what happens: *"leave it off and the company setting stands for everyone"*. With `apply` off the company value is copied onto **nobody**. |
| **Verdict** | **UNSAFE → fixed on the screen.** |
| **Why it matters, in numbers** | An admin who ticks only "Lock it" for call recording copies nothing and freezes everybody where they stand. **4,162 of 4,166 people on 181 have automatic recording switched off.** That admin has recorded nobody, permanently, with the switch that would have fixed it now greyed out on all 4,162 phones. *(Second-hand figure — lane H, 20 Sep 2026.)* |
| **Already stored on a real tenant** | `mcm_1787817157170` holds `ai_call_monitoring` at `override:false` with `enabled:true` — the legacy single flag reads as lock-without-apply. That is this exact shape, in the data, today. *(Second-hand — carried in `tests/settings-lock-test.cjs`.)* |
| **Evidence + control + host** | First-hand in this repository: `grep -rn "Let people change this themselves" src/` finds the stale sentence in `company-rules-form.tsx:184` and a comment in `settings/index.tsx:90` recording that the switch it names was replaced. Control: the two replacement labels `Give this to everyone` and `Lock it` are both present in `settings/index.tsx`, so the search form finds what is there as well as what is stale. |
| **Files** | `src/lib/policy-instruction.ts` (new), `src/pages/admin-settings/company/company-rules-form.tsx`, `src/pages/admin-settings/templates/user-settings/add-edit-user-settings/settings/index.tsx` |
| **Tests** | `tests/policy-instruction-test.cjs`, **115 assertions**, all nine categories |

---

## The three instructions, kept apart

```
Default          "use this unless an allowed exception exists"   -> apply
Lock             "the person cannot change the effective setting" -> locked
Required value   "recording must be ON"                          -> the value itself
```

`readPolicyInstruction` classifies the pair plus the value into exactly one of:

| apply | locked | value | Instruction | Warned? |
|---|---|---|---|---|
| off | off | any | `silent` — the company has no opinion | no |
| on | off | set | `default-only` — a starting point people may change | no |
| **off** | **on** | **any** | **`lock-only` — nothing copied, everybody frozen** | **YES** |
| on | on | set | `required-value` — the only one that means "for everyone" | no |
| on | any | empty | `empty-default` — nothing to give | yes |

`checkRequiredValue` asks the third instruction **on its own**. The proof that
it is genuinely separate is in the test: the owner's own record at 06:16 UTC on
20 Sep was `apply: true, locked: true` **and recording was off**. A value and a
lock, both present, and the required value not satisfied.

### Value shape is per field, and stated per field

There is no general way to ask "does this rule carry a value". `VALUE_PROBE`
states each field explicitly, written against record shapes read off 181:

- **`display_number`** — probing `masking.value` would have called a configured
  rule undecided, because the real row is
  `masking: {type:'N', label:'None', value:''}` and `type` is the choice.
- **`business_hours`** — probing `value` alone would have done the same, because
  `type: '24_hours'` means always open and carries no weekly schedule.
- **`voicemail` and `role` get NO probe and report `unknown`.** Which of `value`,
  `voicemail_to_text` or `settings.company_policies.voicemail.min_pin_length`
  constitutes "the company has set the voicemail rule" was never established
  from the deployed readers. `unknown` **withdraws every warning** rather than
  guessing. A warning aimed at an admin who did set a value is worse than
  silence, and `role` is the one field where a wrong answer is unaffordable.

---

## Job 2 — Precedence verified per feature against the reference product

**Result: all seven fields stay `reference-unverified`. Not one was upgraded.**
`FIELD_PRECEDENCE_EVIDENCE` in `settings-lock.ts` is unchanged and its test
still asserts that no field claims a check nobody did.

### What `help.dialpad.com` did

Exactly what the brief said it would: **HTTP 403 to every direct fetch.**
Confirmed on two pages on **20 September 2026**:

- `https://help.dialpad.com/docs/user-settings-policies` → **403**
- `https://help.dialpad.com/docs/enable-office-wide-call-recording` → **403**

So for anything on that host I have **search extracts only**, and everything
derived from them below is labelled **reasonable inference**, never verified.

### Sources, with what each is worth

| Source | Fetched | Access date | Weight |
|---|---|---|---|
| `https://help.dialpad.com/docs/user-settings-policies` | **403** | 2026-09-20 | search extract only |
| `https://help.dialpad.com/docs/enable-office-wide-call-recording` | **403** | 2026-09-20 | search extract only |
| `https://developers.dialpad.com/docs/access-control-policies` | **200, read in full** | 2026-09-20 | verified content |
| `https://help.servicetitan.com/v1/docs/manage-office-and-my-company-settings-in-dialpad` | **200, read in full** | 2026-09-20 | verified content, third-party |
| `https://www.dialpad.com/features/call-recording/` | **200, read in full** | 2026-09-20 | marketing page, near-zero weight |

### The claims, labelled

**1. "User policies override Office policies, which override Company policies."**
→ **REASONABLE INFERENCE.** Search extract of a page that returns 403. Recorded
because it has been relayed on this project as though it were established, and
it is not. Source: `https://help.dialpad.com/docs/user-settings-policies`,
accessed **2026-09-20**, **403**.

**1b. THE CONTRADICTION, and this half IS verified.**
→ **VERIFIED DIALPAD BEHAVIOUR.** `https://developers.dialpad.com/docs/access-control-policies`,
accessed **2026-09-20**, **fetched 200 and read in full.** It names the policy
levels as **company, office and callcenter — NOT user**, frames policies as
*granting access* rather than setting values, and **states no precedence between
the levels at all.**

These two do not agree, and the disagreement is recorded rather than resolved.
Claim 1 says there is a user level and that it wins; claim 1b, from the only one
of the two I could actually retrieve, says the third level is `callcenter` and
says nothing about precedence. **Neither can carry any field to `verified`**, and
the earlier relayed claim should stop being repeated as settled.

**2. "A policy makes unselected settings read-only."**
→ **REASONABLE INFERENCE.** Search extract from the 403 page, but it is
consistent with the verified developer doc's framing of policies as access
grants rather than value assignments. This is the closest thing to reference
support for **R-2 (locking is read-only, not a value overwrite)**, and it is
support, not proof.

**3. Per-feature placement — the one thing I could verify.**
→ **VERIFIED DIALPAD BEHAVIOUR (third-party, fetchable).** The ServiceTitan page
lists **Caller ID** under *Office Settings* and **CNAM Updates** under *My
Company*, and lists **Office Holidays** and **Company Holidays** as separate
items at two different levels. That is direct evidence that **the reference
product does place features at different levels per feature** — which is
precisely why the brief forbids inventing one global rule. It does **not**
establish precedence for any of them.
→ The same page does **not mention** timezone, business hours, call recording or
voicemail at either level. That is **NOT DOCUMENTED**, not an absence.

**4. "Office-wide call recording can be enabled with specific users excluded."**
→ **REASONABLE INFERENCE.** Search extract. If true it is a *different model*
from this platform's: an exclusion list rather than a lock. Worth a row of its
own; not resolved here.

**5. The precedence this platform actually implements.**
→ **VERIFIED DEPLOYED BEHAVIOUR, SECOND-HAND.** Company lock outranks office
lock; otherwise user > office > company. Read by lane H off
`dialplan_service.py:1958`, `settingsHierarchy.js:22-49` and
`CompanyPolicyLock.js:82-98` on 181 on 20 Sep 2026. I could not re-read it, and
my 72-case conformance group pins the repo's two mirrors of it to each other,
which is a weaker guarantee than re-reading the switch.

### Unresolved questions

- Does the reference product's cascade differ **per feature**, or only its
  **placement**? Placement is verified; cascade is not, for any feature.
- Does a user-level policy really outrank an office one, and is "user" even a
  level? The two retrievable sources disagree.
- Does the reference product use exclusion lists where this platform uses locks?

**None of these can be closed without access to `help.dialpad.com`.** A
logged-in browser session, or an owner-supplied copy of those two pages, would
close most of them in one pass.

---

## The nine test categories

All nine, in `tests/policy-instruction-test.cjs` (115 assertions), with the
group they live in:

| Category | Where | Example assertion |
|---|---|---|
| allowed | group 2 | a default people may change never warns |
| denied | group 3 | applied and locked asserts the value and prevents the change |
| wrong company | group 7 | re-reading company A after company B is unchanged |
| wrong office / group | group 7 | an office row handed in by mistake reads as an unset company, not a lock |
| missing permission | group 6 | `role` and `voicemail` have no probe and can never warn |
| stale / concurrent save | group 8 | a half-written node; the `override` round-trip that turns skip+open into skip+locked |
| empty / default | group 1 | no company record locks nothing and warns about nothing |
| failure and recovery | group 9 | a string, a number, an array and a null node all survive without throwing |
| audit evidence | group 10 | every answer carries both flags and the value state; no answer asserts a value it cannot see |

Plus group 11, the conformance matrix, with its own control.

---

## Gates — each run alone, no pipe, writable log, as `ucaas`

| Gate | Command | Exit | Log |
|---|---|---|---|
| Core regressions | `npm run test:core` | **0** | `scratchpad/logs/testcore-2.log` |
| Typecheck | `npx tsc -b` | **0** | `scratchpad/logs/tsc-2.log` |
| Build | `npx vite build --outDir <scratchpad>/dist-lane-o` | **0** | `scratchpad/logs/vite-1.log` |
| Lint | `npx eslint <the nine files touched>` | **0** | `scratchpad/logs/eslint-1.log` |

`whoami` → `ucaas`. Nothing was built as root.

Assertion counts before → after:

| Suite | Before | After |
|---|---|---|
| `effective-policy` | 83 | **235** |
| `location-clock` | 43 | **51** |
| `greeting-in-use` | 46 | 46 |
| `company-settings-save` | 38 | 38 |
| `settings-lock` | 76 | 76 |
| `policy-instruction` | — | **115** (new) |

Two failures were found and fixed during the run rather than being worked
around: `checkRequiredValue` told a company with no record that call recording
"is not an on-or-off setting" (a field-level fact confused with a record-level
one), and one brittle string-index assertion of my own.

---

## What I did NOT do, and why

These are deliberate omissions, not oversights.

1. **Both dist patches are written and proven; neither is installed.** Anchors
   arrived from the coordinator partway through this lane. The greeting guard
   went into `tenant-api`, not the `default-api` file the first anchor named —
   see "The two patches" below. **Neither patch restarts anything**, so neither
   is running.
2. **The `/site/policy/effective` endpoints are still uncalled.** I wired the
   screens to the in-browser mirror (`settings-lock` → `resolvePolicyNode`)
   instead, because that mirror is already in the core gate and already used by
   the lock the API enforces. Swapping a tested mirror for an untested network
   call, in a lane that cannot reach the server to see what it returns, would
   trade a proven thing for an unproven one. **Recommendation: the endpoint is
   the right long-term answer** (board row P1-11) and should be a lane of its
   own, with a live response captured first.
3. **No migration, no deploy, no restart, no destructive test, no real call, no
   role assignment changed.** 181 was read-only, and in practice not even that.
4. **Lane B's three `else if (userHasValue)` tests are untouched.**

---

## The two patches

Anchors were supplied by the coordinator, who read 181 at their level. I still
could not read 181 myself, so **every anchor below was verified against local
mirrors, not against the live file**, and each patch verifies its own anchor at
apply time by counting it.

### Patch A — the location's clock, made readable by the switch. WRITTEN AND PROVEN.

| | |
|---|---|
| Target | `/opt/fs-xml-api-1.2.5/dialplan_service.py` on 181 |
| Recorded md5 | `390acb4386a1696ad8fb7ade24bd4449` (coordinator; informational, see below) |
| Files | `backend-patches/fs-xml-api/patch_site_timezone_available.py`, `rollback-site-timezone-available.sh`, `tests/verify-site-timezone-available.sh`, `site-timezone-available.patch` |
| Verify | `bash backend-patches/fs-xml-api/tests/verify-site-timezone-available.sh` → **exit 0, 11/11** |

**What it does, and the line it does not cross.** It widens the existing `sites`
SELECT to take `timezone`, caches it in a dict of its own, and adds
`site_timezone()` — **which nothing calls.** It does not touch
`business_hours_state` and **changes no call**. Deciding a location's clock
should start governing a real call moves people's working hours by hours without
telling them; that is the owner's decision and the VoIP Engineer's change.

**Why widening the SELECT is safe, proven not asserted.** The risk is a
positional consumer (`a, b = row`). This one reads `row.get("caller_id_type")`
and `row.get("caller_id_name")` — a dict cursor, by name — so a third column is
invisible to it. `--verify` parses both versions with `ast` and reports:

```
functions parsed      : 148 before, 149 after
byte-identical bodies : 147
changed bodies        : site_caller_id_rule
added functions       : site_timezone
```

The patch **refuses to write** if any other body changes or if anything other
than `site_timezone` is added.

**Why the timezone gets its own cache.** `site_caller_id_rule` returns and
caches `None` for a location with no caller-id rule. Hanging the timezone off
that return value would lose it for exactly the locations most likely to have
one.

**The 11 checks, all passing:** `--check` is the default and writes nothing ·
`--verify` writes nothing · `--apply` changes the file · marker, widened SELECT
and new function present · **the consumer is still `row.get(...)`** · second
`--apply` prints ALREADY APPLIED with **md5 unchanged** · `py_compile` passes ·
rollback's default is also `--check` · **rollback restores byte-identical and
the marker is gone** · a second rollback is a no-op · **two controls**: the
patch refuses a file it does not recognise (exit 3) and refuses a `.bak` target
(exit 7).

**On the md5.** It is printed and compared but a mismatch **warns rather than
refusing**, because another patch landing first legitimately changes it. The
gates that decide are the control string, the exactly-once anchor, and the
marker. The fixture's own md5 differs from the live one and the test says so.

**Known limit, written into the patch for whoever wires it up:** the cached
timezone has no expiry test of its own and refreshes only when
`site_caller_id_rule` next misses its TTL.

**This patch never restarts anything.** Restarting `fs-xml-api` drops every call
in progress, and since nothing here changes behaviour there is no reason to.

### Patch B — the greeting in-use check. WRITTEN AND PROVEN.

| | |
|---|---|
| Target | `/var/www/prod/tenant-api/dist/repositories/IvrFilesRepository.js` on 181 |
| Recorded md5 | `99813ab2265bf83cc34a76b53c5ee34e` (coordinator; informational) |
| Anchor | the `:136` assignment line, asserted exactly once **with comments stripped** |
| Files | `backend-patches/tenant-api/patch_greeting_in_use_guard.py`, `rollback-greeting-in-use-guard.sh`, `tests/verify-greeting-in-use-guard.sh`, `tests/make-greeting-fixture.sh`, `tests/behaviour-greeting-in-use.cjs`, `greeting-in-use-guard.patch` |
| Verify | `bash backend-patches/tenant-api/tests/verify-greeting-in-use-guard.sh` → **exit 0, 15/15 checks + 20/20 behavioural assertions** |

Full reasoning: `backend-patches/tenant-api/GREETING-IN-USE-WHERE-IT-BELONGS.md`.

**It went in `tenant-api`, not the `default-api` file the first anchor named.**
The coordinator confirmed the original brief pointer was right and supplied live
`tenant-api` anchors. Three facts from reading the `default-api` handler ruled it
out, and they are kept because they are why the patch is where it is:

1. **`default-api` does not hold the data.** IVRs live in the tenant database;
   `default-api` proxies (`api.ts:261` routes `ivr/listing` to `ivr.ivrList`).
2. **`default-api` does not know the filename before the delete.** It reads
   `filename` out of the *response*, after the row is destroyed. The body carries
   only the uuid.
3. **So a guard there is three sequential calls and racy** — an IVR can be
   pointed at the recording between check and delete — **and it guards only the
   website.**

In `tenant-api` the row and its filename are already fetched for the ownership
check, `ivrs` is in the same database, check and delete can share a transaction,
and it guards every caller.

**How it is inserted without having read the function body.** The guard is
prepended as the first statement *inside* the existing body; the original body
is neither read, reformatted nor moved. A test asserts the original statements
survive byte-identical, including its own 404 path.

**The dependency is discovered, not guessed.** The guard must turn `{ uuid }`
into a **filename** — lane B: *"matching on uuid would return zero findings for
every greeting on the platform and look like a clean bill of health."* So the
patch reads the target's own `require("../models/…")` lines and **refuses**
(exit 5) unless exactly one greetings model matches. A control proves the
refusal fires on an ambiguous file.

**The connection idiom was determined, not invented**, from a live tenant-api
dist file in this repository: `backend-patches/tenant-api/running/CallListRepository.js`
uses `(0, database_1.default)(tenantDbName)` 20 times, `initIvrModel` at `:3304`,
and `HttpException(422, …)` at `:175` — which is how the guard returns a real
**409** rather than a 500.

**Does it actually guard?** 20 behavioural assertions run the *patched* function
against stub siblings: an in-use recording is refused with 409 naming the menu
and the key; the same delete succeeds when nothing uses it (**the control**); an
acknowledged delete proceeds; the original 404 survives; both `ivr_option`
shapes are read; the four per-menu sound slots count; **a failed scan proceeds,
logs `GREETING_IN_USE_CHECK_FAILED`, and never claims nothing is using it**.

**The commented-out duplicate at `api.js:137`** — the shape that nearly took out
lane R on `/agent/status`. This patch touches `api.js` not at all and counts its
anchor with comments stripped. The fixture carries a dead copy on purpose; two
checks prove it was seen and excluded.

**A trap I documented and then walked into.** `node --check` decides the module
format from the *extension*, so checking a backup named `…js.bak-<stamp>` fails
with `ERR_UNKNOWN_FILE_EXTENSION` — which reads exactly like "your backup is
corrupt, do not restore it". Lane H lost a run to this on the apply side; my
rollback lost one on the restore side, in the same lane where I had written the
warning. It copies to a `.js` name and checks that.

**The anchor-mismatch finding stands and is now lane K evidence.** Live dist
`11feac22…`; the two source mirrors on 215 disagree with each other (2311 vs
2221 lines) and both with live; my local mirror is `590ec40e…` with the
statements 64 lines from the quoted numbers, where line 1212 is a different
handler entirely. **Line numbers across hosts are unusable. Text anchors
asserted exactly once are the only safe form.**

---

## Dependencies

- **Blocked on a permission:** re-reading 181. Every second-hand figure in this
  document, and both outstanding dist patches, need it.
- **Blocked on the owner or a logged-in session:** `help.dialpad.com`. Without
  it, all seven fields stay `reference-unverified` and no honest lane can change
  that.
- **Hands to the VoIP Engineer:** the switch reading `sites.timezone`. The
  screen now tells the truth about the gap; closing it lives on the switch.
- **Hands to whoever owns the tenant API, ready to go:** patch B applies the
  in-use guard. It needs a `pm2 restart tenant-api` to take effect, which is a
  separate approved act this lane did not perform.
- **Hands to the VoIP Engineer, ready to go:** patch A applies the column and
  changes no call. Wiring `site_timezone()` into `business_hours_state` is the
  behavioural half and needs the owner's decision.
- **Open product question, from lane B, still unanswered:** does `apply` mean
  "from now on" or "right now, to everyone"? Three tests pin today's answer. The
  owner decides.

---

## Plain English, for the owner

We found something on the **Company → Phone rules** page that would quietly
catch people out.

Each setting there has two switches. One says **"Give this to everyone."** The
other says **"Lock it."** They do different jobs.

An admin who wants everyone's calls recorded will naturally reach for **Lock
it** — it sounds like the strong one. But locking on its own does not switch
anything on. It just freezes everybody exactly as they already are. And almost
nobody has recording switched on: 4,162 people out of 4,166. So that admin would
walk away believing every call was being recorded, when **not one extra call
would be**, and nobody could fix it for themselves because the switch is now
greyed out.

Worse, the page's own help text told them the wrong thing. It described an old
switch that no longer exists and said leaving it off means "the company setting
stands for everyone". It means the opposite.

That text is corrected, and the page now tells the admin, **before they save**,
what the two switches together will actually do — including a clear warning for
the combination above.

We also connected three pieces of safety work that had been written but never
plugged in, so they did nothing at all:

- A person can now see **which clock their working hours are judged on**, and
  the Locations page no longer claims something the phone system does not do.
- Deleting a recording now tells you **which phone menus play it** before you
  delete it. It still lets you delete it — sometimes you want to.
- A locked setting now tells the person **whose choice is actually running**, so
  they do not assume theirs was replaced when it was not.

**On the phone system itself**, we now have a small, safe change written and
tested but **not installed**: it lets the phone system *see* a location's time
zone, which today it cannot. It deliberately does not change any call yet —
switching which clock people's hours are judged on would move some people's
working day by several hours, and that is your decision, not ours. It has been
proved to leave 147 of the 148 pieces of that file untouched, and it comes with
an undo that proves it put everything back exactly as it was.

**The recording-deletion check on the server is now built too**, and installed
nowhere yet. It stops the phone system quietly deleting a recording a menu is
still playing: it answers back naming the menu and the key a caller presses. It
never refuses outright — if you meant it, you can say so and it goes. We tested
it by actually running it, not just by reading it: 20 checks, including the
important one, which is that if the safety check itself breaks, deleting still
works and the system says so loudly instead of pretending everything was fine.

**Two honest limits, both important.** First, I could not read the live server
this time — the safety system blocked it — so every number above comes from what
two earlier sessions wrote down on 20 September, not from a fresh look. Second,
the phone system itself still ignores a location's time zone, and deleting a
recording is still unchecked on the server. Those are two separate jobs for
other people, and neither is started.

**Nothing has been put live.** This is saved to GitHub on its own branch and
nothing else. Would you like me to ask the Auditor to check it?
