# AUDIT — CA-B4 (CA-Q13 live-file rollback check across the six sibling patchers)

Auditor retest, 24 September 2026. Fresh clone of `build/c1-guard-esl-recut-20260923-v2`
at tip `f231f3889bf9bc19b5ca8fbc43a92fc414706c7f` (verified `git rev-parse HEAD`; matches
`git ls-remote origin` before cloning). Clone:
`/tmp/claude-0/.../scratchpad/audit-b4`. Chain-proof work outside the clone:
`/tmp/claude-0/.../scratchpad/audit-b4-chainwork`. `../fsx-live` sibling replica present
and used where scripts expect it. `node_modules` a per-entry symlink farm (414 entries +
`.bin`) from `/home/ucaas/mycountrymobile-web/node_modules`. `../COMMON-RULES.md` and
`docs/audits/AUDIT-CA-B2-CALLER-ID-POLICY-2026-09-24.md` (item 7 + addendum) read first
for the reference semantics this family transplants. Every command below was run by the
auditor, in this session, against a fresh replica built from the committed
`live-bytes-181/20260923T1330Z` read, or against host `104.194.8.181` (alias
`mcm-api-new`) read-only (`cat`/`md5sum`/`stat`/`ls` only — verified no writes landed,
see §k). No sub-agents used.

**Overall verdict: CONFIRMED** for all six patchers' CA-Q13 rollback behaviour as
claimed, **with one defect found and disclosed** (c14's `--accept-md5` cannot carry two
different override values in one call, unlike c4/c13/c10 — see §c14-defect). This does
not compromise safety (every failure mode found is a safe refusal, nothing was
overwritten silently anywhere), but it does narrow what an operator can do with c14 in
one command on deploy day, and it was not disclosed in the claim.

---

## Method

For each patcher, a fresh replica was built by chaining the prior rungs (base →
c4 → c13 → c14 → c10 → c12-caller-id-name → c12-room-operators), matching the order
`run-switch-chain.sh` uses, then the patcher under test was applied and rolled back
through five scenarios with controls:

- **(a)** normal `--apply` → `--rollback`: byte-identical to the rung's pre-image, `cmp`.
- **(b)** foreign-edit the **live** file after apply, then `--rollback`: want exit 3,
  live md5 **and mtime** unchanged (both checked, not just md5), refusal text names the
  live md5 (`grep -c` for the exact hash in the output).
- **(c)** `--accept-md5 <live md5>`: want exit 0, byte-identical to the backup (`cmp`).
- **(d)** a further `--rollback`: want exit 0, **mtime unchanged** (not just a message
  string) — proves nothing was written, not just that the message claims so.
- **(e)** tampered backup (append a byte after `--apply`, before any foreign edit to the
  live file): want exit 3 — pre-existing check for c4/c13/c14/c10, and the **new**
  CA-Q13 check (which incidentally also catches this, since a tampered backup no longer
  predicts the live md5) for the two c12 patchers, which have no separate hash-pin check
  at all.

All six package's own bundled test suites were run directly (not read from a log), the
full ladder and `prove-deploy-chains.sh` were re-run by hand, and the diff between
`bb09683e` (the commit before CA-B4 started) and `f231f388` was read file by file.

---

## Per-patcher retest (a)–(e)

### c4-office-hours-resolved

```
(a) apply exit=0, rollback exit=0, md5 MATCH base 69b9ca1d..., byte-identical: YES
(b) foreign md5=9bb060c1... — rollback exit=3, md5 UNCHANGED, mtime UNCHANGED,
    refusal names 9bb060c1... (grep count 2)
(c) --accept-md5 <base> --accept-md5 <live> -> exit=0, MATCH backup, byte-identical: YES
(d) second rollback -> exit=0, mtime UNCHANGED, "already rolled back ... Nothing written."
(e) tampered backup -> exit=3, "ABORT: the backup is not the file this patch was
    written for"
```
**Note:** c4's own `EXPECTED_MD5S` pin is a hardcoded value from before the 23 Sep
re-cut, so a plain `--rollback` (no `--accept-md5`) against the committed
`live-bytes-181` base **also** refuses at the pre-existing phase-one check first — this
is the same behaviour verified against the real 181 backups in §l, not a bug in my
harness (my first pass hit this and I record the correction, per the verification
skill's rule to log a corrected run, not just the fixed conclusion).

**Verdict: CONFIRMED**, all five scenarios match the claim exactly.

### c13-open-closed-routing

```
(a) rollback md5 MATCH rung (bf9ddb87...)
(b) foreign md5=6920ad48... -> exit=3, md5+mtime unchanged, refusal names it (count 2)
(c) both accept-md5 -> exit=0, byte-identical to backup
(d) second rollback -> exit=0, mtime unchanged, "already rolled back"
(e) tampered backup -> exit=3, pre-existing phase-one check
```
**Verdict: CONFIRMED.**

### c14-switch-policy-parity

```
(a) rollback md5 MATCH rung (165470a7...)
(b) foreign md5=950f5c24... -> exit=3, md5+mtime unchanged, refusal names it (count 2)
(e) tampered backup -> exit=3, pre-existing phase-one check
```
(c) and (d) also pass **when only one override is needed at a time** — see the defect
note below; the combined scenario (both a re-cut phase-one pin AND a foreign-edited live
file, needing two different accept values in the SAME call) does not work for c14. This
is a real, reproducible gap, not a harness artifact — isolated cleanly in §c14-defect.

**Verdict: CONFIRMED for the claimed scenarios** (the claim never asserts c14 supports
combined dual-override in one call — only c10 makes that specific claim). **Defect found
and disclosed**, not covered by the claim: see below.

### c10-voicemail-levels group-mailbox

```
(a) rollback md5 MATCH rung (39e302a3...), module file removed: YES
(b) foreign md5=ebdeb85f... -> exit=3, md5+mtime unchanged, refusal names it (count 2)
(i) TWO DIFFERENT accept-md5 values in ONE call (phase-one 39e302a3... + CA-Q13
    ebdeb85f...) -> exit=0, byte-identical to backup. CONFIRMED, both honoured.
(i) CONTROL: a single value, when only one override is needed (no foreign edit) -> exit=0,
    correct restore. Confirms the multi-value path is additive, not a regression on the
    single-value case.
(d) second rollback -> exit=0, mtime unchanged, "already rolled back"
(e) tampered backup -> exit=3, pre-existing phase-one check
```
**Verdict: CONFIRMED**, including the multi-value `--accept-md5` claim (item i),
demonstrated with two different real hashes in one invocation, both honoured, plus a
working single-value control.

### fs-xml-api/c12-caller-id-name

```
(a) rollback md5 MATCH rung (66b01c61...)
(b) foreign md5=c06aed39... -> exit=3, md5+mtime unchanged, refusal names it (count 3)
(c) --accept-md5 <live> -> exit=0, byte-identical to backup
(d) second rollback -> exit=0, mtime unchanged, "already rolled back"
(e) tampered backup (correctly targeted at THIS package's own
    .bak-c12-caller-id-name-* file, not a sibling's) -> exit=3, the NEW CA-Q13 check
    catches it (there is no separate hash-pin check for this package, exactly as
    claimed) -- REFUSED: the live file is a3aa955c..., not the 9c4f0bb9... this patch
    produced from that backup
(j) never-patched, no backup at all -> exit=2 "nothing to roll back to"
(j) already-rolled-back, second rollback -> exit=0 (not the pre-fix wrongly-worded
    exit 3), "already rolled back: the live file is the backup"
```
My first pass at (e) globbed the wrong backup file (`bak-c10-group-mailbox-*` sorts
before `bak-c12-caller-id-name-*` alphabetically and both sit in the same directory from
rung construction) and wrongly showed exit 0 — a harness bug, corrected and re-run with
the right file targeted; recorded here per the skill's rule to disclose a corrected
check, not just the fixed conclusion.

**Verdict: CONFIRMED**, all five scenarios plus the ordering fix (j).

### fs-xml-api/c12-room-operators

```
(a) rollback md5 MATCH rung (a3aa955c...)
(b) foreign md5=be092aa7... -> exit=3, md5+mtime unchanged, refusal names it (count 3)
(c) --accept-md5 <live> -> exit=0, byte-identical to backup
(d) second rollback -> exit=0, mtime unchanged
(e) tampered backup (own file) -> exit=3, new CA-Q13 check catches it
(j) never-patched, no backup -> exit=2
(j) already-rolled-back, second rollback -> exit=0
(l-adjacent) apply+rollback+rollback again with a stale backup file sitting beside it
    (simulating "an old backup from a previous cycle is still on disk") -> still exit=0,
    "already rolled back", confirming the ordering fix holds outside the bare
    never-patched/already-rolled-back pair too
```
**Verdict: CONFIRMED**, all five scenarios plus the ordering fix (j).

---

## (f) Diff review — product edit unchanged

`git diff bb09683e..f231f388 -- <file>` read in full for all six patchers. In every
case the diff is additive only: a new `md5_of_text`/`patched_text` helper (or, for the
two c12 patchers, `patched_text` computing the predicted output inline), the new
`--accept-md5` argparse option where one did not exist (c12 pair), the new
`accept_md5_values()` scanner for c10, and the CA-Q13 block inside `rollback()`. **No
`EDITS`/`IMPORT_ANCHOR`/`CALL_ANCHOR`/`IMPORT_ADDITION`/`CALL_ADDITION` tuple, and no
anchor string, was touched in any of the six files.** The only non-patcher files in the
diff are six new `tests/test_rollback_contract.py`-shaped files (or the `test_
patcher_contract.py` 4c block for c14, or `group_mailbox_rollback_ca_q13_test.py` for
c10) and `docs/PROGRAM-BOARD.md`. `git diff --stat bb09683e..f231f388 --
backend-patches/default-api/` is **empty** — CA-B3's lane was not touched.

**Verdict: CONFIRMED.** No product/dialplan edit changed; the fix is rollback-path only.

## (g) Per-package test counts

Run directly, not read from a log:

| Package | Command | Result |
|---|---|---|
| c4 | `tests/test_rollback_contract.py` | 15 passed, 0 failed, exit 0 |
| c13 | `tests/test_rollback_contract.py` | 18 passed, 0 failed, exit 0 |
| c14 | `test_patcher_contract.py` | 36 passed, 0 failed, exit 0 |
| c10 group-mailbox | `tests/group_mailbox_rollback_ca_q13_test.py` | 19 passed, 0 failed, exit 0 |
| c12-caller-id-name | `tests/test_rollback_contract.py` | 19 passed, 0 failed, exit 0 |
| c12-room-operators | `tests/test_rollback_contract.py` | 19 passed, 0 failed, exit 0 |

15/18/36/19/19/19 — **matches the claim exactly.**

`npm run test:core`: exit 0 (phone-panel-nonblocking 30/0, phone-wrapup-notes-route
9/0, phone-socket-control-confirmation 14/0, plus the 16-test core suite, all passing).

`py_compile` on all six patcher files, standalone: all six OK.

Secrets scan (`grep -rniE "secret|password|api[_-]?key|token|bearer|-----BEGIN"`) over
all six changed patcher files: **zero hits.** Control: the same pattern finds
`PRIVATE_CALL_SECRET` elsewhere in `backend-patches/` immediately (e.g.
`c10-voicemail-levels/live/routers_mediaRoute.js`,
`default-api/patch_tenant_client_auth_header.py`) — the grep mechanism works; the zero
inside the six changed files is a real absence.

**Verdict: CONFIRMED.**

## (h) Ladder and chain-proof, run myself

`run-switch-chain.sh` (fresh run, `TMPDIR`/`MCM_REPO` pointed outside the clone): exit
0. Rung md5s: base `69b9ca1d144406ed910f73a1755da0c0` → c4 `bf9ddb87...` → c13
`165470a7...` → c14 `39e302a3...` → c10 `66b01c61...` → c12name `a3aa955c...` → c12room
`17ebc912...` → cip `a4a70acb3f78c45e77a3da9b6cf5ab63`, `py_compile OK on the
full-ladder file`, exact-reverse rollback lands back on `69b9ca1d...`, "LADDER RESTORED
to base: yes", "LADDER no installed files left behind: yes" — **matches the claim's
7-rung + exact-reverse-to-`69b9ca1d144406ed910f73a1755da0c0` claim exactly.**

`scripts/prove-deploy-chains.sh <workdir-outside-clone>`: exit 0, **752 checks passed, 0
failed** — matches the claim exactly. (No missing `node_modules/.bin` symlink problem
was hit in this session's farm; it was built as a full per-entry farm including `.bin`
from the start.)

**Verdict: CONFIRMED, MEASURED** (not read from a builder log).

## (i) c10 multi-value `--accept-md5`

Demonstrated above under c10 §(b)/(i): two genuinely different hashes
(`39e302a3...` for the phase-one backup pin, `ebdeb85f...` for the CA-Q13 live check),
passed as `--accept-md5 X --accept-md5 Y` in one invocation, **both honoured** — exit 0,
byte-identical restore to the backup. A control run with only one `--accept-md5` (no
foreign edit, only the phase-one override needed) also succeeds — the multi-value path
does not break the single-value case.

**Verdict: CONFIRMED.**

## (j) c12 pair: ordering fix, "never patched" vs "already rolled back"

For both c12-caller-id-name and c12-room-operators:
- **Never patched, no backup at all:** `--rollback` → exit 2, "nothing to roll back to:
  no backup of this patch beside ...". This is the pre-existing `newest_backup()` check,
  unaffected by the reorder — confirmed still fires correctly.
- **Already rolled back** (apply, then rollback once, then rollback again): second
  rollback → **exit 0**, "already rolled back: the live file is the backup...". Before
  this fix this would have hit the "no marker" guard and returned the wrongly-worded
  exit 3 (per the claim's own description of the bug being fixed) — the reorder (CA-Q13
  live==backup check now runs **before** the marker check, confirmed by reading the diff
  in §f) is what makes this exit 0 instead.

**Verdict: CONFIRMED** for both c12 patchers — the two states are now distinguished
correctly.

## (k) 181 read-only confirmation

```
ssh mcm-api-new "hostname -I; md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py; \
  stat -c '%s bytes / %y' ...dialplan_service.py"
```
`104.194.8.181` · md5 `a4a70acb3f78c45e77a3da9b6cf5ab63` · 351,806 bytes · mtime
`2026-09-24 07:18:13.482913733 +0000` — **matches the claim exactly**, and matches
rung 7 of the ladder above and CA-B2's DEPLOYED entry, i.e. this is the same live state
as before CA-B4 started; unchanged by this audit or the builder's work. **Control:** `md5sum
... | grep -q deadbeef...` returns no match on the same command shape — the check
mechanism works, the real hash matching is not a broken comparison.

Re-checked again at the **end** of this session, after every fetch below: identical md5
and identical mtime — nothing on 181 was modified during this audit. Only `cat`/`md5sum`/
`stat`/`ls` were run against 181 throughout.

**Verdict: CONFIRMED.** Read-only respected; live router untouched by CA-B4 and by this
audit.

## (l) Stale phase-one pin vs the REAL 181 backups

Fetched (read-only `cat`, no writes) the live router and all six sibling `.bak-*` files
from 181 into local scratch files, then ran each of the six patchers against **local
copies only**. The real backups on 181 exactly match this session's own ladder replica
md5-for-md5 (base `69b9ca1d...` through `cip` output `a4a70acb...`), confirming 181's
live router really has had all seven hops applied for real, in order.

For **all six** patchers (the claim explicitly says "verified for c4 and c14"; I
additionally ran it for c13, c10-group-mailbox, c12-caller-id-name and
c12-room-operators, since the claim asserts the phase-one-stale-pin behaviour for c13
and c10 too without saying it was checked against the real 181 files):

1. `--rollback` with **no override** against the real live router + real own backup →
   **c4, c13, c14, c10-group-mailbox** each refuse at their **own pre-existing
   phase-one hash pin** first (their `EXPECTED_MD5S`/`KNOWN_MD5` is a value from before
   the 23 Sep re-cut, stale relative to what's really on 181 today). Exit 3, live file
   untouched. This is exactly `run-switch-chain.sh`'s own documented "ON DEPLOY DAY THE
   PINS ARE RE-CUT" comment — **documented behaviour, not a defect.**
2. Re-running with `--accept-md5 <real backup md5>` (the operator's normal re-cut step)
   lets phase-one pass, and the **new CA-Q13 check** then correctly refuses too — every
   one of the four names the real live md5 `a4a70acb3f78c45e77a3da9b6cf5ab63` in its
   refusal text, live file unchanged.
3. **c12-room-operators**, which the claim describes in the most detail: rolling back
   the real live router using its own real backup (`a3aa955c...`, c12-caller-id-name's
   output) — it computes `17ebc912...` as what it would itself have produced, sees the
   live file is `a4a70acb...` instead, and refuses exit 3 naming `a4a70acb...` — **the
   claim's wording is exact, reproduced verbatim in my own run.**
4. **c12-caller-id-name**, same pattern: its real backup (`66b01c61...`, c10's output)
   predicts `a3aa955c...`, sees `a4a70acb...`, refuses exit 3 naming it.

**Verdict: CONFIRMED for all six patchers** (broader than the claim's "verified for c4
and c14" — I additionally confirmed c13 and c10-group-mailbox against the real backups,
and both c12 patchers as the claim describes in detail). This is the documented
re-cut-on-deploy-day behaviour, not a defect: at no point did any of the six write to
181, and every refusal correctly protected caller-id-policy's further-down-the-chain
work from being silently destroyed.

---

## Defect found: c14's `--accept-md5` cannot carry two different values in one call

Not covered by the claim, found during the retest. c4, c13 and c10 (post-CA-B4) all
accept **multiple** `--accept-md5` occurrences in a single invocation — c4/c13 via a
pre-existing `accepted_md5s(argv)` raw-argv scanner (unrelated to this patch, already
there before `bb09683e`), c10 via the new `accept_md5_values()` this commit adds
specifically because "phase-one (stale backup pin) and CA-Q13 (live file) can each need
a different hash" (the claim's own words). **c14 uses a single-value `argparse`
`dest="accept_md5"`** (last-occurrence-wins, confirmed directly:
`argparse` with two `--accept-md5` flags keeps only the second), and that **same** one
value is used for both c14's phase-one `KNOWN_GOOD_MD5S` check and its CA-Q13 live-file
check.

Isolated cleanly: built a replica where c14 was applied on a re-cut base (so its
phase-one backup pin is stale) and something was applied on top afterward (so the live
file, from c14's rollback's point of view, is also not what CA-Q13 alone would predict)
— exactly the situation §l shows really exists on 181 today, for real, for this exact
patcher. In that state:

- `--accept-md5 <phase-one value>` alone → exit 3, CA-Q13 refuses (needed the live
  value instead).
- `--accept-md5 <live value>` alone → exit 3, phase-one refuses (needed the backup
  value instead).
- `--accept-md5 <phase-one value> --accept-md5 <live value>` (both, in one call) → exit
  3, phase-one refuses — argparse silently kept only the **last** value, so the first
  was never seen for phase-one at all.

The live file is untouched in all three attempts (this is a safe failure, not a data-
loss risk), but **there is no single command that rolls c14 back in this state.** An
operator hitting this on deploy day would have to manually verify and re-cut c14's
`KNOWN_MD5` constant in the file, or apply the two overrides across two edits of the
running command, neither of which the tool documents. This is the same two-different-
hashes problem the claim identified and fixed for c10; c14 was left with the pre-
existing single-value limitation. It should be filed as a follow-up (`accept_md5_values()`-
style multi-value support for c14, matching c10), not blocking this audit's verdict on
the six CA-Q13 checks actually claimed, since the claim never asserts c14 supports this
combined case — but it is exactly the kind of gap the audit loop exists to surface
before it is discovered live.

**I did not fix this** — flagging only, per the auditor's lane.

---

## Freshness

Cutoff for this audit: **24 September 2026, this session.** Every verdict above came
from a command run by the auditor, in this session, against a fresh replica built from
the committed base, or against `104.194.8.181` read-only. Nothing here was taken from
the builder's board text or commit messages on trust — including the parts that turned
out to match exactly.

## Summary table

| # | Check | Verdict |
|---|---|---|
| a–e (c4) | apply/rollback, foreign-edit refusal, accept-md5 override, idempotent no-op, tampered-backup refusal | CONFIRMED |
| a–e (c13) | same five scenarios | CONFIRMED |
| a–e (c14) | same five scenarios, single-override cases only | CONFIRMED (see defect below for the combined case) |
| a–e (c10) | same five scenarios | CONFIRMED |
| a–e (c12-caller-id-name) | same five scenarios | CONFIRMED (one harness bug on first pass, corrected) |
| a–e (c12-room-operators) | same five scenarios | CONFIRMED |
| f | Product/dialplan edit unchanged in all six diffs; CA-B3 lane untouched | CONFIRMED |
| g | 15/18/36/19/19/19 package tests + test:core + py_compile + secrets scan | CONFIRMED |
| h | Ladder (rung 7 = `a4a70acb...`) + prove-deploy-chains (752/0), run myself | CONFIRMED, MEASURED |
| i | c10 multi-value `--accept-md5`, two different hashes honoured + single-value control | CONFIRMED |
| j | c12 pair: never-patched vs already-rolled-back correctly distinguished | CONFIRMED |
| k | 181 read-only, live router unchanged at `a4a70acb...`, with control | CONFIRMED |
| l | Stale phase-one pin vs REAL 181 backups, all six patchers (broader than claimed) | CONFIRMED |
| — | c14 cannot combine two different `--accept-md5` overrides in one call | **DEFECT — disclosed, not blocking** |

**Overall: CONFIRMED**, with the c14 multi-value gap recorded as a disclosed defect, not
a blocker to this patcher family's CA-Q13 fix. Nothing applied to 181 by this audit;
181's live router remains exactly where CA-B2/CA-B3's own deploy left it,
`a4a70acb3f78c45e77a3da9b6cf5ab63`, mtime `2026-09-24 07:18:13 UTC`, verified unchanged
at both the start and the end of this session.
