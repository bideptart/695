# Lane A — Identity and profile. Sheet rows 10–18.

**Builder:** Full-Stack Engineer. **Date:** 20 September 2026.
**Branch:** `sheet/lane-a-identity-rows-10-18`.
**Status of everything below: CLAIMED / TESTED. Nothing here is CONFIRMED, MERGED or DEPLOYED.**

Source of the rows: `backend-patches/sheet-remediation-20260918/REMEDIATION.md`,
rows 10–58 of Google sheet `19Li8C9z8TJAj8Yw3WTEsrW8DAcA6ECtfjG-8nNlskK0`.

Every piece of evidence below names the host it came from.

| Short name | Host | What it is |
|---|---|---|
| **181** | `104.194.8.181`, hostname `reliablesite` | Everything that runs. APIs, FreeSWITCH, Kamailio, MySQL |
| **215** | `134.119.214.215` | All source. This repo, and `/home/ucaas/UCAAS/mcm-repos/` |

`142.93.121.121` was not used. Nothing here was evidenced against it.

---

## The headline

**Seven of the nine rows already work.** The sheet's descriptions for rows 10, 11,
13, 15, 17 and 18 predate a large, live, well-built central-identity system that
nobody on the current board had looked at: a versioned owner for the person
record, an event outbox, and five consumers that were last polled seconds before
this audit ran.

Row 18 in particular — the one the brief warned about — is not only built, it is
**LIVE VERIFIED**: the switch on 181 has applied a caller-ID rule to **551 real
calls in 14 days** and refused **186** more because the number was not the
company's.

**Two rows are genuinely broken, and one of them is losing data today.**

---

## Row-by-row

| Row | Area | Verdict | One line |
|---|---|---|---|
| 10 | Immutable user identity | **ALREADY WORKS** (one schema recommendation) | `uuid` is the aggregate id everywhere; 4,185/4,185 distinct, 0 null. The index is not declared UNIQUE |
| 11 | First / last name | **ALREADY WORKS** | Central versioned writer, history, outbox, 5 consumers. Both the self path and the admin path go through it |
| 12 | Profile photo | **GENUINELY BROKEN — built and fixed here** | The live handler nulls the photo on every save that does not mention it. Three of eight callers do not mention it |
| 13 | Job title, pronouns, language | **ALREADY WORKS** | All three columns exist, are in the central contract, and a real change is in the history table |
| 14 | Email / sign-in ownership | **PARTLY — contract genuinely absent** | Email cannot be changed by anything, which is safe. There is no ownership or re-verification contract, which is the row |
| 15 | External Google identity | **PARTLY — sign-in works, link does not** | `POST /api/auth/google` is live and correctly verified. The account is matched **by email address only**; Google's stable subject id is never stored |
| 16 | Presence / status | **PARTLY — built here (defence) + one removal recommended** | `/api/user/update-status` is a clean two-field write. The browser fires a **redundant whole-record write** alongside it |
| 17 | Extension assignment | **ALREADY WORKS** (two schema recommendations) | Immutable through the API, checked on create, and PBX reconciliation is current for all 149 live users |
| 18 | Caller ID | **ALREADY WORKS — LIVE VERIFIED** | 551 real calls in 14 days, against a control of 4,696 |

---

### Row 10 — Immutable user identity. ALREADY WORKS.

The sheet asked to "audit remaining joins and assignment invariants".

**What exists, on 181.** `users.uuid` is the aggregate id of a real event-sourced
identity system, not a convention:

- `identity_profile_history.user_uuid` (before/after state, changed fields, actor, correlation id)
- `domain_outbox.aggregate_id` with `aggregate_version`
- `pbx_identity_receipts`, `billing_identity_receipts`, `ai_identity_receipts`, and the campaign and video consumers — all keyed on `user_uuid`
- `users.profile_version`, a monotonic aggregate version bumped inside a `SELECT … FOR UPDATE` transaction in `dist/services/ProfileSelfService.js`

**The data holds the invariant.** MySQL on 181, `mycountrymobile_db.users`:

```
duplicate user uuids ......................... 0
distinct uuids / all rows .................... 4185 / 4185
users with a NULL uuid ....................... 0
```

**Joins by email are authentication, not identity.** The only live code that
looks a person up by email is `dist/controllers/AuthController.js` (sign-in, SSO
resolve, Google), and every one of those is scoped by `company_uuid` except the
deliberate cross-company SSO resolve at line 251. No identity join, no
projection, and no consumer keys on email.

**Recommendation, not a build.** `information_schema.statistics` on 181 shows the
`uuid` index on `users` with `NON_UNIQUE = 1`. The aggregate id of the whole
identity system is not uniquely constrained by the database. Since this is a
staging platform, the correct model is simply:

```sql
ALTER TABLE users DROP INDEX uuid, ADD UNIQUE KEY uuid (uuid);
```

No migration design is needed to preserve existing rows — there are no
duplicates to reconcile. Not run here: schema changes on 181 belong to the
developer who deploys, not to a builder.

---

### Row 11 — First and last name. ALREADY WORKS.

The sheet said "central owner exists; audit all writers, prove downstream change".

**The central owner.** `dist/services/ProfileSelfService.js` on 181,
`writeSelfProfile`. In one transaction it takes a row lock, diffs only the fields
that actually changed, bumps `profile_version`, inserts into
`identity_profile_history`, and inserts into `domain_outbox`. It writes a
**targeted** `UPDATE users SET <changed fields>` — it is not a full-record
replace and cannot clear a neighbour.

**Every writer audited.** `grep -rln identityProfileEvent` over the live dist
returns exactly one file (`ProfileSelfService.js`), and `ProfileSelfService` is
imported by five: `ProfileSelfController`, `UserController`, `CRMController`,
`ScimService`, `models/User`. The important one is **`UserController.js:1593`** —
the admin path `/api/user/update` builds `centralProfileValues` and hands
first/last/job title to `writeSelfProfile` rather than writing them itself. So an
admin renaming someone raises the same event a person renaming themselves does.

**Downstream change proven.** `domain_outbox_consumer_registry` on 181:

```
identity.profile.updated.v1  campaign  last_seen_at 2026-09-20 07:24:59
identity.profile.updated.v1  pbx       last_seen_at 2026-09-20 07:24:59
identity.profile.updated.v1  billing   last_seen_at 2026-09-20 07:24:59
identity.profile.updated.v1  video     last_seen_at 2026-09-20 07:24:59
identity.profile.updated.v1  ai        last_seen_at 2026-09-20 07:24:59
```

Five consumers, all polled in the same second this was read. 153
`identity.profile.updated.v1` events exist; **all 157 outbox rows are
`published`, none failed or pending.** `identity_profile_history` carries a real
rename with before and after state (`Vishal Chauhan` → `Siddhesh Kawalkar`,
version 1 → 2, 2026-09-19).

Nothing to build.

---

### Row 12 — Profile photo. GENUINELY BROKEN. BUILT AND FIXED HERE.

The sheet said "audit command ownership and **unrelated-field preservation**".
That is exactly where it fails.

#### What is wrong

On 181, in the running
`/var/www/prod/default-api/dist/controllers/UserController.js`, the `update`
handler builds its write object field by field. Four fields are guarded — written
only when the request carried them:

```js
if (settings)        obj["settings"] = settings;
if (caller_id)       obj["caller_id"] = caller_id;
if (greetings)       obj["greetings"] = greetings;
if (call_forwarding) obj["call_forwarding"] = normaliseForwardingRows(call_forwarding).value;
```

One is not. Line 1479:

```js
obj["profile"] = profile !== null && profile !== void 0 ? profile : null;
```

No `if`. **Every request to `/api/user/update` that does not carry `profile`
writes NULL over the column**, and that person's photo is gone.

`/api/user/update` is the only write path the product has for a person record, so
this is not the photo screen's problem. It is every screen's problem.

#### Which callers lose the photo

All eight payload builders in `src/`, checked one by one:

| Builder | Carries `profile`? |
|---|---|
| `src/hooks/use-presence-control.ts:122` | yes |
| `src/lib/person-profile-fields.ts:167` | yes |
| `src/pages/admin-settings/company/company-away-dates.tsx:370` | yes |
| `src/pages/admin-settings/people/update-forwarding/index.tsx:440` | yes |
| `src/pages/settings/basic-info/profile-update-payload.ts:76` | yes |
| **`src/lib/voicemail-greeting.ts`** | **NO** |
| **`src/pages/admin-settings/company/company-holiday-apply.tsx`** | **NO** |
| **`src/lib/bulk-user-settings.ts`** | **NO** |

So: attaching a voicemail greeting to someone, applying a company holiday to
them, or including them in a bulk settings run erases their photo.

This is the same class of defect that erased people's voicemail greetings once
before, on a different key. `update-forwarding/index.tsx:437` even has a comment
naming the behaviour — one builder knew, and the knowledge did not travel.

#### Sizing, honestly

On 181 today: 149 live users, **4 with a photo, 145 without**; 149 have a
voicemail greeting attached. That is consistent with the bug but is **not proof
of it** — most staging users may simply never have uploaded a photo. The proof is
the unguarded line, not the counts.

#### What was built

**1. A pure, tested module — `src/lib/person-record-echo.ts`.**

`preserveUnrelatedFields(person, payload)` reads the preserve-only fields off the
record the screen was hydrated from and puts them back if, and only if, the
payload did not mention them. Three rules:

1. A key the payload omits is filled in from the record.
2. A key the payload **carries** is left exactly as it is. `profile: ''` is a
   person pressing "Remove photo" and must still clear the column. Only the
   *absence* of the key was ever a mistake.
3. A value that is not on the record is **left out**, never sent empty — there is
   nothing to preserve, and `''` would be the module inventing a clear-it
   instruction.

It reads both record shapes this codebase passes around (the row itself, and the
`user_info` wrapper) and never mutates its argument, because the bulk builder
calls it in a loop and a function that edited its input would carry one person's
photo onto the next person's save.

**2. Applied at the three sites that omit the field** — `voicemail-greeting.ts`,
`bulk-user-settings.ts`, `company-holiday-apply.tsx`.

**3. `tests/person-record-echo-test.cjs` — 22 assertions**, wired into
`scripts/test-core-regressions.mjs` so it runs in `npm run test:core`. Most of
them exist to prove the two ways a fix like this goes wrong:

```
attaching a greeting no longer clears the photo
a bulk run gives the first person their own photo back
and does not carry it onto the next person, who has none
pressing Remove photo still reaches the server as an empty string
and an explicit null is not quietly refilled from the record
a newly uploaded photo is never overwritten by the stored one
a person with no photo has no profile key added at all
an empty outer value falls through to user_info rather than losing the photo
```

**4. The real fix, as a dist patch —
`backend-patches/default-api/patch_user_update_preserve_profile.py`.**

The browser fix protects the three screens. The patch protects everything,
including callers that are not the website. It guards the line the way its four
neighbours are already guarded:

```js
if (profile !== undefined)
    obj["profile"] = profile !== null && profile !== void 0 ? profile : null;
```

`!== undefined`, not a truthiness test — that is the substance, not the style.
`profile: ""` must keep clearing.

Source twin recorded as
`backend-patches/default-api/user-update-preserve-profile.src.patch`, **not
applied**, because the 215 source checkout of `default-api` is behind the
deployed dist: `centralProfileValues` (live on 181) does not exist in
`/home/ucaas/UCAAS/mcm-repos/default-api/src/controllers/UserController.ts`.
Editing that file would produce a twin that does not describe the bytes being
patched. The patch file says so and says when to apply it.

---

### Row 13 — Job title, pronouns, interface language. ALREADY WORKS.

The sheet said "verify tenant schema coverage and fallback paths".

**The person record is not in a tenant database.** `users` lives in the central
`mycountrymobile_db` on 181; the 82 `mcm_*` tenant databases carry `user_template`,
which is empty. A query against a tenant database returns zero and looks like a
finding. It is not one.

**All three columns exist** on `mycountrymobile_db.users`: `job_title
varchar(30)`, `pronouns varchar(40)`, `interface_language varchar(10)`.

**All three are in the central contract.** `dist/services/identityProfileEvent.js`
on 181:

```js
exports.CENTRAL_PROFILE_FIELDS = [
  "first_name", "last_name", "job_title", "pronouns", "interface_language",
];
```

**The fallback path is built and self-healing.** `ProfileSelfService.ensureSelfProfileColumns`
adds `pronouns` and `interface_language` if the migration was never run, logs
that it did, and throws a readable error if it cannot.

**Live proof of a real change**, from `identity_profile_history` on 181:

```
changed_fields ["interface_language"]   before interface_language: null
                                        after  interface_language: "en"
                                        profile_version 1 -> 2, 2026-09-18 13:12:45
```

**Wired end to end in the frontend** — `src/services/profile-self.ts`,
`src/pages/settings/basic-info/profile-form.tsx`, `src/pages/settings/basic-info/interface-languages.ts`,
with 404 feature-detection for older API installations.

**One deliberate boundary, recorded not built.** The admin path
(`/api/user/update`) accepts `first_name`, `last_name` and `job_title` but **not**
`pronouns` or `interface_language`. That is by design, stated in the header of
`dist/services/profileSelfLogic.js` on 181: those two are a person's own to set.
Pronouns are not an admin's to assign, and interface language is the language
*that person* reads the product in. **I did not "fix" this** — it is the product
working as designed, and the sheet's "verify coverage" is satisfied.

---

### Row 14 — Email and sign-in ownership. PARTLY. Contract genuinely absent.

The sheet said "needs explicit provider/identity ownership contract".

**What exists.** Email is the sign-in identifier and it is **immutable through
the product**. `/api/user/update` does not destructure `email` from the body, and
`dist/routers/userRoute.js` on 181 has no email-change route. Control: the same
file does route `/info/via/email`, so the search finds what is there.

That is a safe default — nobody can take over an account by editing an email —
but it is a default, not a contract.

**What is genuinely missing**, and it is the row as written:

- No email-change flow at all, so a person who changes employer email must be
  recreated, losing their `uuid` and every identity projection keyed on it.
- No re-verification: nothing proves a person still controls the address they
  sign in with.
- No stated owner. `users_email_backup_20260917` on 181 is evidence that somebody
  has already had to repair this column by hand.

**Not built.** This is a product decision about account ownership, not an
implementation choice — the delegated authority in `docs/BUILD-SCOPE.md` §4a
explicitly excludes "decisions that change what the product *is*". It needs the
owner's answer to one question: *when an employee's email address changes, does
their account follow them, and who is allowed to say so?*

---

### Row 15 — External Google identity. PARTLY.

The sheet said "external authority and sync contract; do not promise provider rename".

**Sign-in is live and correctly built.** `dist/controllers/AuthController.js` on
181, `googleLogin`, routed at `dist/routers/authRoute.js:87`
(`POST /api/auth/google`, rate-limited). It verifies the ID token against the
audience, **requires `email_verified`**, resolves the company, enforces the IP
allowlist, checks website scope and plan status. That is a proper
implementation, not a stub. SAML SSO is live in the same file (rows 81–86).

**The link is the gap.** The account is matched **by email address only**:

```js
const findUser = await User.findOne({ where: { email, company_uuid: resolvedCompanyUuid }, … });
```

`gpayload.sub` — Google's stable, immutable subject id — is read nowhere and
stored nowhere. Control-backed absence: a regex for
`google|oauth|provider|external_id|sso|idp` across **every column of all 87
databases** on 181 returned 13 columns, all of them unrelated
(`payment_disputes.provider`, `website_settings.google_play_link`, …). The search
works; there is no external-identity column.

Three consequences, all real:

1. If a person's Google email changes, the link silently breaks.
2. If a company address is reassigned to a different human (`sales@`), the new
   holder signs in as the old person's account.
3. There is no record that an account *is* linked to Google, so there is no way
   to unlink it or to audit who is using SSO.

**Not built, deliberately.** The correct model is a `user_external_identities`
table keyed on `(provider, subject)` with the email carried as a changeable
attribute, matched on `sub` first and on verified email only for first-time
linking. On a staging platform that needs no migration design for the 4,185
existing rows — but it is a schema change plus an auth-path change, and the
auth path is the security engineer's lane, not mine. Recorded for them.

---

### Row 16 — Presence and status. PARTLY. Defence built; one removal recommended.

The sheet said "reconnection, TTL, **separation from profile changes**". The third
one is where it fails.

**The server side is good.** `dist/controllers/UserController.js:2336` on 181,
`updateUserStatus` behind `POST /api/user/update-status`:

- reads the person's existing `call_forwarding` off their **own authoritative record**
- sets `.status = socket_status`
- writes back exactly two columns, `socket_status` and `call_forwarding` — a
  targeted update that cannot clear a neighbour
- drives queue availability in **both** directions, with a well-commented fix for
  an earlier bug where going away set every queue row to "On Break" and coming
  back cleared nothing, so a person stayed unavailable for ever

**The browser side undoes that separation.** `src/hooks/use-presence-control.ts`
fires **two** writes for one presence change: a whole-record
`/api/user/update` **and then** `/api/user/update-status`. The whole-record write
exists only to set `call_forwarding.status` — which the server already sets, from
a fresher copy of the record than the browser has.

So the most frequent write any person makes — every Busy, every Away, every back
to Available — is a full-record replace of their person record. That is exactly
the write that erased people's voicemail greetings once, and the hook's own
comment says so.

**What was built:** nothing in the hook. It already carries `profile`, so
`preserveUnrelatedFields` would change nothing there, and removing the redundant
call is a behaviour change I cannot live-verify from a branch.

**What is recommended, for the auditor to confirm and the developer to apply:**
delete the `updateMember({...})` call from `setMyPresence` in
`src/hooks/use-presence-control.ts`, keeping `updateStatus({ socket_status })`.
The evidence that this loses nothing is the live handler quoted above. It is
strictly safer: one write instead of two, no race between two writers of
`call_forwarding`, and the merge happens against the server's own record rather
than the browser's possibly-stale copy.

**Reconnection and TTL: NOT ESTABLISHED, stated rather than guessed.** The live
`socket-presence-api` bundle on 181 (`dist/src/index.js`) is minified to a single
line and I could not read its disconnect or expiry behaviour from it. The
readable source is `/home/ucaas/UCAAS/mcm-repos/socket-presence-api` on 215. I am
not claiming a finding either way. That half of row 16 stays **OPEN**.

---

### Row 17 — Extension assignment. ALREADY WORKS. Two schema recommendations.

The sheet said "immutable assignment, uniqueness, PBX reconciliation". All three
are in better shape than the row suggests.

**Immutable: yes.** `extension` is not among the keys `/api/user/update`
destructures from the body (`dist/controllers/UserController.js:1470` on 181), so
no admin and no person can change an extension through that endpoint. Control:
the same handler does destructure `caller_id`, `greetings` and `call_forwarding`,
so the absence is real.

**Uniqueness on create: checked.** `UserController.js:1083` counts existing rows
for `(extension, company_uuid)` and refuses with
`EXTENSION: <n> already exists.` at line 1135.

**Uniqueness in the data: holds.** On 181, 149 live users, **149 distinct
`(company_uuid, extension)` pairs**. No live duplicates.

**PBX reconciliation: live and current.** `run-identity-maintenance.sh` on 181
runs `reconcile-pbx-identity.js --repair` on a 60-second loop, HMAC-signed to the
`pbx-identity-consumer` on `127.0.0.1:3032`. Measured:

```
pbx receipts behind the current profile_version .... 0
live users with NO pbx receipt ..................... 0
CONTROL: live users ................................ 149
```

Zero drift, and the control proves the query finds real rows.

**Two recommendations, neither built.**

1. **The check counts deleted people.** The create-path count filters on
   `extension` and `company_uuid` but **not** `deleted_at`, while
   `getUserByExtension` (line 375) *does* filter `deleted_at: null`. The two are
   inconsistent, and the strict one means an extension is burned for ever once
   its holder is removed. On 181, company `828a44f5-1ac8-4181-bc3f-6444f4a15ef7`
   already has extensions on 2 and 3 rows each (1001–1008, 1348, 2357) — those
   numbers cannot be reissued. The fix is one clause: `deleted_at: null`.
2. **No database constraint.** `ALTER TABLE users ADD UNIQUE KEY company_extension
   (company_uuid, extension)` is the correct model, and on staging it needs no
   migration design — but the burned rows in (1) must be resolved first or the
   index will not build. Sequencing matters; that is why it is a recommendation
   with an order, not a patch.

---

### Row 18 — Caller ID. ALREADY WORKS. LIVE VERIFIED.

The brief warned: *"the resolver already exists — verify before declaring
anything missing."* It does, and the warning was right.

**Where it is.** `display_number_caller_id`, defined at line 424 and called at
line 4485 of `/opt/fs-xml-api-1.2.5/dialplan_service.py` on 181 — the file the
running `fs-xml-api` service actually executes (`systemctl show -p ExecStart`
confirms the path; the process started 2026-09-20 06:10:37).

It returns **zero** hits in `default-api`'s dist. An audit that looked only at the
API would have called this missing. It lives on the switch.

**What it does.** A three-level effective policy — company, office/site, person —
resolved on the outbound path *after* the country check and *before* the carrier
leg is built, so the log line, `effective_caller_id_number` and the bridge's From
all carry the number the rule chose. It supports four rule types (replace,
prefix, suffix, strip) and, for a replace, **verifies the company actually owns
the number** (`company_owns_did`) and refuses if not. Every failure path returns
the caller ID unchanged.

**Real-call evidence, `journalctl -u fs-xml-api` on 181, 14 days:**

```
display-number rule applied ..................... 551
display-number rule refused (not the company's) . 186
display-number policy resolved (office path) ....   0
CONTROL: "outbound call" lines .................. 4,696
NEGATIVE CONTROL: invented marker ...............     0
```

Sample:

```
2026-09-19T13:55:08.994Z  display-number rule applied  rule=E  number=+130252058935  was=+13025205893
2026-09-19T13:54:13.642Z  display-number rule applied  rule=S  number=7139293687     was=+17139293687
```

**One thing worth recording, and it is not a defect.** The office/site path has
fired **0** times, because no office has saved a `display_number` section
centrally yet. The code deliberately preserves the exact old two-level
company/person decision until one does — that is a comment in the resolver, not
an accident. So the three-level policy is built and untested in the field, while
the two-level one it falls back to is proven 551 times over.

Nothing to build.

---

## What was built, in full

| File | What |
|---|---|
| `src/lib/person-record-echo.ts` | **New.** Pure module. `preserveUnrelatedFields`, `fieldsThatWouldBeCleared`, `readRecordField`, `CLEARED_WHEN_OMITTED` |
| `tests/person-record-echo-test.cjs` | **New.** 22 assertions |
| `scripts/test-core-regressions.mjs` | Wired the new module and test into `npm run test:core` |
| `src/lib/voicemail-greeting.ts` | Payload wrapped in `preserveUnrelatedFields` |
| `src/lib/bulk-user-settings.ts` | Payload wrapped in `preserveUnrelatedFields` |
| `src/pages/admin-settings/company/company-holiday-apply.tsx` | Payload wrapped in `preserveUnrelatedFields` |
| `backend-patches/default-api/patch_user_update_preserve_profile.py` | **New.** Dist patch. `--check` is the default |
| `backend-patches/default-api/user-update-preserve-profile.src.patch` | **New.** Source twin, recorded not applied, with the reason |
| `docs/SHEET-LANE-A-IDENTITY-2026-09-20.md` | This file |

### Gates

Measured without a pipe, each exit code read directly from the command:

| Gate | Command | Exit |
|---|---|---|
| Core regressions | `npm run test:core` | **0** |
| TypeScript | `npx tsc -b` | **0** |
| Bundle | `npx vite build --outDir <scratch> --emptyOutDir` | **0** |
| Lint (touched files only) | `npx eslint <the four files>` | **0** |

`test:core` output: `person-profile-fields: 32 passed, 0 failed` /
`person-record-echo: 22 passed, 0 failed` / `Core regression gate passed against
freshly compiled source.`

`vite build` was pointed at a scratch directory because the repo's default
`dist/` is root-owned and fails `EACCES`. Warnings about chunks over 500 kB are
pre-existing and unrelated.

### The dist patch, proved on a copy — never on 181

A byte-for-byte copy of the live file was taken to scratch
(md5 `b346ec0601c72e79bf94fdd17a98aa4d`, identical to 181) and the patch
exercised against it:

| Step | Result |
|---|---|
| Run with no arguments | Dry run. md5 unchanged. **No backup created.** `node --check` passed on the candidate bytes |
| `--apply` | `node --check` passed → backup written → file written. md5 `605bae17…` |
| `--apply` again | `already applied (marker present)`. Nothing written. **Idempotent** |
| `--rollback` | Restored. **md5 back to `b346ec06…`** — marker gone, original line present, both asserted by the script itself |
| Scratch files | None left behind |

A real bug was caught by this exercise and fixed: the first version wrote its
`node --check` candidate without a `.js` extension, so node refused to parse it
and the patch could never apply. The gate did its job on its own author.

---

## Deploy handover

**For a developer who was not in this conversation. Nothing below has been run on
181. I have only ever read from 181.**

### What you are deploying

Two independent halves. **Either can go without the other.**

- **A — the website.** Stops three screens erasing people's profile photos.
- **B — the API.** Stops the server erasing them for *any* caller, including the
  mobile app.

B is the real fix. A works before B lands and stays useful after.

### Preflight

```bash
# 1. You are on the right box.
ssh root@104.194.8.181 'hostname'        # must print: reliablesite

# 2. The file is what the patch was written against.
ssh root@104.194.8.181 'cd /var/www/prod/default-api && md5sum dist/controllers/UserController.js'
#   expected: b346ec0601c72e79bf94fdd17a98aa4d
#   If it differs, the patch still checks that its anchor line is unique and
#   will say so. A different md5 is not a stop — an anchor count other than 1 is.

# 3. Nobody else is deploying. Check with the team before you start.
```

### Part A — the website

```bash
cd /home/ucaas/mycountrymobile-web
git fetch origin
git checkout sheet/lane-a-identity-rows-10-18

npm run test:core          # expect exit 0, "person-record-echo: 22 passed, 0 failed"
npx tsc -b                 # expect exit 0
npx vite build             # the normal deploy build

# then the project's normal frontend deploy: scripts/deploy-frontend.sh
```

There is no database change, no configuration change and no API dependency in
part A.

### Part B — the API dist patch

```bash
scp backend-patches/default-api/patch_user_update_preserve_profile.py \
    root@104.194.8.181:/var/www/prod/default-api/

ssh root@104.194.8.181
cd /var/www/prod/default-api

# 1. DRY RUN. This is what the script does with no arguments. It writes nothing.
python3 patch_user_update_preserve_profile.py
#    Read the "would apply" diff it prints. Confirm it is the one line.

# 2. APPLY. Backs up first, node --checks before writing.
python3 patch_user_update_preserve_profile.py --apply
#    Backup lands at dist/controllers/UserController.js.bak-preserve-profile-20260920

# 3. RESTART. The patch is not live until you do this.
pm2 restart default-api

# 4. PROVE it is the running code, not just a file on disk.
ls --time-style=full-iso -l dist/controllers/UserController.js
pm2 describe default-api | grep -E 'uptime|pid'
#    The PROCESS must be NEWER than the FILE. If it is not, the restart did not
#    pick the patch up and nothing you do next means anything.
```

### Behavioural verification — do this, do not skip to the exit code

A restart that succeeds proves nothing about behaviour. On any staging tenant
(say a user in company `828a44f5-1ac8-4181-bc3f-6444f4a15ef7`):

1. Give a test person a profile photo. Confirm `users.profile` is non-empty.
2. Attach a voicemail greeting to that same person from the admin screen.
3. Re-read `users.profile`.
   - **Before the patch:** NULL. That is the bug.
   - **After the patch:** unchanged. That is the fix.
4. Then press **Remove photo** on that person's Basic info screen and confirm
   `users.profile` does go empty. This is the assertion that matters most —
   the patch must not have turned "clear my photo" into a no-op.

### Rollback

```bash
ssh root@104.194.8.181
cd /var/www/prod/default-api
python3 patch_user_update_preserve_profile.py --rollback
pm2 restart default-api
```

The rollback asserts its own undo: it refuses to restore a backup that already
contains the marker, and after restoring it verifies the marker is gone **and**
the original line is back, printing the md5. It exits non-zero if either check
fails. Proven on a copy of the live file — md5 returned to
`b346ec0601c72e79bf94fdd17a98aa4d`.

Part A rolls back by redeploying the previous frontend build.

### Not in this deploy — recommendations for whoever picks them up

| # | Row | What | Size |
|---|---|---|---|
| 1 | 16 | Delete the redundant `updateMember({...})` whole-record write from `setMyPresence` in `src/hooks/use-presence-control.ts`. The server already merges `call_forwarding.status` | XS |
| 2 | 17 | Add `deleted_at: null` to the extension uniqueness count at `UserController.js:1083`, so removing a person frees their extension | XS |
| 3 | 17 | `ALTER TABLE users ADD UNIQUE KEY company_extension (company_uuid, extension)` — **after** #2 and after clearing the burned rows | S |
| 4 | 10 | `ALTER TABLE users DROP INDEX uuid, ADD UNIQUE KEY uuid (uuid)` — no duplicates exist, so it builds clean | XS |
| 5 | 15 | Store Google's `sub` and match on it. Needs a table and an auth-path change — **security engineer's lane** | M |
| 6 | 14 | Needs the owner's decision first: when an employee's email changes, does the account follow them? | — |
| 7 | 16 | Presence TTL and reconnection were **not established**. Read `/home/ucaas/UCAAS/mcm-repos/socket-presence-api` on 215 — the live bundle is minified | S |

---

## What a second party should re-check

Per `docs/WORKING-AGREEMENT.md` §3, none of this is CONFIRMED until an auditor
retests it independently. The four things most worth a control:

1. **The unguarded line.** `grep -n 'obj\["profile"\]' dist/controllers/UserController.js`
   on 181, with `grep -n 'if (greetings)'` in the same file as the positive
   control that guarded fields exist.
2. **The 551 caller-ID calls.** Re-run the journal count on 181 against the
   4,696-line control. This one row disproves a whole build plan if it is wrong.
3. **The three omitting callers.** The claim is that exactly three of eight
   builders omit `profile`. Count them again.
4. **The patch's rollback.** Take your own copy of the live file and run
   `--apply` then `--rollback`; the md5 must return to where it started.
