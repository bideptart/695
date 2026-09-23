# Lane T — Voicemail PIN rollout, and company Phone rules

**20 September 2026.** Two URLs no other lane owns:

- `/admin-settings/company/voicemail-pin-rollout`
- `/admin-settings/company/phone-rules`

Status at the end of this document: **TESTED** for the source work, with named
limits. Nothing here is CONFIRMED — that is the Auditor's word. Nothing was
deployed, restarted, migrated or backfilled. 181 was read-only.

---

## 0. The three sentences a company can say

This lane exists because **default, lock and required value are three separate
instructions** and this platform stores them in two places with two different,
both-incomplete tier models.

| Instruction | Says | Example |
|---|---|---|
| **Default** | new people start with this | "new people get voicemail-to-text on" |
| **Lock** | the person may not change it | "you may not change your PIN" |
| **Required value** | whatever they choose must satisfy this | "a PIN must be at least six digits" |

A lock asserts no value — "hands off, whatever you have is frozen" is a real
rule. A required value asserts no lock — a six-digit minimum still lets a person
pick their own six digits. A default asserts neither.

`src/lib/company-rule-flags.ts` already separated the first two (`apply` and
`locked`) after the single `override` flag was found running backwards against
itself. This lane adds the third axis and puts all three on one ladder.

### Where they actually live today

| Instruction | Stored at | Tiers that exist | Tiers that are read |
|---|---|---|---|
| Default + lock | `settings.voicemail_pin` → `apply`/`locked`/`override` | company, office | company only |
| Required value | `settings.company_policies.voicemail.min_pin_length` | company | company |

`company_policies` is **not** one of the six `OFFICE_POLICY_SECTIONS`, so an
office cannot state a minimum PIN length at all, and a person never can.

---

## 1. Precedence — decided per instruction, not once globally

The brief was explicit that precedence can differ per feature and that no single
global rule should be invented. It does differ, and here is each one with its
label.

| Instruction | Ladder | Rule | Label |
|---|---|---|---|
| **Lock** (voicemail, and all five phone rules) | company → office → person | Company lock outranks office; otherwise nearest scope | **Unified-verified.** A port of `resolve_policy_node()` in `fs-xml-api/dialplan_service.py`, branch for branch |
| **Default** | company → office → person | Same function. A value `apply`ed without a lock is a *starting point*: a person who has their own stored value keeps it | **Unified-verified**, same source |
| **Required value** (minimum PIN length) | company → office | **Strictest wins.** An office may raise the minimum, never lower it | **Unified-specific decision.** Not copied from anywhere |
| **AI call monitoring** | — | Defeated whenever transcription is off, whatever any tier says | **Unified-verified.** `default-api` `CallTranscribe`: `monitor = transcribe && (...)` |

**Why strictest wins for the required value.** A security floor a sub-scope can
lower is not a floor. It is also the only rule that keeps the three instructions
independent: under nearest-wins, an office holding *no lock at all* could undo a
company's required value, which turns the required value into a backdoor
lock-breaker.

### Dialpad

`help.dialpad.com` returns **HTTP 403** to direct fetches, from the fetch tool and
from `curl` with a browser user-agent. This lane opened no Dialpad page. **There
is therefore no *verified Dialpad behaviour* anywhere in this document**, and no
row below claims any. The official URLs are recorded so someone who can open them
can settle the questions in §7:

- https://help.dialpad.com/docs/user-settings-policies — accessed 20 Sep 2026, **403**
- https://help.dialpad.com/docs/admin-permissions-in-dialpad — accessed 20 Sep 2026, **403**
- https://help.dialpad.com/docs/global-department-settings — accessed 20 Sep 2026, **403**

Every design decision in this lane is labelled **Unified-verified** (read from
this platform's own code) or **Unified-specific decision** (chosen here, with the
reasoning written down). None is labelled inference, because none rests on a
search extract.

---

## 2. Row T-1 — `/admin-settings/company/voicemail-pin-rollout`

| Field | Value |
|---|---|
| **Sheet row id** | T-1 |
| **URL** | `/admin-settings/company/voicemail-pin-rollout` |
| **Dialpad reference** | `help.dialpad.com/docs/user-settings-policies` — **403 on 20 Sep 2026, not read.** No Dialpad claim is made |
| **Verified vs inference** | Unified-verified, except the strictest-wins rule, which is a Unified-specific decision |
| **Repo** | `bideptart/mycountrymobile-web` (`origin`), mirrored to `bideptart/Unified` (`adnan`) |
| **Branch** | `build/lane-t-pin-and-phone-rules-20260920` |
| **Base commit** | `e7723f077618384f43f6cd40ccf99a1edae62939` |
| **Feature commit** | `16231fb665f1efa2e6dd2c3edcfe024b5748335a` |
| **Pushed remote** | both; `git ls-remote` round-tripped and matched on each |
| **Migration files** | none written, none run |
| **Switch files** | none changed. Switch findings are handed over in §6 |
| **Status** | **TESTED** |

### What a "rollout" means here — established, not assumed

The brief asked what a rollout actually is on this platform. Read from
`VoicemailPinRolloutService.js`, the migration, `dialplan_service.py` and
`verify-voicemail-pin.lua`, it is **three** things and conspicuously not a fourth:

1. **A required value** — the minimum PIN length.
2. **A per-person completion state** — `configured` / `weak` / `missing`.
3. **A deadline** — `enforce_after`, at least 24 hours ahead.
4. **A forced reset — which does not exist.** Nothing on this platform can expire
   or clear a PIN. `voicemail_pin_rollout_policies` has `required`,
   `enforce_after` and `version` and no reset column; the reminder path sends an
   email and writes `voicemail_pin_reminders`, and never touches a settings blob.
   **A rollout persuades; it never resets.** The module states this so the screen
   cannot imply otherwise.

### Does the switch enforce the PIN at all? Yes.

This was the question that decides whether the whole page is an inert control.
**It is not inert.** There is a real reader on the real call path:

- `dialplan_service.py` on the `*97` path calls `voicemail_pin_rollout(company_uuid)`
  and sets `vm_pin_required`, `vm_pin_hash`, `vm_pin_missing` and
  `vm_pin_policy_version` as channel variables.
- `verify-voicemail-pin.lua` challenges on them, compares `md5(pepper + ":" + pin)`
  and hangs up with `CALL_REJECTED` on failure.
- The clear PIN never enters dialplan XML or a FreeSWITCH log — only the digest.

**Evidence is from the committed live snapshot** at
`backend-patches/central-office-policy/voicemail-pin-rollout/live/`, not from a
read of 181. SSH reads of 181 were **blocked by this session's permission
classifier**; see §8.

### Original problems found

**P1 — the required value cannot be composed.** All four readers of the minimum
PIN length collapse "the company said nothing" to 4:

| Reader | Code |
|---|---|
| `default-api` `VoicemailPinPolicy` | `minPinLengthFrom(...) \|\| 4` |
| `default-api` `VoicemailPinRolloutService` | `Math.min(Math.max(Number(length) \|\| 4, 4), 10)` |
| `fs-xml-api` `company_voicemail_pin_min_length` | `int(...) if raw not in (None, "") else 4` |
| frontend `useCompanyPolicy` | `Number.isInteger(...) ? stored : 4` |

All four are right about the effective floor and all four destroy the distinction
between "the company chose 4" and "the company chose nothing". Tiers cannot be
composed without that distinction.

**P2 — the office tier of `voicemail_pin` is saved and never read.** Measured over
the 6,385-line `dialplan_service.py` snapshot, with a **same-shape control**:

```
effective_policy_node / site_policy_section called with:
  "display_number"       2 call sites   <- control
  "operational_hours"    3 call sites   <- control
  "recording"            2 call sites   <- control
  "voicemail_pin"        0 call sites
  "transcription"        0 call sites
  "ai_call_monitoring"   0 call sites
```

All six are declared in `OFFICE_POLICY_SECTIONS`. Three are wired; three are not.
The zero is meaningful because the same grep over the same file finds the three
that are.

**P3 — the PIN-value lock is advisory and nothing says so.**
`CompanyPolicyLock.withStoredPrivatePin` substitutes the *stored* PIN into the
incoming body before any lock comparison, so a changed PIN is structurally
incapable of being a violation. Its own comment states the intent: *"A company or
office may govern voicemail behaviour, but never the person's private PIN."* That
is a defensible product decision — but a screen that greys out the PIN box on
`locked` is asserting a guarantee no server keeps.

Separately, `COMPANY_POLICY_LOCK` defaults to `"report"` while
`OFFICE_POLICY_LOCK` defaults to `"enforce"`. **A company lock is in report-only
mode unless an env var is set; an office lock is enforced.** That asymmetry is
deliberate in the code's comment but is not visible anywhere on screen.

**P4 — the rollout page reimplemented the server's rules and could disagree with
them.** It held a private copy of the seven-day cooldown, its own ordering of the
three eligibility conditions, and a "Cannot be reminded" fallback for anything it
could not explain — rendered *beside* the server's own `reminder_eligible` flag.

**P5 — the per-request cap was invisible.** The server truncates a reminder
selection to 100 silently. Selecting 140 people showed "Preview reminders (140)"
and would have sent 100.

**P6 — full-record writes and the fourteen keys.** `/api/user/update` replaces the
whole `settings` column. The census on 181 (supplied by the programme lead,
4,166 records) shows **fourteen** keys, not six. The rare ones are the dangerous
ones: `international_calling` sits on **11** records and is **the only per-person
key the switch reads**, so losing it changes who may phone abroad, on a real call
path, for eleven real people.

**P7 — the stale save.** Every screen builds its payload from a copy of the record
that may be minutes old. Nothing is deleted, so **no erasure guard fires** — the
protections this programme has would not catch it — but whatever someone else
changed in between is overwritten with the old value.

### Final implementation

`src/lib/voicemail-pin-policy.ts` — pure, no React, no network, no clock of its
own (every function that needs "now" is handed it).

| Concern | Function | Answers |
|---|---|---|
| Lock | `resolvePinRule`, `mayChangeOwnVoicemail` | Port of `resolve_policy_node()`, branch for branch |
| Lock, PIN value | `pinValueLockIsAdvisory`, `PIN_VALUE_LOCK_WORDING` | P3 — the screen may grey it out but must say it is a request |
| Required value | `readStatedPinLength` → `number \| null`; `resolveRequiredPinLength` | P1 — null means "not stated"; floor applied once, at the end |
| Required value | `describeRequiredPinLength` | Explains a discarded office value instead of silently ignoring it |
| Default | `resolveVoicemailDefault` | Strips `value` and `users`. **A default may never carry a PIN** |
| Completion state | `classifyPin`, `readPersonPin` | Byte-for-byte the server's `^[0-9]{min,10}$` |
| Deadline | `rolloutState`, `rolloutGate` | The server's five refusals, pre-empted and worded identically |
| Reminders | `reminderVerdict`, `describeReminderVerdict`, `reminderBatch` | P4, P5 |
| Full-record write | `buildVoicemailSettingsWrite`, `buildPinChangeWrite` | P6 — **no allowlist at all** |
| Stale save | `staleKeys`, and the three-argument rebase | P7 |
| Tenant scope | `selectTierNodes` | Mirrors the switch's two-sided ownership join |
| Permission | `mayAdministerPinRollout`, `maySeeAdoptionReport` | Role string only; a permission tree is deliberately not consulted |
| Audit | `buildPinAuditEntry` | Redacts anything matching `/pin\|secret\|password/i` |

**`OBSERVED_PERSON_SETTINGS_KEYS` is data, not a filter.** It holds the fourteen
so tests can prove keys *outside* it survive. A test asserts directly that it is
not used as an allowlist, because "tidying up" by filtering to it is the plausible
future mistake.

### Frontend files changed

- `src/lib/voicemail-pin-policy.ts` — **new**, 918 lines
- `src/pages/admin-settings/company/voicemail-pin-rollout.tsx` — wired to the
  module; local cooldown copy and local readiness check removed; one clock per
  render, so two rows of the same table cannot be judged milliseconds apart
- `tests/voicemail-pin-policy-test.cjs` — **new**, 671 lines
- `scripts/test-core-regressions.mjs` — two append-only entries

### API / migration / switch files

**None changed.** Every backend change this lane found is handed over in §6 with
its exact anchor, because the files belong to other lanes or to the switch.

---

## 3. Row T-2 — `/admin-settings/company/phone-rules`

| Field | Value |
|---|---|
| **Sheet row id** | T-2 |
| **URL** | `/admin-settings/company/phone-rules` |
| **Dialpad reference** | `help.dialpad.com/docs/global-department-settings` — **403 on 20 Sep 2026, not read** |
| **Verified vs inference** | Unified-verified throughout |
| **Repo / branch / base / commit / remote** | as row T-1 |
| **Migration files** | none |
| **Switch files** | none changed |
| **Status** | **TESTED** |

### Original problem

The five sections this page saves look alike on screen — each a block of settings
with one "let people change this themselves" switch — and are **not** alike:

| Section | Read by | Anchor |
|---|---|---|
| `operational_hours` | **the call switch** | `dialplan_service.py` `effective_policy_node(..., "operational_hours", ...)` |
| `recording` | **the call switch** | `dialplan_service.py` `effective_policy_node(..., "recording", ...)` |
| `display_number` | **the call switch** | `dialplan_service.py` `effective_policy_node(..., "display_number", ...)` |
| `transcription` | **`default-api`, not the switch** | `controllers/CallTranscribe` `centralToggle(hierarchy, "transcription")` |
| `ai_call_monitoring` | **`default-api`, not the switch**, and defeated when transcription is off | same file, `monitor = transcribe && (...)` |

Occurrences of each name in the 6,385-line switch file, the zero and its controls
together:

```
recording           119   <- control
operational_hours    27   <- control
display_number       15   <- control
transcription         1   <- the OFFICE_POLICY_SECTIONS tuple, and nothing else
ai_call_monitoring    1   <- the same tuple, and nothing else
```

Two orders of magnitude between the wired and the unwired. **The switch does not
read transcription or AI call monitoring at all.** That is not the same as inert —
`default-api` does read them — but an admin turning on AI call monitoring and
listening for it on the switch is waiting for something that was never going to
happen there.

Two further problems:

- **Two hand-written save scopes over one record.** The Phone rules `only:` list
  and the Greetings `only:` list were each written out by hand in different
  places. Add a section to one and forget the other and whichever tab saves second
  wins.
- **No required value exists for any of the five**, and nothing said so. A screen
  with no place to record that absence invites someone to invent one.

### Final implementation

`src/lib/company-phone-rules.ts` — contracts as **data**, each naming the exact
code its claim was read from, so a diagnostics view can print the anchor and an
auditor need not trust prose.

- `PHONE_RULE_CONTRACTS` — reader, `readerAnchor`, `officeTierResolved`,
  `requiredValue: null`, `dependsOn`, `notGoverned`
- `resolvePhoneRuleSection` / `resolveAllPhoneRules` — resolves in dependency
  order, so AI monitoring sees the real transcription outcome
- `phoneRuleSaveScope` — **one** function for both tabs; `saveScopesAreDisjoint`
- `enforcementLabel`, `describePhoneRuleOutcome`, `phoneRuleSaveWarnings`
- `phoneRuleInstructions` — the three instructions read independently

`notGoverned` records two things this screen shows but does not own:
`operational_hours.regional` (the location record owns the office timezone) and
`company_policies.call_recording.mode` (a read-only mirror; changing it on the
Company policies screen changes no recording).

### Frontend files changed

- `src/lib/company-phone-rules.ts` — **new**, 382 lines
- `src/pages/admin-settings/company/company-rules-form.tsx` — the `only:` list now
  comes from `phoneRuleSaveScope`; a generated "What acts on each one" list added
  to the footer note
- `tests/company-phone-rules-test.cjs` — **new**, 395 lines

---

## 4. Tests

### Exact commands

```
cd /home/ucaas/mycountrymobile-web            # or the Lane T worktree
git checkout build/lane-t-pin-and-phone-rules-20260920
npm run test:core
npx tsc -b
npx eslint src/lib/voicemail-pin-policy.ts src/lib/company-phone-rules.ts \
           src/pages/admin-settings/company/voicemail-pin-rollout.tsx \
           src/pages/admin-settings/company/company-rules-form.tsx
npx vite build --outDir /tmp/<scratch>/build --emptyOutDir      # as ucaas, never root
```

Each gate was run **alone, no pipe, into its own writable log**, per the brief.

### Results

| Gate | Exit | Result |
|---|---|---|
| `npm run test:core` | **0** | `voicemail-pin-policy: 175 passed, 0 failed` · `company-phone-rules: 81 passed, 0 failed` · every pre-existing suite still green (`person-profile-fields: 32 passed`, the nine-subtest DND suite, and the rest) |
| `npx tsc -b` | **0** | no output, which is what `tsc -b` prints on success |
| targeted `eslint`, 4 files | **0** | no output |
| `npx vite build --outDir <scratch> --emptyOutDir`, run as **`ucaas`** | **0** | `built in 48.88s`. Only the pre-existing chunk-size and `@import`-order warnings |

**256 new assertions.** Totals are printed by each suite, not counted by hand.
Each gate ran alone, unpiped, into its own log under the session scratchpad.

### The build was checked for the modules, not just for a zero exit

A green build proves nothing about a module Vite may have tree-shaken out — the
limit already recorded against Lane B on the handover register. Four strings
unique to this lane were searched for in the built assets, with controls:

```
"Mandatory access must start at least 24 hours"     1 file
"The call switch acts on this."                     1 file
"not by the call switch"                            1 file
"can remind again"                                  1 file
NEGATIVE CONTROL "zzz_lane_t_marker_not_in_source"  0 files
POSITIVE CONTROL "Voicemail PIN rollout"            2 files
```

Both modules are wired to real screens and reach the bundle.

**This build must not be deployed.** It was produced as `ucaas`, and
`vite.config.ts:12` points `envDir` at a root-only directory, so the backend
origins come out empty — §3 of the handover register. It was built to prove the
source compiles and ships, nothing more.

### Coverage by the nine required categories

| Category | Row T-1 | Row T-2 |
|---|---|---|
| Allowed | the four flag combinations, each doing only what it says | resolution at each tier |
| Denied | apply+lock; lock-without-apply freezes and does not replace | the same, per section |
| Wrong company | foreign company row refused; foreign row with the *right* site uuid refused as wrong-company; **control**: right company resolves | a refused tier is indistinguishable from an absent one; **control**: a supplied locking tier does change the answer |
| Wrong office / group | Leeds' rule not applied to a London person; a person with no office gets none; duplicate office rows refused, never merged | company lock outranks office; office lock without apply |
| Missing permission | ADMIN yes; USER, SUPERVISOR, AGENT, MANAGER, no actor, no role all no; **a permission tree claiming the right does not grant it**; report needs the same right as the control | a lock is never inferred from anything but a stored instruction; a lock does not imply a default and a default does not imply a lock |
| Stale / concurrent save | version mismatch refused **in both directions**; non-integer treated as stale; 0-against-0 is a legitimate first save; a rebase preserves another writer's change to `international_calling` and reports it | the two save scopes are disjoint and reach no other screen's keys; the scope is handed out as a copy |
| Empty / default | "not stated" ≠ 4; clamping; a default may never carry a PIN; JSON-text blobs | bare booleans; JSON-text blobs; undefined tiers |
| Failure and recovery | all five gate refusals **and** the matching recovery for each | monitoring defeated by transcription, **and** recovered when it is turned on |
| Audit evidence | version, actor, changed fields; first save with no before-state; **no PIN, no password reaches the entry**, and a leak is flagged rather than hidden | the reader and anchor per section; pre-save warnings |

### Two test expectations this work proved wrong

Three assertions failed on the first run and **the tests were wrong, not the
code**. `apply` has two jobs at two moments: at creation it seeds the value onto a
new person; at resolution `resolve_policy_node` falls through to the person
whenever nothing is locked. So an unlocked company or office default **yields to a
person who has their own stored value**, and lands only on a person who has none.
Had the module been "fixed" to match the wrong expectation, a person could have
changed a setting and watched the company value come straight back. Both
directions are now asserted, with the reasoning in the test.

One real gap was found this way too: `readPinFlags` did not parse a settings blob
arriving as **text**, where `asNode` did. Reading text as "no flags" would have
**silently unlocked every rule** on that path. Fixed to run its input through
`asNode`, matching the Python's `_as_object`.

---

## 5. Dependencies and overlaps

| | |
|---|---|
| **Dependencies** | **None.** Both modules are pure and import nothing outside `src/lib`. `company-phone-rules.ts` imports `voicemail-pin-policy.ts` for the shared resolver; the pair is reviewable standalone |
| **Files touched that another lane owns** | **None.** `UserController`, `DIDNumber`, `person-transfer.ts`, `contact-center-roles.ts`, `WorkdayPermissionGuard`, `role-model.ts`, `vite.config.ts`, the seven frozen account screens and Lane B's modules were all read and none edited |
| **Shared file touched** | `scripts/test-core-regressions.mjs` — two **append-only** entries, as every lane in this programme has done. A textual conflict with another lane's additions is possible and trivially resolvable |
| **Overlap to flag** | `src/lib/company-policy.ts` carries `voicemailPinMinimum` with the same `\|\| 4` collapse, and appears in Lane H's S-2 commit `a5d8440`. **Not edited.** Integration instructions in §6.4 |
| **Relationship to Lane S** | `rebaseOwnedKeys` on `build/lane-s-build-and-isolation-20260920` is the general form of the stale-save rebase here. If Lane S's lands first, `buildVoicemailSettingsWrite` should be re-expressed in terms of it rather than kept in parallel |

---

## 6. Handover — changes in files this lane does not own

Each names the exact anchor. None was made.

### 6.1 The office tier of the minimum PIN length — switch (VoIP Engineer)

**File** `fs-xml-api/dialplan_service.py`
**Anchor** `def company_voicemail_pin_min_length(company_uuid):` — the body reads
`company_section(db_name, "company_policies")` directly.

Replace the company-only read with a resolution through the existing
`effective_policy_node(db_name, company_uuid, site_uuid, "voicemail_pin", ...)`,
and apply **strictest wins**: `max(company_stated, office_stated)`, then clamp to
4..10. This requires the caller at the `*97` path to pass the person's
`site_uuid`, which `user_policy_record()` already returns.

**Prerequisite:** an office needs somewhere to *store* a minimum. The cleanest
place is `min_pin_length` inside the existing office `voicemail_pin` section —
which `office-policy.tsx` already writes and already strips of `value` and
`users` — rather than adding `company_policies` to `OFFICE_POLICY_SECTIONS`. That
puts all three instructions on one node with one ladder.

`resolveRequiredPinLength` in `src/lib/voicemail-pin-policy.ts` is the tested
decision function; the Python should produce the same answers.

### 6.2 The same office tier — `default-api` (the fullstack lane that owns it)

Two readers, same change, same rule:

- `services/VoicemailPinRolloutService.js`, `const minimumPinLength = async (auth) =>`
- `middlewares/VoicemailPinPolicy.ts`, `minPinLengthFrom(policy.settings?.company_policies) || 4`

`VoicemailPinPolicy` also needs the target's `site_uuid`; it already loads the
stored `User` for the legacy-value check and can select it there.

### 6.3 The advisory PIN lock — decision needed before code

**File** `default-api` `middlewares/CompanyPolicyLock.ts`
**Anchor** `const withStoredPrivatePin = (incoming, stored) =>`

Either:

- **(a)** keep the current behaviour and make every screen say "your company asks
  you not to change your PIN" rather than implying refusal — `PIN_VALUE_LOCK_WORDING`
  is written for this and needs no backend change; or
- **(b)** honour the lock for non-admins by removing the substitution, at which
  point a locked PIN genuinely cannot be changed except by an admin.

**This is a product decision, not a bug fix, and it belongs to the owner.** The
code's own comment argues for (a). Note that `COMPANY_POLICY_LOCK` defaults to
`"report"`, so **today a company lock refuses nothing at all** unless that env var
is set to `enforce` — which should be settled at the same time.

### 6.4 `voicemailPinMinimum` — overlaps Lane H

**File** `src/lib/company-policy.ts`
**Anchor** `const storedPinMinimum = Number(settings?.company_policies?.voicemail?.min_pin_length);`

Replace the inline read and its `? stored : 4` with
`resolveRequiredPinLength(settings?.company_policies, officePolicies).length`.
**Not done here** — the file appears in Lane H's `a5d8440` and one lane owns one
file.

---

## 7. Unresolved questions

1. **Should a company lock be enforced or reported?** `COMPANY_POLICY_LOCK`
   defaults to `report`, `OFFICE_POLICY_LOCK` to `enforce`. An admin setting a
   company lock today gets a console warning, not a refusal. *Unresolved — needs
   the owner.*
2. **Should the PIN value itself be lockable?** §6.3. *Unresolved — needs the owner.*
3. **Does Dialpad let a sub-scope loosen a security minimum, or only tighten it?**
   This lane chose strictest-wins on its own reasoning. 403 on every page.
   *Unresolved — needs someone who can open `help.dialpad.com`.*
4. **Should a rollout be able to force a reset?** It cannot today, at all. Whether
   it should is a product question this lane deliberately did not answer by
   building one.

---

## 8. Limits of this evidence — read before trusting any of it

- **No read of 181 was performed by this lane.** SSH to `root@104.194.8.181` was
  **refused by this session's permission classifier** (reason: *Production Reads*).
  Every backend and switch finding here comes from the **committed snapshot** at
  `backend-patches/central-office-policy/voicemail-pin-rollout/live/`, captured
  17 Sep 2026 by earlier work on server 215. **A snapshot is not the running
  process.** An auditor must re-take these greps against `/var/www/prod` and the
  live `fs-xml-api` on 181 before promoting any row.
- One dated discrepancy already visible: the brief places `resolve_policy_node()`
  at `dialplan_service.py:1958`; in the committed snapshot it is at **line 1865**.
  The snapshot and the live file are **not the same revision**.
- The fourteen-key census was **supplied by the programme lead**, measured on 181.
  This lane did not measure it and does not claim to have.
- **No behavioural proof.** Nothing here was proved by a real call, a real `*97`
  dial, or a real save through the live API. The modules are proved by their own
  tests; the platform claims are proved by code reads with controls. That is
  weaker than a 403/302 pair and much weaker than a phone call.
- **Build-pipeline hazard found in passing.** This worktree had no `node_modules`,
  so it was symlinked to the main checkout's. `tsc -b` then writes
  `node_modules/.tmp/tsconfig.app.tsbuildinfo` — **shared with every other
  worktree building concurrently**. Several other sessions were running `tsc -b`
  and `vite build` on this box at the same time. Incremental results from
  concurrent worktree builds can contaminate each other. **For Lane S**, who owns
  the build pipeline; it is not fixed here.

---

## 9. Rollback

Every change is source-only, on one branch, in one commit.

| To undo | Command |
|---|---|
| Everything | `git revert 16231fb6` — or simply do not merge the branch |
| The two new modules and their tests | Delete four new files; nothing else imports them |
| The regression-gate wiring | Remove the two entries from the three lists in `scripts/test-core-regressions.mjs` |
| The page wiring | `git checkout e7723f07 -- src/pages/admin-settings/company/voicemail-pin-rollout.tsx src/pages/admin-settings/company/company-rules-form.tsx` |

**There is nothing to roll back on any server.** No deploy, no restart, no
migration, no backfill, no dist patch, no switch change, no role assignment
changed, no env file read. `main` was not moved and nothing was force-pushed.

---

## 10. Remaining work

1. The four backend/switch changes in §6 — **none are built**.
2. An office-level minimum PIN length has **nowhere to be stored** until §6.1's
   prerequisite lands. `resolveRequiredPinLength` accepts an office tier and will
   correctly find nothing there today.
3. The two owner decisions in §7.
4. Behavioural proof: one `*97` call on a disposable tenant, before and after a
   scheduled enforcement time, with a control call.
5. An auditor re-taking every grep in this document against 181 itself.

---

## 11. Status

**TESTED.** `npm run test:core` exit 0, 256 new assertions across the nine
categories, plus the gates in §4. The source work for both URLs is complete and
the backend work is specified with anchors, not started.

**Not CONFIRMED.** This lane does not promote its own rows. **Not MERGED, not
DEPLOYED, not LIVE VERIFIED.**
