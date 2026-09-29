# Wrap-up identity fix — esl-manager (CA-Q38's traced root cause)

**TESTED. NOT APPLIED. NOT AUTHORIZED TO APPLY OR RESTART.** Host `104.131.68.96`,
`/opt/esl-manager/lib/index.js`. Built at the orchestrator's explicit instruction
("build it now, do not wait for failover"), handed off per the orchestrator's own
later instruction to build APPLY-ready and answer a restart-risk question — the
orchestrator sequences the apply and the restart, not this package.

## The bug, in one line

`callcenter-queue.lua`'s `stamp_queue_bridge_vars()` writes a **display name**
("Sanjana Jambhale") into a channel variable literally named `agent_name`; the
`agent-wrapup-required` handler in esl-manager reads that variable and passes it
straight into `setAgentWrappingUp()`, which requires `extension@domain` and
refuses anything else — logging exactly the real, dated error
`"Invalid agent name format: Sanjana Jambhale"` and returning before ever
calling `:9006`. Wrap-up is never started. Full trace:
`docs/audits/AGENT-DOUBLE-RING-2026-09-29.md` (CA-Q38) and the precursor note
`wrapup-identity-trace-2026-09-29.md`.

## The fix mirrors a sibling; it invents nothing

The very next `case` in the same switch, `"bridge-failed"`, already builds
`<extension>@<domain>` correctly from `agent_extension` + `r.domain`. This patch
does the identical thing for `agent-wrapup-required`: reads `agent_extension`
via the bundle's own `getMeaningfulAgentValue(getHeader(...))`, combines it with
`r.domain` (already resolved earlier in the same handler via `resolveDomain`),
and passes that — not the display name — into `setAgentWrappingUp`. If either
is missing it falls back to the old (still-broken) value, so no case that works
today changes behaviour, and no case that's already broken becomes worse.

**Deliberately unchanged:** the display-name variable `C` (and its
`agent_display_name`/`getAgentDisplayName` fallback) still drives the published
event's `agentName` field and the human-readable console log — that half was
never wrong.

**What this does NOT fix — a known, deliberate remainder:** the channel
variable is still literally named `agent_name` while holding a display name.
The next new event type that reads it expecting an identity hits the same
trap. Renaming what the lua stamps, consistently, across every reader, is a
larger cross-cutting change and is not attempted here.

## File and anchor — confirmed NOT to overlap CA-B10

Both this patch and CA-B10 (`../tenant-gate-hangup/`) target the SAME file,
`/opt/esl-manager/lib/index.js`, pinned to the same base md5
(`49c0973c022b2ca357425d124f185bca`). This was checked, not assumed, before
either was applied anywhere:

- This patch's one edit is textually localized to a single contiguous span,
  offset ~25,563–26,578 in the pinned base file (593 bytes changed to 1,016) —
  inside `CallCenterController.eslCallcenterQueueEvent()`, webpack module
  **693**. Found by direct byte-level diff between the base file and a patched
  copy, not estimated.
- CA-B10's two edits are at the bootstrap tail and inside
  `NatsController.init()`'s dispatch loop — a different module entirely
  (confirmed: `Object.keys(bundle.__mcm_modules__)` on the exposed bundle lists
  34 real module ids; module 693's own source is the only one containing both
  `CallCenterController` and the literal string `agent-wrapup-required`; CA-B10's
  anchors do not appear anywhere near it).
- **Direct proof, not inference:** applying both patches' raw text edits to the
  SAME base file, in BOTH orders (this fix then CA-B10, and CA-B10 then this
  fix), produces **byte-identical output either way**
  (md5 `7274787ef74db7307f4ec372ddb4b1b1` both times), and the combined file
  parses (`node --check`). This is true commutativity, the strongest evidence
  two edits don't interact.
- **Practical consequence today:** each patcher is independently pinned to the
  single base md5 by design (a deliberate safety property — refuse an unknown
  file state rather than guess). Applying one changes the live md5, so the
  other's default `--check`/`--apply` will then correctly refuse until given
  `--accept-md5 <the other patch's post-md5>` (this patcher's `do_check`/
  `do_apply` now accept that flag; CA-B10's patcher does not yet — not changed
  here, since CA-B10 is not part of this apply and stays where it is per the
  orchestrator's own instruction).

## Deploy order

**This fix ships alone, first.** CA-B10 stays unapplied regardless (it is
already blocked on Section 7's socket-api identity-stamp landing and a
separate restart of socket-api — unrelated to this fix and not accelerated by
it). This patch applies against the live pinned base directly; no chaining
step is needed for today's apply.

## Proven before hand-off (all on scratch copies; nothing touched on the live host)

- `patch_wrapup_identity_fix.py --check` / `--apply` / re-`--apply` (idempotent,
  no-op) / `--rollback --apply` (byte-exact back to the pinned base) / foreign-edit
  refusal (someone else's edit after ours is detected and refused without
  `--accept-md5`) / stale-base refusal (a file that isn't the pinned base is
  refused before this patch's own edit is attempted) — all exercised directly,
  `tests/`.
- `node --check` on the patched output, via a `.js`-suffixed tmp file (the
  known `--check`-refuses-non-`.js`-extensions trap from CA-B9/CA-B10).
- Standalone logic test, `tests/identity-logic.test.cjs`, **7/7** — the small
  pure `K && domain ? K+"@"+domain : h` rule in isolation, including the
  no-extension/no-domain/empty-everything edges and a byte-for-byte match
  against the sibling `bridge-failed` construction.
- **Real behavioural harness against the ACTUAL live bundle**,
  `tests/wrapup-behavioural.harness.cjs` — reuses CA-B10's proven technique
  (`../tenant-gate-hangup/tools/stub-esl.cjs`'s `Module._load` stubbing, and
  the identical bootstrap-tail exposure of `__webpack_require__`/
  `__webpack_modules__`) rather than a new scheme. Runs the REAL patcher
  against a scratch copy of the live file, loads both the unpatched (control)
  and patched exposed bundles, and drives the REAL
  `CallCenterController.eslCallcenterQueueEvent()` with a synthetic ESL event
  shaped exactly like the real 28 Sep incident (`agent_name: "Sanjana
  Jambhale"`, `agent_extension: "6218"`). **13/13:**
  - **Control reproduces the real, dated bug verbatim** — the real code logs
    `"Invalid agent name format: Sanjana Jambhale"` and `setAgentWrappingUp`
    never reaches `fetch` at all (wrap-up never enforced, exactly as the real
    incident showed).
  - **Patched code**: no more "Invalid agent name format"; the real `fetch` to
    `:9006/api/callcenter/agents/wrapup-start` now fires, with body
    `{extension:"6218", domain:"1789463620315.mycountrymobile.com", ...}` —
    the real identity, not the display name.
  - The published event's `agentName` and the console log are unchanged
    (still the display name) — proving the display-purposed half was left
    alone, not just asserted.
  - Edge case (no `agent_extension` header at all — today's only observed
    shape): falls back to the exact same pre-existing failure, not a new
    crash or an invented identity.

## The restart question — asked explicitly, answered from evidence, not applied

esl-manager must restart to load this change. NATS JetStream is disabled on
this host (`disabled: true`, confirmed independently via `curl 127.0.0.1:8222/jsz`,
matching Section 7's earlier finding) — there is no persistence and no replay.
Anything published while esl-manager is down and re-subscribing is gone, not
delayed. This was investigated read-only; **the live process was not
restarted by this session** — the orchestrator restarts it, per instruction.

- **Restart time, measured from real history, not estimated:** the pm2 daemon
  log (`/root/.pm2/pm2.log`, retained since 25 Sep 07:53) shows exactly one
  esl-manager start event: `2026-09-28T10:52:02 starting` →
  `2026-09-28T10:52:02 online` (pm2's own accounting, 1s granularity). The
  app's own stdout log shows `Listening on http://localhost:5555` and
  `Connected to FreeSWITCH ESL` both at `10:52:04` — **≈2 seconds from process
  exec to port-bound-and-ESL-connected**. `unstable_restarts: 0`,
  `restart_time: 0` since — it has not crashed or been restarted since. No
  distinct "NATS connected" log line exists to time separately, but
  `NatsController.init()` and `ESLController.init()` fire synchronously in the
  same bootstrap call, so NATS readiness is bounded by the same ~2s window
  (first real NATS publish after that boot: `10:52:10`, 6s later, but that is
  simply when the first real outbound call happened to occur, not a NATS
  connect delay). Add pm2's default graceful-shutdown allowance for the OLD
  process (`kill_timeout` default 1.6s, this app does no slow cleanup on
  SIGINT) and a realistic total restart gap is **roughly 2–4 seconds**, one
  real sample plus pm2's documented default behaviour, not a guess pulled
  from nothing.
- **What is actually lost in that window:** two separate channels through this
  one process, both fire-and-forget with no persistence:
  1. **esl-manager's own ESL subscription to FreeSWITCH** (raw switch events —
     `CHANNEL_HANGUP`, `CHANNEL_BRIDGE`, `CUSTOM callcenter::queue`, etc.).
     FreeSWITCH does not queue these for a disconnected/reconnecting client;
     any call-state transition that happens to land in the gap is simply never
     seen. Traffic here is bursty and volume-correlated with call load (see
     below) — at peak hours this is the higher-probability loss.
  2. **The `callfsevents` NATS subject** (socket-api's browser-driven
     call-control verbs — hangup/transfer/park button clicks; CA-B10's own
     target). Measured over the ~22h of retained log: only **1** dispatch of
     this type total — genuinely rare traffic. Low probability of hitting the
     gap, but the consequence if it does is worse than a dropped log line: a
     user's hangup click could fail silently, leaving a channel live on the
     switch that the UI believes is closed.
  The specific event this fix cares about, `agent-wrapup-required`, occurred
  **2 times in the same ~22h window** — also rare. Losing one *during* the
  restart is a one-time, low-probability event; **today, before this fix,
  every single occurrence of this event already fails permanently** (100% loss,
  continuously, confirmed three independent ways in CA-Q38) — so the realistic
  comparison is "rare loss during a few seconds, once" against "certain loss,
  every time, forever, until fixed."
- **Quieter window — real, from this host's own measured traffic, not a
  guess:** hourly line-counts in the retained esl-manager log swing from
  13,000–20,000/hour at this platform's daytime peaks (`2026-09-28T10-13`,
  `2026-09-29T05-07`, all UTC) down to **72–312/hour** overnight UTC
  (`2026-09-28T21` through `2026-09-29T04`), with the single quietest sampled
  hour at `2026-09-29T00:00 UTC` (72 lines). One day of data, not a long-run
  average — but it is real, measured, and consistent with expected call-centre
  shape, and every category above (raw ESL volume, `callfsevents` volume,
  wrap-up-event volume) drops together in that window. **Restarting inside
  ~21:00–04:00 UTC minimizes the loss window on every axis measured**, if the
  choice is available.
- **Whether anything makes the loss safe:** checked directly, not assumed —
  **no.** No `setInterval`/cron/systemd-timer reconciliation sweep exists
  anywhere in esl-manager's own bundle (the only `setInterval` in the whole
  file is an unrelated Deepgram transcription keepalive) or in
  `queue-agent-service` (grepped for `setInterval`/cron/sweep/reconcile,
  nothing found; no crontab or systemd timer references agent state or
  wrap-up on this host). NATS core pub/sub gives the publisher no signal that
  nobody was subscribed — socket-api and FreeSWITCH have nothing to retry
  against. This is exactly the "gone, not delayed" statement above, now
  established rather than presumed.

## Bottom line for the sequencing decision

A ~2–4 second gap, once, at a time the orchestrator chooses (ideally the
measured quiet window), against a defect that currently fails 100% of the time,
every time, with no existing safety net either way — that is the trade as
measured. This package does not make that call; it hands over the numbers the
orchestrator asked for before making it.
