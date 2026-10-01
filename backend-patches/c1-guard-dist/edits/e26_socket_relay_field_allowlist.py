"""socket-api dist/src/index.js - the two internal HTTP relay routes must build
their NATS payload from an ALLOWLIST, and must never forward a stamp field that
came out of a request body. Plus the one socket event, `call-monitor`, that e14
and e18 between them never strip.

Closes D-R3(a) and D-R4 of docs/FINAL-REAUDIT-SECURITY-RC2-2026-09-21.md.

Chained AFTER e23 (MCM_INTERNAL_SOCKET_LOGIN_V1), which is the last edit in the
socket-api chain. Base md5 5523f251064f3a65f748634e4b15d7ce - the SAME md5 on
the live bytes and on the replica in this repository, because e22 deletes the
secret literal from the live file and the 259-byte placeholder from the replica
and the two trees converge there. So this pin is enforced, not reported.

================================================================================
WHAT IS WRONG TODAY, MEASURED ON THE FULLY CHAINED BYTES
================================================================================

The whole of e15/e17/e19 decides "is this a server-stamped request" by reading
one string out of the payload:

    const stamped = String((data && data.tenant_proof) || "") === STAMP;

e14 deletes `tenant_proof` on all nine call-control socket events and e18's
`mcmStampTenant` deletes it on the transcript and cache loops, so a BROWSER
cannot set it. Three places still can:

  1 · `POST /api/v1/transfer-call` does
      `const data = req.body?.data || req.body; data.type = "call-transfer";
       NatsController.eslPublishConfernceEvents(data);`
      The WHOLE body goes to NATS. Measured on the chained bundle:
      `tenant_proof` occurrences in this bundle = 5, and NOT ONE of them is in
      this route.

  2 · `POST /api/v1/monitor-call` does
      `Object.assign({}, req.body.data || req.body, {type:"call-monitor"})`.
      Same shape, same result.

  3 · the `call-monitor` SOCKET event overwrites `domain`,
      `supervisor_extension`, `requested_by` and `allowed_queue_uuids` and
      deletes `endpoint_override` - but a browser-supplied `tenant_proof`
      survives into the payload published on `callcenter.monitor`.

(3) is inert TODAY because `__mcmMonitor` never reads `tenant_proof`. It is
fixed here anyway, because the rule the RC2 document states - the stamp is
deleted on every accepting event - has to be true, not nearly true.

WHY D-R4 IS NOT FIXED INSIDE e14. e14's loop covers nine events in a different
webpack module; `call-monitor` is registered separately and is not in that
loop. Adding it there would mean bumping e14 to V2, which moves the md5 of
every socket-api edit from e14 onward and re-pins e16, e18, e21, e22 and e23 -
five patchers that an auditor has already driven. A new, md5-chained edit after
e23 changes no earlier pin. The rule is still enforced once, by the test in
tests/socket-stamp-strip-test.cjs, which enumerates every `socket.on(` in the
patched bundle and asserts the strip precedes any NATS publish.

================================================================================
WHO THE LEGITIMATE CALLERS ARE. MEASURED, NOT ASSUMED
================================================================================

`/api/v1/transfer-call`: exactly one caller on the platform.
`default-api dist/controllers/Ai/AIController.js` `aiTransferCall` (line 4269 of
the 21 Sep 18:30 bytes) forwards `req.body` whole into
`SocketApiService.callSocketApi("transfer-call", "POST", requestData)`, and its
own route `POST /api/ai/transfer/call` is behind `PrivateCallAuth`. The thing
that calls THAT is the AI call agent,
`/opt/mcm-livekit/services/call-agent/agent_runtime/db.py:337`, which sends

    {"uuid": call_uuid, "type": transfer_type, "value": transfer_value}

and nothing else. Read-only on 104.194.8.181. Control for the search: the same
grep for `transfer/call` across /opt/mcm-livekit returns exactly that one file;
`monitor-call` across default-api's and tenant-api's whole dist returns ZERO
files, against the control `transfer-call`, which returns AIController.js.

TWO CONSEQUENCES, BOTH NAMED RATHER THAN QUIETLY PAPERED OVER:

  a · The legitimate caller sends NO tenant at all. So under
      `HANGUP_TENANT_ENFORCE=enforce` the AI receptionist's warm transfer is
      refused with `no-tenant-on-request` - TODAY, before this edit. That is a
      rollout precondition the RC2 document does not carry. This edit gives the
      caller a way to state its tenant (`acting_for_domain`), and e27's sender
      patch makes default-api pass one through from a dedicated field only.
      Teaching the AI agent to SET that field is a change in
      /opt/mcm-livekit, which is another service and another lane. Until it is
      done, an AI transfer stays unstamped and `HANGUP_TENANT_ENFORCE=enforce`
      still refuses it. OPEN, and written into README section 8.

  b · `/api/v1/monitor-call` has no established caller at all. It is given the
      same allowlist and the same stamp rule, and nothing is known to break.

================================================================================
WHAT THIS EDIT DOES
================================================================================

`mcmRelayPick(src, keys)` copies ONLY the named keys. Both routes build their
NATS payload with it, so a key nobody listed cannot cross from a request body
into a call-manager payload - not `tenant_proof`, not `domain`, not
`requested_extension`, not `supervisor_extension`, not `requested_by`, not
`allowed_queue_uuids`, not `endpoint_override`, not `extension`, not `identity`.

The allowlists are the fields esl-manager actually reads, taken from the live
esl bundle and not from a guess:

  transfer  `CallController.transferUuid`: uuid | call_uuid | callUuid |
            uniqueId; value | forward_value | forwardValue; name |
            forward_name | forwardName; transfer_type | transferType |
            target_type | targetType | forward_type | forwardType;
            fsServer | server.
            `extension` is deliberately NOT on the list even though
            transferUuid reads it as a value fallback: the brief is that no
            extension crosses from a request body, and the one real caller
            sends `value`.
            `type` is not on the list either - the route has always forced
            `data.type = "call-transfer"`, so the body's `type` was already
            being discarded before this edit. No behaviour change.

  monitor   `__mcmMonitor.MonitorController.monitorCall`: uuid | call_uuid |
            callUuid | channel_uuid | channelUuid | bridge_uuid | bridgeUuid |
            b_leg_uuid | bLegUuid | member_uuid | memberUuid | sip_call_id |
            sipCallId | target_uuid | target_extension | agent_extension;
            code | mode | action; require_held | on_hold; fsServer.

The tenant is then set SERVER-SIDE, from one dedicated field and nowhere else:

    acting_for_domain   the tenant this internal caller is acting for
    acting_for_extension  optional, the extension it is acting as

`mcmActingFor` reads those two keys and ONLY those two keys, off the top-level
body or off `body.data`. It lower-cases, trims, and refuses anything outside
[a-z0-9.-_] or outside 3..255 characters - a character scan, not a regular
expression, because a regex in this eval-wrapped bundle needs doubled
backslashes and this file has enough of those already.

`MCM_INTERNAL_ACTING_DOMAINS`, optional, comma-separated: when it is set the
acting domain must be one of its entries, which is the hook for "validated
against what this credential is allowed to do". When it is UNSET every
syntactically valid domain is allowed and the log line says
`acting-domains-not-configured`, so the operator can see that the narrowing is
not in force. The platform has exactly one internal service credential today,
so unset is the honest default: the credential is platform-wide and this edit
does not pretend otherwise.

`mcmRelayStamp` then writes `tenant_proof`, `domain`, `requested_extension` and
`requested_by` onto the payload it built. When there is no acting domain it
writes NO stamp and logs `would-refuse` / `refused` under
`INTERNAL_CALL_ENFORCE` - which leaves today's behaviour exactly as it is
(unstamped), so nothing that works now stops working.

`mcmTenantStamp()` is a function, not a literal, so that the per-process nonce
in e29/e30 can replace one function body instead of hunting literals.

The existing `console.log("/api/v1/transfer-call ~ req.body:", req.body)` is
replaced by a line that logs the ALLOWLISTED payload and the acting domain.
That is a reduction in what is logged, not an increase: the old line printed
whatever the caller sent.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
"""

MARKER = "MCM_RELAY_FIELD_ALLOWLIST_V1"

# ------------------------------------------------------------- anchor R1
# The transfer relay, exactly as it stands on the fully chained bundle.
OLD_TRANSFER = (
    "router.post(\\\"/api/v1/transfer-call\\\", InternalServerCall_1.default, (req, res) => {\\n"
    "    var _a;\\n"
    "    console.log(\\\"/api/v1/transfer-call ~ req.body:\\\", req.body);\\n"
    "    const data = ((_a = req.body) === null || _a === void 0 ? void 0 : _a.data) || req.body;\\n"
    "    if (data) {\\n"
    "        data.type = \\\"call-transfer\\\";\\n"
    "        NatsController_1.NatsController.eslPublishConfernceEvents(data);\\n"
    "    }\\n"
    "    res.status(200).json({});\\n"
    "});\\n"
)

HELPERS = (
    "/*" + MARKER + " -- a stamp field never crosses from a request body into a call-manager"
    " payload. Both internal relay routes now COPY an allowlist of operational fields and set the"
    " tenant themselves, from one dedicated field, so a forged {tenant_proof, domain} in the body"
    " reaches nothing. See edits/e26_socket_relay_field_allowlist.py.*/\\n"
    "const mcmTenantStamp = () => 'socket-api';\\n"
    "const mcmRelayPick = (src, keys) => { const out = {}; "
    "if (!src || typeof src !== 'object') return out; "
    "for (let i = 0; i < keys.length; i++) { const k = keys[i]; "
    "if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined && src[k] !== null) "
    "{ out[k] = src[k]; } } return out; };\\n"
    "const MCM_TRANSFER_FIELDS = ['uuid', 'call_uuid', 'callUuid', 'uniqueId', 'value',"
    " 'forward_value', 'forwardValue', 'name', 'forward_name', 'forwardName', 'transfer_type',"
    " 'transferType', 'target_type', 'targetType', 'forward_type', 'forwardType', 'fsServer', 'server'];\\n"
    "const MCM_MONITOR_FIELDS = ['uuid', 'call_uuid', 'callUuid', 'channel_uuid', 'channelUuid',"
    " 'bridge_uuid', 'bridgeUuid', 'b_leg_uuid', 'bLegUuid', 'member_uuid', 'memberUuid',"
    " 'sip_call_id', 'sipCallId', 'target_uuid', 'target_extension', 'agent_extension', 'code',"
    " 'mode', 'action', 'require_held', 'on_hold', 'fsServer'];\\n"
    "const mcmCleanLabel = (value, allowed, min, max) => { "
    "const s = String(value === undefined || value === null ? '' : value).trim().toLowerCase(); "
    "if (s.length < min || s.length > max) return ''; "
    "for (let i = 0; i < s.length; i++) { if (allowed.indexOf(s.charAt(i)) < 0) return ''; } "
    "return s; };\\n"
    "const mcmActingFor = (body) => { "
    "const b = (body && typeof body === 'object') ? body : {}; "
    "const d = (b.data && typeof b.data === 'object') ? b.data : {}; "
    "const domain = mcmCleanLabel(b.acting_for_domain !== undefined ? b.acting_for_domain : d.acting_for_domain,"
    " 'abcdefghijklmnopqrstuvwxyz0123456789.-_', 3, 255); "
    "const ext = mcmCleanLabel(b.acting_for_extension !== undefined ? b.acting_for_extension : d.acting_for_extension,"
    " 'abcdefghijklmnopqrstuvwxyz0123456789.-_*', 1, 32); "
    "const listed = String(process.env.MCM_INTERNAL_ACTING_DOMAINS || '').trim(); "
    "if (!domain) return { domain: '', ext: ext, why: 'no-acting-for-domain' }; "
    "if (!listed) return { domain: domain, ext: ext, why: 'acting-domains-not-configured' }; "
    "const allow = listed.toLowerCase().split(',').map((x) => x.trim()).filter((x) => x.length > 0); "
    "if (allow.indexOf(domain) < 0) return { domain: '', ext: ext, why: 'acting-domain-not-allowed' }; "
    "return { domain: domain, ext: ext, why: 'acting-domain-allowed' }; };\\n"
    "const mcmRelayStamp = (payload, req, route) => { "
    "const who = mcmActingFor(req && req.body); "
    "const enforce = String(process.env.INTERNAL_CALL_ENFORCE || '').trim() === 'enforce'; "
    "if (!who.domain) { console.warn(JSON.stringify({ kind: 'relay-tenant',"
    " decision: enforce ? 'refused' : 'would-refuse', reason: who.why, route: route,"
    " at: new Date().toISOString() })); return { ok: !enforce, stamped: false, why: who.why }; } "
    "payload.tenant_proof = mcmTenantStamp(); payload.domain = who.domain; "
    "if (who.ext) { payload.requested_extension = who.ext; } "
    "payload.requested_by = 'internal-relay:' + route; "
    "console.log(JSON.stringify({ kind: 'relay-tenant', decision: 'stamped', reason: who.why,"
    " route: route, domain: who.domain, at: new Date().toISOString() })); "
    "return { ok: true, stamped: true, why: who.why }; };\\n"
)

NEW_TRANSFER = (
    HELPERS
    + "router.post(\\\"/api/v1/transfer-call\\\", InternalServerCall_1.default, (req, res) => {\\n"
    "    var _a;\\n"
    "    const body = (_a = req.body) !== null && _a !== void 0 ? _a : {};\\n"
    "    const src = (body && typeof body.data === 'object' && body.data) ? body.data : body;\\n"
    "    const data = mcmRelayPick(src, MCM_TRANSFER_FIELDS);\\n"
    "    const stamp = mcmRelayStamp(data, req, 'transfer-call');\\n"
    "    if (!stamp.ok) { return res.status(403).json({ error: { message: "
    "'Access forbidden: an internal relay must name the tenant it acts for' } }); }\\n"
    "    data.type = \\\"call-transfer\\\";\\n"
    "    console.log(\\\"/api/v1/transfer-call ~ relayed:\\\", JSON.stringify(data));\\n"
    "    NatsController_1.NatsController.eslPublishConfernceEvents(data);\\n"
    "    res.status(200).json({});\\n"
    "});\\n"
)

# ------------------------------------------------------------- anchor R2
OLD_MONITOR = (
    "router.post(\\\"/api/v1/monitor-call\\\", InternalServerCall_1.default, async (req, res) => {\\n"
    "    const data = Object.assign({}, (req.body && req.body.data) || req.body || {}, "
    "{ type: \\\"call-monitor\\\" });\\n"
)
NEW_MONITOR = (
    "/*" + MARKER + " -- same rule as the transfer relay: an allowlist, and the tenant set here,"
    " never taken from the body. This route has no established caller; see the edit file.*/\\n"
    "router.post(\\\"/api/v1/monitor-call\\\", InternalServerCall_1.default, async (req, res) => {\\n"
    "    const mcmSrc = (req.body && typeof req.body.data === 'object' && req.body.data) "
    "? req.body.data : (req.body || {});\\n"
    "    const data = mcmRelayPick(mcmSrc, MCM_MONITOR_FIELDS);\\n"
    "    const mcmStamp = mcmRelayStamp(data, req, 'monitor-call');\\n"
    "    if (!mcmStamp.ok) { return res.status(403).json({ error: { message: "
    "'Access forbidden: an internal relay must name the tenant it acts for' } }); }\\n"
    "    data.type = \\\"call-monitor\\\";\\n"
)

# ------------------------------------------------------------- anchor R3
# D-R4. The one accepted socket event that never strips the stamp.
OLD_STRIP = "            delete data.endpoint_override;\\n"
NEW_STRIP = (
    "            /*" + MARKER + " -- D-R4: call-monitor is not in e14's nine-event loop and is not"
    " in e18's stamp helper, so a browser-supplied tenant_proof used to survive into the"
    " callcenter.monitor payload. It is deleted here, beside the endpoint_override that was"
    " already being deleted, BEFORE the publish.*/\\n"
    "            delete data.tenant_proof;\\n"
    "            delete data.endpoint_override;\\n"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. e09 + e14 + e16 + e18 + e31 + e21 + e22 + e23, since
    # 24 Sep 2026 (e31 inserted between e18 and e21). Re-measured on the
    # 22 Sep redacted base, this repo's own reproducible one; OLD PINS below
    # (pre-e31) kept as history, not carried forward.
    "require_md5": [
        "2aa2cca8cd544f078bc3ac964f79f081",
        "0cc86c4bec42e2d5e61c7406515bfe8d",
    ],
    "require_md5_notes": {
        "2aa2cca8cd544f078bc3ac964f79f081":
            "the 22 Sep 11:40 redacted base with e09, e14, e16, e18, e31, e21, e22 and e23"
            " applied - measured for real from backend-patches/live-bytes-181/20260922T1412Z/",
        "0cc86c4bec42e2d5e61c7406515bfe8d":
            "the 21 Sep 14:03 redacted base with e09, e14, e16, e18, e31, e21, e22 and e23"
            " applied - measured for real from live-bytes/20260921-1403/",
        "e7e5f657802c571738131081ab07d0a5": "OLD PIN, pre-24-Sep: same without e31. No longer accepted",
        "5523f251064f3a65f748634e4b15d7ce": "OLD PIN, pre-24-Sep: 21 Sep bytes, without e31. No longer accepted",
    },
    "anchors": [
        (OLD_TRANSFER, 1),
        (OLD_MONITOR, 1),
        (OLD_STRIP, 1),
        # The chain really is underneath us.
        ("MCM_INTERNAL_SOCKET_LOGIN_V1", 3),
        ("MCM_INTERNAL_SECRET_SOURCE_V1", 1),
        ("MCM_INTERNAL_CALL_AUTH_V1", 4),
        ("mcmInternalGate", 3),
        # The stamp is written in two places pre-e31, both literals, plus TWO
        # more e31 added (the loop insertion and record-control's pause and
        # write-then-dispatch branches). This edit adds a fifth, through
        # mcmTenantStamp(). e30 replaces every literal occurrence.
        ("data.tenant_proof = 'socket-api';", 4),
        ("delete data.tenant_proof;", 2),
        # Neither relay route knows the word today. Zero is meaningful because
        # the rows above and below it are positive.
        ("mcmRelayPick", 0),
        ("acting_for_domain", 0),
        ("mcmTenantStamp", 0),
        # Positive controls, in the same file.
        ("/api/v1/transfer-call", 2),
        ("/api/v1/monitor-call", 1),
        # 3 pre-e31 + 2 from e31's own loop-audit and record-control publishes.
        ("eslPublishConfernceEvents", 5),
        ("callcenter.monitor", 2),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("transfer-call: allowlist the payload and stamp the tenant here", OLD_TRANSFER, NEW_TRANSFER, 1),
        ("monitor-call: allowlist the payload and stamp the tenant here", OLD_MONITOR, NEW_MONITOR, 1),
        ("call-monitor socket event: strip tenant_proof before the publish", OLD_STRIP, NEW_STRIP, 1),
    ],
    "install": [],
    "guard_keys": [],
}
