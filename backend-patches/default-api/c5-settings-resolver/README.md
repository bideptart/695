# C5 — the settings lock, across every home of every governed value

**Revised 21 September 2026 after the independent audit** (`audit/c5-20260921`).
Seven defects were found and all seven are addressed here; the audit's own
reproductions were rerun against these files and are quoted below. The audit
also found a claim in the first version of this file that was not true — that
the browser payload guard held the Default Caller ID back. It did not, because
the feature table listed no `call_forwarding` home for `display_number`. It does
now, and the select is greyed as well.

**Status: TESTED. Not CONFIRMED, not DEPLOYED.** Nothing in this package has
been applied, installed, restarted or reloaded on any host. Every piece of
evidence below came from **181** (`ssh mcm-api-new`, 104.194.8.181), read-only,
on 21 September 2026, or from **215** (this machine).

## The leak, and what it is not

The developer specification §10.4 says the lock leaks on `settings/phone` and
`settings/greetings`. It is **not** a missing middleware. `CompanyPolicyLock` is
already on both write paths, and the company mode is already `enforce`:

| Evidence | Host | What it says |
|---|---|---|
| `dist/routers/authRoute.js:104` | 181 | `POST /update-user-setting` → … `CompanyPolicyLock` … |
| `dist/routers/userRoute.js:52` | 181 | `POST /user/update/:uuid?` → … `CompanyPolicyLock` … |
| `.env:74` | 181 | `COMPANY_POLICY_LOCK=enforce` |
| `.env` | 181 | `OFFICE_POLICY_LOCK` **absent**; the code's default is `enforce` |

The leak is one line inside the middleware:

```js
const settingsFromRequest = (req) =>
    parseSettings(req.body?.settings ?? (req.body?.key === "settings" ? req.body.value : null));
```

`POST /api/update-user-setting` accepts **four** columns (`AuthValidator.js`
206-216: `settings`, `notification_settings`, `greetings`, `call_forwarding`).
The guard understands **one**. And `POST /api/user/update/:uuid?` does not use
`{key,value}` at all: it destructures `settings`, `greetings`, `call_forwarding`
and `caller_id` straight off the body (`UserController.js:1470`), so the column
resolved to null and the whole request went through — and a body carrying two
governed columns was judged on `settings` alone. That is the audit's D-2.

The two screens §10.4 names write the other two:

| Screen | Body | Result before this patch |
|---|---|---|
| `/settings/phone` (`/admin-settings/account/phone`) | `key: "call_forwarding"` | `settingsFromRequest` → `null` → `next()` |
| `/settings/greetings` (`/admin-settings/account/greetings`) | `key: "greetings"` | `settingsFromRequest` → `null` → `next()` |

### Why opening hours is the one with teeth

A person's closed-hours destination exists in **two** columns and the switch
reads both — `settings.operational_hours.closed_hour_action` first, falling back
to `call_forwarding.incoming_calls.closed_hour_action`
(`dialplan_service.py:2891-2892`, 181). Locking opening hours guarded one door.

## What the patch changes

1. Installs `dist/services/settingsResolver.js` — a new file, so nothing
   existing can break on it. It carries the half `policyRegistry.js` does not
   (which of a person's columns can hold each governed value) and the resolver
   twin of `src/lib/settings-resolver.ts`.
2. Teaches `CompanyPolicyLock` **every** governed column a body is writing, in
   both shapes: `{key,value}` and plain body fields. Each column is judged
   against the stored side of the same column.
3. **Projects** a non-settings column into the settings shape
   `lockedFieldViolations` already understands — incoming and stored through the
   same projection, so like is compared with like — at the location's **own**
   settings path. Hanging the closed-hours destination at `operational_hours`
   instead of `operational_hours.closed_hour_action` was the audit's D-1: the
   comparison then read the destination's type as the hours type and saw only a
   change of destination TYPE as a change.
4. Adds the greeting-slot comparison, which is not a `POLICY_FIELDS` rule: the
   flags sit on the company's greetings record and the switch reads `locked` off
   that block directly (`greeting_file_for`, `dialplan_service.py:3634`). The
   legacy `override: false` spelling counts as locked too.
5. Adds a **leaf** comparison for the homes no material reader reads.
   `materialDisplayNumber` reads masking, incoming and `show_number_if_blocked`
   and nothing else, so the Default Caller ID was invisible to the comparison on
   both the columns one save writes — `call_forwarding.outgoing_calls
   .default_caller_id` and `users.caller_id` (`AuthController.js:4080-4095`).
   That is D-4.
6. Widens the stored-record query by `call_forwarding`, `greetings` and
   `caller_id`.
7. A **second patcher**, `patch_c5_did_caller_id.py`, routes number assignment
   (`DidController.js:258`) through the policy. It does **not** refuse the write
   — assigning a number is an admin act — but it records an audit entry naming
   the person and both values when the rule was locked and the value really
   changed. That is D-5.

`lockedFieldViolations`, `CompanyPolicyService` and `SitePolicyService` are
**not touched**. The refusal keeps its existing status, message and
`locked_fields` shape, so no screen has to learn anything new.

## What is in here

| Path | What it is |
|---|---|
| `src/services/settingsResolver.ts` | the source |
| `src/services/settingsResolver.js` | that source compiled to CommonJS — what the patcher installs into `dist/services/` |
| `patch_c5_settings_resolver.py` | the dist patcher |
| `live/CompanyPolicyLock.live.js` | the deployed bytes, md5 `90de325bd57580f44f27b25389c52581` |
| `live/companyRuleFlags.live.js` | the deployed comparison, md5 `fd86b9fcbca0558aee77ee66f2ad1b00` |
| `live/DidController.live.js` | the deployed controller, md5 `dc6853b4626485df58c47b2fa57bf53f` |
| `live/user-record-writers.json` | every writer of a person's record found in the live dist, with the grep and its control |
| `patch_c5_did_caller_id.py` | the D-5 patcher |
| `build-resolver.sh` | compiles the `.ts` to the `.js` the patcher installs |
| `tests/did-caller-id.test.cjs` | the patched controller function, driven |
| `tests/lock-refusal.test.cjs` | the real handler driven as Express drives it |
| `tests/parity.test.cjs` | the browser resolver against this one, 288 cases |
| `c5-settings-resolver.bundle` / `.patch` | the default-api source commit `6cb5bc1` |

Both suites are in `npm run test:core`.

## The tests, and their controls

`tests/lock-refusal.test.cjs` lifts the **real** middleware: it copies the live
bytes in, runs **this package's own patcher** over them, and drives the result.
Every denied case is paired with an allowed case of the same shape, and one test
loads the **unpatched** live bytes and asserts they let the refused save
through — if that ever passes the other way, there is no leak and this package
should not exist.

| | Denied | Allowed control |
|---|---|---|
| `call_forwarding` | locked opening hours, destination changed → 403 `["business_hours"]` | identical save with the rule unlocked → `next()` |
| `call_forwarding` | — | locked rule, destination unchanged → `next()` (an honest save must not be refused) |
| `greetings` | locked voicemail slot, recording changed → 403 `["voicemail"]` | identical save with the slot unlocked → `next()` |
| `settings` | unchanged behaviour → 403 | unchanged behaviour → `next()` |
| any column | — | an ADMIN is never blocked |
| `call_forwarding` (D-1) | locked hours, the EXTENSION changes and the type does not → 403 | the same change with the rule unlocked → `next()` |
| `call_forwarding` (D-1) | locked hours, the diversion switched OFF → 403 | the destination TYPE change still refused (the case that always worked) |
| body route (D-2) | `call_forwarding` as a plain body field, no `key` → 403 | a body carrying only a name → `next()` |
| body route (D-2) | an honest `settings` half AND a locked `call_forwarding` half → 403 | the same body with the rule unlocked → `next()` |
| `call_forwarding` (D-4) | locked display number, the Default Caller ID changes → 403 `["display_number"]` | the same number in another spelling → `next()` |
| `caller_id` (D-4) | the dedicated column on the body route → 403 | the stored value echoed back → `next()`; an ADMIN → `next()` |

One further case loads the **unpatched** live bytes and asserts they allow all
three of D-1, D-2 and D-4. If that ever fails, the defects were imaginary and
these changes are unexplained.

### What the audit's own reproductions say now

Rerun against these files, unmodified except for the worktree path:

| Harness | Before | After |
|---|---|---|
| `auditor-lock-harness.cjs` (D-1, D-2) | 7 passed, 4 failed | **11 passed, 0 failed** |
| `auditor-resolver-cases.cjs` (D-3, D-6, D-7) | 35 passed, 4 failed | **39 passed, 0 failed** |
| `projection-probe.cjs` (D-1) | defect case `violations: []` | `violations: ["business_hours"]`, both controls still report |
| `guard-probe.cjs` (D-4) | Default Caller ID held back: NO | **YES** |

### The nine doors this package does NOT close

The audit found one writer of `users.caller_id` outside the guard. The sweep in
`live/user-record-writers.json` found **ten**. One of them — number assignment —
is handled by `patch_c5_did_caller_id.py`. The other nine are declared
`unaudited` in `src/lib/settings-features.ts` and pinned by name in
`tests/settings-features-test.cjs`, so a tenth cannot appear quietly. Six clear
the caller id because the number or the person has gone and three set it from a
number just bought or assigned. **They are not fixed here and this file does not
say they are.**

## The office tier is ASSUMED, not verified

`site_policy_sections` held **0 rows across all 82 tenants** when this was
written, against a control of 111 live sites. No office has ever saved a policy,
so no office refusal has been exercised against anything real. Everything here
is built to the `site_policy_sections` shape from the deployed
`policyRegistry.js`, and **C4** is what makes it exercisable. Company and person
levels are verified.

## Running it

```
# read only, writes nothing — this is the default
python3 patch_c5_settings_resolver.py --root /var/www/prod/default-api

# write, with the backup taken in the same operation
python3 patch_c5_settings_resolver.py --root /var/www/prod/default-api --apply

# put it back; verifies the backup parses and that the restored md5 matches
python3 patch_c5_settings_resolver.py --root /var/www/prod/default-api --rollback
```

Proven on 215 against a copy of the live bytes:

| Run | Exit | Result |
|---|---|---|
| `--check` | 0 | 7 anchors resolve, md5 unchanged, `dist/services/` still empty |
| `--apply` | 0 | backup md5 `90de325bd575…`, patched md5 `6a9e386496968f62350160f821b529da`; both written files pass `node --check` |
| `--apply` again | 0 | `marker present — already patched`, md5 unchanged, **no second backup** |
| `--rollback` | 0 | restored md5 `90de325bd575…` — `cmp` against the live copy exits 0 |
| a foreign file | **1** | refused by hash, file untouched, no resolver installed |

`patch_c5_did_caller_id.py` takes the same three flags and was exercised the same
way against `live/DidController.live.js` (md5
`dc6853b4626485df58c47b2fa57bf53f`). **Apply the resolver patcher first**: the
controller patch requires `dist/services/settingsResolver.js`.

The patcher **refuses** a file whose md5 is not the one it was written for, and
`node --check`s every file it writes before it replaces anything.

**A patch on disk is not a patch in the running process.** Applying this changes
nothing until default-api is restarted, and that is a separate step that needs
the owner's approval.
