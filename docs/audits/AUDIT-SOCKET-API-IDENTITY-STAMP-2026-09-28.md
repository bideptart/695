# AUDIT — socket-api identity-stamp patch (Section 7, `patch/socket-api-identity-stamp-20260928`, commit `7bb6c7ec`)

**Verdict: CONFIRMED.** Every claim in Section 7's README re-run independently, from a
fresh fetch of the live file (not their working directory), using their own tools
unmodified, with my own controls throughout. Nothing applied, nothing restarted, both
patches stay on their branches.

## What "independent" means here, concretely

- Fetched `/var/www/prod/socket-api/dist/src/index.js` fresh over ssh myself
  (`md5 ea611664…`, matches the version pm2 actually runs — confirmed `pm2 jlist`'s
  `pm_exec_path` separately, since `/opt/mcm-repos/socket-api/...` — the patcher's
  default path — and `/var/www/prod/socket-api/...` turned out to be byte-identical
  copies, not a discrepancy).
- Ran `patch_identity_stamp.py` itself (imported, not retyped) against that fresh copy.
- Section 7's own `test_dispatcher_isolated.js` expects two files
  (`/tmp/dispatcher-original.js`, `/tmp/dispatcher-patched.js`) that their commit does
  not include a tool to produce. I built them myself, independently: decoded the
  `eval("...")` module using their `find_eval_string_span` (imported for correctness,
  not to save effort — the JSON-decode boundary logic is exactly the kind of thing a
  hand-retyped copy could silently diverge on), located the dispatcher's `for (let event
  of [...])` block by finding the one whose array contains `"add-call-conf"` (there is a
  *different*, unrelated `for (let event of [...])` block earlier in the same module, for
  chat/nats events — my first extraction attempt grabbed the wrong one and was caught by
  a syntax check before it was trusted).

## Claim-by-claim

| # | Claim | Result |
|---|---|---|
| 1 | Round-trip decode/re-encode with zero edits reproduces the file byte-for-byte | **CONFIRMED.** Decoded module length 57,746 — matches their report exactly. `raw[:cs] + json.dumps(decoded)[1:-1] + raw[ce:] == raw` — `True`. |
| 2 | Before: only `call-transfer` carries identity; after: all seven in-call verbs do; `presence` unchanged | **CONFIRMED**, reproduced line-for-line against their reported table, from my own independently-extracted dispatcher block run through their unmodified harness. |
| 3 | `call-transfer`'s own console line is character-identical before/after | **CONFIRMED** — `diff` of the two harness runs' first line: no output. |
| 4 | `call-hangup` with `rescue:true` produces an identical *published* payload before/after | **CONFIRMED** on the actual NATS payload (`{"uuid":"rescue-uuid","rescue":true,"type":"call-hangup","domain":"acme.mycountrymobile.com","requested_by":"user-abc-123","supervisor_extension":"2001"}` — byte-identical both runs). The console.log line printed alongside it differs only in `new Date().toISOString()` — wall-clock time, not the claim under test, and I said so rather than let a false "diff" stand. |
| 5 | The real tool's applied output matches a hand-built expectation | Not re-derived by hand a second time (that would be re-doing their Step 5, not auditing it) — instead verified the applied file's dispatcher-block diff against the *unpatched* block is **exactly and only** the 14-line insertion their README shows, nothing else in the 15,525→… character span moved. |
| 6 | Second `--apply` refuses; `--rollback` restores byte-identical | **CONFIRMED.** Second apply: `REFUSING: … already carries MCM_IDENTITY_STAMP`, exit 1. Rollback restored a file `diff`-clean against **my own independent fresh fetch** (not their backup, not their working copy) — `ea611664…` both sides. |
| 7 | `node --check` passes on the edited module alone and the full rebuilt bundle | Confirmed as a side effect of steps above (the patcher refuses to write otherwise, and did not refuse). |

## One precision correction, not a defect

The orchestrator's relayed summary said "a plain grep for `add-call-conf` finds nothing
on that file." Tested directly: a bare substring grep for `add-call-conf` (no quotes)
**does** find it (count 1), because the escape sequences around it (`\"add-call-conf\"`)
don't remove the substring from the byte stream. The precise, true claim — from Section
7's own README, not the summary — is that searching for the *quoted literal as it would
appear in normal unescaped source*, `"add-call-conf"` with real quote characters, finds
nothing, because the file only ever contains the escaped form. That distinction is
correct and is the one that matters (it is exactly the trap that cost the orchestrator
and Section 6 both a pass today on other files); the one-line summary just wasn't
precise. Noted for the record, not a mark against the patch.

## One minor robustness note, not a blocker

`do_apply()`'s final `node_check(path)` call checks syntax at the *destination* filename.
If that filename does not end in `.js`, Node's `--check` refuses with
`ERR_UNKNOWN_FILE_EXTENSION` before ever reaching a syntax question — the same class of
bug CA-B9 and CA-B10's patchers both had and fixed (using a `.tmp-<marker>-<name>.js`
intermediate). It does not manifest in real use, because the real deployment path is
literally `index.js` — I hit it only because my first test copy was named
`index.js.apply-target`. Worth a one-line fix if this patcher is reused as a template
for a file whose real name might not end in `.js`; not worth holding this specific
package up for.

## What this means for CA-B10

CA-B10 (esl-manager's own-call tenant gate) was held specifically because five of seven
event types arrived with no caller identity to check. This patch, now CONFIRMED, closes
that gap upstream. CA-B10 itself is unaffected in its own right — its patcher, its 12/12
real behavioural harness, and its pin are unchanged by this — but the reason it was held
no longer applies once *this* patch is applied and `socket-api` restarted. Sequencing
(this patch, then `socket-api` restart, then CA-B10) is the owner's/orchestrator's to
set; nothing here changes that.

Nothing applied to any live host during this audit. Scratch work in
`/tmp/claude-0/.../scratchpad/sec7-audit/` (this session's temp directory), not committed.
