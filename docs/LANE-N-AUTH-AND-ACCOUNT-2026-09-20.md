# Lane N — Authentication, and the seven personal account pages

**20 September 2026. Builder: Full-Stack Engineer.**

**Status of everything in this document: CLAIMED, and TESTED where a gate is
named. Nothing is CONFIRMED. Nothing was deployed. Nothing was written on 181.
No call, SMS or billable action was made. No account's MFA, SSO or IP allowlist
was touched.**

Branch `build/lane-n-auth-and-account-20260920`, pushed to GitHub.
Commits `7922abe` (the guard, alone, before any screen changed) and `d0a8e3b`
(the five screens, the greetings fix, the two honesty corrections).

---

## Where every piece of evidence came from

| | |
|---|---|
| **`104.194.8.181` ("181", hostname `reliablesite`)** | The runtime. Every backend and switch fact below was read here. |
| **`134.119.214.215` ("215")** | Source. This repo and this branch. |
| `142.93.121.121` | Retired. **Not touched. Nothing here is evidenced against it.** |

**The running process is the code I read.** `default-api` is pm2 id 23, pid
3205044, started **2026-09-20 07:46:19 UTC**. Files in
`/var/www/prod/default-api/dist` newer than that start: **0**, against a control
of **496** non-backup `.js` files in the same tree. `fs-xml-api` entered active
at **06:10:37 UTC**; `dialplan_service.py` was last written at **06:08:29 UTC**,
so the switch is newer than its file too.

---

## The short answer

| Page | Whole? |
|---|---|
| `/admin-settings/authentication` | **PARTIAL.** Sessions, SSO status and SCIM provisioning are real. Allowed e-mail domains covers one of the three ways a person arrives, and said it covered all three. Words corrected. |
| `/admin-settings/account/profile` | **PARTIAL.** Saves and is read. Could write three other screens' columns away after a failed load; now gated. |
| `/account/preferences` | **PARTIAL.** Saves, read by the switch. Could clear the voicemail PIN after a failed load; now gated. Its recording note was made stale this morning by P1-9; corrected. |
| `/account/phone` | **PARTIAL.** Saves and is read. Its own merge degraded to an overwrite after a failed load; now gated. |
| `/account/notifications` | **PARTIAL.** Saves and is read. Same failed-load overwrite; now gated. |
| `/account/greetings` | **WAS HALF INERT, AND IS THE FINDING OF THIS LANE.** Two of its four slots were saved under a name the switch never reads. Fixed in this branch for future saves; nine existing records need a backfill nobody has run. |
| `/account/security` | **MATCH.** Password, trusted devices, sessions and sign-out are all real and all scoped. The one gap is shared with every other page here: no audit row. |

**The one thing that needs the owner, not a patch:** whether `mfa.required`
should be honoured. See §9.

---

## 1. `/admin-settings/authentication`

Owner-only (`router/index.tsx:1135`, `guard={{ adminOnly: true }}`).
Screen `src/pages/admin-settings/people/authentication.tsx`, decision
`src/lib/authentication-settings.ts`. All four controls live in the
`company_security` section of the company record.

| Control | Status | Missing layer | Evidence, control, host |
|---|---|---|---|
| **Inactivity timeout** | **MATCH** | none | Enforced server-side: `AuthMiddleware` deletes the device-session row and answers 401 `{"reason":"idle_timeout"}`. Confirmed on the board (P1-6 correction, 19 Sep) and the screen's own wording already says the gateway enforces it. **181.** |
| **SSO status + metadata URL** | **MATCH (read-only by design)** | none | `authRoute.js:82-84` mounts `samlLogin`, `samlAcs`, `samlMetadata`. The details are edited on Company › Security, as the card says. **181.** |
| **SAML single logout** | **MISSING — stored, never read** | the API | `single_logout_url` **0** and `SingleLogoutService` **0** in `controllers/AuthController.js`, against a **control of 5** hits for `entity_id`/`sso_url`/`SingleSignOnService` in the same file, and an invented marker at **0**. The field is on Company › Security, which already documents it as unread (`company-security.tsx:81`). **Not my URL; recorded, not touched.** **181.** |
| **Allowed e-mail domains** | **PARTIAL — was drawn as covering three paths, covers one** | the API, on two of three paths | See below. **181.** |
| **Provisioning (SCIM)** | **MATCH** | none | `app.js:190-191` mounts `scimRoute` at `/scim/v2` and `/api/scim/v2`; `services/ScimService.js` compares token hashes. **181.** |

### 1.1 Allowed e-mail domains — the defect in its first form

The card said: *"Applies to people added by hand, by CSV and by provisioning."*

`allowed_domains` is read in **exactly one file**: `services/ScimService.js`
(`allowedDomainsFor`, line 44). The by-hand path is
`POST /api/user/add-member` → `UserController.addMember`, and
`controllers/UserController.js` contains the string `company_security`
**0 times**.

**Control, shape-matched:** eight modules in the same `dist` tree do read
`company_security` — `IpAllowlistService.js`, `AuditLogService.js`,
`ScimService.js`, `CompanyAuditLog.js`, `CompanySecurityAuditLog.js`,
`ipAllowlistFeatureFlag.js`, `AuthController.js`, `lib/ip-allowlist.js` — and an
invented marker finds **0** files. Two code paths both create a person; one
reads the rule and one does not.

**Second control, in this app:** `isAllowedEmail` is exported from
`src/lib/authentication-settings.ts` and called by **no screen**, while
`normaliseDomains` from the same file is called on `authentication.tsx:102`.

**What I did:** narrowed the words to what is true, rather than hiding the
field. The rule is real and it works — for provisioning.

**What is left:** the server change that applies it to `addMember` and the CSV
import. Size **S**. It belongs to whoever owns People, not to this lane, and it
is a change that can refuse an administrator's action, so it wants its own row.

### 1.2 Tests

| Test | Result |
|---|---|
| allowed | Owner reaches it; save merges into `company_security` and never replaces it (`withAuthSettings`). |
| denied | `adminOnly` guard on the route. Non-admins never render it. |
| wrong company | N/A at this layer — `fetchCompanyDefaults` resolves the caller's own company; no company id is accepted from the browser. |
| wrong office | N/A — every rule on this page is company-wide, and the card says so. |
| missing permission | Route guard is `adminOnly`, not a permission key. **Unified-specific decision**, unchanged by me. |
| **stale / concurrent save** | **MATCH, already built.** `saveCompanyDefaults` passes `only: ['company_security']` and the section store refuses a stale version; `company-defaults.ts:286-298` raises `CompanySettingsConflict` with `response.data.message` set to the reload sentence, which this page's `onError` already displays. |
| **empty / default state** | **MATCH, already built.** `isError` renders "Could not load the company settings. Try again." instead of the form — the only one of the eight screens in this lane that got this right, and the positive control for §8. |
| **failure and recovery** | Save failure shows the server's message; a retry after a successful load works. |
| **audit evidence** | **MISSING.** See §10. |

---

## 2. `/admin-settings/account/profile`

`src/pages/settings/basic-info/index.tsx`, payload
`src/pages/settings/basic-info/profile-update-payload.ts`.

Two write paths: the five-field self endpoint (`services/profile-self.ts`), and
the legacy whole-record `POST /api/user/update/:uuid?`, which is still the only
way to save a photo.

| Test | Result |
|---|---|
| allowed | **MATCH.** The legacy route carries `RequirePermission('people.edit', { target: params.uuid \|\| auth.uuid })` (`userRoute.js:52`) and `PERMISSION_ENFORCE=enforce` in the live `.env` — but a self-edit is decided at `helpers/permissionTree.js:170-177`: with no explicit self key in the role's tree, `isSelf` returns `{ok: true, reason: "self"}`. A person editing themselves passes. **Checked, not assumed** — this route looked at first like lane H's "accepts then refuses" shape and is not. |
| denied | A role whose tree sets the derived self key to `false` IS refused (same lines). **Unresolved question:** no role seeded today does, and I did not enumerate every custom role on 181. |
| wrong company / wrong office | **MATCH.** Scope self-exempts at `PermissionGuard.js:92-93`; a non-self target goes through `AdminScopeService`. `ADMIN_SCOPE_ENFORCE=report` on 181, so scope currently logs rather than refuses — that is the People lane's row, not mine. |
| missing permission | As above. |
| stale / concurrent save | **PARTIAL.** No version check exists on `/api/user/update`. Two tabs still overwrite each other. Not fixed here; sized **M** and listed in §11. |
| **empty / default state** | **WAS UNSAFE, NOW GATED.** `/api/user/update` replaces the record, and `buildProfileUpdatePayload` reads `call_forwarding`, `greetings` and `settings` off the loaded record, omitting any it cannot resolve. After a failed load it omits all three — and on a replace-the-record endpoint, omitted is cleared. One save could empty three other screens' columns. |
| failure and recovery | **MATCH.** Photo-failed-but-details-saved is already reported separately. |
| audit evidence | **MISSING.** §10. |

---

## 3. `/account/preferences` → `/admin-settings/account/preferences`

`src/pages/settings/general/index.tsx`, payload
`src/pages/settings/general/preferences-payload.ts`.
Saves `POST /api/update-user-setting` with `key: "settings"`.

### 3.1 The recording note was accurate yesterday and is not accurate today

The note said: *"Until your office has a recording policy, calls use your
company's recording rule. Once an office policy is configured, your personal
recording preference can apply…"*

That gate was **removed from the switch this morning**.
`dialplan_service.py effective_recording_policy` now carries
`MCM_POLICY_PERSON_FALLBACK (20 Sep 2026)` and reads the person FIRST; the
early return survives only for the case where there is genuinely nothing
beneath the company.

The old sentence described a path **nobody could ever reach**:
`site_policy_sections` holds **0 rows**, against a control of **111** rows in
`sites` and **4,185** in `users`. No office anywhere has ever saved a recording
policy, so under the old code the gate fired on every call and the person was
thrown away unread.

**Behavioural proof the new code is what runs:** the early return happens
*before* the `"recording policy resolved"` log line, so every such line means
the resolver ran with the person considered. Since the service started at
06:10 UTC there are **6** of those lines, on real calls, against a control of
**436** total journal lines in the window and **0** for an invented marker. All
six resolved `source=company, locked_by=company` — the company rule applied and
locked, correctly outranking the person.

**Rewritten to:** "Your recording preference is read on your calls. Your company
(or your office, if it has its own rule) can lock this setting…". The final
sentence — *saving a preference here does not by itself confirm that a call will
be recorded* — **stays**, because those six calls are exactly why it is true.

This is a label correction made **after** the fix, in a **separate** change from
it, by a different builder. It does not remove an honesty badge; P1-9's own row
still needs the Auditor.

### 3.2 The voicemail PIN, and why its guard could not save itself

`buildPreferencesPayload` preserves the stored PIN by falling back to
`storedVoicemail.value` when the form's placeholder is empty. That is correct,
and it is tested (`preferences-payload.test.ts`).

**It still lost the PIN after a failed load**, because the stored record it
falls back to was empty, so the fallback was `''` and the save wrote a blank
PIN. No payload function can fix that. Only refusing to save can, which is what
this branch does.

The PIN's own Set/Change action rewrites the whole `settings` column too, so it
is gated identically — otherwise the one action a person takes when something
looks wrong would be the one that wipes the rest of their settings.

| Test | Result |
|---|---|
| allowed | **MATCH.** `AuthController.updateUserSetting` writes `User.update({[key]: value}, {where: {uuid: req.auth.uuid}})`. |
| denied | **MATCH.** `updateUserSettingValidation` (`validators/AuthValidator.js:206-216`) whitelists `key` to `settings`, `notification_settings`, `greetings`, `call_forwarding`. **I looked for a mass-assignment here and there is none** — recorded because a `User.update({[key]: value})` with a body-supplied key is exactly the shape that usually is one. |
| wrong company / wrong office | **N/A, and stated rather than claimed.** The endpoint names no target; the caller's own uuid from the session is the only row that can be written. |
| missing permission | **N/A.** These are a person's own settings and carry no permission key. `CompanyPolicyLock` (`COMPANY_POLICY_LOCK=enforce`) and `VoicemailPinPolicy` are both on the route and both refuse a value the company has locked or a PIN below the company minimum. **MATCH.** |
| stale / concurrent save | **PARTIAL.** No version on this endpoint. |
| **empty / default state** | **WAS UNSAFE, NOW GATED.** |
| failure and recovery | **MATCH.** `VoicemailPinPolicy` returns 422 with the minimum length; the PIN card now shows a refusal raised before the request as well as one from the server. |
| audit evidence | **MISSING.** §10. |

---

## 4. `/account/phone` → `/admin-settings/account/phone`

`src/pages/settings/phone/index.tsx`. Saves `key: "call_forwarding"`.

**No voicemail PIN lives on this page.** The work order expected one; it does
not exist here. The PIN is on Preferences only, and is handled in §3.2.

The interesting thing about this page is that its protection was already right
and degraded silently. `mergeCallForwarding(stored, written)` keeps the keys
this screen does not own — the person's presence (`status`), their after-hours
rule — and `mergeCallForwarding(undefined, written)` is `{ ...{}, ...written }`.
A failed read turned the safe save into the unsafe one with no sign on screen.

**Positive control that this codebase already knows the fix:**
`src/lib/save-confirmed-dnd.ts:10` — `if (!current) throw new Error('Unable to
read current call handling.')`. The Do Not Disturb switch has refused to save
from a failed read all along. The form beneath it did not.

| Test | Result |
|---|---|
| allowed / denied / scope / permission | As §3 — same endpoint, same validator, same self-only write. |
| stale / concurrent save | **PARTIAL.** No version. The desk-phone list is already waited for before seeding (`phonesSettled`), so a late answer cannot wipe an edit in progress — that half was already built. |
| **empty / default state** | **WAS UNSAFE, NOW GATED.** |
| failure and recovery | **MATCH.** |
| audit evidence | **MISSING.** §10. |

---

## 5. `/account/notifications` → `/admin-settings/account/notifications`

`src/pages/settings/notification/index.tsx`. Saves `key:
"notification_settings"`, which the controller flattens
(`flattenNotificationSettings`) so the column never carries the old wrapper.

Same failed-load defect, with a sharper edge: this column is what the voicemail
e-mail sender reads, so writing the defaults over it stops a person's alerts and
nothing on screen says so.

| Test | Result |
|---|---|
| allowed / denied / scope / permission | As §3. |
| stale / concurrent save | **PARTIAL.** No version. |
| **empty / default state** | **WAS UNSAFE, NOW GATED.** |
| failure and recovery | **MATCH.** |
| audit evidence | **MISSING.** §10. |

---

## 6. `/account/greetings` → `/admin-settings/account/greetings`

**This is the finding of the lane.**

### 6.1 Two of the four slots were saved under a name the switch never reads

The form's fields are named `welcome_greeting`, `voicemail`, `ring_tone`,
`on_hold_music` — the same four the admin editor and the company page use. The
save renamed two of them on the way out:

| form field | was written as | read by the switch as | matched? |
|---|---|---|---|
| `ring_tone` | `ring_tone` | `ring_tone` | **yes** |
| `voicemail` | `voicemail` | `voicemail` (+ 2 aliases) | **yes** |
| `welcome_greeting` | **`welcome`** | `welcome_greeting` | **no** |
| `on_hold_music` | **`hold`** | `on_hold_music` | **no** |

On **181**, `/opt/fs-xml-api-1.2.5/dialplan_service.py`:
`call_audio_actions` (line 3690) loops
`("ring_tone", "on_hold_music", "welcome_greeting")`; `greeting_file_for`
(3629) looks each up through `_first_greeting_block` (3621), whose only alias
table — `GREETING_SLOT_KEYS` (3602) — covers `voicemail` and nothing else.

The screen hid this because its hydration reads **both** spellings
(`greetingInfo?.[key] || greetingInfo?.[apiKey]`). It always showed you back
the choice it had just failed to make real.

### 6.2 The data, with its control

Live central database on **181**, `mycountrymobile_db.users`, 20 Sep 2026, over
the **4,185** rows holding valid greetings JSON:

| key | rows | | key | rows |
|---|---|---|---|---|
| `welcome` (written) | **4,162** | | `welcome_greeting` (read) | **23** |
| `hold` (written) | **4,162** | | `on_hold_music` (read) | **23** |
| **CONTROL** `ring_tone` | **4,185** | | **CONTROL** `voicemail` | **4,185** |

And these are not all empty placeholders. **5 people have an enabled welcome
greeting with a filename under `welcome`. 4 have enabled hold music under
`hold`.** Each of them picked a recording, was told it was saved, and has never
once had it play.

The control shares the shape exactly: the same query, the same column, the same
four slots, and the two spellings both sides agree on are on every row — so the
low numbers are a real mismatch, not an unreadable column. (An earlier sweep of
the 83 tenant databases returned zero for everything, and its control — a
`recording` section count — returned zero too, which correctly identified it as
a read failure rather than a finding. Fixed and re-run.)

### 6.3 What this branch does, and what it deliberately does not

`src/lib/personal-greetings-payload.ts` writes each slot under **both** names,
and lays them over the **stored** record instead of replacing it.

- Both names, because the short ones are on 4,162 records and are read in at
  least two places in this app — this page's own hydration, and
  `people/update-forwarding/index.tsx:962`, which falls back to `welcome`/`hold`.
  Dropping them would fix the switch and break the screens, which is the same
  trade this defect already made once in the other direction.
- Over the stored record, because the old save wrote a fresh four-key object
  over the whole column, so a person saving here **deleted** the
  `welcome_greeting` an admin had set for them. That is most of why only 23
  records carry the long names.

**It does not repair the nine existing records.** They are fixed when that
person next presses Save, and not before. A one-off backfill is a server job,
it is not this change, and it is §11 row N-3.

### 6.4 The company-level `apply` flag is inert, and this does not fix that

Verified independently of lane H, on **181**:

- `dist/helpers/companyRuleFlags.js`: `greetings` **0**, **control**
  `recording` **4**, invented marker **0**. `APPLY_FIELDS` (line 178) holds
  seven entries and no greeting.
- `dialplan_service.py greeting_file_for` reads `locked` and never `apply`.
  **Control, shape-matched and in the same file:** `apply` IS read for other
  rules — `_rule_flags` (line 400) and `resolve_policy_node` (1965-1966).
- **24 of 82** readable tenants store a `greetings` company section;
  **0** carry a top-level `apply` flag. (83 tenant databases listed, 82 read,
  1 unreadable.)

So "Give this greeting to everyone" copies it to nobody. That is a **company**
screen and a server change, not one of my seven URLs. Lane H sized it **S** and
recommended its own row; I confirm the measurement and the recommendation, and
add one thing lane H could not have known: **fixing `apply` without fixing §6.1
would push the company's greeting onto 4,162 people under a key the switch does
not read.** §6.1 must land first.

*(One number I will not report: I attempted to count tenants carrying
`locked: true` inside their greetings section and the query used a string
comparison that cannot match a JSON boolean. The zero it returned is
meaningless and is **NOT MEASURED**, rather than stated as a finding.)*

| Test | Result |
|---|---|
| allowed / denied / scope / permission | As §3, plus route guard `permission: 'settings.action.greeting.view'`. The company lock is honoured on screen (`allowsGreeting`) and on the switch (`locked`). |
| stale / concurrent save | **PARTIAL.** No version. Hydration already uses `keepDirtyValues` and a one-shot ref, so a late answer does not wipe an edit in progress. |
| **empty / default state** | **WAS UNSAFE, NOW GATED**, and the save no longer replaces keys it does not own. |
| failure and recovery | **MATCH.** |
| audit evidence | **MISSING.** §10. |

---

## 7. `/account/security` → `/admin-settings/account/security`

`src/pages/settings/security/index.tsx`. The only page in this lane with no
bulk save, and the healthiest of the seven.

| Control | Status | Evidence, control, host |
|---|---|---|
| Change password | **MATCH** | `authRoute.js:101`, behind `AuthMiddleware`. The screen already warns that it signs every session out and that the phone app re-registers. **181.** |
| Trusted devices / two-step status | **MATCH** | `app.js:199` mounts `trustedDeviceRoute` at `/api/security/devices`. The card's `two_step` comes from `AuthController.mfaTwoStepForUser`, which answers with the same helper `/send-otp` uses — so the card cannot disagree with sign-in. **181.** |
| Your signed-in sessions | **MATCH, with one nuance** | `UserController.getDeviceSecurities` (2702) scopes to `company_uuid` always, and to `user_uuid` unless the caller's role is ADMIN. An admin therefore receives more rows than the screen shows; the screen filters to `ownDevices` because ending a colleague's session is an administrative act that belongs on an admin screen. Same company either way — not a hole, and the page already says so. **181.** |
| Sign out everywhere / my other devices | **MATCH** | The Q-2 privilege gate is present in the running dist: `AuthController.js:1370-1402`, marker `MCM_LOGOUT_PRIVILEGE_GATE_V1`, 403 for a non-owner target and 403 across companies. **Already DEPLOYED and LIVE VERIFIED on 19 Sep; recorded here only because this page is where a customer meets it, and not re-reported as new.** **181.** |
| Audit evidence | **MISSING** | §10. |

Tests: allowed, denied, wrong company, missing permission and failure all pass
at the API. Stale-save and empty-state do not apply — there is no form to save.

---

## 8. The guard, and why it is one module and not five

`src/lib/account-record-save.ts`, 66 assertions in
`tests/account-record-save-test.cjs`.

All five saving screens hydrate from one `/api/user/info` read and all five read
it as `const { data } = useUserDetails()`. **Not one read `isError`.** On a
failed read the form keeps its built-in defaults and the Save button stays live.

The decision is **`companySaveGate`, imported from lane B's
`src/lib/company-settings-save.ts` and not rewritten**, exactly as instructed.
That file and its 38-assertion test were taken onto this branch by
`git checkout build/company-rules-save-guard-20260920 -- …`, so the blobs are
identical and a later merge is clean.

What this lane added is only what is specific to a person's own record:

- telling a failed load from a slow one, including a 200 whose body is not the
  expected shape (`useUserDetails` selects four levels deep, so that arrives as
  `undefined` with no error beside it — same consequence, treated the same way);
- the four columns the server accepts, copied from the running validator with
  its file and line named, so a mistyped column is refused before a request and
  so this file fails review the day the server's list changes.

A refusal never returns a half-built payload, because a payload that exists will
eventually be sent by somebody. The sentence on the greyed-out button and the
sentence after a click are the same string.

**The positive control for the whole idea** is
`/admin-settings/authentication`: it renders an error instead of the form when
the read fails, and has done all along. One of eight screens got it right.

---

## 9. ⚠️ THE OWNER DECISION — `mfa.required`, and a correction to how P1-6 words it

The board says: *"`mfa.required` has a correct reader (`lib/companySection.js:62-79`)
that nothing calls."*

**Half right, and the half that is wrong changes what the decision is.**

- The reader is called `mfaRuleFrom`, not `mfaRequiredFrom`, and it **is** called
  — by `trustedDeviceSkipAllowed` three lines below it, in the same file.
  `trustedDeviceSkipAllowed` is then called by **nothing**.
  **Control, shape-matched:** `minPinLengthFrom`, an exported helper in the same
  module, has **3** callers outside it (`VoicemailPinPolicy.js:57`,
  `VoicemailPinRolloutService.js:75`, and its candidate). So the zero is real and
  the module is reachable.
- **But the company MFA rule is not unread.** There is a second, live
  implementation inside `controllers/AuthController.js`:
  `mfaSecondFactorSkipAllowed` (line ~215) reads
  `company_security.mfa.exempt_user_uuids` at line 229 and decides every
  sign-in and every `/send-otp`.

What that live code does, in its own words: **`// OTP for everyone (18 Sep 2026):
only a listed, non-admin exemption skips it.`** It deliberately does **not**
consult `mfa.required`. An unreadable rule keeps the second factor. An admin on
the exemption list is refused the exemption and logged
(`[MFA_REQUIRED] exemption ignored, admin cannot be exempted`).

**So the decision in front of the owner is not "wire up a reader nobody calls".
It is "reverse a dated decision made on 18 September".** Wiring `mfa.required`
would let a company turn the second factor off for everybody.

For what it is worth as a benchmark — and labelled honestly:

> **Reference product (Dialpad), accessed 20 September 2026.** Company Admins
> enable MFA company-wide, and can create exceptions letting specific users
> bypass it. Sources:
> [help.dialpad.com/docs/mfa](https://help.dialpad.com/docs/mfa),
> [Multi-Factor Authentication with Dialpad](https://help.dialpad.com/hc/en-us/articles/53076323132571-Multi-Factor-Authentication-with-Dialpad).
> **Label: reasonable inference, not verified Dialpad behaviour** — both pages
> answer **HTTP 403** to a fetch, so this is a search-engine summary of them and
> not their text. Whether an admin may be exempted is **an unresolved question**;
> this platform refuses it and the summaries do not say either way.

**My recommendation, for the owner to decide:** leave it as it is. "OTP for
everyone with a named exception list" is stricter than the reference and it is
five days old. Honouring `mfa.required` is the kind of change that is invisible
until the day somebody's account is taken. If it is wired, it should be wired
with the admin-cannot-be-exempted rule kept, and with a confirmation step on the
screen that turns it off. **I have not touched it, and nothing in this branch
changes any MFA behaviour.**

---

## 10. Audit evidence: MISSING across all seven URLs, with a control

None of these actions leaves an audit row: saving any of the four personal
columns, changing a password, or signing a device out.

`/api/update-user-setting`, `/api/change-password` and `/api/logout` all live on
`routers/authRoute.js`, and `AuditTrail` appears in that file **0** times.

**Control, shape-matched:** `AuditTrail` is applied **40** times across **8**
routers — `userRoute.js`, `siteRoute.js`, `sipDeviceRoute.js`, `rolesRoute.js`,
`didRoute.js`, `numberRoute.js`, `mediaRoute.js` and `siteRoute.candidate.js`.
`userRoute.js` carries the administrator's equivalents of these same actions.
So the zero is a real absence on one router, not a missing feature.

Sized **M**. Server change, not this lane's. §11 row N-5.

---

## 11. Remaining work, sized, with dependencies

| # | What | Size | Owner | Depends on |
|---|---|---|---|---|
| **N-1** | Apply `allowed_domains` to `addMember` and the CSV import, so the rule covers what the screen used to claim. Refuses an administrator's action, so it wants its own approval. | S | People / backend | none |
| **N-2** | Back-fill the greetings key rename for the nine people who chose a welcome greeting or hold music under the short name. **Read-only analysis is done; the write is not, and I did not run it.** | S | backend | §6.1 merged first |
| **N-3** | Add `greetings` to `APPLY_FIELDS` so "give this greeting to everyone" does something, with the media-copy step it needs. | S | company lane | **§6.1 must land first**, or it pushes the company's greeting onto 4,162 people under a key the switch does not read |
| **N-4** | SAML single logout: stored on Company › Security, read by nothing. | S | security | none |
| **N-5** | An audit row for personal saves, password changes and sign-outs — `AuditTrail` on `authRoute.js`. | M | backend | none |
| **N-6** | A version/conflict check on `/api/update-user-setting` and `/api/user/update`, so two tabs cannot undo each other on a person's record the way the company record already prevents. | M | backend | none |
| **N-7** | Company › Security still carries a doc block (line 74) saying the API never checks a session's age, contradicting the correction at the top of the same file. | XS | ui | none — not my URL |

---

## 12. Precedence: what I verified, and what I did not

Per the instruction not to invent one global rule.

**Verified by reading code running on 181, for recording only:**
`resolve_policy_node` (`dialplan_service.py:1958`) — a company lock outranks the
office; otherwise user > office > company; a lock without a value preserves the
stored lower-scope value and makes it read-only.

**Verified for greetings, and it is a different rule:** `greeting_file_for`
reads only the company block's `locked`. There is no office tier and no `apply`
in that path at all. **Greetings do not use the recording cascade**, which is
the single most important thing in this document for anyone about to assume one
precedence covers both.

**Reference (Dialpad), accessed 20 September 2026 —
[help.dialpad.com/docs/user-settings-policies](https://help.dialpad.com/docs/user-settings-policies)
(page body **HTTP 403**; this is a search-engine summary of it, label:
**reasonable inference**):** admins define policies at Company, Office or User
level, unselected settings become read-only, and *"the policy hierarchy works in
reverse — User policies override Office policies, which override Company
policies."*

That matches this platform's value precedence and supports R-2's three-way
split: read-only is the **lock**, and it is not the **value**. **Unresolved
question:** whether the reference applies that same hierarchy to greetings
specifically. Nobody has checked, and I am not claiming it.

**Not verified and not claimed:** anything about transcription, AI monitoring,
display number, business hours or regional settings in the reference product.

---

## 13. Gates — each measured alone, no pipe, writable log

| Gate | Command | Exit | Log |
|---|---|---|---|
| Core regressions | `npm run test:core` | **0** | 9 + 32 + 38 + **66** + **40** assertions, all passing |
| Types | `npx tsc -b --force` | **0** | full rebuild, not incremental |
| Bundle | `npx vite build --outDir <scratchpad>` | **0** | built in 59.37 s |
| Lint | `npx eslint` on the ten touched files | **0** | |

The worktree had no `node_modules`; it is symlinked to the main checkout's.

**Files changed**

```
src/lib/account-record-save.ts                       new
src/lib/personal-greetings-payload.ts                new
src/lib/company-settings-save.ts                     from build/company-rules-save-guard-20260920, unmodified
src/components/mcm/save-blocked-note.tsx             new
src/pages/settings/general/index.tsx
src/pages/settings/general/voicemail-pin-settings.tsx
src/pages/settings/greetings/index.tsx
src/pages/settings/notification/index.tsx
src/pages/settings/phone/index.tsx
src/pages/settings/basic-info/index.tsx
src/pages/admin-settings/people/authentication.tsx
scripts/test-core-regressions.mjs
tests/account-record-save-test.cjs                   new
tests/personal-greetings-payload-test.cjs            new
tests/company-settings-save-test.cjs                 from build/company-rules-save-guard-20260920, unmodified
```

---

## 14. What the Auditor should retest first

1. **§6.1, the greetings key mismatch.** Re-run the key counts on 181's `users`
   table with `ring_tone` and `voicemail` as the control. If the counts do not
   reproduce, everything in §6 falls.
2. **§3.1, the recording note.** Check that the `"recording policy resolved"`
   line still appears for calls, and that the early return still sits above it.
   That log line is the whole proof.
3. **§1.1, allowed domains.** Re-run `grep -c company_security
   controllers/UserController.js` against the eight-file control.
4. **§9.** Read `mfaSecondFactorSkipAllowed` before accepting the board's
   wording of P1-6's remaining gap.

Nothing here may be marked CONFIRMED by me, and none of it is.
