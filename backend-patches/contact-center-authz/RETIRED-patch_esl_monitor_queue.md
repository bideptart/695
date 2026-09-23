# `patch_esl_monitor_queue.py` is retired. Do not look for it.

Removed 21 September 2026 on branch `security/esl-monitor-reconcile-20260921`.
It was never applied to any host, so there is nothing to roll back.

## Why

It read `data.monitor_scope.queue_uuids`. The socket-api half that actually
ships — `backend-patches/c1-guard-dist/edits/e09_socket_monitor_scope.py:114` —
sends `data.allowed_queue_uuids` and never sends `monitor_scope` at all.
Deployed together as they stood, S-3's `!mcmScope` branch would have taken its
fail-closed path and **refused every monitor request on the platform**.

Two patchers for one file is the defect, not the fix. There is now exactly one:

    backend-patches/c1-guard-dist/apply-esl-monitor-reach.sh
    backend-patches/c1-guard-dist/edits/e10_esl_monitor_reach.py
    marker MCM_C2_ESL_MONITOR_REACH_V1

It keeps everything the retired script got right — the queue read off the live
channel with `uuid_getvar cc_queue_id`, the placement after the tenant proof
and before any originate, `null` and `[]` kept distinct — and adds what it
lacked: the field socket-api actually sends, a report-then-enforce switch
(`MONITOR_QUEUE_ENFORCE`), a two-phase md5-verified `--rollback` (the retired
one shipped no rollback at all), and allowed/denied pair tests driven through
the real patched bytes.

`apply-esl-monitor-reach.sh` **refuses with exit 3** if it finds
`MCM_MONITOR_QUEUE_V1` on the bundle, so the two can never both be applied.

The contract, the deploy order and the live pairs are documented once, in
`backend-patches/c1-guard-dist/README.md` section 6.1.

## The socket-api half of S-3 is a separate question, still OPEN

`patch_socket_monitor_authz.py` in this directory is the *other* half of the
same S-3 correction. It writes `MCM_MONITOR_AUTHZ_V1` and sets
`data.monitor_scope`. It anchors on a different part of the same handler from
`apply-socket-monitor-scope.sh` (`MCM_C2_SOCKET_MONITOR_V1`), so both would
apply cleanly and the handler would carry **two** guards.

Nothing reads `data.monitor_scope` any more. That patcher is not retired here
because its role check is a live question for whoever owns the socket lane, but
**it must not be deployed as the carrier**: `apply-socket-monitor-scope.sh` is
the carrier the switch half was built against.
