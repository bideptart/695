# Telephony re-audit — C4/C13 and the delete family (C7, C14, D1–D7)

**Auditor.** Independent second party. **I built nothing and changed no product
code.** Two files in `src/` were temporarily mutated as controls and restored
byte-for-byte in the same step; both restorations are evidenced below and
`git status` is clean. The only repository file I wrote is this one.

**Branches re-audited**
- `build/c4-c13-audit-fixes-20260921`, tip **8af5643e** (fixes on top of the
  previously audited `8ce74e8d`).
- `build/c7-siblings-20260921`, tip **0e23c2da** (contains
  `build/c7-c9-c14-20260921` @ **9a8afb83**, itself on top of the previously
  audited `15d873a1`).

**Audit branch.** `audit/reaudit-telephony-20260921`, cut from `8af5643e`.

**Freshness cutoff: 21 September 2026, 14:35 UTC.** Nothing here was rechecked
after that time. Anything I did not run myself is marked **NOT RUN** and is
never reported at a state.

**Hosts.** 215 = this machine (source, worktrees, all patcher runs).
181 = `104.194.8.181`, `ssh mcm-api-new`, identified behaviourally, not by name:
`hostname` → `reliablesite`, `hostname -I` → `104.194.8.181`, `uptime` → 16 days,
`pm2 list` → 30 live services. 181 was read-only: `cat`, `ls`, `md5sum`, `find`,
`ps`, `systemctl show`, `SELECT`/`SHOW`, `mongosh` `find`/`countDocuments`.
**No call was placed. Nothing was deployed, restarted or migrated.**

---

## The three sentences worth reading first

**1. The C4/C13 D2 fix is real and the OFF state is genuinely main's behaviour —
but the test that is supposed to guard it cannot see the thing it was written
for.** I put the queue editor back into the exact P0 shape the fix removed
(legacy picker hidden while the panel is read-only, so an admin has **zero**
working closed-hours controls) and `tests/closed-hours-controls-test.cjs` still
printed **42 passed, 0 failed, exit 0**. The test renders a hand-written `<div>`
in place of the real legacy picker and a local array of literals in place of the
three editors, so no editor's wiring is under test. Control: the same test fails
**6 ways, exit 1** when I mutate `src/lib/routing-capability.ts` instead. The
library has teeth; the screens have none.

**2. The dual-write can diverge from the panel silently, and nothing on screen
says so.** When the closed configuration cannot be expressed in the one-destination
legacy field — several operators rung, or a `QUEUE` destination — `legacyActionFromRouting`
returns `null` and the legacy answer is left as it was. That is a defensible
choice and the builder argues it well, but the admin is never told that the
fallback answer differs from what they just configured. Separately the dual-write
**drops `closed_hour_action.personal`**, and on 181 **all 8** live queues that use
that field carry `personal: true`.

**3. Both switch patchers now correctly refuse today's live switch file, and
every anchor still matches.** `/opt/fs-xml-api-1.2.5/dialplan_service.py` on 181
was changed at **14:02:59 UTC today by another session** (md5
`22be917025c0fb7b5d84f815a3f76630`). All **11** C4/C13 anchors still match
**exactly once by content**, none collides with the foreign hunks, and the
md5 pins fire as designed. Note for whoever deploys: **the live file is 26
seconds NEWER than the running fs-xml-api process** (file 14:02:59, process
start 14:02:32/33), so the last foreign edit is on disk and *not* in the running
switch.

---

## Summary

Per prior defect. **FIXED-CONFIRMED** = I retested it myself, this session, with
a control. **STILL OPEN** = the retest did not hold. **NEW** = found by me.

### C4 / C13 (`8af5643e`)

| Prior row | Was | Now | Evidence host |
|---|---|---|---|
| D1 · office holiday judged in UTC | OPEN P1 | **FIXED-CONFIRMED** | 215 patchers + 181 bytes |
| D2 · queue/department panels inert, no label | OPEN P0 | **FIXED-CONFIRMED** (behaviour) — but see **N1**: its test cannot fail | 215 |
| D3 · office writes `routing_options` unconditionally; one 400 loses the whole save | OPEN P1 | **FIXED-CONFIRMED** | 215 |
| D4 · office showed two closed-hours controls | OPEN P1 | **FIXED-CONFIRMED** | 215 |
| D5 · preview read the browser's clock | OPEN P1 | **FIXED-CONFIRMED** | 215 |
| D10 · no patcher checked the target's md5 | OPEN P1 | **FIXED-CONFIRMED** | 215 |
| D11 · `--check` wrote a `.pyc` under the target | OPEN P1 | **FIXED-CONFIRMED** | 215 |
| D12 · rollback did not verify the backup's own md5 | OPEN P2 | **FIXED-CONFIRMED** | 215 |
| C4-a.2 · two refusal controls vacuous | OPEN P2 | **NOT RUN** (see below) | — |
| C13-b.2 · fixtures never test a real office shape | OPEN | **FIXED-CONFIRMED**, with my own extra shape derived on 181 | 215 + 181 |
| C4-a.5 · Save sends a changed section as a default | HONEST | **FIXED-CONFIRMED** in code; company "apply to everyone" suites untouched | 215 |

### The delete family (`0e23c2da`)

| Prior row | Was | Now | Evidence host |
|---|---|---|---|
| D-C14 · reservation bypassable by 7 spellings | OPEN | **FIXED-CONFIRMED** — 45/45 refused, 18/18 controls accepted | 215 + 181 |
| D1 · C7 patcher does not assert its cross-file dependency | OPEN P1 | **FIXED-CONFIRMED** — refuses 3 ways, incl. an *inconclusive* verdict when its own control fails | 215 + 181 bytes |
| D2 · `captureReason` writes an unredacted message into `summary` | OPEN P1 | **FIXED-CONFIRMED** for every real Joi shape; residual gap **N7** | 215 |
| D3 · nothing pins the ordering C7 calls load-bearing | OPEN P2 | **FIXED-CONFIRMED** — fails under my own M2 reversal | 215 |
| D6 · menu / department delete keeps routing | new | live counts **re-derived**; patcher lifecycle **CONFIRMED**, incl. all-or-nothing across two files | 181 + 215 |
| D7 · contact-centre delete empties the slots | new | live counts **re-derived**; failure injected at **every** step — guarantee holds; dist patcher lifecycle **CONFIRMED** | 181 + 215 |
| D7 · `repair-report.sh` has no write path | new | **FIXED-CONFIRMED** | 215 + 181 |
| tenant `ivrs`/`ring_groups` have no `deleted_at` | claim | **CONFIRMED** — 0 of 166 tables | 181 |

### New defects found by me

| # | Severity | What |
|---|---|---|
| **N1** | **P1** | The 42-check "DOM test" cannot fail on any editor's wiring — the D2 P0 is re-introducible with a green gate |
| **N2** | **P1** | The dual-write can diverge from the panel with no wording anywhere on screen |
| **N3** | **P2** | `legacyActionFromRouting` drops `closed_hour_action.personal`; all 8 live queues using the field have it `true` |
| **N4** | **P2** | Nothing pins website/server parity for the C14 algorithm — two hand-copied files, two hand-copied test lists |
| **N5** | **P2** | D7 README figures do not survive re-derivation (4→5 numbers, 1→**0** `generic_keys`, 95/630→104/644 seats) |
| **N6** | **P2** | `repair-report.sh` re-resolves `DB_HOST`/`DB_USER` at call time after sourcing a second `.env` |
| **N7** | **P2** | The audit-reason redaction backstop walks only **top-level** body keys; a secret nested one level down survives a message that neither quotes the field nor says "with value" |

---

## What I ran

### Toolchain controls, before trusting any green run

The compiler is real. I planted a type error in `src/lib/routing-capability.ts`
and restored the file from a pristine copy in the same step.

```
npx tsc -b --force                     exit 0, 0 lines of output
  + planted `const x: number = "not a number"`
npx tsc -b --force                     exit 1
  src/lib/routing-capability.ts(133,7): error TS2322: Type 'string' is not
  assignable to type 'number'.
  file restored; git status --porcelain -> empty
```

`node_modules` in each worktree is a symlink to
`/home/ucaas/mycountrymobile-web/node_modules`, so `tsc` and `esbuild` are the
real ones (`require.resolve('typescript')` resolves into that tree).

Exit codes were read from redirected files, never through a pipe.

| Command | Branch | Exit |
|---|---|---|
| `npm run test:core` | 8af5643e | **0** — closed-hours suite `42 passed, 0 failed` |
| `npx tsc -b --force` | 8af5643e | **0** (0 lines) |
| `npm run test:core` | 0e23c2da | **0** — D6/D7 harness `passed 54, failed 0` |
| `npx tsc -b --force` | 0e23c2da | **0** (0 lines) |
| `python3 …/c4-office-hours-resolved/test_office_hours_resolved.py` | 8af5643e | **0** — 17 passed |
| `python3 …/c13-open-closed-routing/test_routing_options.py` | 8af5643e | **0** — 17 passed |
| `python3 …/c13-open-closed-routing/test_generator_routing_options.py` | 8af5643e | **0** — **149** passed (was 72) |

Both python suites that used to default to the live switch path now default to
the in-repo rescued copy (`RESCUED`/`_rescued`, not `/opt/...`), which is what
commit `8af5643e` claims. Verified by reading the three `sys.argv[1] if … else`
lines.

---

### D2 · P0 — the editors are capability-aware. FIXED-CONFIRMED, with a caveat that is its own defect.

**The rule is now in one place.** `src/lib/routing-capability.ts:40–60`
`closedHoursControls(capable)` returns, for capability **OFF**:
`legacyPickerVisible: true, panelVisible: true, panelReadOnly: true,
writesRoutingOptions: false, writesLegacyAction: true` — and for **ON** the
mirror image with the panel editable and the legacy picker gone. All three
editors call it (`office-policy.tsx:222`, `new-department/index.tsx:350`,
`add-edit-call-queue/index.tsx:172`).

**OFF-state parity against `origin/main`, read from the diff rather than asserted.**

- Queue: `closedHoursOwnedElsewhere={!closedHours.legacyPickerVisible}` → `false`;
  `main` passed the prop not at all (`undefined`). `BussinessHoursModal` defaults
  it to `false` and gates on `!closedHoursOwnedElsewhere`, so the rendered dialog
  is main's, **plus one `data-testid` attribute**. The closed-hours `ForwardingActions`
  block and the `ForwardingHolidaysActions` block are both shown exactly as on main.
- Payload: `const c13 = readRoutingOptions(watch('routing_options')); if
  (closedHours.writesRoutingOptions && c13) {…}` (`:616`). With the capability off
  the whole block is skipped, so **no `routing_options` key is sent** and
  `settings.operational_hours.closed_hour_action` is built at `:481–489` from the
  form exactly as on main.
- Department: `closed_hour_action: c13Legacy || { …the same six fields main
  builds… }` (`:447`), and `...(c13 ? { routing_options: c13 } : {})` (`:458`).
  `c13` is `null` when the capability is off, so both reduce to main's payload.
- Office: `sectionValue(settings, section, closedHours.writesRoutingOptions)`
  strips `routing_options` when the capability is off (`:129–152`), and the
  panel's `onChange` early-returns (`if (!closedHours.writesRoutingOptions) return;`).

**The 42-check test runs and passes** (`npm run test:core`, exit 0): three editors
× two capability states, "exactly ONE control is actionable" in each, the honesty
label present when off and absent when on, and nothing editable inside the
read-only panel.

**But the test cannot fail on the thing D2 was.** See **N1** below. This is why
the row is FIXED-CONFIRMED *on the code I read*, not on the test.

**Attacking the dual-write.** Capability ON:

```
routing-capability.ts:104-131  legacyActionFromRouting(routing)
  closed.first_action === 'MENU' -> closed.menu ?? closed.fallback
  otherwise                      -> closed.fallback
  no destination, or no type, or no value  ->  null
```

and every caller writes the legacy field **only when that is non-null**
(queue `:620`, department `:436/:447`, office `onChange`). So:

| Closed configuration | `routing_options.closed` | `closed_hour_action` | Diverges? |
|---|---|---|---|
| one voicemail / extension / menu | that destination | the same destination | no |
| **rings several operators** | the operator list | **left exactly as it was** | **yes, silently** |
| MENU with neither `menu` nor `fallback` | that shape | **left as it was** | **yes, silently** |
| a `QUEUE` destination | that queue | not expressible → left as it was | **yes, silently** |
| open half configured, closed half empty | the open half | left as it was | yes, by design |

The open half has no legacy equivalent at all, which is correct — the legacy
field only ever described closed hours.

I grepped `src/components/custom/open-closed-routing.tsx` for any wording about
the legacy field, a rollback, or a fallback answer: **0 hits** for
`legacy|roll back|rolled back|also saved|closed_hour_action`. Control: the
honesty-label strings are present **2** times in `src/lib/routing-capability.ts`
from the same grep, so the search shape works and the zero is a real absence.
Filed as **N2**.

---

### N1 · P1 · The 42-check test cannot fail on any editor's wiring

`tests/closed-hours-controls.test.tsx:60–66`

```tsx
const legacy = controls.legacyPickerVisible
  ? '<div data-testid="legacy-closed-hours-picker">Closed Hour Type</div>'
  : '<div data-testid="closed-hours-moved-note">set in Open and Closed routing</div>';
return { controls, html: legacy + panel };
```

`EDITORS` (`:34–38`) is a local array of three object literals. Neither
`AddCallQueue`, nor `NewDepartment`, nor `OfficePolicy`, nor `BussinessHoursModal`
is imported or rendered. The file's own docstring says the opposite: *"A test of
`closedHoursControls()` alone cannot see that, because what broke is which
controls the component tree actually puts on the page. So this renders the two
components that CARRY the closed-hours question … wired exactly as the office,
department and contact-centre editors wire them."* It renders one of them and
fabricates the other from `controls.legacyPickerVisible` — the very value under
test.

**Reproduction, run by me:**

```
# MUT-A: put the queue editor back into the exact D2 P0 shape
#   src/pages/.../add-edit-call-queue/index.tsx:955
#   closedHoursOwnedElsewhere={!closedHours.legacyPickerVisible}  ->  {true}
node tests/closed-hours-controls-test.cjs
    42 passed, 0 failed        exit 0          <- NOT DETECTED

# CONTROL: the same question, mutated in the library instead
#   src/lib/routing-capability.ts:54  legacyPickerVisible: true -> false
node tests/closed-hours-controls-test.cjs
    36 passed, 6 failed        exit 1          <- detected
```

Under MUT-A a contact-centre admin with the capability off sees the legacy
picker replaced by the "it moved" note **and** a read-only preview: no working
closed-hours control at all. That is worse than the original D2 and the gate is
green. Both files were restored from pristine copies immediately; `git status
--porcelain` is empty.

**Fix direction (not applied):** render the real editors, or at minimum assert
that each editor passes `!controls.legacyPickerVisible` — a source-level
assertion on the three call sites would be enough.

---

### N2 · P1 · The dual-write can diverge with nothing said on screen

`src/lib/routing-capability.ts:104–131`, `src/components/custom/open-closed-routing.tsx`
(no wording), queue `:616–626`, department `:431–458`, office `onChange`.

Evidence and the table are under D2 above. The admin configures "when we are
closed, ring Alice and Bob", the panel saves that, and `closed_hour_action`
still says whatever it said before. While the C13 switch patch is installed the
call follows the panel; the moment it is rolled back — which the READMEs
document as a supported operation, and which I exercised successfully — the call
follows the stale legacy answer instead, with no record that the two ever
disagreed.

**Reproduction:** on any queue with `closed_hour_action.enabled = true`, with the
capability on, set Closed → "rings the operators" and pick two members. Save.
Read the stored document: `settings.routing_options.closed.operators` has two
entries and `settings.operational_hours.closed_hour_action` is unchanged.

**Fix direction (not applied):** say it on the panel — one line naming what the
older field will still do — or refuse to save a closed configuration that has no
legacy equivalent while a rollback is still possible.

---

### N3 · P2 · The dual-write drops `closed_hour_action.personal`

`src/lib/routing-capability.ts:123–130` returns
`{ enabled, type, value, label, type_label, value_label }` — no `personal`. Both
the queue (`:622–624`) and the department (`:447`) **replace** the whole
`closed_hour_action` object with it.

On 181, live, 14:31 UTC (Mongo `queues`):

```
queues total                                205
  with settings.operational_hours           205   <- CONTROL, non-zero
  closed_hour_action.enabled = true           8
  closed_hour_action.personal = true          8
  holidays non-empty                          0
  settings.routing_options present            0   <- the regression premise
```

All 8 of the enabled ones carry `personal: true`. The live switch reads the flag —
`/opt/fs-xml-api-1.2.5/dialplan_service.py:2625` (today's bytes) and the same line
at `:2625` of the pinned copy, as a control that this is not a today-only artefact:

```python
if not value and kind == "VOICEMAIL" and action.get("personal"):
    value = _person_value(own_ext)
```

**Honest severity.** All 8 live rows also carry a non-empty `value` (seven of them
`"3640"`, one a `QUEUE` id), and the `personal` branch only fires when `value` is
empty — so on today's data a dual-write would **not** change where a call goes.
It is a data-fidelity loss that becomes a routing change the first time somebody
saves a personal closed-hours action with an empty value. P2, not P1, and I am
saying so rather than reporting the scarier version.

---

### D1 · office holidays on the office clock. FIXED-CONFIRMED.

The ordering guard is now structural, and it is checked **before** the md5 gate,
so `--accept-md5` cannot walk round it.

`backend-patches/switch/c13-open-closed-routing/patch_routing_options.py:680`
fires on `C4_MARKER not in src` at `:680`; `require_known_target()` is not called
until `:690`. Exercised on local byte-identical copies:

```
# 4  C13 on the PRISTINE copy (no C4 marker)
ABORT: the C4 office-hours patch is not installed … MCM_C4_OFFICE_HOURS is absent
   exit=3

# 5  the same, WITH --accept-md5 390acb43… --apply
ABORT: the C4 office-hours patch is not installed …
   exit=3
   order copy md5 now: 390acb4386a1696ad8fb7ade24bd4449   <- untouched
```

`EXPECTED_MD5S` for C13 is `("38cbc83773bb3faa507e4e0ca5b5b863",)` — the md5 of
the file **after C4 has been applied**, not the pristine one — so the ordering is
pinned twice over. C4's own `EXPECTED_MD5S` is the pristine `390acb43…`.

The frozen-instant, DST and 24:00 cases are covered and pass: the generator suite
went from 72 to **149** checks and the resolver suite's cases print individually
(`holiday beats open hours`, `holiday on the object clock`, DST, overnight, split
hours, `CONTROL a clock that throws leaves the call open`). The website side is
covered by the closed-hours suite's D5 block, which I read and which includes the
spring-forward gap (`2026-03-08T02:30` America/New_York → `07:30Z`), the autumn
overlap taking the first occurrence, an unusable timezone falling back to UTC
rather than throwing, and an unparseable string returning `null`.

---

### D3, D4, D5. FIXED-CONFIRMED.

- **D3** — `sectionValue(settings, section, keepRoutingOptions)` strips the field
  when the server has not said it reads it (`office-policy.tsx:136–152`), and the
  save loop now `try`/`catch`es **per section** and collects `failed[]` instead of
  throwing out (`:296–302`). A 400 on one section no longer discards an
  opening-hours edit made in the same sitting.
- **D4** — the office now passes `closedHoursOwnedElsewhere={!closedHours.legacyPickerVisible}`
  to `BussinessHoursModal` (`office-policy.tsx:730`), the same expression the other
  two use. The holidays picker inside the dialog is gated on the same flag
  (`bussiness-hours-dialog.tsx:753`), so the third spelling of the question is gone too.
- **D5** — the preview no longer uses `new Date(previewAt)`. `wallClockToInstant`
  reads the string in the **object's** zone, and the runner forces a third
  timezone so the fix and the defect are distinguishable:
  `tests/closed-hours-controls-test.cjs:51` runs the bundle with `TZ=Australia/Sydney`,
  which is neither `Asia/Kolkata` nor `America/New_York`. The suite's own control
  case asserts that `new Date()` on the same string **would** have used the browser
  zone — so the defect is reproducible and the fix is doing work. The field also
  now names the zone ("Test time, in Asia/Kolkata") and says so when no timezone
  is set.

---

### D10 / D11 / D12 and the full patcher lifecycle. FIXED-CONFIRMED.

Exercised on **local byte-identical copies only**. Nothing was run against 181.
The rescued copy in the branch hashes to the pinned value:

```
md5sum backend-patches/default-api/rescued-dist-only-source/fs-xml-api/dialplan_service.py
390acb4386a1696ad8fb7ade24bd4449   (301,621 bytes)
```

| # | Case | Exit | Result |
|---|---|---|---|
| 1 | C4, no flag | 0 | `CHECK OK (nothing written)`; md5 unchanged; **`ls -A` on the target directory shows only `dialplan_service.py`** — no `__pycache__`, **D11 closed** |
| 2 | C4 `--apply` | 0 | backup written in the same run; md5 `390acb43` → `38cbc837` |
| 3 | C4 `--apply` again | 0 | `ALREADY APPLIED, no-op` |
| 4 | C13 on the pristine copy | **3** | refuses: C4 not installed |
| 5 | C13 pristine `--accept-md5 390acb43 --apply` | **3** | **still refuses**; file untouched |
| 6 | C13 default on the C4-patched copy | 0 | `CHECK OK (nothing written). 6 anchors matched`; md5 unchanged; no litter |
| 7 | C13 `--apply` | 0 | md5 → `faf2691c`; installs `routing_options.py` + an `.installed` stamp |
| 8 | C13 `--rollback` | 0 | `removed the routing_options.py this patcher installed`; md5 back to `38cbc837`; `the backup's own md5 … is a known-good one` |
| 9 | C13 `--rollback` with a **foreign** backup planted under the right name | **3** | `ABORT: the backup is not the file this patch was written for … Restoring it would put bytes nobody has checked onto the switch.` **D12 closed** |
| 10 | C4 `--rollback` | 0 | md5 back to `390acb43`; `cmp` against the pristine copy: **byte-identical** |
| 11 | C4 on today's live bytes | **3** | `its md5 22be9170… expected 390acb43…` **D10 closed** |
| 12 | C13 on today's live bytes | **3** | refuses (C4 marker absent) |
| 13 | C4 on today's live bytes `--accept-md5 22be9170…` | 0 | `CHECK OK … 5 anchors matched` |
| 14 | either patcher on a foreign file (`x = 1`) | **1** | `is not the dialplan this patch was written for` |

Rollback (8) also removes the module the patcher installed and its stamp — the
"D7 removing only the files it installed" property, on the switch side.
`find backend-patches/switch -name '__pycache__' -o -name '*.pyc'` after all
fourteen runs: **no output**, against a control listing of the six real files in
`c13-open-closed-routing/`. `git status --porcelain`: empty.

---

### Today's live switch file, anchor by anchor — for release engineering

`/opt/fs-xml-api-1.2.5/dialplan_service.py` on **181**, read 14:2x UTC:

```
md5   22be917025c0fb7b5d84f815a3f76630      310,231 bytes
mtime 2026-09-21 14:02:59 UTC
process 714473 started Mon Sep 21 14:02:32 2026   (systemd ExecMainStart 14:02:33)
```

**The file is 26 seconds newer than the process.** The last foreign edit is on
disk and is *not* in the running switch. Backups left by that session:
`.bak-xferloopback-20260921-125902` (301,621 B — the pinned bytes),
`.bak-dialledxfer-20260921-140220`, `.bak-vmemail-20260921-140251`.
The drift is `+192 / -3` lines over six hunks and adds one marker,
`MCM_XFER_VIA_LOOPBACK`.

I read both patchers with `ast` (no execution), pulled every `OLD_*` constant and
counted it **by content** in each file:

| patch | anchor | pinned line | live line | lines | in pinned | in live | collides with a foreign hunk? |
|---|---|---|---|---|---|---|---|
| C4 | OLD_1 | 2335 | 2335 | 4 | 1 | **1** | no |
| C4 | OLD_2 | 2383 | 2383 | 17 | 1 | **1** | no |
| C4 | OLD_2B | 2371 | 2371 | 2 | 1 | **1** | no |
| C4 | OLD_2C | 2381 | 2381 | 5 | 1 | **1** | no |
| C4 | OLD_3 | 5381 | 5564 | 18 | 1 | **1** | no |
| C13 | OLD_1 | 24 | 24 | 1 | 1 | **1** | no |
| C13 | OLD_2 | 5269 | 5452 | 1 | 1 | **1** | no |
| C13 | OLD_3 | 5401 | 5584 | 3 | 1 | **1** | no |
| C13 | OLD_4 | 5500 | 5683 | 3 | 1 | **1** | no |
| C13 | OLD_5 | 5727 | 5910 | 4 | 1 | **1** | no |
| C13 | OLD_6 | 5302 | 5485 | 3 | 1 | **1** | no |

**C4 5/5, C13 6/6, none colliding.** The nearest foreign hunk starts at pinned
line 5734, four lines after C13 OLD_5 (5727–5730). Control that the census is
not vacuous: `def build_inbound_dialplan` appears once in each file, and
`MCM_C4_OFFICE_HOURS` / `MCM_C13_ROUTING_OPTIONS` appear **0** times in both, so
neither patch is installed.

This independently corroborates the same census run on
`origin/build/switch-policy-parity-20260921 @89a54c78`; I re-derived it rather
than citing it, and the two agree.

**The chain, run by me on a local copy of today's live bytes:**

```
22be917025c0fb7b5d84f815a3f76630   today's live file
  -> C4  --accept-md5 22be9170… --apply   ->  871cb8886a9532a92c5744eb71fe5804
  -> C13 (no override)                    ->  REFUSED exit 3 (pins 38cbc837…)
  -> C13 --accept-md5 871cb888… --apply   ->  4fee636692391c4be50af1f1d128ca4d
  -> C13 --rollback  -> 871cb888…   -> C4 --rollback -> 22be9170…
     cmp against today's live bytes: byte-identical
```

The first two hops match the numbers reported by the parity lane exactly
(`871cb888`, `4fee6366`). **Deploy consequence worth stating: with the switch
file in its current drifted state, BOTH patchers need an explicit `--accept-md5`,
and C13's has to be the md5 C4 produced, not any value written down in advance.**
The C14 hop (`688521d7`, a `default-api` dist patcher on `Roles/index.js`, not the
dialplan) is **NOT RUN** by me; I cite the parity lane for it and have not
verified it.

---

### C13-b.2 · regression fixtures from real production shapes. FIXED-CONFIRMED.

`fixtures_real_shapes.py` now carries **8** shapes taken from the 20 Sep 21:30 UTC
dump on 215, with the counts and controls they rest on stated in the docstring,
and — importantly — it labels the two shapes that are **not** real
(`SPLIT_HOURS_NUMBER` is synthetic because `periods` appears zero times in
production; `OFFICE_ROW_REAL_SHAPE` is built from the live contract because
`site_policy_sections` is empty). That is the right way to write it.

The generator suite asserts byte-identical output for every route type when no
`routing_options` is configured, and that the destination **moves** for open,
closed and holiday when one is — the control that makes the identity assertion
mean something. 149/149 pass, exit 0.

**My own additional real-shape check, derived on 181 today.** I looked for a
production shape the eight do not cover and re-derived the fixture file's own
zeros with controls:

```
did_numbers, live rows (deleted_at IS NULL)                       48
  with a NON-EMPTY operational_hours.holidays list                 0
  with a holidays key at all                          <- CONTROL   48
  with closed_hour_action.personal = TRUE                          0
  with a closed_hour_action.personal key at all       <- CONTROL    0

Mongo queues                                                     205
  with settings.operational_hours                     <- CONTROL  205
  holidays non-empty                                               0
  settings.routing_options present                                 0
```

So the zero the whole regression argument rests on — **no live object has
`routing_options`** — holds today on 181, against a control of 205. And the shape
I was hunting for (a real object with a non-empty holidays list) **does not exist
on 181 at all**: 0 of 48 numbers and 0 of 205 queues, against a control of 48
numbers that carry the key. That is a genuine absence, not a wrong path, and it
means the holiday paths in this suite are necessarily synthetic — which the
fixtures should say and currently do not. Minor; folded into **N5**.

The one live shape the eight fixtures *do* miss is the one behind **N3**: a
`closed_hour_action` with `personal: true`, which is 8 of the 8 enabled ones.

---

### C4-a.5 · Save sends a changed section as a default. FIXED-CONFIRMED in code.

`office-policy.tsx:257–302`. The old rule ("an untouched draft borrowed from the
company is not an office rule … skip unless apply or locked") is replaced by a
comparison against a `baseline` captured on load:

```ts
const previous = current ? current.settings : shown;
if (canonicalOfficePolicyJson(previous) === canonicalOfficePolicyJson(next)) { skipped; continue; }
```

Both sides go through the same `sectionValue(...)`, so the comparison is
symmetrical and merely opening the page writes nothing. When a section *is*
saved with neither toggle on, the success message says so in plain words and
explicitly does **not** claim it reaches everyone: *"saved as this office's
default: it reaches people who have not chosen their own, and people who have
set their own are unchanged."* That is the honest version of what §3.2 allows.

The company-level "apply to everyone" suites are untouched: the diff of
`8ce74e8d..8af5643e` contains no company propagation file, and `origin/main...8af5643e`
touches no file under a company "apply" path other than `office-policy.tsx` itself.

**Not verified:** that a real save against the live API behaves this way. This is
a code reading plus the gate, not a live result.

---

### C14 · the reservation. FIXED-CONFIRMED.

`src/lib/reserved-role-names.ts` and its server twin now reduce a name to a
Unicode **skeleton** (NFKC → drop format chars → fold an explicit confusable map
→ lower-case → keep `[a-z0-9]` → drop trailing digits) and compare for
**equality**, plus a separate mixed-script rule for words that mix ASCII with
another alphabet.

I wrote my own probe (`c14probe.mjs`) that loads **three** implementations — the
website module, the server source module and the compiled twin the dist patcher
installs — and compares all three on every input.

```
node c14probe.mjs web-rrn.cjs srv-rrn.cjs dist-rrn.cjs
  == BYPASS SPELLINGS (every one should be REFUSED)
     refused 45 / accepted 0 of 45
  == CONTROLS (every one should be ACCEPTED)
     controls wrongly refused: 0 of 18
  == PARITY web/server/dist mismatches: 0
  exit 0
```

The 45 include the prior audit's 19 **and 26 of my own**, in families the earlier
lists never touched: Armenian `Ո`/`ո`, Cherokee `Ꭺ`/`Ꭰ`, four mathematical
alphanumeric blocks (sans-serif bold, monospace, bold serif, double-struck),
Unicode small capitals, superscript letters, enclosed alphanumerics, combining
acute and diaeresis, RTL and LTR overrides, ideographic space U+3000, word joiner
U+2060, BOM U+FEFF, soft hyphen U+00AD, NBSP+ZWSP mixed, a Cyrillic/Cherokee
blend, fullwidth full stop, and two- and three-digit suffixes.

*(One of my first two math cases was malformed — I had hand-typed the wrong code
points and it produced "𝙾𝚢𝚝𝚎𝚛 𝚊𝚍𝚖𝚎𝚗", not "Super Admin". The probe reported it as
an accepted bypass. It was my fixture that was wrong, not the code; I rebuilt the
mapping programmatically and it is refused. Recording it because a wrong control
that happens to look like a finding is exactly the thing that gets believed.)*

The 18 controls include all distinct live custom role names on 181, plus
`Superb Admin`, `Supervisors`, `Administrator`, `Super users`, wholly-Cyrillic
`Суперадмин` and `Супер админ`, `हिंदी Admin` and `Café Admin`. None is refused,
so the rule has not become a ban on the word "admin" or on not writing in English.

Live sizing re-derived on **181**, 14:2x UTC:

```
custom_roles rows                      16
  name LIKE '%super%'                   0
  name LIKE '%dmin%'      <- CONTROL     5
```

**Create and rename both go through one guard.** `src/controllers/Roles/index.ts`
refuses before `requestObj` is built, so the same call covers both paths — carried
over from the prior audit's reading, which I did not re-derive.

---

### N4 · P2 · Nothing pins website/server parity

The two modules are, today, the same algorithm:

```
diff <(sed -n '/^const CONFUSABLE/,/^};/p' src/lib/reserved-role-names.ts) \
     <(sed -n '/^const CONFUSABLE/,/^};/p' backend-patches/default-api/c14-reserved-role-names/src/lib/reservedRoleNames.ts)
  exit 0
same for the roleNameSkeleton body:  exit 0
```

But nothing asserts it. The backend harness compares **server source vs installed
dist**; the website test compares the website module against a **hand-copied**
list of the same spellings. No test in either tree loads both sides. Neither list
covers U+2060, U+FEFF or U+3000 (`grep -c` → **0** in both files, against my
probe which covers and refuses all three).

**Reproduction:** change one side's trailing-digit rule from `/[0-9]+$/` to
`/[0-9]$/`. Both hand-copied lists still pass (they only use one trailing digit).
My probe reports the divergence at once:

```
PARITY MISMATCH  spaced trailing digits  web=null
                 srv="Super Admin 007" uses the reserved name "SUPER-ADMIN"…
  refused 43 / accepted 2 of 45      exit 1
```

**Fix direction (not applied):** one test that requires both modules and asserts
`roleNameRefusal` agrees across a shared corpus.

---

### D7 · the contact-centre delete. Live damage re-derived; the ordering guarantee holds under a failure at every step.

**The live counts, re-derived by me on 181 at 12:17 UTC**, by running the
package's own read-only `repair-report.sh` over stdin *and* by an independent
query of my own:

| | README (builder) | re-derived by me | control |
|---|---|---|---|
| numbers → contact centre | 4 of 48 | **5** | EXTENSION **37** |
| menus (`ivrs`) total | 40 | **40** | — |
| menu keys naming a queue | 6 | **6** | `ivr_option` 24-hex rows **6** |
| menu `generic_keys` naming a queue | **1** | **0** | see below |
| departments (`ring_groups`) total | 44 | **44** | — |
| department fallbacks naming a queue | 0 | **0** | EXTENSION fallbacks **2** |
| **dangling menu keys** | **3** | **3** | resolving **3** |
| agent seats on a dead queue | 95 of 630 | **104 of 644** | live queues **197** |

The three dangling keys are the same three, in the same two tenants:

```
DANGLING mcm_1785312032037 f355658e-…-c1a…  6a71e1ff70a608dae4ecfd24
DANGLING mcm_1789463620315 5f099acc-…       6aad02447adc63677419db93
DANGLING mcm_1789463620315 b4f7d9be-…       6aad02447adc63677419db93
```

My independent pass (live queue ids pulled from Mongo, `JSON_TABLE` over
`ivr_option` in all 83 tenant schemas, split on the first `~`) returned
`dangling=3 resolving=3` — the same answer by a different route.

**`generic_keys` is 0, not 1, and the zero is real.** `JSON_SEARCH` for `QUEUE`
over `generic_keys` in all 83 tenants → 0; a raw `LOWER(generic_keys) LIKE
'%queue%'` → 0; `generic_keys REGEXP '[0-9a-f]{24}'` → 0. Controls of the same
shape on the same 83 schemas: `LOWER(ivr_option) LIKE '%queue%'` → **6**, and
`ivr_option REGEXP '[0-9a-f]{24}'` → **6**. So the search works and the README's
row 3 does not survive. Folded into **N5**.

**`deleted_at` confirmed absent.** Across the 83 tenant schemas there are 83
`ivrs` tables and 83 `ring_groups` tables. `information_schema.columns` with
`column_name = 'deleted_at'` over those 166 tables → **0**; the same query for
`uuid`, `created_at` and `updated_at` → **166 each**. Zero against a control of
166. Menus and departments really are hard-deleted.

**Failure injected at every step.** I wrote my own driver rather than reusing the
builder's (which injects at one read only). It transpiles
`src/services/QueueReferenceCleanup.ts` and drives it with a stub `sequelize`
and `QueueModel` that count reads and writes and throw on a chosen one.

```
node d7-inject.cjs …/d7-queue-delete-cleanup
BASELINE   reads=4 writes=4
           order=[read#1, read#2, read#3, read#4, write#1, write#2, write#3, write#4]
  ok  every read happened before every write

A FAILURE INJECTED AT EVERY READ        (4 × 3 checks)
  ok  read #N fails: the clean-up aborts
  ok  read #N fails: NOTHING was written
  ok  read #N fails: the queue is NOT deleted

A FAILURE INJECTED AT EVERY WRITE       (4 × 3 checks)
  ok  write #N fails: the clean-up aborts
  ok  write #N fails: the queue is NOT deleted (so no dangling-with-target-gone)
  ok  write #N fails: N-1 earlier write(s) stood, and the rest were not attempted

IDEMPOTENCE
  ok  a re-run over already-empty slots writes 0 times

passed 27, failed 0      exit 0
```

The stated guarantee holds at every one of the eight steps: a failed read writes
nothing and leaves the queue alive; a failed write leaves the queue alive with
some slots emptied, which is visible and repairable; and because the controller
only reaches the campaign-api delete when the clean-up **resolves**, the state
"target gone, references dangling" cannot be produced by a mid-way failure. The
re-run writes zero times because `changed: false` slots are never queued.

**`repair-report.sh` has no write path.** Read in full. `grep -nE '(UPDATE |INSERT
|DELETE |DROP |updateOne|deleteOne|insertOne|bulkWrite|findOneAndDelete|\.save\(|
--apply|tee |> /|>> )'` → **3 hits, all inside comments or `say` strings** (lines
4, 6, 255). Control: `grep -cE 'SELECT'` → **19**. Every redirection in the file
is `2>/dev/null` or `>/dev/null` on `command -v`. Running it on 181 created
nothing: `find /var/www/prod/default-api/dist /opt/fs-xml-api-1.2.5 -newermt
"2026-09-21 12:00" -type f` → **no output**, against a control of **3** files
newer than 18 September from the same `find`.

**N6 (P2):** `repair-report.sh` defines `sql()` to interpolate `${DB_HOST:-127.0.0.1}`
and `${DB_USER}` **at call time**, and later does `set -a; . "$MONGO_ENV"; set +a`
to reach Mongo. Today `/var/www/prod/campaign-api/.env` happens to define only
`DB_CONNECTION_STR` and `DB_NAME`, so nothing is clobbered and I confirmed that by
reading its keys. If it ever gains a `DB_USER`, every query in sections 2 and 3
silently switches credentials. The password is safely captured up front in
`DB_PASS_VALUE`; the host and user are not.

---

### The D6 and D7 dist patchers, full lifecycle. CONFIRMED.

Run on local mirrors of 181's `dist` tree (the patchers take `--root`, so the
whole absolute path is redirected). Every mirrored file hashes to the live value
and to the patcher's own pin:

```
11feac22cf68cb5936042a59c4bfab0f  dist/controllers/Tenant/TenantController.js
6e7c1a4bcca0d04609f722c5f2619c53  dist/controllers/Tenant/TenantDepartmentController.js
b167051111bf02d3da9a78328516b755  dist/controllers/CallQueue/CallQueueControllerNew.js
9b0e98ab6276572eb8deafbd695a49f6  dist/helpers/removalRouting.js
eb00c81f968368819760cde17f50bee7  dist/models/QueueModel.js
```

**Neither is deployed**, confirmed with a control: the three files D7 installs
(`helpers/routingSlots.js`, `helpers/queueRemoval.js`,
`services/QueueReferenceCleanup.js`) are all `No such file or directory` on 181,
while the identical `ls` on `helpers/removalRouting.js` returns a real file
(10,578 bytes, 3 Sep). The zero is a real absence.

**D7 (one block, three installed files):**

| # | Case | Exit | Result |
|---|---|---|---|
| 1 | default, no flag | 0 | `--check only`; md5 unchanged; names the three files and their md5s |
| 2 | `--apply` | 0 | three files installed, one backup, controller `b1670511` → `c84c54b7`, `node --check pass` |
| 3 | `--apply` again | 0 | `ALREADY APPLIED. Nothing to do.` |
| 4 | **my own** `node --check` on all six `.js` | — | all ok (not the script's own claim) |
| 5 | `--rollback`, with a foreign `helpers/somebodyElses.js` planted first | 0 | restores `b1670511`, **byte-identical to 181's live file**; removes exactly the three it installed (each printed `ours`); **the planted file survives** |
| 6 | dependency symbols renamed away in `removalRouting.js` | **3** | `REFUSED: neither exports.stripTargetFromNumberRouting nor exports.stripExtensionFromNumberRouting was found` |
| 7 | a **different** file in `removalRouting.js`'s place | **3** | `control (exports.parseJsonObject): 0 -- must be > 0` → `INCONCLUSIVE: the control found nothing either` |
| 8 | controller drifted by two lines | **3** | `md5 is e722a18f…, not the pinned b1670511…` |

Case 5 is the "removes only the three files it installed" property, proved with a
planted control rather than by reading the code. The backup is deliberately left
behind, which is right.

**D6 (two files, two-phase):** cases 1–4 and 6 behave the same way. The two that
matter are mine:

| # | Case | Exit | Result |
|---|---|---|---|
| 5 | **half-applied** — menu patched, department reverted to its backup, then `--apply` | 0 | patches the department only and reports `both files done`. A partial state is recoverable by re-running |
| 6 | `--rollback` | 0 | `all 2 backups verified. Restoring.` — **both** backups' md5s are checked against the pinned pre-patch values *before* either is restored; both come back byte-identical to 181's live files |
| 7 | **only one of the two drifted** (two lines appended to the department file) | **3** | `REFUSED … Nothing was written.` — and the *good* menu file was **not** patched either: `menu=11feac22…` unchanged |

Case 7 answers the ordering question in my brief for the delete family: D6 cannot
leave one controller patched and the other not because of drift, because it
verifies both before writing either.

### C7 D1 · the patcher asserts its cross-file dependency. FIXED-CONFIRMED.

`patch_c7_delete_keeps_routing.py:47–48, 90–106, 162–164`. Exercised on local
copies of 181's live bytes. Both files were copied off 181 read-only and hash to
the live values (`UserController.js` `b346ec0601c72e79bf94fdd17a98aa4d` —
unchanged since the previous audit; `DIDNumber.js` `c090b57dc8d88dda3e1841aaae17f295`).

| Case | Exit | Result |
|---|---|---|
| A · dependency present, `--check` | 0 | prints `exports.__mcmOwnerFromRouting: 1 occurrence(s)` **and a control**, `control (exports.default = DIDNumber): 1 -- must be > 0` |
| B · symbol renamed away in `DIDNumber.js`, `--apply` | **3** | `REFUSED: exports.__mcmOwnerFromRouting was not found exactly once`; target md5 still `b346ec06…` |
| C · `DIDNumber.js` missing entirely, `--apply` | **3** | `MISSING -- no ../models/DIDNumber.js beside the controller`; refuses, does not crash |
| D · a **different** file in its place, `--apply` | **3** | `control … 0 -- must be > 0` → `INCONCLUSIVE: the control found nothing either, so the count above proves nothing` |
| E · `--apply` for real | 0 | backup in the same run, `node --check pass`, md5 → `d30bd3c6…`, and it says *"The process is NOT restarted. A patch on disk is not a patch in the running process"* |
| F · `--apply` again, then `--rollback` | 0 | `ALREADY APPLIED`; rollback restores `b346ec06…`, **byte-identical to 181's live file** (`cmp` against a fresh read) |

Case D is the one worth naming: the patcher does not treat its own zero as an
absence. It carries a positive control of the same shape and reports
**inconclusive** rather than refusing for the wrong reason. That is the
`verify-before-claiming` rule built into the tool itself.

The runtime half is there too — the patched block does not merely assume the
symbol: `expected/UserController.delete-block.after.js:99–100`

```js
const __mcmOwnerOf = typeof DIDNumber_1.__mcmOwnerFromRouting === "function"
    ? DIDNumber_1.__mcmOwnerFromRouting
```

with an inline fallback, so the 14-September backup scenario the prior audit
described no longer makes every removal throw.

### C7 D3 · the ordering is pinned. FIXED-CONFIRMED under my own M2.

`tests/c7-delete-keeps-routing-test.cjs:478–498` now asserts the ordering on the
text of the extracted method — four assertions, and a comment that is honest
about the behavioural case passing either way.

I wrote my own M2 rather than reusing the builder's: a python script that lifts
the `DIDNumber.update({ user_uuid: null, type: "P" })` block out and re-inserts it
immediately **before** the protective strip loop, asserting each anchor occurs
exactly once first.

```
BASELINE                      passed 55, failed 0     exit 0
UNDER M2                      passed 54, failed 1     exit 1
  FAIL 10 the protective strip appears before the ownership update
       -> strip at 4122, ownership at 3793
```

The source was restored from a pristine copy; `git status --porcelain` in that
worktree is empty.

### C7 D2 · the audit reason is redacted. FIXED-CONFIRMED for every real Joi shape.

`backend-patches/default-api/audit-outcome/src/middlewares/AuditTrail.ts:105–129`
adds `redactReason(message, body)` with three layers: strip `with value …`, refuse
to record a message that quotes a secret-ish field name, and a backstop that drops
any message repeating a value submitted under a secret-ish key.

I drove it with **real Joi** (`/home/ucaas/UCAAS/mcm-repos/default-api/node_modules/joi`),
building the messages rather than quoting them:

```
== SECRET-BEARING MESSAGES (none may survive with the value in it)
  ok   Joi pattern on password      -> "password" was refused. The reason is not recorded…
  ok   Joi pattern on voicemail_pin -> "voicemail_pin" was refused…
  ok   Joi valid() on otp           -> "otp" was refused…
  ok   Joi length on api_token      -> "api_token" was refused…
  ok   Joi pattern on a NESTED pin  -> "user.pin" was refused…
  ok   custom message, top-level otp echoed   -> Refused. …it repeated a protected value.
  LEAK custom message, NESTED pin echoed
  ok   custom message, token echoed in a sentence -> Refused. …it repeated a protected value.

== CONTROLS (a harmless reason must NOT be destroyed)
  ok   "You may not change your own role."      -> unchanged
  ok   '"extension" must be 4 digits'           -> unchanged
```

The prior audit's exact reproduction — *add `.pattern()` to `password`, POST, read
`company_audit_logs.summary`* — is **closed**: Joi labels the field, the field is
quoted, and layer 2 fires. Joi also labels a nested field with its dotted path
(`"user.pin"`), so the realistic nested case is covered too.

The two controls are what make this mean something: a harmless refusal survives
intact, so the fix has not become "record nothing".

**N7 (P2), the residual gap.** Layer 3 iterates only
`Object.entries(body)` — top level. A message that neither quotes the field nor
uses "with value", carrying a value nested one level down, survives verbatim:

```
in : Code 4821 is not valid for this account.     body { user: { pin: "4821" } }
out: Code 4821 is not valid for this account.
```

Control: the identical message with `{ otp: "4821" }` at the top level **is**
caught. So the backstop works and its reach is the defect, not its logic. I found
no live route that produces such a message, so this is hardening, not a leak
today — and I am saying "I did not find one", not "there is none".

---

## Scope and honesty about my own work

I changed no application source, no patch, no config and no file on 181 that
survived the command that made it.

Two temporary mutations, both controls, both restored in the same step, both
confirmed by `git status --porcelain` returning empty afterwards:
- `src/lib/routing-capability.ts` — a planted type error (compiler control), and
  separately `legacyPickerVisible: true → false` (test-teeth control).
- `src/pages/.../add-edit-call-queue/index.tsx` — `closedHoursOwnedElsewhere`
  forced to `true` (the N1 reproduction).

**One piece of scope drift on 181, disclosed plainly:** my independent
dangling-key pass wrote a temporary file to `/dev/shm/.keys.$$` on 181 and
deleted it in the same script. The brief said to leave no files. I verified the
deletion (`ls` → "No such file or directory") and `ls -la /dev/shm` afterwards
shows only two long-standing `postgres` files. Nothing was written under any
application tree. I should have piped it instead, and I am recording it rather
than leaving it out.

I also discarded one of my own results rather than report it: my first
mathematical-alphanumeric bypass case was built from hand-typed code points that
did not spell "Super Admin", and it looked like a live bypass until I rebuilt the
mapping programmatically.

And one near-miss worth recording, because it is the shape of an accident rather
than a finding: while re-pointing my D7 lifecycle script at the right directory
layout, a careless `perl -pi -e` substitution stripped the local-root variable and
left literal `/var/www/prod/default-api/dist/...` paths in it. I noticed before
running it and rewrote the script with an explicit
`[ -f "$T" ] || exit 2` guard on the local mirror. That path does not exist on
215, so nothing would have been written even if it had run — but it is exactly
how a "local only" run stops being local, and it is recorded rather than tidied
away.

---

## NOT RUN — named, not guessed

These are in my brief and I did not reach them. They are **not** reported at any
state, and nothing below should be read as either a pass or a failure.

| Item | Why |
|---|---|
| C4-a.2 — `prove-office-policy-save.cjs` self-test and its four mutants | needs a throwaway MySQL with the 181 schema; not stood up. The prior audit's finding (the script reads a **cached** `information_schema` auto-increment, so two of the four refusal controls pass unconditionally) is therefore **neither confirmed nor cleared** by me |
| The C14 hop `688521d7` in the four-patch chain | cited from the parity lane, not verified by me |
| Any live call | deploy is not approved; no call was placed |

---

## The live test to run after deploy — and its controls

**Nothing here has been deployed and deploy is not approved.** Nothing below may
be claimed until the calls are actually placed. Use a **disposable company
created for the purpose and named in advance**.

### 0. Before anything: prove which bytes are running

```bash
ssh mcm-api-new 'hostname; hostname -I'                      # reliablesite / 104.194.8.181
ssh mcm-api-new 'md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py'
ssh mcm-api-new 'ls -l --time-style=+%H:%M:%S /opt/fs-xml-api-1.2.5/dialplan_service.py'
ssh mcm-api-new 'ps -o lstart= -p $(pgrep -f dialplan_service.py)'
```

The **process must be newer than the file**. It is not, right now: the file is
14:02:59 and the process started 14:02:32. Restart before you measure anything,
or every result is about bytes that are not running.

Compare **md5s, not pids** for `default-api`: it was restarted at 11:16:53 UTC by
another session, so a fresh pid proves nothing about this programme's patch.

### 1. Deploy order, and the state that must never exist

C4 switch → C13 switch → **C13 API capability LAST**. The capability flag is what
turns the editors from "legacy picker authoritative" to "panel authoritative"; if
it goes on before the switch reads `routing_options`, every admin who touches the
panel is configuring a field nothing reads, exactly as in the original D2.

Both patchers will refuse today's file. Do this, and nothing else:

```bash
# C4 first. The md5 must be the one you just read.
python3 patch_office_hours_resolved.py /opt/fs-xml-api-1.2.5/dialplan_service.py \
        --accept-md5 <the md5 you just read>            # check only, writes nothing
python3 … --accept-md5 <same> --apply
# note the NEW md5 it prints, then:
python3 patch_routing_options.py /opt/fs-xml-api-1.2.5/dialplan_service.py \
        --accept-md5 <the md5 C4 just produced>
python3 … --apply
systemctl restart fs-xml-api
```

**The partial state to watch for.** C4 on, C13 off, capability off is safe — the
legacy field still decides every call. C13 on with the capability off is safe for
the same reason. The dangerous rollback is **capability ON, then the C13 switch
patch rolled back**: any object whose closed configuration had no legacy
equivalent (several operators, or a QUEUE destination — see **N2**) falls back to
a stale `closed_hour_action` nobody has looked at. Before rolling the switch
patch back, turn the capability **off first**, and read
`settings.routing_options` against `settings.operational_hours.closed_hour_action`
on every object that has both.

### 2. The test call, and the control call at the same minute

1. On the disposable company, set an office schedule that is **shut at the moment
   of the test**, with "Apply the office value" on, on the location that owns a DID.
   Record where a call goes **today**, before deploying.
2. Ring that DID. Expect in `journalctl -u fs-xml-api -f` on 181:
   `operational-hours policy resolved … source=office`, then
   `routing-config resolved object=office:<site> state=closed reason=hours`, and
   the caller reaching the **closed** destination.
3. **Control, required, same minute:** ring a second DID whose location has **no**
   office rule. It must reach **the same destination it reaches today**. If it
   diverts, the change is too wide — roll back.
4. **The zero that must stop being zero.**
   `journalctl -u fs-xml-api --since -14days | grep -c 'operational-hours policy resolved'`
   was **0** at the previous audit's cutoff. After step 2 it must be ≥ 1. Run the
   positive control for the search in the same command —
   `grep -c 'voicemail light answered'` was **141,262** — or a zero means nothing.
5. **D1, the holiday call.** Set a holiday for *today in the office's own
   timezone* on an `Asia/Kolkata` office and ring it **between 18:30 and 24:00
   UTC**. It must be treated as closed. Control: the same call before 18:30 UTC.
6. **N2, the divergence check.** On a queue, set Closed → "rings the operators"
   with two members, save, then read the stored document. If
   `routing_options.closed.operators` has two entries and `closed_hour_action` is
   unchanged, N2 is live — and that is the state a rollback would expose.
7. **Both calls must write a CDR.** Read `call_history` for each.

### 3. The delete family

1. In the disposable company, create a contact centre, point a number at it, a
   menu key at it, and a department's failover at it.
2. Delete it through the UI. **Test:** all three slots are **emptied, not
   removed** — the menu key still exists with no destination — and the queue is
   gone. **Control:** a second number pointing at an EXTENSION is untouched.
3. **Re-run control:** delete again (or re-run the clean-up). Nothing is written
   a second time.
4. **The repair report, before and after:**
   `ssh mcm-api-new 'bash -s' < repair-report.sh` — "menu keys dangling" was
   **3** with a control of **3** resolving at 12:17 UTC today. After the deploy
   it must not grow. It will not *shrink*: the fix stops new damage, it does not
   repair the three existing rows, and nothing in this branch claims otherwise.

### 4. C14

1. Create a custom role named **"Super Admin"** → **422** naming the reserved word.
   Repeat as a **rename** of an existing role — it must refuse identically.
2. Repeat for `SUPER.ADMIN`, `superadmin2`, `Super<ZWSP>Admin`, fullwidth
   `Ｓｕｐｅｒ Admin`, and one of mine: `Super Admiո` (Armenian ո).
3. **Control, required:** `Billing Admin`, `Company Admin`, `Full access`,
   `Reports and monitoring`, `Superb Admin` and `Суперадмин` are all still
   **accepted**. Without this the rule could quietly have become a ban on the
   word "admin".

---

*Freshness cutoff 21 September 2026, 14:35 UTC. Everything above was run by me
between 12:10 and 14:35 UTC on 21 September 2026 unless the row says NOT RUN.*
