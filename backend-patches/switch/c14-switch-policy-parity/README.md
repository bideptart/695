# C14 · the live call router, brought level with the settings engine

**Status: TESTED. Nothing in this package has been applied, installed, copied,
restarted or run on any live host. No call has been placed. Deploy is not
approved.**

Target: `/opt/fs-xml-api-1.2.5/dialplan_service.py` on **181**
(`ssh mcm-api-new`, 104.194.8.181).

## 0. THE LIVE FILE MOVED WHILE THIS WAS BEING BUILT — read this first

This package was started against the 20 September file, md5
`390acb4386a1696ad8fb7ade24bd4449`. At **14:02 UTC on 21 September 2026**
another session, **not part of this programme**, applied three unrelated patches
to the same file and restarted `fs-xml-api`. Everything below is re-based on
what is actually there now, read read-only at 14:14 UTC:

| | |
|---|---|
| md5 | **`22be917025c0fb7b5d84f815a3f76630`** |
| size / lines | 310,231 bytes, 6,944 lines |
| mtime | 2026-09-21 14:02:59 UTC |
| running process | pid **714473**, started Mon 21 Sep **14:02:32** UTC |

**The process is 27 seconds OLDER than the file.** So the last of the three
edits — `vmemail` — is on disk and is **not** in the running process. Recorded,
not acted on: nothing in this lane restarts anything.

A byte-exact copy is checked in at `live/dialplan_service.py` with its md5 in
`live/MD5SUMS`, and every patcher and test in this package reads **that** copy
rather than another lane's, which is still the 20 September file.

### The three foreign edits, and what they touched

Backups they left beside the live file: `.bak-xferloopback-20260921-125902`
(301,621 B — the 20 Sep file), `.bak-dialledxfer-20260921-140220` (304,165 B),
`.bak-vmemail-20260921-140251` (305,969 B). A `diff` of the 20 Sep file against
today's is **192 added lines and 3 removed**, in six hunks:

| Edit | What it added |
|---|---|
| `xferloopback` | `is_outside_leg()`, `outside_caller_transfer_hop()` |
| `dialledxfer` | `dialled_call_external_transfer_allowed()`; `build_user_dialplan` gains a `transfer_dialled=False` parameter |
| `vmemail` | `company_voicemail_notify()`, `user_email()`, `voicemail_notify_actions()`, and one splice into the **person's** voicemail deposit |

**None of them collides with this programme's switch packages** — established by
content, not by line number (see §1.2).

**One interaction worth naming for the C10 lane:** the `vmemail` splice adds
`voicemail_notify_actions(...)` to the **person's** deposit only. C10's
`group_mailbox_actions` builds its own deposit and does not call it, so a
department mailbox would not email a copy. That is C10's to decide, not this
lane's.

---

## 1. THE CHAIN ON `dialplan_service.py`

### 1.1 The one order, and the md5 at each step

Several packages patch this one file and each pins the bytes it was written
against, so **the order is not a preference**. Every md5 below was produced on
**215** by running the real patchers against the local copy of today's live
bytes, in this order, in one pass.

| # | Package | Guard | md5 AFTER this step |
|---|---|---|---|
| 0 | three foreign patches — **already applied on 181 by another session, 21 Sep** (`xferloopback`, `dialledxfer`, `vmemail`) | — | `22be917025c0fb7b5d84f815a3f76630` |
| 1 | `switch/c4-office-hours-resolved/patch_office_hours_resolved.py` | md5, exit 3, `--accept-md5` | `871cb8886a9532a92c5744eb71fe5804` |
| 2 | `switch/c13-open-closed-routing/patch_routing_options.py` | md5 + **requires the C4 marker**, exit 3, `--accept-md5` | `4fee636692391c4be50af1f1d128ca4d` |
| 3 | **`switch/c14-switch-policy-parity` (this package)** | md5 + **requires the C4 and C13 markers**, exit 3, `--accept-md5` | `688521d76066ec9f7236d191831627b5` |
| 4 | `fs-xml-api/c12-caller-id-name/apply-c12-caller-id-name.py` | anchors only at apply; md5 at rollback | `d18eeec86ac598cf3b1078ed6e2651e1` |
| 5 | `fs-xml-api/c12-room-operators/apply-c12-room-operators.py` | anchors only at apply; md5 at rollback | `6b1ccf67ed50cb4f33e9625b13fb4bcd` |

The fully chained file **compiles** (`py_compile`, on 215).

**Every pin in that table is a pin against bytes that will move again.** The
live file changed three times on 21 September alone. On the day of deploy:
re-read the file, re-run the chain, and name the hash the **previous step
printed** with `--accept-md5`. That is not a blanket override — each patcher
still refuses everything else, and C13's requirement of `MCM_C4_OFFICE_HOURS`
and this package's requirement of both markers are untouched by it.

### 1.2 Which packages still fit today's bytes, checked BY CONTENT

Every anchor string of every switch package was counted in today's live file.
A package "fits" when each of its anchors occurs **exactly once**.

| Package | Anchors | Still match today? | md5 pin still valid? |
|---|---|---|---|
| C4 office-hours | 5 | **yes, all 5** | no — re-cut, `--accept-md5` |
| C13 routing-options | 6 | **yes, all 6** | no — re-cut, `--accept-md5` |
| **C10 group-mailbox** | 2 | **yes, both** | **no, AND IT HAS NO `--accept-md5`** |
| C14 (this package) | 9 | **yes, all 9** | pinned at step 2's output |
| C12 caller-id-name | inline | **yes — applies cleanly** | n/a at apply |
| C12 room-operators | inline | **yes — applies cleanly** | n/a at apply |

### 1.3 The blocker the release-engineering step has to clear

**`c10-voicemail-levels/patchers/patch_fs_xml_api_group_mailbox.py` cannot be
applied to 181 today at all.** It pins `390acb43…` and has **no `--accept-md5`
flag**, so it exits 3 against today's bytes and there is no operator override.

Its **anchors are fine** — both still occur exactly once — so this is a one-line
re-pin, not a re-cut. Both facts are asserted in
`test_switch_policy_parity.py` (the exit 3, and the anchor count as its
control), so if C10 is re-pinned the test says so.

**I have not touched C10's package.** It belongs to another lane.

Because of that, **C10 is not a hard dependency of this package**. Edit 3 puts a
`voicemail` key on the department record and nothing reads it until C10 lands,
so with C10 absent the edit is byte-identical to today's routing. The patcher
prints a note rather than refusing. C4 and C13 **are** hard requirements, exit 3.

### 1.4 Other packages in the tree that patch this file

`grep -rl 'dialplan_service\.py' backend-patches/` returns 130 paths. Almost all
are already deployed — the live md5 is the state *after* them — or are
`apply-*.sh` from lanes that shipped. Three are unapplied and pinned at the
now-dead `390acb43…`, and **none is in RC1**:

| Package | Pinned at | In RC1? |
|---|---|---|
| `fs-xml-api/patch_holiday_attribution.py` | `390acb43…` | no |
| `fs-xml-api/patch_office_tier_safe_activation.py` | `390acb43…` | no |
| `fs-xml-api/patch_site_timezone_available.py` | `390acb43…` | no |

Listed so the release step knows they exist and will refuse.

**The switch has no source repository.** `mcm-repos/fs-xml-api` is a different,
dead Go program. The rescued copy under
`backend-patches/default-api/rescued-dist-only-source/fs-xml-api/` is the
source, and it is now **one day behind the live file** — it is the 20 September
bytes. This package's `live/` copy is today's.

---

## 2. What this package changes, and what it deliberately does not

*Line numbers in this section are from the 20 September file and have all
moved. Every anchor in the patcher is matched by CONTENT and asserted to occur
exactly once; no line number is load-bearing anywhere in this package.*

### Edit 1 — a lock asserts NO value  (`resolve_policy_node`)

`src/lib/settings-resolver.ts` makes two corrections on top of the cascade the
switch runs, and its own header says so:

> *"The switch has the same office branch and needs the same correction before
> an office lock can be trusted end to end. That is a VoIP change, not this
> one, and it is written down rather than assumed."*

This is that change. Five lines:

```python
if locked_by is not None and source != locked_by and user_node is not None:
    value, source = user_node, "user"
```

**The case it fixes**, and it is the only one: an **office lock that applies no
value of its own, sitting over an applied company default, for a person who has
their own value.** Before, the switch moved that person off their own setting
onto the company's. After, their own value stands and is frozen — which is what
§3.2 says a lock means, and what the browser now tells them.

**Correction 1 of the C5 audit is already true on the switch.** A person node
stored as JSON `null` arrives in Python as `None`, and `user_node is not None`
already reads that as "no choice". The TypeScript needed the fix because
`userValue !== undefined` counts a `null`; the Python never did. Stated here so
nobody adds a second fix for a defect that is not present.

**Blast radius, counted.** Over the 113-row fixture: **5 rows move, 108 do
not**, and every one of the 5 is the same shape. `site_policy_sections` held
**0 rows across 82 tenants** against a control of 111 live sites when C5 and C13
counted it on 21 Sep — *their count, on 181, not re-run here* — so today the
office branch is unreachable and the live blast radius is **zero calls**. C4 is
what makes it reachable, which is why this belongs in the same release.

### Edit 2 — the PIN rule, resolved office → company

`company_voicemail_pin_min_length()` reads the company and nothing else, so an
office exception governed where a PIN is **set** (C10's server patch) and not
where it is **judged**. `effective_voicemail_pin_rule()` is the twin of
`resolvePinPolicy` in `c10-voicemail-levels/src/voicemailPinRules.js`, mirrored
case for case including the parts that read oddly:

* **nearest wins, not strictest** — C10's acceptance test 1 is company 6, office
  4, and a person in that office held to **4**. An office may except itself
  downwards.
* **the rule is never optional** — there is no `apply` and no `locked` flag on
  it. A PIN rule a person could switch off is not a rule. So this does *not* go
  through `resolve_policy_node`.
* an office `pin_policy` node with no `min_length` falls to the floor of 4,
  because `readPinPolicy` does `clampedInt(...) || PIN_LENGTH_FLOOR`. Mirrored
  deliberately, not improved on: the switch and the server disagreeing is worse
  than either answer.

`voicemail_pin_digest` now judges repeats and sequences as well as length, in
`checkPin`'s order. Both default to `false` and only a **saved** `pin_policy`
node can turn them on, so a company that has saved none reads exactly today's
answer.

**`verify-voicemail-pin.lua` is untouched.** It compares an MD5 and nothing
else, and this patch does not go near it — asserted as the control in
`test_patcher_contract.py`.

### Edit 3 — a department's own mailbox reaches C10 at all

**This is a finding, not just a change.** C10's group-mailbox patch is, today,
**inert for every department on the platform**, and not because of a bug in it:

* `group_mailbox_enabled(group)` reads `group["voicemail"]["enabled"]`
  (`group_mailbox.py:110`);
* `department_record()` builds that dict, and its SELECT is
  `SELECT name, extension, members, forward_call_actions` (line 3116) — **no
  `voicemail` key is ever put on the record**;
* so `use` is `False` on every call, and C10's own test asserts that state
  ("5 · a group with no voicemail key at all is not used").

This edit carries the block onto the record from `forward_call_actions`, where
this table already keeps `call_handling` and `ring_strategy`. **No new query, no
new column, no `information_schema` lookup.** With nothing stored the key is
`{}` and the record is byte-identical to today's in every other key —
asserted, with the before/after records compared.

**Two candidate homes are read** (`forward_call_actions.voicemail` and
`forward_call_actions.call_handling.voicemail`) because **nothing writes either
one yet**. The department editor
(`src/pages/admin-settings/phone-systems/departments/new-department/`) has no
mailbox control, and I could not count the stored shape: reading the database
credentials on 181 was refused by this session's permission policy, so **no
SELECT was run and no count in this section is mine**. This is a seam made
ready, not a proven fix, and it is labelled as one.

### Edit 3b — the OFFICE rung of the greeting ladder: **NOT BUILT, and why**

The brief asks for `group's own greeting → its office's default → company
default → system prompt`. The middle rung **cannot be built honestly today**,
for two independent reasons, both read out of the code:

1. **There is no office-level greeting store anywhere on the platform.** The
   office policy contract is six sections
   (`rescued-dist-only-source/default-api-dist/services/policyRegistry.js:7-14`)
   and their allowed root keys are enumerated at `:72-79`; none is a greeting,
   and `SitePolicyService.js:53-57` throws on anything else. The switch refuses
   it too: `site_policy_section()` returns `None` for any section outside
   `OFFICE_POLICY_SECTIONS` (`dialplan_service.py:1796`). The browser says the
   same in words — `src/lib/company-policy.ts:279-284`: *"A greeting slot …
   has no office tier."*
2. **A department has no office identity to look one up with.**
   `department_record`'s SELECT (line 3116) fetches four columns and none of
   them is a site. The repo contradicts itself on whether `ring_groups` even
   has such a column, and I could not settle it: no `SHOW COLUMNS` was run.

`group_mailbox.py` already **accepts** `office_greetings` and already ladders
through it. Wiring it to `None`-by-another-name would be a rung that silently
does nothing — the exact defect this programme exists to remove. So the ladder
on the switch remains **group → company → stock**, and it is the group's own
greeting that this package makes reachable at all.

Building the office rung needs a seventh office policy section (or a new value
key inside `voicemail_pin`) added to five allowlists, plus a decision about
whether a department belongs to an office. **That is a product decision and a
data-model change, not a switch change.**

### Edit 4 — AI-routed numbers are gated by business hours

**Decided from the code, and the code already had the answer written in it.**
The comment above the AI branch (live line 5473) says:

> *"Placing it after the blocked-caller / hours guards means a blocked caller
> and closed-hours still apply first (recommended)."*

The **legacy** hours gate (lines 5407–5448) is already above the AI branch, and
already diverts an AI number that has a closed-hours destination. What is *not*
above it is **C13's new `routing_options` decision**, which is inserted three
lines *below* the AI branch — so an AI number was the one route type of six
outside C13's gate. C13's own README says so: *"AI-routed numbers are not
covered — the AI branch returns above this decision. That is 1 of the 47 live
numbers."*

Industry standard is the business-hours gate first and the AI receptionist as
the OPEN (or CLOSED) first action if so configured. This moves the AI branch
**below** C13's decision. It is a pure relocation past one inserted block:

* the branch text is **byte-identical** either side of the move — asserted;
* every variable it reads is computed ~75 lines above C13's snapshot point;
* the control that it sat **above** the decision before the move is asserted
  against a stack built without this package.

**Byte-identical for a number with no `routing_options`:** the whole of C13's
decision is inside `if c13_options:`, so a number with none produces no log
line, no route rewrite, and the AI branch then fires exactly as today. The cost
is one extra object lookup per AI call — the same lookup C13 already accepted
for the other 46 numbers.

**The honest note the editors must carry, for the UI lane.** Even after this, an
AI number whose office is **shut** and which has **no** closed-hours destination
and **no** `routing_options` still reaches the AI agent — the router logs
*"outside opening hours but no closed-hours destination for this route type"*
and rings on. The capability lib the three editors read is
**`src/lib/routing-capability.ts`** (`closedHoursControls`), beside
`src/components/custom/open-closed-routing.tsx`. **No screen was edited by this
lane.**

---

## 3. The tests, and their controls

```
python3 backend-patches/switch/c14-switch-policy-parity/test_switch_policy_parity.py
  82 passed, 0 failed      exit 0
python3 backend-patches/switch/c14-switch-policy-parity/test_patcher_contract.py
  28 passed, 0 failed      exit 0
node tests/switch-resolver-parity-test.cjs
  147 passed, 0 failed (113 rows, both languages)    exit 0
```

All three are in `npm run test:core`.

**Nothing here is a transcription of the dialplan.** `tools/lift.py` parses
`live/dialplan_service.py` — this package's byte-exact copy of what is on 181
today — with `ast` and executes the real function bodies. The file it parses is
built by running C4, C13 and this package in the order in §1.1, so what is
tested is the stack as it would be installed.

### The cross-language parity test

`fixtures/resolver-cases.json` holds **15 named cases with a hand-reasoned
expected answer** and **98 generated grid rows with none**. The grid rows carry
no expected column on purpose: what they are for is the two implementations
agreeing *with each other*, and an expected column generated from either one
would have made that agreement circular.

`tests/switch-resolver-parity-test.cjs` bundles `src/lib/settings-resolver.ts`,
spawns `python3` to run the lifted `resolve_policy_node`, and compares row by
row, mapping `user`↔`person` and `none`↔`default`.

**Its controls, because a parity suite that cannot fail proves nothing:**

| Control | What it shows |
|---|---|
| the correction case is IN the fixture, and the switch answers it the corrected way | the changed branch is actually reached by these rows |
| the **unpatched** resolver gets that named case wrong (`company`, not `user`) | asserted in the python suite |
| 108 of 113 rows are unchanged before/after | a correction, not a rewrite |
| the browser refuses a lock on an unlockable feature and the switch has no such concept | the comparison is capable of reporting a disagreement |

### The patcher contract

`--check` is snapshot-tested: every path under the target root before and after,
**identical**. `PYTHONDONTWRITEBYTECODE` is set and `py_compile` writes its
cfile into a temporary directory, so no `__pycache__` can appear beside a live
service — which matters because the deploy steps tell an operator to run
`--check` against the live file first.

A file missing either of the two markers this stacks on (C4, C13) is refused
with **exit 3** and the refusal names the package, with a control that the same
file *with* them is accepted. C10 is advisory, not required — see §1.3. Rollback is two phases: the **backup's own** md5 before a byte
moves (a tampered backup is refused, asserted), and the restored md5, the marker
gone and the result compiling afterwards.

---

## 4. D11 — the litter already on 181, untouched

Two files were found on 181 by another lane, both **pre-dating this programme**.
**I did not touch them; 181 was read-only throughout.** Read on 21 September
2026:

| Path (on **181**) | md5 | Size | mtime (UTC) |
|---|---|---|---|
| `/opt/fs-xml-api-1.2.5/dialplan_service.candidate.py` | `39a5da7cbd6ce0c9affd68e48e86274b` | 283,479 | 2026-09-17 12:44:30 |
| `/opt/fs-xml-api-1.2.5/__pycache__/dialplan_service.py.cpython-312.pyc` | `6112c31a8e3038d8340116c7a701b975` | 246,928 | 2026-09-15 16:40:44 |

**What they are.** The `.candidate.py` is a working copy left behind by a patch
run on 17 September; it is 18,142 bytes smaller than the running file and is not
imported by anything (`ExecStart` runs `dialplan_service.py`). The stray `.pyc`
is named for a module called `dialplan_service.py` — i.e. a source file
`dialplan_service.py.py` — which does not exist; it is the residue of a test
harness that loaded the router by path.

**Could Python ever import the stale `.pyc` instead of the patched source? No,
for two independent reasons, and the header was read rather than assumed.**

```
litter  pyc header: cb0d0d0a 00000000 0ca9750c(LE) 36fd0300(LE)
        → magic 3.12, timestamp-invalidation, source mtime 1789490444, size 261430
live    source     : mtime 1789884509, size 301621
```

1. The recorded source mtime and size **both mismatch** the live source
   (1789490444 ≠ 1789884509; 261430 ≠ 301621). A timestamp-invalidated `.pyc`
   whose header does not match is discarded and recompiled. The flags word is
   `00000000`, so it is timestamp-based and not `check_source`-exempt.
2. Its **name cannot be reached anyway**: `import dialplan_service` looks for
   `__pycache__/dialplan_service.cpython-312.pyc`, which is a *different,
   valid* file — header mtime `1789884509`, size `301621`, matching the live
   source exactly.

**The positive control for that reading** is the valid `.pyc` beside it: the
same decode applied to `dialplan_service.cpython-312.pyc` reproduces the live
source's mtime and size to the byte. A decode that could not do that would prove
nothing about the one that mismatches.

**The one-line clean-up for the owner's developer**, to be run only after the
deploy is approved and by someone with write access to 181:

```
rm -f /opt/fs-xml-api-1.2.5/dialplan_service.candidate.py \
      /opt/fs-xml-api-1.2.5/__pycache__/dialplan_service.py.cpython-312.pyc
```

Do **not** remove `__pycache__/dialplan_service.cpython-312.pyc`: that one is
the running module's real cache and deleting it only costs one recompile.

---

## 5. Deploying it, and rolling it back

**Nothing here may be applied without the owner's explicit approval.** When it
is, the order is §1.1, and every md5 in it must be re-derived on the day — the
live file moved three times on 21 September. Steps 1–5 all patch the same file
and share **one** `systemctl restart fs-xml-api`.

```
# on 181, as root, AFTER steps 1-2 of the chain (C4, then C13)
cd /opt/fs-xml-api-1.2.5
python3 /path/to/patch_switch_policy_parity.py                        # check first
python3 /path/to/patch_switch_policy_parity.py --apply
systemctl restart fs-xml-api
ps -eo pid,lstart,cmd | grep dialplan_service   # the PROCESS must be newer than the FILE
```

Rollback: `python3 patch_switch_policy_parity.py --rollback`, then restart. It
verifies the backup's md5 **before** restoring and the restored md5, marker and
compile **after**. Roll back in the reverse of the apply order.

**What the rollback does not do:** prove the restored file is what this host was
running before anybody touched it. Nothing on disk can. The apply-time md5 guard
is what makes the pinned set mean anything.

---

## 6. The live calls an auditor should place after a deploy, each with its control

**None of these has been done, and none of it may be claimed until it is.** Host
for every piece of evidence: **181**, and a real phone.

1. **The office lock that asserts no value.** Company: save a `recording` rule
   with *apply* ON. Office A: save a `recording` office rule with *lock* ON and
   *apply* OFF. Person P (in office A) has their own recording setting, and it
   differs from the company's. Call P.
   *Expect:* the call records the way **P's own setting** says.
   **Control:** person Q, also in office A, who has **never** set one. Q's call
   records the way the **company** setting says. If P's call follows the company
   instead, the correction is not running.
   *Second control:* a person in an office with **no** policy row at all behaves
   exactly as today.
2. **The PIN minimum.** Company minimum 6. Office A: `voicemail_pin` policy with
   `pin_policy.min_length = 4`. A person in office A whose stored PIN is 4
   digits dials **\*97**.
   *Expect:* `voicemail inbox … pin_minimum=4 pin_rule_source=office` and
   `pin_state=configured` — they get in.
   **Control:** a person in a **different** office with the same 4-digit PIN:
   `pin_minimum=6 pin_rule_source=company`, `pin_state=configured-weak`.
   *The zero that must stop being zero:* `pin_rule_source` appears **0** times
   in `journalctl -u fs-xml-api` today. Run it with a positive control of the
   same shape in the same journal — `voicemail light answered` was 141,262 over
   14 days on 21 Sep (C4's count, on 181) — or a zero means nothing.
3. **AI and the hours.** An AI-routed number whose office has `routing_options`
   with a **closed** configuration. Call it while the office is **shut**.
   *Expect:* `routing-config resolved object=office:<id> state=closed` and the
   caller reaching the **closed** destination, **not** the AI agent.
   **Control:** the same number called while the office is **open** reaches the
   AI agent exactly as today, and a **second** AI number with no
   `routing_options` reaches the AI agent at **both** times with **no**
   `routing-config resolved … configured=true` line. If the control call
   diverts, roll back.
4. **A department's own mailbox.** This one **cannot be run yet and must not be
   claimed**: nothing writes `forward_call_actions.voicemail`, so there is no
   department with a mailbox to call. When the API/UI lane adds the writer, the
   test is: give a department an extension, a mailbox and its own recording,
   call its number with every member signed out — the caller hears the
   **department's** greeting, and `call_history.vm_target_extension` is the
   **department's** extension. **Control:** it is not the account owner's.
5. **CDR rows for every call above**, read from `call_history` on 181.
