# AUDIT — CA-B6b, the server-side fix for CA-B6's refuted claim (24 Sep 2026)

**Auditor retest, independent of the builder.** Branch
`build/c1-guard-esl-recut-20260923-v2`, claimed at `3ecd4612`; the branch moved
three more commits during this session (`8417bf1a`, `c812de1f`, `206cfb78`,
all docs-only — confirmed by `git diff --stat`, no patcher `.py`/`.js` bytes
touched, so every md5 below still holds) and was merged in `--ff-only`.
Fresh clone at `/tmp/.../scratchpad/audit-b6b`, no working-tree state carried
over from any builder session. Node_modules: per-entry symlink farm from
`/home/ucaas/mycountrymobile-web/node_modules`. 181 = `ssh mcm-api-new`
(104.194.8.181) — read-only throughout, `cat`/`md5sum`/`tar`/`find`/`ls` only,
nothing written, nothing restarted.

**Cutoff: everything below was run or read this session, 24 Sep 2026.**

## Overall verdict: CONFIRMED

Every item holds. (e), the decisive one, holds under my own independent
harness against the real patched file with a working control both directions.
One coordinator-added item, (w), is a genuine but already-disclosed
doc-placement defect, not a false claim. **CA-B6b moves to CONFIRMED.**
**CA-B6 does not move to CONFIRMED** — see the re-verdict at the end: the code
that would make CA-B6's claim true is now proven correct, but nothing is
deployed, so the live system still does not do what CA-B6 originally claimed
in the present tense.

---

## (e) — decisive: do the five defaults resolve server-side, on the REAL patched file? — CONFIRMED

Tarred `/var/www/prod/default-api/dist` read-only off 181 this session. Its
`services/settingsResolver.js` is `ae4ada5ea8782f2efefa68b237213a06` — the
exact pinned pre-image. Applied `patch_supervision_policy_defaults.py --apply`
to a copy: `ae4ada5e...` → `bfe9d9acf0713bc4de2f5e68a9de7453`, matching the
claim exactly.

Wrote my own harness (not the builder's test file), `require()`d the REAL
patched `settingsResolver.js` directly — no stubs needed; its only sibling,
the installed registry, is real logic with no DB/npm boundary to cross.
Called `resolveSetting()` for each of the five fields with company/office/
person all `null` (empty cascade):

| field | returned value | source |
|---|---|---|
| barge_announce | `"announce"` | `"default"` |
| recording_direction | `"both"` | `"default"` |
| recording_pause_allowed | `true` | `"default"` |
| recording_on_conference | `"continue"` | `"default"` |
| external_transfer_scope | `"company"` | `"default"` |

`source` staying `"default"` is exactly the semantics the package claims:
nobody chose the value, the registry did — this **is** "naming the level as
the platform default," not a fourth level invented alongside company/office/
person.

**Controls, all in the same harness:**
- `recording` (excluded from `FILL_DEFAULT_FIELDS`) stays `value: null,
  source: "default"` — **not filled**, exactly as claimed (CA-Q24 is a parity
  row, not a behaviour change).
- An invented field name (`totally_invented_field_control_xyz`) returns
  `null`, not a fabricated value.
- A stored company value (`{value:'silent', apply:true}`) still wins:
  `source: "company"`, the fill never fires when something is actually
  stored.
- **The decisive control — same harness, UNPATCHED replica:** all five
  fields come back `value: null, source: "default"` (8/14 checks correctly
  FAIL against the "filled" expectation) — proving the fill is the patch,
  not something already true of the pristine file.

14/14 on the patched replica, 9/14 on the unpatched (the 5 expected failures
are the control). **CONFIRMED.**

---

## (d) — tenant-api save guard, driven with a real request/response — CONFIRMED

Tarred `/var/www/prod/tenant-api/dist` off 181: `controllers/
CompanySettingsController.js` is `cfaa558e6bff3ea943f2a7da9a59eea0`, the
pinned pre-image. Applied the patcher: → `af5655ab880e4d0f2e5768531daf8262`,
matching the claim exactly.

Wrote my own Express-shaped harness (not the builder's). Stubbed **only**
`CompanySettingsRepository` — the one DB/`sequelize` boundary — by requiring
the REAL `CompanySettingsController.js` and the REAL `CompanySettingsRepository.js`
(for its real `CompanySettingsError` class) with `sequelize`/`../config/database`
stubbed at the `Module.prototype.require` boundary (the same boundary
`scripts/module-load-gate.cjs` uses), then monkey-patching
`CompanySettingsRepository.save` with a spy. `BaseController`, `ResponseModel`,
`ApiErrors`, `companySettingsSections`, `companyRuleFlags` are all the REAL
files — none of them cross a DB/npm boundary.

Drove the real `controller.save(req, res)`:

| case | result | repo called? |
|---|---|---|
| `barge_announce` | 400 `{code:"not-enforced", field:"barge_announce"}` | **no** |
| all five CA-B6 fields | 400, same shape, field echoed | **no** |
| `recording` (status `"live"`) | 200, saved | **yes** |
| `operational_hours` (unknown to the table) | 200, saved | **yes** |
| non-admin role | 403 (unaffected by this patch) | **no** |

11/11.

**Control — same harness, UNPATCHED controller:** `barge_announce` and all
four siblings save through with HTTP 200 and the repository IS called
(`{"success":true,"data":{"message":"Saved",...}}`) — reproducing the exact
gap audit item (d) found, 8 of 11 checks correctly FAIL against the "refused"
expectation. `recording`/`operational_hours`/non-admin behave identically
before and after (3 pass in both runs), confirming the patch is a refusal
added, not new behaviour on unrelated paths. **CONFIRMED.**

---

## (h) — no swagger/OpenAPI file at tenant-api — CONFIRMED

```
ssh mcm-api-new "find /var/www/prod/tenant-api -iname '*swagger*' -o -iname '*openapi*'" | grep -v node_modules
→ (zero hits, exit 1)
```

**Control, same host, same tool:** the identical search over `default-api`
finds `swagger.js` and `swagger-output.json` at the service root (its own
files, not vendored) — proving the search methodology genuinely detects a
real swagger file when one exists, so the tenant-api zero is a real zero, not
a wrong-path miss. A second control — the naive (non-excluded) search over
tenant-api does return one hit, `node_modules/stripe/OPENAPI_VERSION`, a
vendored dependency file, not tenant-api's own API surface; excluding
`node_modules` is the correct reading of "under the service directory" and
matches how the original CA-B6 audit and this package's README both phrase
it. No README file either (`find -iname 'README*'`, zero hits). **CONFIRMED.**

---

## (r) — router: rung 8 on the real 8-rung fixture, lifted with `ast` — CONFIRMED

Built the full ladder myself, independently, from the `69b9ca1d` base
(`backend-patches/live-bytes-181/20260923T1330Z`), applying all eight rungs
in order with the exact commands `run-switch-chain.sh`'s own "FULL LADDER"
section uses: c4 → c13 → c14 → c10 → c12-caller-id-name → c12-room-operators
→ caller-id-policy (rung 7) → supervision-policy-defaults (rung 8). Final
md5 `6266cfd168c557416ec472489bff9830` — matches the claim exactly.
`py_compile` clean on the fully-chained file.

Wrote my own harness using the package's own `ast`-lift tool (`lift.py`,
reused, not reinvented — `dialplan_service.py` cannot be imported whole, it
opens a DB and starts an HTTP server at import time), against **my own**
independently-built fixture, not the builder's committed `live/` copy:

- All five fields, nothing stored → each field's own safe default. 5/5.
- A stored value wins (`barge_announce` → `"silent"`); a different field on
  the same call is unaffected. 2/2.
- **Fail-SAFE under a simulated read failure** (`company_section` raises):
  each of the five returns its OWN safe default, not `None`, not open, not a
  single fixed constant. 5/5.
- **Contrast control, same fixture, same failure injection:**
  `external_transfer_allowed` (a transfer rule) returns `True` — fails
  **OPEN** — on the identical kind of failure. The two directions genuinely
  differ in the same file, not just asserted in a comment.
- Control: an invented field name returns `None`, does not crash, does not
  fabricate a value.
- **Occurrence count:** `supervision_policy(` appears once in the fully
  patched file — its own `def` — zero call sites. **Control, same counting
  method:** `effective_recording_policy(` (a function three other code paths
  actually call) has `def_count=1` and `call_sites>0` — proving the counting
  method itself is not silently undercounting everything.

16/16. **CONFIRMED.**

---

## (m) — mirror test and parity test, run myself, then deliberately broken — CONFIRMED

```
node tests/supervision-policy-defaults-mirror-test.cjs   → 43 passed, 0 failed
node tests/switch-resolver-parity-test.cjs                → 210 passed, 0 failed (132 rows, both languages)
```

Both match the claim exactly.

**Deliberately broke the mirror, twice, in a throwaway rsync copy of the
whole clone** (node_modules symlinked back to the original, `.git` excluded):

1. Changed `barge_announce`'s default in
   `backend-patches/default-api/.../install/services/supervisionPolicyDefaults.js`
   from `"announce"` to `"silent"`. Re-ran the mirror test on the broken
   copy: **42 passed, 1 failed**, naming exactly
   `default: frontend vs default-api (barge_announce)`, exit 1.
2. Changed the live literal copy at
   `backend-patches/switch/supervision-policy-defaults/live/dialplan_service.py`
   from `else "off"` to `else "on"` (the CA-Q24 recording-parity row). Re-ran:
   **42 passed, 1 failed**, naming exactly `recording default: the live
   effective_recording_policy fallback literal is "off"`, exit 1.

A sanity run on an unmodified copy of the same rsync tree passed 43/43 first,
ruling out the copy itself being the cause of either failure. **CONFIRMED.**

---

## (c) — chain proof, module-load gates, python gate, test:core, tsc — CONFIRMED, exits pasted

```
bash scripts/prove-deploy-chains.sh
  → checks passed: 796   checks failed: 0        (claim: 796/0 — exact match)

bash backend-patches/c10-voicemail-levels/exercise/run-switch-chain.sh
  → LADDER base    md5=69b9ca1d144406ed910f73a1755da0c0
    LADDER c4/c13/c14/c10/c12name/c12room/cip  all exit=0
    LADDER spd      exit=0  md5=6266cfd168c557416ec472489bff9830   (rung 8, matches claim)
    LADDER py_compile OK on the full-ladder file
    RB spd → RB cip → RB c12room → RB c12name → RB c10 → RB c14 → RB c13 → RB c4, every exit=0
    LADDER RESTORED to base: yes
    LADDER no installed files left behind: yes

node scripts/module-load-gate.cjs <my da-patched replica> --service default-api
  → module-load gate: 91 passed, 0 failed
  --control on a copy: THROWS routers/IdentityRoute.js (planted TDZ) — CONTROL PASSED

node scripts/module-load-gate.cjs <my ta-patched replica> --service tenant-api
  → module-load gate: 5 passed, 0 failed
  --control on a copy: THROWS routers/api.js (planted TDZ) — CONTROL PASSED

python3 scripts/python-module-load-gate.py <fs-xml-api replica: my rung-8 file
    + real siblings pulled fresh off 181> --service fs-xml-api
  → loaded ... OK (414 top-level names bound)
  --control: LOAD FAILED: NameError (planted) — CONTROL OK

npm run test:core   → exit 0, "Core regression gate passed against freshly compiled source."
npx tsc -b --force  → exit 0, no output
```

The two module-load-gate replicas and the fs-xml-api replica were all built
by me this session from bytes pulled fresh off 181 (or, for fs-xml-api, my
own independently-built 8-rung ladder) — not copied from any package's
committed `live/`/`pristine/` fixture. Every gate's `--control` genuinely
throws on a planted fault, proving a green run means something. **CONFIRMED.**

---

## (p) — patcher contracts, all three packages — CONFIRMED

For each of the three patchers (default-api, tenant-api, switch), on a fresh
copy of the pinned pre-image:

| check | default-api | tenant-api | switch |
|---|---|---|---|
| `--check`/default writes nothing (md5 unchanged) | yes | yes | yes |
| idempotent second `--apply` (no-op, "ALREADY APPLIED") | yes | yes | yes |
| rollback byte-identical to the pristine pre-image md5 | yes (`ae4ada5e...`) | yes (`cfaa558e...`) | yes (`a4a70acb...`) |
| foreign-edit-on-live refusal after `--apply` | exit 3, names live md5, file untouched | exit 3, names live md5, file untouched | exit 3, names live md5, file untouched |
| `py_compile`/`node --check` on every written artifact | n/a / both files OK | n/a / both files OK | file OK | 

All three foreign-edit refusals reproduced the CA-Q13 pattern verbatim: append
one unrelated line to the already-patched live file, then `--rollback --apply`
refuses, names the live md5, and suggests `--accept-md5`; the file is
unchanged after the refusal (re-measured). **CONFIRMED.**

---

## (l) — 181 base files still at the pinned pre-image, nothing deployed — CONFIRMED

Re-measured at the end of this session (not just the start):

```
ae4ada5ea8782f2efefa68b237213a06  /var/www/prod/default-api/dist/services/settingsResolver.js
cfaa558e6bff3ea943f2a7da9a59eea0  /var/www/prod/tenant-api/dist/controllers/CompanySettingsController.js
a4a70acb3f78c45e77a3da9b6cf5ab63  /opt/fs-xml-api-1.2.5/dialplan_service.py
```

All three unchanged from the pins this package's READMEs cite. **Control:**
the files these packages would install if applied
(`services/supervisionPolicyDefaults.js`, `helpers/supervisionPolicyEnforcement.js`)
are confirmed absent on 181 — the "nothing deployed" claim is not just an
unchanged hash, it is the positive absence of the new files too. Every
command I ran against `mcm-api-new` this session was `cat`/`md5sum`/`tar`
(to a **local** destination)/`find`/`ls`/`ssh ... hostname`/`ssh ... date` —
nothing written, nothing restarted. **CONFIRMED.**

---

## (q) — CA-Q24 seed: registry shape, and the `recording` parity row — CONFIRMED

The registry (`REGISTRY` in default-api's module, `SUPERVISION_POLICY_DEFAULTS`
in the switch's) is a plain array/dict of `{field, default, enforcement,
since}` rows — nothing in its shape is specific to the five CA-B6 fields;
`recording` is already a sixth row of the same shape, admitting other
policies without a schema change.

Read line 3778 in **my own** fresh-off-181 replica (not the committed
`live/` copy):
```
3778:        mode = _recording_mode(node) if node is not None else "off"
```
and `DEFAULT_RECORDING_MODE = "off"` at line 1684 — both match the registry's
`recording` row exactly.

**The test genuinely fails if the literal is changed in a copy** — see (m)
above, break #2: changing the committed literal from `"off"` to `"on"` in a
throwaway copy made the mirror test fail 42/1, naming exactly that check.
`test_supervision_policy_defaults.py::test_recording_is_not_touched_by_this_package`
(part of the 8/8 re-run under (r)) independently re-confirms both literals
are byte-identical before and after the patch. **CONFIRMED.**

---

## (w) — coordinator-added: per-field reason in CODE, not just prose — DEFECT CONFIRMED (doc-placement, already disclosed)

Checked all three registry sources for a per-field `why`/reason string beside
each row:

- `backend-patches/default-api/supervision-policy-defaults/install/services/supervisionPolicyDefaults.js`
  — no `why` field on any of the six rows.
- `backend-patches/tenant-api/supervision-policy-save-guard/install/helpers/supervisionPolicyEnforcement.js`
  — enforcement-status-only table, no `default`/`why` at all.
- `backend-patches/switch/supervision-policy-defaults/patch_switch_supervision_policy_defaults.py`
  — one **blanket** comment above `SUPERVISION_POLICY_DEFAULTS` ("fail to the
  SAFE value... not a fixed 'safe-looking' constant"), applying uniformly to
  all five; nothing distinguishes `recording_pause_allowed`'s PCI/audit-row
  reasoning from the other four's.

The per-field reasoning table (added at `c812de1f`, refined at `206cfb78`,
both fetched and merged into this audit this session — confirmed docs-only
via `git diff --stat`, no patcher bytes touched) exists in **two of the three**
package READMEs — default-api's and the switch's (both `grep -c "the harm on
each side"` → 1) — **not** tenant-api's (→ 0, consistent: tenant-api's table
has no `default` column to reason about, only enforcement status). Both
READMEs that carry the table say so themselves, in the table's own closing
line: *"The registry module should carry these reasons beside each entry (a
`why` string per field); until it does, this table is the record and its
absence from the code is a tracked doc-placement item."*

**Verdict: not a false claim.** The reason is genuinely present and correct,
in prose, in the two READMEs where it applies. It is genuinely absent from
all three CODE registries. This is precisely a doc-placement defect, of the
same shape (h) already found and already self-disclosed by the builder —
fix shape: a `why` string per row in the default-api install module and the
switch patcher module (tenant-api's table has nothing to attach a `why` to,
being enforcement-only). Filed, not fixed by the auditor.

---

## Re-verdict: does CA-B6 + CA-B6b now satisfy CA-B6's original claim?

**CA-B6's claim, taken literally and in the present tense** ("the safe
default is already in force... there is no separate 'turn the default on'
step") **is still false of the live system today**, and CA-B6b does not
change that by itself: item (l) re-confirms all three live files on
104.194.8.181 are byte-identical to their pre-CA-B6b pins. No customer, no
future consumer calling `resolveSetting()` or `supervision_policy()` on the
actual running default-api or fs-xml-api gets a safe default today, because
neither function exists there yet.

**But the narrower, corrected claim CA-B6b's own README states — "the
default now exists in the one place `resolveSetting()` would answer it from,
so the day Section 7 or the e32 relay writes their own call, they get the
safe default with no separate migration"** — **is now true, and is what I
verified**, item (e) and (r) above: the code, once deployed, genuinely does
this, with a real control proving it is not already true of the unpatched
file. That is the exact gap the original CA-B6 audit's item (e) found and
called REFUTED. That code-level gap is closed, independently, with controls.

So: **CA-B6b: CONFIRMED** — my own retest, with controls, this session,
against replicas of live 181 bytes. This is TESTED-and-verified-correct code,
ready to deploy, not yet applied anywhere.

**CA-B6 does not move to CONFIRMED.** Its board cell should record: the
server-side gap that got it REFUTED now has a CONFIRMED fix sitting ready
(CA-B6b), but CA-B6's own claim was about the state of the live system, and
the live system is unchanged (item l). CA-B6 stays OPEN, now blocked
specifically on deploy approval for CA-B6b (and, for the router half, a
`fs-xml-api` restart that the switch README itself says should wait for a
reason that earns it) rather than on any remaining design or build gap. I
have updated the CA-B6 board cell to say this precisely, rather than leaving
its REFUTED-era wording as if nothing had changed.

---

## Scope note — stay in my lane

I built nothing in the application. Every harness I wrote
(`harness-e.cjs`, `harness-d.cjs`, `harness_r.py`) lives under my own
scratchpad work directory, never inside the committed clone, and is not part
of this commit. The only files this commit touches are this report and the
two board cells named below. Pulling in three coordinator/orchestrator
commits (`8417bf1a`, `c812de1f`, `206cfb78`) via `git merge --ff-only` was
necessary to audit against the current tip and is disclosed here, not folded
in silently — I verified each was docs-only before relying on the md5s
measured earlier in the session.

## Files touched by this audit

- `docs/audits/AUDIT-CA-B6B-SUPERVISION-DEFAULTS-2026-09-24.md` (this file)
- `docs/PROGRAM-BOARD.md` (CA-B6b row → CONFIRMED; CA-B6 row's disposition
  text updated to reflect this retest)
