# Lane B — Company, Locations and Preferences. Sheet rows 21-28

**20 September 2026. Builder: Full-Stack Engineer. Status of everything here:
TESTED at most. Nothing is CONFIRMED, nothing is deployed, no call was placed.**

Every piece of evidence below names its host. **`104.194.8.181` ("181",
hostname `reliablesite`) is the runtime**; `134.119.214.215` ("215") holds
source; `142.93.121.121` is retired and was not touched. Frontend evidence
marked "live bundle" was fetched from `https://unified.mycountrymobile.com`.

**181 was read-only throughout.** No tenant row was written, no service
restarted, no file on 181 changed.

---

## The short answer

Eight rows. **Three already work and can be closed. Four are partly built with a
named, evidenced defect. One safeguard is genuinely missing and is already
causing a live fault.**

The single most useful correction in this lane: **the middle tier of
Company → Location → Person is not missing, not unbuilt and not unreachable.**
It is complete — screen, fifteen API routes, versioned storage, history, event
emission, and a resolver on the switch — and it has never carried a rule. Two
earlier claims about it are wrong and are corrected below.

| Row | Area | Verdict |
|---|---|---|
| **21** | Company identity | **ALREADY WORKS** — close it |
| **22** | Company & Locations UI | **ALREADY WORKS** (route), coverage genuinely impossible today |
| **23** | Branding | **ALREADY WORKS** — unused, not broken |
| **24** | Locations / time zones | **PARTLY** — the office clock reaches no call |
| **25** | Emergency address | **PARTLY, and honestly labelled** — provider work is Phase 2 |
| **26** | Company phone policies | **PARTLY** — the location tier is built and has never run |
| **27** | Personal preferences | **PARTLY** — the effective-policy endpoint exists and no screen calls it |
| **28** | Greetings / media | **GENUINELY MISSING** — and one tenant is already broken by it |

Plus, as instructed: **Main Line does not exist as a resource today.** Scoped,
not built. See §10.

---

## Two corrections to things this project currently believes

### 1. "The Office Policy screen is not linked from any navigation"

`docs/AUDIT-POLICY-GATE-2026-09-20.md` §5 said it could not find a link and
carefully claimed nothing either way. **There are two links, and one of them is
live in production right now.**

Fetched from `https://unified.mycountrymobile.com`: entry bundle
`assets/index-FL5x-dF2.js`, which references
`assets/location-management-oA6cC_a2.js`. That chunk contains:

```
",onClick:()=>o(`/admin-settings/company/locations/${e.uuid}/policies`),children:[t.jsx(E
```

Controls in the same fetched file: `Timezone set on` = 1 (a string known to be
in that screen), `ZZNOSUCHZZ` = 0. Source: `location-management.tsx:1022` and
`company/index.tsx:193`.

The earlier search looked for `company-security` as its control, which is a
different screen. **The screen is built, deployed, reachable and linked, and
still has never been saved.** That changes the problem from "plumbing" to
"nobody has used it" — which, on a staging platform, may simply be the truth.

### 2. "site_policy_sections has never been written"

It has. `AUTO_INCREMENT = 4` on a table with **0 rows**, and
`site_policy_history` is at `AUTO_INCREMENT = 3` with 0 rows. So roughly three
office policy rows and two history rows were created and later removed.

What is certainly true today, and is the claim to rely on: **no office policy
row exists on the platform, and no consumer has ever received an office policy
event.** `domain_outbox` holds **0** `office.policy.updated.v1` events against a
control of **4** `company.profile.updated.v1` events in the same table. The
emission code is present and correct in the deployed
`dist/services/SitePolicyService.js` (builds the event at line 219, inserts into
`domain_outbox` at line 248), so the absent events most likely predate it rather
than indicating a broken emitter. I did not establish which, and I am not going
to claim it.

---

## Row 21 — Company identity — **ALREADY WORKS**

The sheet asked for "safe write / history / downstream proof". All three exist
and have run on real data.

| What | Evidence (181, `mycountrymobile_db`) |
|---|---|
| Versioned owner | `companies.company_profile_version`, a `bigint unsigned` defaulting to 1 |
| Central contract | `dist/services/companyProfileEvent.js` — `company.profile.updated.v1`, six governed fields (name, address, city, state, country, postal_code) |
| History, with before **and** after | `company_profile_history`: **4 rows**, each with `before_state`, `after_state`, `changed_fields`, `actor_type`, `correlation_id`. Three by a `user`, one by a `service` |
| Outbox | 4 `company.profile.updated.v1` events, versions 1→3 on one tenant |
| Downstream | **5 consumers, 20 deliveries, every one `published`**: ai, billing, campaign, pbx, video |
| Consumers applied it | `pbx_company_profile_receipts`, `ai_company_profile_receipts`, `billing_company_profile_receipts` — 3 rows each, `integrity_status = ok`, `central_version` equal to `company_profile_version` |
| Dispatcher is alive | pm2 `company-profile-outbox-dispatcher`, 41h uptime, log line `started with consumers: pbx, video, campaign, billing, ai` |

Control that the delivery figures mean something: `domain_outbox_deliveries`
holds 785 rows in total and every one is `published`, so "published" is not a
status this table reserves for a lucky few.

**One honest gap, small:** `video` and `campaign` are registered consumers and
their deliveries publish, but neither leaves a receipt row in the central
database the way pbx, ai and billing do. So for those two, delivery is proven and
*application* is not. Worth an hour, not a row.

**Recommendation: close Row 21.**

---

## Row 22 — Company & Locations UI — **ALREADY WORKS (route), coverage impossible**

The route opens. `CompanyInfo` is mounted at `company/locations` and
`company/locations/:locationId` behind `account_setting.access.SITE.action.view`
(`src/router/index.tsx:692-710`), and the deployed bundle serves it. The old
crash description is stale; nothing reproduced it.

The sheet's actual ask was **"current regression coverage"**, and that is where
the honest answer is uncomfortable:

| Harness | Present? | Control |
|---|---|---|
| Playwright | No — no `playwright.config.*`, 0 matches in `package.json` | `vite` matches 7 times in the same file |
| Cypress | No — no `cypress.config.*`, 0 matches | same |
| `e2e/` directory | Does not exist | `vitest.config.ts` does exist |
| Vitest | Config file exists, **runner is not in `package.json`** — `vitest` matches 0 times; `tsconfig.app.json` says it is "installed beside the checkout" |

So a screen-level regression test for this row cannot be written and run by any
agent today, and writing one that nobody can execute would be worse than saying
so. **This is the same class of finding as board P0-8 and the root-owned `dist/`:
a gate that cannot be met.** It belongs on the board as tooling, not as a
Lane B feature row.

**Recommendation: close Row 22 as working; raise "no runnable component-test
harness" as its own board row.**

---

## Row 23 — Branding — **ALREADY WORKS, and nobody uses it**

| Question | Answer |
|---|---|
| Does the write path work? | Yes. `company-logo.tsx` asks for an upload URL, PUTs to storage, keeps the file name, and saves with `only: ['company_logo']` |
| Is it safe against the shared-record problem? | Yes, and by a route worth noting — see below |
| Is it versioned? | At the asset level: `StoredLogo` carries `version` and `updated_at` (`src/lib/company-logo.ts`) |
| Is there a consumer? | Yes — `src/components/custom/header/index.tsx` and `company-logo-mark.tsx` |
| **Has any tenant ever saved one?** | **No. 0 of 82.** |

Controls for that zero, both from 181: **3** tenants have a `company_holidays`
key in the same record, and **4** have a `Company Default` row at all. So the
search finds neighbouring keys where they exist — the zero is real, and it sits
inside a much smaller number than expected.

**A finding worth carrying forward:** only **4 of 82** tenants have a
`user_template` "Company Default" row. The other 78 are on the newer per-section
store, `company_settings`, which holds **330 rows across 25 distinct sections**
(recording 30, display_number 30, transcription 30, ai_call_monitoring 30,
operational_hours 29, greetings 24, company_holidays 20 …). The logo would be
accepted there — `companySettingsSections.js` admits any section matching
`/^[a-z][a-z0-9_]{1,63}$/` — so this is not a blocker. It does mean the
"Company Default" row is close to legacy and anything reasoning about it should
read `company_settings` first.

**On the save guard:** `company-logo.tsx` and `company-emergency-address.tsx`
are the two Lane B screens **not** in `build/company-rules-save-guard-20260920`'s
eleven. I checked both for the same defect and **neither has it**:

- `company-emergency-address.tsx` hides the entire form behind `isError`, so no
  Save button exists to press after a failed load.
- `company-logo.tsx` has no error state, but every save passes `only`, and
  `saveViaTemplate` (`src/lib/company-defaults.ts:320-341`) re-reads the record
  and recovers `fresh?.uuid || uuid`. A failed load makes the screen show "No
  logo yet" when there is a logo — a display lie, not a data loss — and the
  Remove button does not render at all in that state.

I deliberately did **not** convert these two to `buildCompanySectionSave`. It
would be motion without a defect behind it.

**Recommendation: close Row 23.**

---

## Row 24 — Locations / time zones — **PARTLY. The office clock reaches no call.**

### Canonical references: present

- `sites.timezone`, `varchar(100)`. **98 of 98 live locations have one**, 0
  missing, 7 distinct values (Asia/Kolkata 91, America/New_York 2, then one each
  for Bogota, Lagos, Mexico City, Paris, Toronto).
- A canonical reference table, `mycountrymobile_db.timezone`, 418 rows with
  `country_code`, `timezone`, `gmt_offset`, `dst_offset`, `raw_offset`.
- The deployed registry names the owner explicitly.
  `dist/services/policyRegistry.js:21` gives the office clock to
  **`sites.timezone`**, and the comment at line 54 says *"Do not accept a second
  regional/timezone owner inside operational_hours."*

So the model is right and the data is complete. The problem is the consumer.

### The defect: `sites.timezone` is read by nothing that decides a call

`/opt/fs-xml-api-1.2.5/dialplan_service.py` on 181 selects from `sites` in
exactly two places:

- **line 523** — `SELECT caller_id_type, caller_id_name FROM sites`
- **line 1809** — `JOIN sites s ON s.uuid = p.site_uuid`, to check tenant
  ownership of an office policy row

**Neither takes `timezone`.** Control: `caller_id_type` appears twice in that
file, so a column on `sites` is findable by this search; an invented marker
appears zero times; `site_uuid` appears 52 times, so the file is thoroughly
site-aware.

The only clock the switch consults is at **line 2225**, inside
`business_hours_state()`:

```python
tz_name = str((_as_object(_as_object(settings.get("regional")).get("timezone"))).get("value") or "").strip()
```

— read out of whichever operational-hours node it was handed, falling back to
**UTC** when absent or unparseable.

### How a location's clock reaches a call at all: one copy, taken once

Assigning somebody to a location copies the location's timezone into their own
`users.settings.operational_hours.regional.timezone.value`. The Location
Management screen says so in as many words (`location-management.tsx:771`).

Measured on 181 across the **146 live people who have a location**:

| | People |
|---|---|
| Carry a clock of their own | **131** |
| — of which, match their location | **127** |
| — of which, **do not** | **4** |
| Carry no clock at all → judged on **UTC** | **15** |

The four, by uuid, with their location's zone and their own:

| Person | Location | Location's zone | Their zone |
|---|---|---|---|
| `366cb4f6-b4f4-4a76-9ae4-6caa76996dd2` | UCaaS 1 | Asia/Kolkata | Africa/Algiers |
| `c0ef2947-06cd-4a63-82f0-fca8af35022a` | Testing | Asia/Kolkata | Europe/Bucharest |
| `61029466-3810-4555-944d-b78e27de738c` | Testing | Asia/Kolkata | Europe/Bucharest |
| `2e939193-8572-459b-80ba-7b5c19036d9f` | Unified Testing 3 | America/Toronto | Asia/Kolkata |

**Change a location's timezone and none of its people move.** A branch that
shifts zone keeps answering the phone on its old hours, and no screen says so.
And the 15 with no clock are on UTC even though their location has a perfectly
good timezone sitting on it, because nothing reads that column.

### Built

`src/lib/location-clock.ts` + `tests/location-clock-test.cjs`, **43 assertions**.
It resolves the clock in force with its provenance, flags stale copies and
UTC-fallback people, aggregates per location, and forecasts what changing a
location's timezone would and would not do. It **reports and never corrects** —
moving somebody's working hours by several hours without telling them is the
same harm as the copy never happening.

It also pins the awkward truth in a test: a `timezone` stored as a bare string
rather than `{ value }` reads as *no clock*, because that is exactly what the
switch's lookup returns for it. Being cleverer than production would make the
screen disagree with the call.

---

## Row 25 — Emergency address — **PARTLY, and it is honest about it**

`src/pages/admin-settings/company/company-emergency-address.tsx` stores a full
E911-shaped record under `settings.emergency_address` — address lines, city,
ISO subdivision, postal code, ISO country, callback number — validates postcodes
per country, **refuses PO boxes** (responders cannot be sent to a mailbox), and
validates the callback number against `/^\+?[0-9]{7,15}$/`.

It is stored on **17 tenants** (`company_settings` section `emergency_address`).

And it tells the truth about what it is not:

```
routed: false,            // ALWAYS false - nothing consumes this yet
acknowledged_not_routed: true,
```

with an on-screen acknowledgement the admin must tick — *"I understand this
address is only written down. It does not route emergency calls and it is not
sent to emergency responders"* — and a standing note that saving it does not
make a US account compliant with Kari's Law or the RAY BAUM'S Act.

There is **no provider workflow**, and there cannot be one without a provider.
`did_address_verifications` holds 0 rows. Real emergency routing needs a carrier
relationship (address validation, PSAP dispatchable-location registration, a
tested call), which is a commercial decision, not a build.

**Recommendation: mark Row 25 HONEST and move the provider workflow to Phase 2
as one line.** This is the board's `HONEST` state working exactly as intended: it
does not work, and the screen says so, in the words of the person reading it.

---

## Row 26 — Company phone policies — **PARTLY. The tier is built and has never run.**

### What exists, and it is more than the sheet credits

| Layer | State on 181 |
|---|---|
| Registry | `dist/services/policyRegistry.js`, `POLICY_REGISTRY_VERSION = 4`, 8 governed keys, per-key declared owners for company / office / user |
| Contracts | `OFFICE_POLICY_CONTRACTS` — six sections, each with an allow-list of root keys, boolean-typed rule flags, a 64 KiB cap and a JSON-shape validator |
| Resolver (API) | `dist/services/settingsHierarchy.js` — company → office → user, returning `value`, `source`, `locked_by`, `editable`, per-tier flags and the definition |
| Resolver (switch) | `resolve_policy_node()` in `dialplan_service.py` — the same algorithm in Python, with the same comment |
| Storage | `site_policy_sections`, versioned, with a unique key on `(site_uuid, section)` and a `(company_uuid, site_uuid)` index |
| History | `site_policy_history` |
| Events | `office.policy.updated.v1`, built and inserted into `domain_outbox` by `SitePolicyService.js` |
| Consumers | Registered since 17 Sep: `pbx` and `ai` for `office.policy.updated.v1` |
| API | **15 routes** on `siteRoute.js`: effective, effective-per-user, catalog, list, company, propagation, get, save, bulk preview, bulk save, history, and four voicemail-PIN rollout routes |
| Screen | `office-policy.tsx` at `locations/:locationId/policies`, section-by-section saves with optimistic-concurrency versions |
| Navigation | **Two links, one proven in the live bundle** (see correction 1) |

### What has never happened

| Measure | Value | Control |
|---|---|---|
| `site_policy_sections` rows | **0** | `sites` = 105, `did_numbers` = 70, `users` = 4185 |
| `site_policy_history` rows | **0** | `company_profile_history` = 4 |
| `office.policy.updated.v1` in `domain_outbox` | **0** | `company.profile.updated.v1` = 4 |
| `pbx_office_policy_receipts` / `ai_office_policy_receipts` | **0 / 0** | the company-profile equivalents hold 3 each |
| `operational-hours policy resolved` in 14 days of `journalctl -u fs-xml-api` | **0** | `voicemail light answered` = 130,162; `display-number rule applied` = 551; `personal hours closed` = 35; invented marker = 0; 282,749 lines total |
| `display-number policy resolved` | **0** | same journal, same controls |

**So: the switch's office branch has never executed.** That answers the
coordinator's question directly and behaviourally, not by reading code.

### One thing that HAS changed since the policy-gate audit

That audit, at 05:55 UTC today, recorded `recording policy resolved` = **0**.
It is now **5**. The P1-9 narrowed-gate fix went onto 181 at 06:10 UTC and is
running:

```
file  /opt/fs-xml-api-1.2.5/dialplan_service.py   mtime 2026-09-20 06:08:29
proc  fs-xml-api ExecMainStartTimestamp           Sun 2026-09-20 06:10:37 UTC
```

The process is **newer than the file**, so the running code is the patched file
(md5 `390acb4386a1696ad8fb7ade24bd4449`). All five resolved lines read
`source: company, locked_by: company` — so the resolver is running and no person
has yet overridden. **The person tier is alive. The office tier is not, and
cannot be until a row exists.**

### Would it work if somebody saved one?

I tested the failure mode the policy-gate audit flagged as a hazard — the
17 September collation exception that made `site_policy_section()` return `None`
and silently close the gate. **It does not reproduce.** Running the switch's
`JOIN` verbatim, read-only, against a real live site returned cleanly, and every
column in it is `utf8mb4_unicode_ci`:

| Table | Column | Collation |
|---|---|---|
| `site_policy_sections` | `company_uuid`, `site_uuid`, `section` | `utf8mb4_unicode_ci` |
| `sites` | `uuid`, `company_uuid` | `utf8mb4_unicode_ci` |

Both tables are `utf8mb4_unicode_ci` at table level too. So on today's schema the
office branch would execute. I could not establish what changed on 17 September
and do not claim it cannot return.

### One schema note, flagged not fixed

`site_policy_sections` is unique on **`(site_uuid, section)`**, not on
`(company_uuid, site_uuid, section)`. Since `site_uuid` is a uuid this is
adequate in practice, but the tenant boundary is carried by the index rather
than the constraint. **`SiteController.js` and `siteRoute.js` are another
builder's branch (`fix/tenant-scoping-site-and-company-settings`) and I did not
touch either.** Raised for them.

---

## Row 27 — Personal preferences — **PARTLY. The metadata exists and no screen asks for it.**

The sheet asked to "reconcile live/deferred controls and effective-setting
metadata". The metadata is built:

`POST /site/policy/effective` and `POST /site/policy/effective/user/:uuid`
(`siteRoute.js:22,24`) return, per governed field: `value`, `source`,
`locked_by`, `editable`, the company's `apply`/`locked`/`has_value`, the
office's, `user_has_value`, and the field's registry definition.

**No screen calls it.** `grep` for `policy/effective`, `policyEffective`,
`effectivePolicy` across `src/` returns 0, and the control is that the same
search finds the office-policy screen's own bindings — `office-policy.tsx`
imports `listOfficePolicies` and `saveOfficePolicy` from
`src/lib/site-policy-api.ts` and they are present.

What the app does instead, in `src/lib/company-policy.ts`:

> *"This reads the flags and answers one question per field: may this person
> change it."*

— from the **company record alone**. There is no office argument and no office
tier in the function. So **a setting a location has locked reads as editable on
that person's own settings page.** They are invited to change something the
switch will override on the next call. Today that is harmless because no office
rule exists; the day the first one is saved it becomes a live inconsistency.

There is also exactly one lock sentence in the whole app,
`COMPANY_LOCK_WORDING = 'Set by your company, so you cannot change it here.'` —
which is wrong wording the moment a *location* is what locked it.

### Built

`src/lib/effective-policy.ts` + `tests/effective-policy-test.cjs`,
**83 assertions**. It is the missing third argument, transcribed from the two
deployed implementations rather than reasoned out, and it carries the
person-facing and admin-facing sentences for all eight outcomes.

`REGISTRY_VERSION` is pinned to the deployed `POLICY_REGISTRY_VERSION` (4) so a
future divergence fails a test rather than going silent.

### A product question for the owner, found by the tests

**`apply` without `locked` is a DEFAULT, not an imposition.** Both deployed
implementations end their unlocked branch with:

```js
else if (userHasValue) { value = userValue; source = 'user'; }
```

which overwrites the company value assigned four lines earlier. So an admin who
ticks "apply everyone gets this" and expects it to reach people who have
*already* chosen is wrong — it reaches only those who never chose.

`describeRuleFlags` in `src/lib/company-rule-flags.ts` says *"Everyone starts
with the company setting and may change it"*, which is accurate for a new person
and misleading for an existing one.

I **asserted this rather than changed it**: it is consistent across the API and
the switch, and altering it changes what happens on real calls. Three tests now
fail if anybody changes it by accident. **The owner should decide whether "apply"
means "from now on" or "right now, to everyone".** That is a decision about what
the product *is*, which §4a of BUILD-SCOPE keeps with the owner.

---

## Row 28 — Greetings / media — **GENUINELY MISSING, and already causing a fault**

### Nothing anywhere checks whether a recording is in use

**Backend**, `tenant-api dist/repositories/IvrFilesRepository.js`,
`deleteGreeting`: finds the row, runs `libraryDeleteDecision` — which answers
*"is this yours, and is it not a platform default"* — opens a transaction and
`destroy`s it. There is **no query against `ivrs`, ring groups, `company_settings`
or anybody's settings**. Ownership is the only question asked.

**Frontend**, `src/pages/greetings/greetings-content/index.tsx`,
`handleDeleteGreeting`: deletes the row, then the audio file, then reports
success. The confirmation is a generic one.

So the question an admin is actually asking — *is anything using this?* — is
asked by neither end.

### It has already happened

Scanning **every tenant** on 181 for IVR menu options of type `GREETING` or
`PROMPT`, joined to that tenant's own `ivrfiles` library:

```
16 references across 13 tenants
 1 dangling
```

The one:

| Tenant | IVR | Key | Label | File | In library |
|---|---|---|---|---|---|
| `mcm_1787814329776` | **akash** | 1 | zakkyy | `f873dd6c-d676-425d-9309-ec6501e6ad88.mp3` | **no** |
| `mcm_1787814329776` | Test IVR | 1 | Waiting tune | `df72ec25-375a-4c5e-bad0-f10bdf385a79.mp3` | yes |

Control: that tenant's library holds **31** rows, and the sibling reference in
the same tenant resolves. So the join works and the miss is real.

**A caller who presses 1 on "akash" hears silence, and nothing in the product
says so to anybody.**

Four more reference sites exist per tenant in the `greetings` section of
`company_settings` — `ring_tone`, `voicemail`, `on_hold_music`,
`welcome_greeting` — stored as `{ label, value, enabled }`, plus per-menu
`greeting_short`, `invalid_sound`, `no_input_sound` and `exit_sound` on `ivrs`.

### Built

`src/lib/greeting-in-use.ts` + `tests/greeting-in-use-test.cjs`,
**46 assertions**. Modelled on `src/lib/removal-impact.ts`, which already does
this for removing a person, and for the same reason: every finding answers *"and
then what happens to a caller"*. A list of references is not an answer.

- `greetingUses` — everywhere a recording is used, graded
  `caller-hears-nothing` / `configured-unused` / `platform-default`.
- `greetingDeleteAdvice` — the confirmation. **Deletion is never refused**: an
  admin replacing a recording deletes the old one a moment later and is right
  to. It stops looking *free*, and the extra friction applies only when a real
  caller would meet silence.
- `danglingGreetingReferences` — the inverse, which finds the breakage that
  happened while there was no safeguard.

**The control that matters, and it is in the tests:** matching is on **file
name**, never the library row's uuid, because nothing anywhere stores the uuid.
A uuid match would report "nothing is using this" for every recording on the
platform and read as a clean bill of health. A second control: an **empty**
library returns no findings rather than declaring every reference broken — an
unloaded list must never read as a wiped one.

### Also still open on this row, from another branch

`build/company-rules-save-guard-20260920` found that *"Give this greeting to
everyone"* is inert — `greeting_file_for()` reads `locked` and never `apply`,
and `companyRuleFlags.js` `APPLY_FIELDS` lists seven settings with no greeting
among them. That branch has already put a coming-soon badge on it. **Not
duplicated here.**

---

## 10. Main Line — it does not exist. Scoped, not built.

As instructed, I established what exists before proposing anything.

| Probe | Result | Control |
|---|---|---|
| Central tables matching `%main%line%` / `%mainline%` | **0** | tables matching `%site%` = **6** |
| Tenant tables matching `%main%` or `%line%` (mcm_1785148080251) | **0** | that tenant has **17** tables, including `ivrs` |
| Routes | none | — |
| Frontend | **prose only** — four comments in `setup-guide.tsx`, `use-setup-progress.ts`, `company-holidays.tsx` and `removal-impact.ts` refer to "main line routing" as a concept | — |

So today a company's main number is a DID pointed at something — an IVR, a ring
group or **a person's extension** — and the "main line" is whatever that
something happens to be.

**The half that already exists, and should not be rebuilt:**
`src/lib/removal-impact.ts` already answers *"what breaks if you remove this
person"*, and its own header names this exact hazard: *"Nothing on the screen
says the main line forwards to their extension."* The removal-safety requirement
is partly met as a warning; what is missing is the resource that would make the
warning unnecessary.

**Scope, not a build.** A Main Line owning operators, opening/closing hours,
holiday routing, welcome greeting, ring order, queue, voicemail, hold music,
recording/AI rules and a closed-hours destination is a new first-class resource
with its own table, routes, screen and dialplan entry point. It overlaps queues,
ring groups and IVR, and deciding which of those it *replaces* rather than sits
beside is a product decision. It is easily the largest item in this lane and
should not be started inside a parity pass.

---

## 11. What it would take to make the Location tier real, end to end

This is the coordinator's central question. The answer is short because most of
it is already built.

### The chain today

```
Office Policy screen          BUILT, DEPLOYED, LINKED  (live bundle proven)
        ↓ saveOfficePolicy
POST /site/policy/save/:site_uuid   BUILT  (15 routes, versioned, validated)
        ↓
site_policy_sections + site_policy_history   BUILT   → 0 ROWS
        ↓
office.policy.updated.v1 → domain_outbox     BUILT   → 0 EVENTS
        ↓
pbx / ai consumers                           REGISTERED → 0 RECEIPTS
        ↓
dialplan site_policy_section() → resolve_policy_node()  BUILT → NEVER EXECUTED
```

**There is exactly one missing link, and it is not code. It is a first save.**

### What is genuinely missing, ranked

1. **A reason to save one, and a screen that says the tier is empty.** An admin
   reading "Company → Location → Person" has no way to tell the middle word has
   never applied to them. `officeTierReadiness()` in the new
   `src/lib/effective-policy.ts` produces that sentence; it needs a screen.
   **Size: S.**

2. **The person's settings screen must consult the office tier.**
   `src/lib/company-policy.ts` resolves company → person only, so an office lock
   would be invisible and unenforced on screen. Replace its decision with
   `resolveEffectivePolicy`, fed from `POST /site/policy/effective`, which
   already returns everything needed. **Size: M.** This is the literal
   "enforced below the screen, not only on it" requirement.

3. **The office clock.** The registry says `sites.timezone` owns it; nothing
   reads it. Two options, and I recommend the second:

   - *Make the switch read `sites.timezone`.* Correct, and it is a change to the
     live dialplan on the box that carries every call. The switch already joins
     `sites` at line 1809, so the query exists to extend.
   - *Make the copy repeat.* When a location's timezone changes, re-copy it to
     the people in it who have not deliberately set their own — with the
     forecast from `describeTimezoneChangeImpact()` shown first, and consent.
     **Smaller, reversible, and it does not touch the dialplan.**

   Either way the **15 people with no clock** should get their location's on
   assignment, which is a one-line fix in the assignment path plus a backfill.
   **Size: S-M.**

4. **A Location Admin who sees only their locations.** This is board **P1-4**
   (*"Scoping an administrator to one location — saved, never enforced"*), owned
   by security, and it is the other half of the owner's target structure. Not
   mine; named so it is not lost.

### The migration, now that staging is settled

Since the 82 tenants are staging and may be reset, **do not build a
compatibility shim.** The correct model and its migration:

- **Do not seed `site_policy_sections`.** A migration that invents office policy
  for 98 locations writes rules no administrator authored, and the moment a row
  exists the resolver activates for that tenant and *changes who gets recorded*.
  The policy-gate audit reached the same conclusion for the same reason. Let the
  tier activate on a real first save, which is what its own design comment says.
- **Backfill the clock, not the policy.** For the 15 people in a location with
  no `operational_hours.regional.timezone`, write their location's. This is
  copying a fact the admin already chose, not inventing a rule, and it moves
  those people off UTC and onto their own office. Reversible; the before-state is
  "absent".
- **Consider the constraint.** If `site_policy_sections` is rebuilt, make the
  unique key `(company_uuid, site_uuid, section)` rather than
  `(site_uuid, section)`.
- **Leave the 4 stale clocks alone** and surface them. Two of them are in one
  tenant and look deliberate.

---

## 12. What I built

Three pure modules, no I/O, no React, each with a test suite wired into
`scripts/test-core-regressions.mjs`. Fixtures are real shapes read off 181.

| File | For | Assertions |
|---|---|---|
| `src/lib/effective-policy.ts` | Rows 26, 27 | 83 |
| `src/lib/location-clock.ts` | Row 24 | 43 |
| `src/lib/greeting-in-use.ts` | Row 28 | 46 |
| | **Total** | **172** |

Tests: `tests/effective-policy-test.cjs`, `tests/location-clock-test.cjs`,
`tests/greeting-in-use-test.cjs`.
Harness change: `scripts/test-core-regressions.mjs` (3 module names, 3 copies,
3 runs). Plus `scripts/test-lane-b.mjs` and `tsconfig.laneb.json`, both
measurement aids explained below and both deletable.

**These modules are not yet wired to any screen.** That is deliberate — the
screens they belong on are `src/lib/company-policy.ts`, the person settings page
and `greetings-content/index.tsx`, and another builder has been editing that
family of screens today. Wiring is the first item of the handover, not something
to do over someone else's uncommitted work. **It also means `vite build` does
not exercise them: with no importer they are tree-shaken out entirely, so a
green build would say nothing about them either way.** Said plainly rather than
counted as evidence.

---

## 13. The three exit codes, measured without a pipe

| Gate | Command | Exit | What it means |
|---|---|---|---|
| `test:core` | `npm run test:core` | **1** | **Fails, and not because of this work** — see below |
| `tsc -b` | `npx tsc -b` | **1** | Same cause, same three errors |
| `vite build` | `npx vite build --outDir <writable>` | **1** | Same cause |

### All three fail for one reason, in a file I did not touch

```
src/lib/pricing-cards.ts(1,10): error TS2459: Module '"@/lib/billing-money"'
  declares 'CURRENCY_SYMBOL' locally, but it is not exported.
src/lib/pricing-cards.ts(1,27): error TS2305: Module '"@/lib/billing-money"'
  has no exported member 'MONEY_LOCALE'.
src/pages/pricing/plan-cards.tsx(36,10): error TS2459: ... same
```

`src/lib/billing-money.ts:36` declares `const CURRENCY_SYMBOL = '$'` **without
`export`**, and `MONEY_LOCALE` does not exist in the committed file at all.

**The working copy in the shared checkout `/home/ucaas/mycountrymobile-web` DOES
export both — on lines 36 and 38 of an uncommitted file.** Somebody is holding
it. This is exactly what commit `14aab8e` predicted on
`build/company-rules-save-guard-20260920`, and it resolves the moment its owner
commits. It is billing, which is the owner's lane; **I did not touch it.**

esbuild fails on that file before any test executes, so the gate reports nothing
for any suite, not just mine.

### What IS therefore proven about this work

| Measurement | Command | Exit | Result |
|---|---|---|---|
| The three suites, run the harness's own way | `node scripts/test-lane-b.mjs` | **0** | `83 passed, 0 failed` / `43 passed, 0 failed` / `46 passed, 0 failed` |
| The three modules type-check | `npx tsc -p tsconfig.laneb.json --noEmit` | **0** | no diagnostics |
| Lint | `npx eslint src/lib/effective-policy.ts src/lib/location-clock.ts src/lib/greeting-in-use.ts` | **0** | clean |

`scripts/test-lane-b.mjs` uses the harness's identical esbuild invocation and
isolated temp fixture, so its numbers mean what the gate's numbers mean. It
exists to measure in the meantime and to say so honestly, **not to be a second
gate**. Delete it and `tsconfig.laneb.json` once the real gate is green.

**Control that the failure is not mine:** the commit touches 8 files, none of
them `pricing-cards.ts`, `plan-cards.tsx` or `billing-money.ts`; the three
errors name symbols with no connection to this work; and the same three modules
compile, type-check and lint clean on their own.

---

## 14. Deploy handover — for a developer who was not in this conversation

**Read this first: there is nothing here that needs deploying today, and one
thing that does not need a deploy at all.**

### 14a. Nothing on this branch is deployable on its own

`build/lane-b-company-locations-20260920` (tip `f389fbe`, pushed to GitHub,
remote SHA verified) contains **three library modules with no importer and their
tests**. Building and deploying the frontend from it would ship an identical
bundle, because a module nothing imports is tree-shaken out.

**Do not schedule a deploy for this branch. Merge it, then wire it.**

### 14b. Before anything on this branch can be merged

Someone must commit `src/lib/billing-money.ts` from the shared checkout at
`/home/ucaas/mycountrymobile-web` — the version that exports `CURRENCY_SYMBOL`
and `MONEY_LOCALE`. Until then `npm run test:core`, `tsc -b` and `vite build` all
exit 1 on every branch, and no agent can meet the build gate.

**Preflight to confirm it is fixed** (run from a checkout, no pipe):

```bash
npm run test:core; echo "test:core exit $?"
npx tsc -b;        echo "tsc -b exit $?"
npx vite build --outDir /tmp/dist-check; echo "vite exit $?"
```

`vite build` to the repo's own `dist/` fails `EACCES` because `dist/` is
root-owned and `ucaas` is not in sudoers — board **P0-8**. Use a writable
`--outDir`, or fix it once with
`chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web/dist`.

Expect `test:core` to report **172 more assertions** than before, across three
new suites.

### 14c. The work that should follow, in order

**1. Wire the greeting safeguard.** Highest value, smallest blast radius, and it
fixes something already broken.

- File: `src/pages/greetings/greetings-content/index.tsx`, `handleDeleteGreeting`
  and its confirm dialog.
- Feed `greetingDeleteAdvice({ greeting, ivrs, queues, companyGreetings, people })`
  from the data the screen can already reach; show `title`, `body` and
  `confirmLabel`, and require a second confirmation when
  `requireExplicitConfirm` is true.
- Frontend-only. **No backend change, no dist patch, no 181 access.**
- Ship `danglingGreetingReferences` on the greetings list at the same time so
  `mcm_1787814329776`'s broken "akash" menu becomes visible to its admin.
- Deploy: the normal frontend release. Nothing on 181 changes.

**2. Wire the office tier into the person's settings page.**

- Replace the company-only decision in `src/lib/company-policy.ts` with
  `resolveEffectivePolicy`, fed from `POST /site/policy/effective`, which is
  already deployed and needs no backend work.
- Replace the single `COMPANY_LOCK_WORDING` string with
  `describeEffectivePolicy(resolved)`, which says "your location" when a
  location is what locked it.
- Frontend-only. Again no 181 change.

**3. The clock.** Recommendation is the re-copy on change plus a backfill for the
15, not a dialplan edit. If the dialplan route is chosen instead, it is a dist
patch on `/opt/fs-xml-api-1.2.5/dialplan_service.py` and follows the same
discipline as `backend-patches/fs-xml-api/patch_policy_person_fallback.py`:
`--check` by default, backup in the same operation, `py_compile` before and
after, anchor asserted exactly once, `ALREADY APPLIED` with an unchanged md5 on a
second run, and a `--rollback` that proves its own undo.

### 14d. Rollback

For this branch alone: `git revert f389fbe`. It adds three files and edits one
harness script; nothing it removes is imported by anything, so the revert cannot
break a screen. `npm run test:core` afterwards should report 172 fewer
assertions and still pass.

For the frontend deploys in 14c: the standard frontend rollback — restore
`index.html` from the `dist.bak-deploy-*` directory the guarded deploy leaves
behind. No old assets are deleted, so the entry point is the only thing to move.

### 14e. What must NOT be done

- **Do not seed `site_policy_sections`.** Reasons in §11. It changes who gets
  recorded, in tenants, with no administrator having chosen it.
- **Do not touch `SiteController.js` or `siteRoute.js`.** Branch
  `fix/tenant-scoping-site-and-company-settings` owns them.
- **Do not change the "apply without locked" precedence** without the owner's
  answer to §Row 27. Three tests will stop you; that is intentional.

---

## 15. State

| Thing | State |
|---|---|
| The evidence in §Rows 21-28, §10, §11 | **OPEN** — builder's evidence, no auditor has retested it |
| The three modules and 172 assertions | **TESTED** — committed, pushed to `build/lane-b-company-locations-20260920` |
| `npm run test:core` / `tsc -b` / `vite build` | **All exit 1**, on a pre-existing break in another builder's uncommitted file |
| Anything wired to a screen | **Not done** |
| Merge | not requested |
| Deploy | **not done, and nothing here should be deployed on its own** |

Per the working agreement I am the builder here and **may not mark my own work
CONFIRMED.** This goes to the Auditor as CLAIMED, with §13's exit codes and
§14b's preflight as the retest.
