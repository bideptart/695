# AUDIT — CA-B2 caller-ID policy enforcement (`switch/caller-id-policy`)

Auditor retest, 24 September 2026. Fresh clone of `build/c1-guard-esl-recut-20260923-v2`
at tip `c90be1022235d51a68699647ff1313f2fd715704` (verified `git rev-parse HEAD`).
Clone: `/tmp/claude-0/.../scratchpad/audit-b2`. All commands below were run by
the auditor, in this session, against the live target or a fresh replica of
it — none are taken from the builder's report.

**Overall verdict: CONFIRMED**, with one finding recorded honestly below
(item 7) that narrows, but does not overturn, the rollback safety claim.

---

## 1. The live router read (host: 104.194.8.181, alias `mcm-api-new`)

```
ssh mcm-api-new "hostname -I; md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py; \
  stat -c '%s bytes / %y' /opt/fs-xml-api-1.2.5/dialplan_service.py; \
  pgrep -f dialplan_service.py | xargs -r ps -o pid,lstart,cmd -p"
```
Result: `104.194.8.181` · md5 `17ebc9121fc1a6817864fb111f89fbb5` · 345,992 bytes ·
mtime 2026-09-23 14:12:40 UTC · pid 4052165, `lstart` Wed Sep 23 14:13:18 2026 —
**18 seconds after the file**, so the running process serves these exact bytes.

**Control:** the same command with a wrong hash string
(`grep -q deadbeef...`) returns no match; the real hash matches. Zero means
absence, not a broken check.

**Verdict: CONFIRMED.** Read-only throughout (`hostname`, `md5sum`, `stat`,
`pgrep`/`ps`); nothing written, restarted or left on 181.

## 2. The 7-rung ladder, rung-7 md5 `a4a70acb`

Ran `backend-patches/c10-voicemail-levels/exercise/run-switch-chain.sh` myself
(`MCM_REPO` pointed at the fresh clone, `TMPDIR` outside it) — not the
builder's log, a fresh execution:

```
LADDER base    md5=69b9ca1d144406ed910f73a1755da0c0
LADDER c4      exit=0  md5=bf9ddb871fb049181b7df631a59bf788
LADDER c13     exit=0  md5=165470a717e65155eba650f839153e5b
LADDER c14     exit=0  md5=39e302a36d06c276309f4bce43464de5
LADDER c10     exit=0  md5=66b01c614799065be3bc5e003bb4b804
LADDER c12name exit=0  md5=a3aa955c3efbe4cc899db741f6889307
LADDER c12room exit=0  md5=17ebc9121fc1a6817864fb111f89fbb5   <- matches item 1
LADDER cip     exit=0  md5=a4a70acb3f78c45e77a3da9b6cf5ab63   <- claimed output
LADDER py_compile OK on the full-ladder file
...
LADDER RESTORED to base: yes
LADDER no installed files left behind: yes
```
Full script exit code: `0`. I separately reran §5a of
`scripts/prove-deploy-chains.sh` by hand (fresh replica + `../fsx-live`
siblings, all 7 patchers applied in order, then
`scripts/python-module-load-gate.py --service fs-xml-api`): `loaded ... OK
(412 top-level names bound)`, exit 0; the `--control` run (planted
`NameError`) correctly **failed to load** while `py_compile` on the same
planted file still passed — proving the gate catches what `py_compile` alone
cannot.

**Verdict: CONFIRMED, MEASURED** (not merely re-read from a builder log).

## 3. Does the check run for every outbound user call path?

`grep -n "site_caller_id_rule(\|site_caller_id_actions("
backend-patches/switch/caller-id-policy/live/dialplan_service.py` (the rung-6
base, 7,682 lines) returns **exactly one call site** for each, both at lines
4978–4987, inside `build_user_dialplan`'s PSTN outbound leg — the exact
anchor `OLD_2`/`NEW_2` patch. There is no second, unpatched call to either
function anywhere in the file.

The three sites the brief named (~576, ~598, ~4778/4809) were checked
individually:
- **576, 598** are `effective_caller_id_name` sets *inside*
  `site_caller_id_actions` itself (the CUSTOM and BLANK branches) — not a
  second call site, the body of the one function this patch wraps.
- **4778/4809, and a third at 4867** are `effective_caller_id_number=caller_ext`
  sets in `build_user_dialplan`'s **internal** branches (colleague-to-colleague
  transfer/ring, and room-phone ringing) — they present the caller's own
  *extension*, never a DID, and never reach a PSTN leg, so "hidden caller ID"
  and "office/group DID" have no meaning there. Confirmed by reading both
  branches in full (lines 4714–4874 of the base file).

I also grepped `outbound_dialstring(` (the function that actually bridges to
the carrier): two callers only — the patched outbound leg in
`build_user_dialplan`, and `build_inbound_dialplan`'s PHONE-forward branch
(forwarding an **inbound company DID to an outside number**, caller ID fixed
to the dialled DID itself — never a personal presentation choice, so the
policy does not apply there by construction).

**Verdict: CONFIRMED.** One enforcement site exists in the router; it is the
one this patch modifies. No bypass path found.

## 4. The fallback when `users.caller_id` is empty

Traced, not assumed. In `caller_id_policy_gate`, the office/group check reads
`is_office_or_group = bool(own_did) and caller_id != own_did and
company_owns_did(...)` — an empty `own_did` short-circuits the check off
(matches the README). For the hidden/BLANK branch, dropping the rule in
enforce mode calls `site_caller_id_actions(None, caller_id, ...)`, whose body
(`if not rule: return [], caller_id`) returns `caller_id` **unchanged** — and
that value was resolved earlier in `build_user_dialplan` at line 4574
(`user.get("caller_id") or get_caller_did(company_uuid) or caller_ext`), then
further resolved by `display_number_caller_id` (line 4976) before the gate
ever runs. An empty personal DID therefore falls through to the **company
main number**, never an empty string. Confirmed independently by lifting the
real function (see item 5) and calling it with `own_did=None`.

**Verdict: CONFIRMED.** No empty-From defect.

## 5. Report vs enforce, and fail-open on an unreadable section

Ran the builder's own test suite first, myself, from the clone:
```
python3 backend-patches/switch/caller-id-policy/tests/test_caller_id_policy.py
  -> caller-id-policy tests: 35 passed, 0 failed   (exit 0)
python3 backend-patches/switch/caller-id-policy/tests/test_patcher_contract.py
  -> caller-id-policy patcher contract: 29 passed, 0 failed   (exit 0)
```
35 + 29 = 64, matching the claim exactly.

Then wrote an **independent** script (not copied from the package) using the
same `tools/lift.py` technique to lift `caller_id_policy_gate` out of the
patched file and call it directly:
- report mode: original number returned unchanged, `info`-level "would have
  replaced" logged.
- enforce mode: replacement (own DID) returned, `warn`-level refusal logged.
- `company_section` monkey-patched to `raise RuntimeError("mongo down")`,
  tested in **both** modes: original number returned in both — fail-open
  confirmed both ways, not just claimed.

All 6 independent assertions passed.

**Verdict: CONFIRMED**, with the real function, independently exercised.

## 6. Emergency allowlist, with a control

Same independent script. `911` as destination, both flags disallowed,
enforce mode: the BLANK rule and the caller_id both came back **untouched**,
and **nothing was logged** — `is_emergency_destination` short-circuits the
gate before either check runs. Control: `9115551234` (a real 10-digit number
that merely starts with "911") under the identical conditions **is not**
treated as emergency — the BLANK rule is dropped and the caller_id is
swapped, exactly like any other refused call. (First pass of my own script
had a bug — I forgot to set `allow_hidden=False` in one helper and got a
false "FAIL"; re-run with the bug fixed reproduced the correct behaviour.
Recorded here per the skill's rule to correct my own reasoning, not just the
conclusion.)

**Verdict: CONFIRMED.**

## 7. Rollback

Ran myself, root clone untouched:
- `--apply` then `--rollback` on a fresh copy of `live/dialplan_service.py`:
  restored md5 `17ebc9121fc1a6817864fb111f89fbb5`, **byte-identical** to the
  pinned rung-6 output. Exit 0.
- **Tampered BACKUP** (append a comment to the `.bak-caller-id-policy-*`
  file, matching exactly what `tests/test_patcher_contract.py` itself
  checks): `--rollback` refuses, **exit 3**, "that backup's md5 is not one
  this patcher replaced", live file left untouched at its patched md5.
  **CONFIRMED.**
- **A second scenario the brief's wording also covers** — a foreign edit
  made directly to the *already-patched live router file* (not the backup):
  I appended an unrelated comment to the live, patched file and ran
  `--rollback`. **It did NOT refuse.** It silently overwrote the foreign
  edit with the backup's bytes and exited **0**. This is not a broken
  promise — the README and the contract tests only ever claim the *backup*
  is md5-verified before a byte moves, never the live file's current state —
  and the same design exists in `c10-voicemail-levels`'s own
  `patch_fs_xml_api_group_mailbox.py::rollback()` (checked directly,
  identical pattern), so this is a pre-existing, systemic property of the
  whole patcher family, not a regression introduced by this package. It is
  still worth recording plainly: **`--rollback` on this router-ladder family
  will silently discard any edit made to the live file since the last
  `--apply` of that specific patch, with no warning**, if the backup itself
  is intact.

**Verdict: CONFIRMED for what the package actually claims** (byte-identical
restore; refuses a tampered backup). **NOT PROVABLE / does not hold** for
the stronger reading ("any foreign edit near a rollback is caught") — that
protection does not exist here or in its siblings, and is worth a line in
COMMON-RULES for future patcher work.

## 8. Idempotence

Independently, outside the bundled tests: applied once (md5 → `a4a70acb...`,
1 backup), applied a second time — exit 0, md5 unchanged, backup count still
1. `test_patcher_contract.py` check 3 confirms the same on its own replica.

**Verdict: CONFIRMED.**

## 9. 64 tests + py_compile

35 + 29 = 64, all exit 0 (item 5 above; commands and output shown there).
`py_compile` confirmed three ways: inside the patcher's own `--check`/`--apply`
path, in `run-switch-chain.sh`'s "py_compile OK on the full-ladder file", and
subsumed by the real-import `python-module-load-gate.py` run in item 2, which
is strictly stronger than `py_compile` (it also catches load-time
`NameError`s `py_compile` cannot see, proven by the `--control` run).

**Verdict: CONFIRMED.**

## 10. Secrets

```
grep -rniE "secret|password|api[_-]?key|token|bearer|-----BEGIN" \
  backend-patches/switch/caller-id-policy/
```
Hits only inside `live/dialplan_service.py` (the checked-in read-only
reference copy of the *whole* router): `ESL_PASSWORD`, `DB_CONFIG["password"]`
— pre-existing, env/DSN-derived identifiers, not literal secret values, and
confirmed **not referenced anywhere in `patch_caller_id_policy.py`'s own
anchors** (`grep` for both names in the patcher: zero hits). The patcher
script, `tools/`, `tests/` and `README.md` all return zero hits.

**Control:** the same grep pattern, run over `backend-patches/` generally,
finds `PRIVATE_CALL_SECRET` in two other packages immediately — the search
mechanism works; the zero inside `caller-id-policy/` is a real absence.

**Verdict: CONFIRMED clean.**

---

## Ancillary observation (not one of the 10 retest items; scope drift disclosed)

While checking the "zero readers" framing in the README/CA-Q10 finding, I
grepped the frontend for `allow_office_or_group_number` /`allow_hidden`
outside the settings page. `allow_hidden` indeed has no other reader.
**`allow_office_or_group_number` has one**: `src/hooks/use-group-caller-id-options.ts`
(pre-existing since 9 Sep 2026, `git log`, unrelated to this branch), which
gates whether the dialpad's caller-ID picker *offers* shared/group numbers at
all. This is a UI convenience gate, not a security boundary — it does not
change the audit verdict, since the switch-side check is exactly what stops
someone bypassing that picker. It does mean the README's line "The settings
page is their only reader and writer" slightly overstates the finding for
one of the two flags; worth a one-line correction, not a blocker. **I made no
edit to that file or to the README — flagging only.**

---

## Freshness

Cutoff for this audit: **24 September 2026, this session.** Every verdict
above was produced by a command I ran myself in this session, against host
104.194.8.181 (item 1) or a fresh replica built from the committed
`live/dialplan_service.py` and `../fsx-live` siblings (items 2–10). Nothing
here was taken from the builder's README or PROGRAM-BOARD claims on trust.

## Summary table

| # | Check | Verdict |
|---|---|---|
| 1 | Live router md5/process, with control | CONFIRMED |
| 2 | 7-rung ladder measured, rung 7 = `a4a70acb` | CONFIRMED (MEASURED) |
| 3 | Single enforcement site, no bypass | CONFIRMED |
| 4 | Empty `users.caller_id` fallback | CONFIRMED (company default, not empty) |
| 5 | Report vs enforce vs fail-open, real function | CONFIRMED |
| 6 | Emergency allowlist + "9111"-shape control | CONFIRMED |
| 7 | Rollback byte-identical + tampered-backup refusal | CONFIRMED (claimed scope only — see note) |
| 8 | Idempotence | CONFIRMED |
| 9 | 64 tests + py_compile / module-load gate | CONFIRMED |
| 10 | No secrets, with control | CONFIRMED |

**Overall: CONFIRMED.** Nothing applied to 181; report mode changes nothing
until `CALLER_ID_POLICY_ENFORCE=enforce` is set, which remains a deploy-day
decision for the owner, unchanged by this audit.

---

## Addendum — CA-Q13 fix, retested 24 September 2026

Re-audit of **one commit only**, per the coordinator's request: `55300f17`
on `build/c1-guard-esl-recut-20260923-v2` — `patch_caller_id_policy.py`'s
`rollback()` now closes the gap item 7 above recorded (a foreign edit to the
already-patched *live* file, not the backup, was previously overwritten
silently). Rest of CA-B2 stands on the report above; this addendum covers
only the delta.

**What changed** (read from the diff, then exercised, not assumed): after the
existing backup-md5 check, `rollback()` now (a) exits 0 and writes nothing if
the live file already equals the backup; (b) recomputes the md5 this patcher
would itself have produced from that backup — `patched_text(read(newest))`,
the same function `--apply` uses — and **refuses, exit 3**, naming the live
md5, if the live file is neither that expected value nor the value named by
`--accept-md5`; (c) `--accept-md5 <live md5>` is the deliberate override.

### Retest, fresh pull of `55300f17`, my own script (not the builder's test file)

All run from `/tmp/claude-0/.../scratchpad/audit-b2` after `git pull --rebase`,
against fresh replicas of `backend-patches/switch/caller-id-policy/live/dialplan_service.py`:

1. **Foreign-edit the live file after `--apply`, then `--rollback`:**
   appended an unrelated comment directly to the already-patched file
   (exactly the scenario item 7 flagged). Result: `REFUSING: the live file is
   71f663bb..., not the a4a70acb... this patch produced from that backup` —
   **exit 3**. Live md5 checked before and after: **unchanged**
   (`71f663bb...` both times). The refusal message **names the live md5**
   (`71f663bbf32cc548de84cdbd38f3a91b` appears in stdout). **CONFIRMED —
   the gap from item 7 is closed.**
2. **`--accept-md5 <live md5>` as the override:** re-ran `--rollback
   --accept-md5 71f663bb...` — **exit 0**, restored file md5
   `17ebc9121fc1a6817864fb111f89fbb5`, **byte-identical** to the backup.
   **CONFIRMED.**
3. **Second `--rollback`:** exit 0, "already rolled back... Nothing
   written." Verified behaviourally, not just by the message text: compared
   file **mtime** immediately before and after a further `--rollback` call
   (`stat -c '%Y'`) — identical to the second, confirming no write actually
   occurred. **CONFIRMED.**
4. **Original tampered-backup refusal, regression check:** fresh replica,
   `--apply`, appended a comment to the `.bak-caller-id-policy-*` file
   itself, ran `--rollback` — still refuses, **exit 3**, same message shape
   as before this fix. **CONFIRMED, no regression.**
5. **Normal `--apply` → `--rollback` path, regression check:** fresh
   replica, no foreign edit anywhere — restores to
   `17ebc9121fc1a6817864fb111f89fbb5`, **byte-identical**, exit 0.
   **CONFIRMED, no regression.**
6. **Full ladder:** reran `run-switch-chain.sh` myself end to end — rung 7
   still lands on `a4a70acb3f78c45e77a3da9b6cf5ab63`, exact-reverse rollback
   (which itself calls `caller-id-policy --rollback --accept-md5 <pre-cip
   md5>` with no foreign edit present) still lands back on base
   `69b9ca1d...` byte for byte, **`LADDER RESTORED to base: yes`, no files
   left behind**, script exit 0. The new live-file check does not interfere
   with the ladder's own forward/rollback pinning because, with no foreign
   edit, the live md5 always equals what `patched_text` would recompute.
   **CONFIRMED, no regression.**
7. **`py_compile`:** standalone `python3 -m py_compile` on a currently
   rolled-back-and-reapplied replica: exit 0. Also proven inside the ladder
   run ("`LADDER py_compile OK on the full-ladder file`").
   **CONFIRMED.**
8. **Builder's own updated suite, run myself:** `test_patcher_contract.py` →
   **37 passed, 0 failed**, exit 0 (29 + the new 4c group's 8 checks —
   matches the commit's "37/0" claim exactly). `test_caller_id_policy.py`
   unaffected: 35 passed, 0 failed, exit 0.

### Addendum verdict

**CONFIRMED.** CA-Q13 is fixed as claimed. The specific gap this audit
originally raised in item 7 — a foreign edit to the live, already-patched
router surviving `--rollback` undetected — no longer exists: it is now
refused with exit 3, naming the live md5, with a named, deliberate
`--accept-md5` override, and a verified no-op on a clean second rollback.
No regression found in the backup-tamper path, the normal rollback path, the
full ladder, or the test/compile gates. Nothing applied to 181; this remains
a local-replica retest only, per the same read-only rule as the rest of this
audit.
