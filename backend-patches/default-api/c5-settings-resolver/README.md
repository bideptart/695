# C5 — the settings lock, across all three governed columns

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
The guard understands **one**. The two screens §10.4 names write the other two:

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
2. Teaches `CompanyPolicyLock` which column a body is writing.
3. **Projects** a non-settings column into the settings shape
   `lockedFieldViolations` already understands — incoming and stored through the
   same projection, so like is compared with like.
4. Adds the greeting-slot comparison, which is not a `POLICY_FIELDS` rule: the
   flags sit on the company's greetings record and the switch reads `locked` off
   that block directly (`greeting_file_for`, `dialplan_service.py:3634`). The
   legacy `override: false` spelling counts as locked too.
5. Widens the stored-record query by `call_forwarding` and `greetings`.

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
| `--check` | 0 | 8 anchors resolve, nothing written |
| `--apply` | 0 | backup md5 `90de325bd575…`, patched md5 `aca4428e8ac1…` |
| `--apply` again | 0 | `marker present — already patched`, md5 unchanged, no second backup |
| `--rollback` | 0 | restored md5 `90de325bd575…` — byte-identical to the live file |

The patcher **refuses** a file whose md5 is not the one it was written for, and
`node --check`s every file it writes before it replaces anything.

**A patch on disk is not a patch in the running process.** Applying this changes
nothing until default-api is restarted, and that is a separate step that needs
the owner's approval.
