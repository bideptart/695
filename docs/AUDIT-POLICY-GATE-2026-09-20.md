# The office-policy gate — read-only audit, 20 September 2026

**Auditor role:** VoIP Engineer. **Status of everything below: OPEN / evidence only.**
Nothing was changed, restarted, deployed or called. No test call was placed.

**Every piece of evidence in this document came from `104.194.8.181` ("181",
hostname `reliablesite`)**, except the frontend bundle checks, which came from
`https://unified.mycountrymobile.com`, and the source checks, which came from
this repo on 215. `142.93.121.121` was not touched.

---

## 0. What was asked, and the short answer

| Question | Answer |
|---|---|
| Is the gate real? | **Yes.** Re-derived independently and proven behaviourally. |
| Does it kill the person's recording setting? | **Yes, completely, for every tenant, on every call.** |
| Does it kill everything else too? | **No.** It kills the *office* level of all six sections, but exactly **one** person-level setting: recording. Five person-level settings reach the call by other routes and work today. |
| How many of the audit's 78 Partial+Unsafe rows does it explain? | **8.** Not the eleven the hypothesis named — none of those are this. |
| Which fix? | **(b), the narrowed fallback** — written and pushed. (a) is not viable on its own. |
| How many customers? | **21 people across 8 tenants** are being recorded against a saved opt-out. Plus 2 who asked to be recorded and are not. |

---

## 1. Proving the running code is the code I read

Three traps had to be cleared before any finding counts.

**The process is newer than the file.**

```
file  /opt/fs-xml-api-1.2.5/dialplan_service.py   mtime 2026-09-20 02:39:36
proc  pid 2919376 /usr/bin/python3 …/dialplan_service.py  started Sun Sep 20 02:55:56 2026
```

The process started 16 minutes *after* the last edit, so the running code is the
file on disk. (`systemctl status fs-xml-api`; `ps -eo pid,lstart,cmd`.)

**I read a byte-identical copy.** `md5sum` on 181 and on my local copy both
returned `f99be0d0c518395eea30f7d245d92d66`. 6,742 lines.

**The host is the live switch.** `hostname` = `reliablesite`; the service's own
journal carries 282,499 lines in 14 days and 130,018 `voicemail light answered`
events. This is the box carrying traffic.

**This is the Python generator, not the dead Go repo.** `fs-xml-api.service`
`ExecStart` is `/usr/bin/python3 /opt/fs-xml-api-1.2.5/dialplan_service.py`.
Control on the naming trap that caused an earlier false finding:
`closed_hour_action` appears **7×** in this file and the Go spelling
`AfterHourAction` appears **0×** — the opposite of the earlier report, and
consistent with board row P1-2's correction.

---

## 2. The gate, re-derived

`effective_recording_policy()` begins at **line 3345**. The gate is at **3363**,
the person's setting is first read at **3368**:

```python
3358    user = user_policy_record(company_uuid, user_uuid=user_uuid, extension=extension)
3359    resolved_site = site_uuid or (user.get("site_uuid") if user else None)
3363    if site_policy_section(company_uuid, resolved_site, "recording") is None:
3364        mode = company_recording_policy(db_name)
3365        _effective_recording_cache[key] = mode
3366        _effective_recording_time[key] = now
3367        return mode                                      # ← always returns here
3368    user_node = _as_object(user.get("settings")).get("recording") if user else None
3369    node, source, locked_by = effective_policy_node(
3370        db_name, company_uuid, resolved_site, "recording", user_node)
```

The hypothesis is correct in every particular. The person's identity is fetched
at 3358, carried past the gate unused, and the function returns a company-only
answer at 3367.

**The table the gate consults is empty.**

```
site_policy_sections      0        ← mycountrymobile_db
CONTROL did_numbers      70
CONTROL sites           111
CONTROL users          4185
```

One query, one connection, three positive controls. The zero is real.

**The data is fully plumbed right up to the gate.** Both call sites pass the
person:

- line 4106, outbound: `effective_recording_policy(…, user.get("site_uuid"), user_uuid=user["uuid"])`
- line 5610, inbound to an extension: `effective_recording_policy(db_name, company_uuid, extension=target_ext)`

So the switch knows exactly whose call it is, and discards that knowledge.

### 2a. Proving which branch executes — the load-bearing evidence

Code reading is not proof. The resolved branch logs `"recording policy resolved"`
at line 3374. If the branch ran, that line would be in the journal. Counted over
14 days of `journalctl -u fs-xml-api` (282,499 lines):

| Marker | Count | What it means |
|---|---|---|
| `recording policy resolved` | **0** | the resolved recording branch has never run |
| `operational-hours policy resolved` | **0** | `effective_operational_hours()` has never run |
| `display-number policy resolved` | **0** | the resolved display-number branch has never run |
| — *positive controls, same journal* — | | |
| `voicemail light answered` | 130,018 | the service is alive and logging |
| `"rule": "forward all calls"` | 267 | person rules do run |
| `"rule": "personal hours closed"` | **35** | a person's own hours **do** divert calls |
| `"rule": "do not disturb"` | 51 | |
| `"rule": "busy or no answer"` | 591 | |
| `display-number rule applied` | **551** | display number **does** work, by another route |
| `outside opening hours` | 282 | closed-hours diversion **does** happen |
| `ZZINVENTEDMARKER` | 0 | negative control |

Three zeros, surrounded by live positives from the same file in the same
journal, and an invented marker that also returns zero. **The gate is taken on
100% of calls and has been for at least 14 days.**

### 2b. A second, latent way the gate fails closed

`site_policy_section()` also returns `None` on any exception. On 17 September it
threw **264 times** in a 50-minute window across three process generations:

```
central office policy lookup failed, using higher/lower scope:
(1267, "Illegal mix of collations (utf8mb4_unicode_ci,IMPLICIT) and
        (utf8mb4_0900_ai_ci,IMPLICIT) for operation '='")
sections: recording 132 · display_number 77 · operational_hours 55
```

**Honest limits on this one:** it is not firing now (first 12:02:20, last
12:51:16, all on 17 Sep, none under the current pid), and today both
`site_policy_sections` and `sites` are `utf8mb4_unicode_ci` in
`mycountrymobile_db` — the only copies of either table on the box. I could not
reproduce it and I do not know what changed. It is recorded because it shows the
`JOIN` in that query is fragile, and because it is a hazard for fix (a).

### 2c. The gate is deliberate, and that matters

`/home/ucaas/wt-ownplan/backend-patches/central-office-policy/README.md` states
the intended precedence (company default → office overrides → user overrides)
and the switch comment at 3360-3362 says the gate exists to *"preserve the exact
pre-central recording decision for every existing customer; the resolver
activates section-by-section on the first save."*

So this is a staged rollout that never had a first save. **The bug is not the
`if`.** The bug is that the legacy branch it falls back to is *not* the
pre-existing two-level behaviour for recording — it is a company-only behaviour
that silently drops the person. Compare the same pattern done correctly:

- **`display_number_caller_id()`, line 437-454** — when `office_node is None`, it
  runs an explicit legacy resolver that **does** read `person_node`
  (`chosen = person_mask or company_mask`, etc.). Result: 551 live applications.
- **`CallTranscribe/index.js`, line 137-138 in the live API dist** — when
  `centralToggle()` returns null it falls back to
  `effectiveToggle(transcription, ps.transcription)`, which **does** read the
  person's settings.

Two of four legacy fallbacks keep the person. Two throw them away. That
inconsistency is the whole defect.

---

## 3. Every setting at this gate

`OFFICE_POLICY_SECTIONS` (line 1781-1784) is the complete list of what
`site_policy_section()` will answer for at all — anything else returns `None` at
line 1796 before a query is issued:

```python
OFFICE_POLICY_SECTIONS = (
    "voicemail_pin", "recording", "transcription", "ai_call_monitoring",
    "display_number", "operational_hours",
)
```

Six sections. What live people have actually saved, from
`mycountrymobile_db.users` (149 live rows):

| Person-level key | Rows |
|---|---|
| `recording` | 131 |
| `voicemail_pin` | 131 |
| `display_number` | 131 |
| `operational_hours` | 131 |
| `ai_call_monitoring` | 45 |
| `transcription` | 41 |

146 of 149 users have a `site_uuid`; 98 live locations exist; **0 of them have
ever had an office policy saved.**

### The table

| Setting, as the admin sees it | Where stored | Can the switch reach it today | Failure shape | Size to fix |
|---|---|---|---|---|
| **Automatic call recording — my own preference** (Settings › General) | `users.settings.recording.automatic` | **No** | **Dead at the gate.** Fetched at 3358, discarded at 3367 | **S** — one fallback branch |
| **Automatic call recording — company** (Company › Company Rules) | `<tenant>.company_settings` section `recording`, falling back to `user_template` "Company Default" | Yes — this is the only branch that runs | Working | — |
| **Automatic call recording — office** (Locations › Policies) | `site_policy_sections` | **No** — table empty | **Dead at the gate**, *and* no data exists | **M** — needs a route in, plus §5 |
| **Business hours — my own, on a direct extension dial *and* on a call arriving via a company number** | `users.settings.operational_hours` | **Yes, both** | Working — a gate-free reader at line 2889 (`person_call_plan`), invoked on the DID path at line 5533. 35 live `"personal hours closed"` diversions in 14 days, carrying a real `did` | — |
| **Business hours — office** | `site_policy_sections`; legacy copy in `company_settings.site_hours` | **Partly** — the legacy `site_hours` copy is read at 5375 and works; the new office row is not | Dead at the gate, with a working legacy substitute | **M** |
| **Business hours — company** | `company_settings.operational_hours` | Yes | Working — 282 live `outside opening hours` events | — |
| **Display number / caller-ID masking — my own** (Settings › General) | `users.settings.display_number` | **Yes** | Working — legacy branch at 437-454 reads the person. **551 live applications** | — |
| **Display number — office** | `site_policy_sections` | **No** | Dead at the gate | **M** |
| **Display number — company, with apply/lock** | `company_settings.display_number` | Yes | Working | — |
| **Voicemail PIN — my own** | `users.settings.voicemail_pin.value` | **Yes** | Working — `voicemail_pin_digest()` at 1926 reads the user row directly and never touches the gate | — |
| **Voicemail PIN — office** | `site_policy_sections` | **No** | Dead at the gate | **M** |
| **Transcription — my own** | `users.settings.transcription` | **Not the switch, and correctly so** | Working in the right layer: the API resolves it in `CallTranscribe/index.js` after the call | — |
| **AI call monitoring — my own** | `users.settings.ai_call_monitoring` | **Not the switch, and correctly so** | Same — resolved in `CallTranscribe/index.js` | — |
| **Transcription / AI monitoring — in the dialplan** | — | **No** | **Genuinely unread by the switch.** Both names appear exactly **once** in the whole 6,742-line file, on line 1782, inside the tuple. Controls in the same file: `recording` 120, `operational_hours` 27, `voicemail_pin` 16, `display_number` 15, invented marker 0. This is correct — they are post-call features | n/a |
| **Transcription / AI monitoring — office** | `site_policy_sections` | **No** | Dead at the gate, in the API's `centralToggle` | **M** |

### The two failure shapes, separated

**Dead at the gate — the value is read only after the early return:**
1. Personal automatic call recording (all tenants, all calls, both directions).
   **This is the only person-level setting the gate kills.**
2. Office-level recording.
3. Office-level business hours.
4. Office-level display number.
5. Office-level voicemail PIN.
6. Office-level transcription.
7. Office-level AI call monitoring.

> **Correction, made during the build that followed this audit.** An earlier
> draft of this document listed "personal business hours on a call arriving via
> a company number" as an eighth item, dead at the gate at line 5369. **That was
> wrong.** Line 5533 invokes `person_call_plan()` on that same DID path, a few
> lines below the gate, and that function reads the person's own
> `operational_hours` at line 2889. The 35 live `"personal hours closed"` events
> carry a real `"did"` (e.g. `12135103420`), proving they fire on number-routed
> calls and not only on direct extension dials. The gate at 5369 kills only the
> *office* schedule and the unified resolver, never the person. **Fix (b) is
> therefore one edit, not two** — see §6.

**Genuinely unread — nothing reads it anywhere in the switch:**
9. `transcription` and `ai_call_monitoring` in the dialplan. Recorded for
   completeness; this is not a defect, they belong to the API's post-call path
   and are read there.

**Not at this gate at all, and working** — stated so nobody rebuilds them:
personal business hours on a direct extension dial, personal display number,
personal voicemail PIN, do-not-disturb, forward-all, call waiting, ring time,
failure action, company recording, company hours, company display number.

---

## 4. What customers are experiencing right now

From `mycountrymobile_db.users`, live rows only:

| Personal recording preference | People |
|---|---|
| explicitly **on** (`enabled: true`, value `all`) | **2** |
| explicitly **off** (`enabled: false`) | **128** |
| malformed / absent | 1 |

Both directions are broken, and **the second is the serious one.**

**Corrected count, and it is smaller and sharper than my first pass.** An
earlier draft said "24 people across two tenants". That over-claimed, because it
did not read the company node's `apply` / `locked` / `override` flags. A company
that has *deliberately locked* recording is *supposed* to override the person —
`resolve_policy_node()` says so and so do the admin screens. Classifying all 128
opted-out people by their own company's flags, exactly as `_rule_flags()` does:

| Situation | People |
|---|---|
| Company recording **off** — nothing happens to them either way | 94 |
| Company recording on and **applied + locked** — the override is legitimate | 13 |
| **Company recording on, NOT locked — the person's opt-out is discarded** | **21** |

**21 people, across 8 tenants, are the genuine consent exposure.** The two
largest:

```
mcm_1787814329776  {"override": false, automatic.enabled: true}   12 people opted out
                   → apply=False, locked=True. "override": false means the company
                     is NOT imposing its rule, so the person should decide. They don't.
mcm_1785312032037  apply=False, locked=False, automatic.enabled: true   3 people opted out
```

For contrast, `mcm_1787817157170` (`apply: true, locked: true`) also has 12
opted-out people, and **they are correctly overridden**. Fix (b) leaves them
recorded, which is the right answer. That tenant is not part of the exposure.

Recordings are being written in the affected tenants
(`call_history.recording_duration > 0`, 14 days: 5 of 197 calls in
`mcm_1787814329776`). **The mechanism guarantees the 21 people's opt-out is
discarded on every call.** Whether one of their specific calls was among those
recordings, I did not establish, and I am not going to claim it.

That is a consent exposure, not a missing feature, and it is the opposite
direction from the complaint that started this audit. The owner's own symptom —
preference on, call not recorded — is the same single line.

**Caveat against over-reading the company figures:** `mcm_1787400463485` has
company recording `false` and still shows 24 recorded calls in 14 days.
Recording has other triggers (`coaching_recording_mode()` at 3444 reads
`coaching_teams`; `campaign_recording_policy()` at 3384; on-demand recording).
"Company off" does not mean "never recorded".

---

## 5. Why the table is empty — and it is not because the feature is unbuilt

The write path exists and is deployed:

- `/var/www/prod/default-api/dist/services/SitePolicyService.js` has working
  `select`, `insert` and `update` against `site_policy_sections` (lines 65-208).
- An **Office Policy admin screen exists and is live**:
  `src/pages/admin-settings/company/office-policy.tsx`, routed at
  `locations/:locationId/policies` (`src/router/index.tsx:54, 717`), guarded by
  `account_setting.access.SITE.action.edit`. Confirmed served: the live entry
  bundle `assets/index-FL5x-dF2.js` fetched from
  `https://unified.mycountrymobile.com` contains `office-policy` **3×**
  (it lazy-loads `assets/office-policy-t7hhTnU-.js`). Controls in the same
  fetched file: `company-security` 2, invented marker 0.

So the screen is built, deployed and reachable by URL — and across **82 tenants
and 98 live locations it has never once been saved.** I could not find it linked
from any navigation (`grep -rln "company-security" src/` returns only
`src/router/index.tsx`, so I could not establish a menu location for the known
control either, and I am **not** claiming the screen is orphaned — only that I
could not find a link to it and that nobody has used it).

This is the same shape as board row P1-7.

---

## 6. Sizing the two candidate fixes

### (a) Populate `site_policy_sections` for every tenant

A data migration writing live customer policy into 82 tenants.

**I recommend against this, and not merely on risk grounds — it does not work.**

1. **It turns recording ON for people who switched it off.** The moment an office
   row exists for a tenant, the resolver activates, and `resolve_policy_node()`
   lets `user > office > company`. That is the *correct* end state — but it
   arrives for all 130 people at once, in a migration, with no admin having
   chosen it. Given the two tenants above, it changes who is recorded. Recording
   is the one setting in this file whose own comment says uncertainty must mean
   *do not*.
2. **It writes a policy no administrator authored.** `_SHARED_RULES.md`: *never
   change a customer's policy value as a side effect of a build or a proof.*
   Seeding 98 offices with invented policy is exactly that.
3. **It does not fix the person-level defect.** A user whose `site_uuid` is null
   still takes the early return, because `site_policy_section()` returns `None`
   at line 1796 on a falsy `site_uuid`. Three live users are in that state today.
4. **It may not even open the gate.** The 17 September collation failures show
   the `JOIN sites` can throw, and an exception returns `None` — the same early
   return. Rows would exist and the gate would still close. Unresolved, and it
   would have to be resolved before a migration could be trusted.

**Size if it were attempted:** M-L. Migration, per-tenant seeding rules, a
reversal plan, and a consent review for the two affected tenants.

### (b) Make the fallback merge the person's node instead of returning company-only

Change the legacy branch so it does what the legacy branches for display number
and transcription already do: resolve company-then-person, and simply leave the
office out when there is no office row.

**One edit**, in `/opt/fs-xml-api-1.2.5/dialplan_service.py` at **lines
3360-3368**. The gate is *narrowed*, not deleted:

```
before:  if <no office row>:                     -> company-only answer
after:   if <no person node> and <no office row>:-> company-only answer
```

The person's node is read one line earlier, and when it exists the call goes
through the `effective_policy_node()` → `resolve_policy_node()` pair that
already exists, already handles a null office, and already honours a company
lock.

**Why not simply delete the early return — a regression live data caught.**
`_rule_flags()` defaults `apply` to `False` when a company node carries no
`apply`/`locked`/`override` boolean, and `resolve_policy_node()` ignores a
company node whose `apply` is `False`. So for a person with **no** saved
preference, deleting the gate resolves to `None` and returns `"off"` — silently
switching recording off for a company that has it on. Tenant
`mcm_1787814329776` is exactly that shape. Requiring `user_node is None` in the
gate keeps those calls byte-identical to today. This was found by reading the
real company nodes, not by reasoning about the code.

**The second edit at 5369-5378 was dropped.** See the correction in §3: personal
hours already work on the DID path via `person_call_plan()` at line 5533. Adding
a second, earlier personal-hours check with a different destination rule
(`closed_hour_action_route` vs `person_route`) could double-divert a live call.

**Size: S.** Written, and it is one condition plus one reordered line.

**Why it is the right one:**

- It restores a company **lock** as the thing that overrides a person, which is
  what the admin screens already promise, rather than a rollout flag nobody set.
- It changes nobody's stored data. Every value it starts obeying was typed by
  the person who owns it.
- It fixes the consent exposure in §4 and the owner's own symptom with one
  change.
- It leaves the office layer exactly where it is — still inert, still waiting
  for a first save — so (a) remains available later, as a deliberate admin
  action rather than a migration.
- It makes four resolvers agree instead of two.

**What it does NOT fix, stated plainly:** the entire office level stays dead.
Rows 3-8 in the "dead at the gate" list above are untouched by fix (b). Those
need an office policy to exist, which needs §5 answered first.

### What exists now, and where

| | |
|---|---|
| Branch | `fix/policy-gate-person-fallback` (pushed; **not merged, not deployed**) |
| Patch | `backend-patches/fs-xml-api/patch_policy_person_fallback.py` |
| Test | `tests/policy-person-fallback-test.py` |

The patch **defaults to `--check`**, a dry run that writes nothing, per board
row P0-21. It needs `--apply` to write, writes its backup in the same operation,
`py_compile`s the candidate before touching the file and the file after, refuses
any file whose anchor is not present exactly once, prints `ALREADY APPLIED` with
an unchanged md5 on a second run, and has `--rollback` which restores the backup
and then proves the undo by md5 and by the marker's absence. All six behaviours
were exercised against a byte-identical copy of the live file
(md5 `f99be0d0c518395eea30f7d245d92d66`); the rollback returned it to that exact
md5.

The test extracts the **real** function bodies from the dialplan with `ast` and
runs them — it reimplements nothing — and runs every case twice, once against
the original file and once against the patched one. 13 cases: 4 change on
purpose, 9 byte-identical, 0 failures. Every company and person node in it is a
real shape copied off 181.

### What must still be proved before this is CLAIMED — a real call, not a test

**In this order. The first one is the point of the change; the owner's own
symptom is second.**

1. **The consent case.** A call to or from a person whose recording is
   explicitly **off**, in a company whose rule is **on and not locked** — e.g.
   tenant `mcm_1787814329776`. Expect `recording policy resolved … source=user
   mode=off` in the journal, **no** recording file, and a `call_history` row
   with `recording_duration = 0`.
2. **The owner's case.** A person whose recording is explicitly **on**, in a
   company whose rule is off or unset. Expect `source=user mode=all`, a
   recording file, and `recording_duration > 0`.
3. **The company-lock control.** A person with recording **off** in a company
   that has **applied and locked** it — e.g. `mcm_1787817157170`. Expect
   `source=company locked_by=company mode=all` and a recording. The person is
   correctly overridden; this must not change.
4. **The do-nothing control.** A person with **no** saved recording node.
   Expect behaviour identical to today, and **no** `recording policy resolved`
   line at all, because that call still takes the narrowed early return.
5. CDR rows for all four.

Control 4 is the one that proves the blast radius is small: if a
`recording policy resolved` line appears for a person who has saved nothing, the
gate was widened too far.

### Rolling it back

`patch_policy_person_fallback.py <path> --rollback`, then restart `fs-xml-api`.
Recording returns to company-only for everyone, including the 21.

---

## 7. The hypothesis about the 46 Partial + Unsafe items

**First, a discrepancy I have to report.** The brief described *75 items graded
11 Match / 27 Partial / 19 Unsafe / 7 Missing*. The audit file available to me,
`rows.json` in this session's scratchpad, contains **152 rows** graded **16 Match
/ 46 Partial / 32 Unsafe / 21 Missing / 29 Unverified / 8 Source only**. No slice
of it (by tab, by prefix) reproduces 75/11/27/19/7. I worked from the file. The
figures below are against its **78 Partial + Unsafe rows**.

### The named cluster is not this cause

**SET-14, 16, 21, 22, 23, 25, 26 — none of them is the gate. Seven for seven.**
They cluster because they share a *different* single cause: the company-settings
API over-reads and saves non-atomically.

| Row | What it actually says |
|---|---|
| SET-14 | sensitive settings over-readable; MFA/SSO/session/IP enforcement unproven |
| SET-16 | Change Log history readable by every signed-in user |
| SET-21 | list/get/history/policy endpoints expose broad company data |
| SET-22 | Phone Rules sends five sequential saves; a middle failure leaves a partial config |
| SET-23 | Save stays enabled after the current value fails to load |
| SET-25 | `company_security` reads too broad; newer redaction not deployed |
| SET-26 | source/live drift; needs a release manifest |

**ROL-01, 04, 05, 06 — none of them is the gate. Four for four.** These are role
vocabulary and server-side authorization: `MANAGER`/`SUB-ADMIN` aliases reversed,
a missing `SUPERVISOR` row falling back to `MANAGER` and being treated as admin,
custom roles able to exceed their parent.

The clustering instinct was sound. The common cause was misidentified.

### What the gate does explain — 8 rows of 78

| Row | Status | Extent | Why |
|---|---|---|---|
| **PRE-04** | Unsafe | wholly | *"a saved toggle may not match actual recording"*, *"no real-call recording matrix"*. This is exactly §2 and §4. |
| **SET-19** | Partial | wholly | *"office policy and propagation features exist, but not every Company setting participates consistently"* — the office layer exists in code and is inert in fact. |
| **LINE-07** | Partial | wholly | *"define precedence among company, office and Main Line hours and use one switch implementation"* — there are literally two implementations at 5373 and 5380, and only the first ever runs. |
| **LINE-10** | Partial | substantially | *"resolve policy inheritance and show the effective policy"* — inheritance is unresolved because the office level is dead. |
| **ORG-04** | Partial | substantially | *"safe bulk policy assignment"* — the missing route into office policy is why the table has 0 rows (§5). |
| **SET-20** | Partial | substantially | *"propagation features exist for selected settings, but a complete centralized workflow is not confirmed"* — same family. |
| **SET-03** | Partial | in part | Two causes. *"show effective inheritance"* is the gate; *"several sections save separately"* is the SET-22 atomicity problem. |
| **SET-09** | Partial | in part | *"not every control has proven runtime enforcement"* — the gate is one instance of the missing enforcement-point registry, not the whole row. |

**8 of 78 Partial+Unsafe rows — about 10%.** Six substantially, two in part.

Method, so this can be checked: all 78 Partial+Unsafe rows were matched against
`record|transcri|monitor|office polic|site polic|location polic|personal|per-user|
hierarch|display number|caller id|voicemail pin|business hour|opening hour|
schedule|cascade|inherit|precedence` (20 hits), each read in full, and the
remaining 58 read as a list. The 12 term-hits I rejected — AUTH-07/08/14,
PEO-03/08, ROL-02/05/06, AUT-06, PHO-05, RUL-05, PIN-05, LINE-08, SET-26 — are
admin scope, role vocabulary, save atomicity, or release management.

**The hypothesis as stated is not supported.** The gate is a real, serious,
customer-visible defect, and it is one defect among many rather than many
wearing one hat.

---

## 8. What I did not establish

- Whether any of the 24 opted-out people's own calls were among the 8 recordings
  in those two tenants. The mechanism is proven; the individual instance is not.
- Why the 17 September collation failures stopped, or whether they can return.
- Whether the Office Policy screen is linked from any navigation. My control
  search failed, so I am claiming nothing either way.
- Anything by real call. No call was placed; that is the next step and it belongs
  to a build, not to this audit.

## 9. State

| Thing | State |
|---|---|
| The audit in §1-§5 and §7 | **OPEN** — evidence only, no auditor has retested it |
| Fix (b) | **TESTED** — written, committed, pushed to `fix/policy-gate-person-fallback`; 13/13 before-and-after cases pass |
| Fix (b) live behaviour | **OPEN** — no call has been placed |
| Merge | not requested |
| Deploy | **not done, and not to be done without the owner's explicit approval** |

**Nothing has reached a customer.** The branch is on GitHub as a backup, which
is not a release. The patch has never been run against the live file — it has
only ever been run against a copy in a scratch directory. `fs-xml-api` on 181 is
still running pid 2919376 with the original code, and this document does not ask
anyone to change that.

Per the working agreement, I am the builder here and **may not mark my own work
CONFIRMED.** This goes to the Auditor as CLAIMED, with §6's four real calls as
the retest.

## 10. Two corrections to my own earlier reporting

Recorded here rather than quietly fixed, because a right answer reached by a bad
check gets trusted next time, when it is wrong.

1. **"Personal business hours are dead on the number path" — wrong.** I read the
   gate at 5369 and stopped. `person_call_plan()` runs 164 lines later on the
   same path and handles it. Caught while writing the patch, by checking what
   the code around the second edit site actually did before editing it. One
   fewer dead setting, and one fewer edit.
2. **"24 people in two tenants are a consent exposure" — over-claimed.** I
   counted opted-out people without reading their company's `apply`/`locked`
   flags. A locked company rule is *supposed* to beat the person. The real
   figure is **21 people across 8 tenants**, and one of the two tenants I named
   is not among them.

Both corrections make the finding smaller. Both were found by checking a claim I
had already made and reported.
