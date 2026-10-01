# Queue-failover fix 3 of 3 — "hold callers when no one is on duty" (CA-Q39 fault 3)

**TESTED. NOT APPLIED. NOT AUTHORIZED.** Host `104.131.68.96`,
`/etc/freeswitch/scripts/callcenter-queue.lua`.

## The bug

The admin screen's "Hold callers when no one is on duty" setting is sent on
every queue call (`queue_media.py`'s `HOLD_NO_AGENT_VARIABLE`,
`cc_hold_when_no_agent`, `"1"`=hold/`"0"`=exit-immediately) and never read —
`grep -c cc_hold_when_no_agent` on the live file is 0. Separately, the
fs-callcenter API response already carries `"on_duty": <count>` on every poll,
also discarded. A caller in a queue where everyone is off duty is held and
polled for the queue's full timeout regardless of the admin's setting, then
reaches the ordinary timeout exit anyway — the setting changes nothing.

## The fix mirrors the existing timeout branch exactly

Two reads (matching how every other `cc_` variable, and the sibling
`queue_exit_destination`/`told_timeout` fields, are already read in this
exact file) and one new check in the poll loop that — on catching
`on_duty == 0` with the admin's setting turned off — does exactly what the
timeout branch three lines below it already does:
`stop_wait_media()`, `publish_event("member-queue-timeout", ...)`,
`take_queue_exit()`. Nothing about the exit mechanism is new; only *when* it
fires changes, and only when the admin explicitly turned "hold" off — the
default stays "hold," today's behaviour, unchanged.

## Security review

Does this change what a caller can reach, or let a call exit to a
destination the tenant did not configure? No. The destination is
`queue_exit_destination`, the same field the existing timeout branch already
uses, validated by that branch's own unchanged logic. This patch only
changes the *timing* of a call to the same `take_queue_exit()` every path
already uses — no new destination type, no new external input, no new trust
boundary.

## Restart

None — same file, same `lua.conf.xml` finding as the voicemail-path patch.

## Proven so far

- Full apply ladder (check/apply/idempotent/rollback, `luac -p`) on scratch
  copies — 4 anchors, all found exactly once, byte-exact rollback.
- **Standalone logic test**, `tests/hold-no-agent-logic.test.lua`, 13/13 —
  the small algorithm this patch inserts, verbatim, against every input
  shape the real file can produce: the variable absent/garbage/explicit
  `"0"`/`"1"`, `on_duty` absent/zero/positive/string-typed, and the actual
  decision for every real `(hold, on_duty)` combination, including the
  fail-safe case (`on_duty` still unknown → does not exit early, falls
  through to the existing timeout path rather than guessing).
- **Not built as a full script-level behavioural harness**, stated plainly
  rather than glossed over: the enclosing function
  (`wait_for_agents_with_moh`) has a large surface of unrelated external
  dependencies — live HTTP polling of `:9006`, FreeSWITCH session/media
  state, MOH playback timing — that a safe stub would need to fully
  replicate to drive the whole function end to end. The three-line addition
  itself is fully isolable and tested verbatim above; the apply ladder
  proves the real file carries this exact code, unmodified, byte for byte.
  Load/stress (see the session report) is what exercises the real,
  unmodified function end to end instead.

## Load/stress — orchestrator-approved stage 1 (10 concurrent, 3 cycles) — done

Same run as the voicemail-path patch (both share the "no agent" condition):
3 clean cycles, no leaked channel, no abort triggered, fs-xml-api's fd/conn
count plateaued after the first burst rather than climbing per cycle. This
change's own new decision path (`hold_when_no_agent`/`agents_on_duty_count`)
introduces no shared/global mutable state — both are `local` per call — so
concurrency was never the expected risk here; the logic test above is what
covers correctness. Full numbers in the session report.

## Ships alongside the voicemail-path patch — checked, not assumed

Both patches target the same file, same pinned base md5. Verified together
on a fresh pull of the live file, both orders: **byte-identical result
regardless of order** (`465d079c...`), both markers present, combined file
parses. `--accept-md5 <intermediate-md5>` is now supported on
`--check`/`--apply` here too, for the same reason — chaining onto a known
sibling-patched state deliberately, not weakening the base-md5 gate itself.

## Exact apply commands, ready to paste

```bash
cd /etc/freeswitch/scripts
python3 <path-to>/patch_voicemail_failover_path.py . --apply
# note the resulting md5, then:
python3 <path-to>/patch_hold_no_agent.py . --apply --accept-md5 <that md5>
```
Rollback (reverse order):
```bash
python3 <path-to>/patch_hold_no_agent.py . --rollback --apply --accept-md5 <combined md5>
python3 <path-to>/patch_voicemail_failover_path.py . --rollback --apply
```
Full chain (apply both, rollback both, byte-exact back to the pristine base)
proven on a scratch copy before this was written. No FreeSWITCH restart at
any step.
