"""socket-api dist/src/index.js - stamp identity on the TRANSCRIPT loop and on
the QUEUE CACHE loop, the two loops in this bundle that reach a switch command
and that no earlier edit in this chain touches.

Chained AFTER e16 (MCM_CALLCTL_IDENTITY_V1), which is chained after e14 and
e09. Live on 104.194.8.181 (`mcm-api-new`, hostname `reliablesite`) at
/var/www/prod/socket-api/dist/src/index.js. Re-hashed at the start of this
work: md5 93518945669af4363c6c261adae54400, 100,560 bytes, mtime 2026-09-21
14:03:35 - unchanged. Byte copy in live-bytes/20260921-1403/.

================================================================================
ROW 12 - THE TRANSCRIPT LOOP. RE-DERIVED FROM TODAY'S LIVE BYTES
================================================================================

The loop, exactly as it runs today (socket-api bundle, `eslTranscriptEvents`):

    for (let event of ["transcript","transcript-stop","transcript-restart",
                       "transcript-prerecorded"]) {
      socket.on(event, async (_event) => {
        let data = _event?.data;
        if (data) { data.type = event;
                    NatsController.eslTranscriptEvents(data); }
      });
    }

`ensureVerifiedUser` is called ZERO times in this loop. Measured: the string
occurs 4 times in the pristine bundle and 5 after e16, and not one of those
call sites is inside this loop or the cache loop - the control is the
`call-monitor` handler directly above, which does call it. The payload is
forwarded to NATS `transcript.request` byte for byte, with only `type` added.

So every field esl-manager's `TranscriptController` reads is a browser field,
including `domain`, and `String(e.domain || u.domain || "")` in `startTrans`
puts the BROWSER's domain FIRST. See edits/e19 for what that reaches.

WHERE THE AUDIO GOES - the question asked first, answered first. The stream
target is the string literal `ws://localhost:5555 mono 16k`, which occurs
exactly TWICE in the esl-manager bundle and is built by a closure that takes no
URL from anywhere: `(e,n)=>e+" start ws://localhost:5555 mono 16k "+JSON.stringify(...)`.
There is no env var and no payload field that can move it - `AUDIO_STREAM` env
names in the bundle are three timing numbers and nothing else. A browser
therefore CANNOT steer the audio anywhere. This is not call-audio exfiltration
to an attacker-named endpoint. It is still a privacy exposure: company A can
start company B's call streaming to the platform transcriber and read the text.

WHAT THE LEGITIMATE CALLER SENDS. Measured in this repository, in the three web
phone files that emit these events - src/components/dialpad/utils/transcription-request.ts,
src/components/dialpad/components/dialpad-maxi-tab-transcript.tsx and
src/components/dialpad/components/dialpad-transcript-manager.tsx:
`domain` 0, `callerUniqueId` 0, `calledUniqueId` 0, `confId` 0, against the
positive control `sipCallId` 4/5/7 in the same three files. The web phone sends
only `sipCallId` and descriptive fields. Deleting the domain and the uuid
aliases therefore changes no legitimate caller - that is measured, not assumed.

================================================================================
ROW 16 - THE QUEUE CACHE LOOP
================================================================================

The same shape, in the loop directly below: `update-group`, `update-ivr`,
`update-profile`, `update-number`, `update-queue` publish `cacheevents`, where
esl-manager runs `callcenter_config queue load|reload|unload <value>@<domain>`
with a browser `value` and a browser `domain`. A queue, not a channel: it
reloads another tenant's queue configuration from the database. The stamp is
the same; the proof is in e19.

================================================================================
WHAT THIS EDIT DOES
================================================================================

One helper and two stamps, all three in the same shape e14 established.

 1  `mcmStampTenant(socket, data, event)` beside `ensureVerifiedUser`. It
    deletes `tenant_proof` and EVERY browser alias that could stand in for a
    tenant or a target, then writes `domain`, `requested_by`,
    `requested_extension` and `tenant_proof` from the verified token, and mints
    e09's reach. It returns false when the token carries no tenant. It is
    idempotent and it never throws.

 2  The transcript loop calls it. The aliases deleted here are `domain`,
    `tenant_proof`, `allowed_queue_uuids`, `callerUniqueId`, `calledUniqueId`,
    `confId`, `fsServer`, `requested_by` and `requested_extension`.
    `sipCallId` is NOT deleted - it is the only identifier the web phone sends
    and the only one esl-manager needs. e19 proves the channel it resolves to.

 3  The cache loop calls it. Only `domain` and the stamp matter there.

THE STAMP IS UNCONDITIONAL. THE REFUSAL IS NOT. `HANGUP_IDENTITY_ENFORCE` is
the existing switch and it ships unset: anything but the exact word `enforce`
writes one would-refuse line and lets the request through. A refusal uses the
EXISTING contract - `call-control-refused` with `{status, ok:false, event,
error, target_uuid}` - so a UI lane that listens for one name already covers
these events too. Neither loop passes an acknowledgement callback today, so
the refusal path is the emit.

WHAT THIS FILE IS. A webpack bundle whose modules are eval()-wrapped string
literals: newlines are the two characters backslash-n and quotes are
backslash-quote. Every inserted line contains NO double quote and NO newline.
"""

MARKER = "MCM_TRANSCRIPT_IDENTITY_V1"

# Every browser field that could stand in for a tenant, a requester or a
# reach. `sipCallId` is deliberately NOT here: it is the legitimate caller's
# only identifier, and e19 proves the channel it resolves to.
STRIP = [
    "tenant_proof",
    "allowed_queue_uuids",
    "domain",
    "requested_by",
    "requested_extension",
    "supervisor_extension",
    "callerUniqueId",
    "calledUniqueId",
    "confId",
    "fsServer",
]

# ---------------------------------------------------------------- anchor E1
# Exactly once after e16, and once in the pristine bundle. e14 inserts
# mcmRefuseHangup immediately before it, so this lands after that.
OLD_HELPER = "static async ensureVerifiedUser(socket) {"
NEW_HELPER = (
    "/*" + MARKER + " -- the stamp for the two loops e14 and e16 do not cover:"
    " the transcript loop and the queue cache loop. Every browser alias that could stand in for"
    " a tenant, a requester or a reach is deleted, then the tenant, the requester, their"
    " extension and e09's minted reach are written from the VERIFIED TOKEN and nowhere else."
    " Returns false when the token carries no tenant. See edits/e18_socket_transcript_identity.py.*/ "
    "static async mcmStampTenant(socket, data, event) { try { "
    + "".join("delete data.%s; " % f for f in STRIP)
    + "await SocketController.ensureVerifiedUser(socket); "
    "const u = (socket && socket.user) || {}; "
    "const dom = String(u.domain || '').trim(); "
    "const ext = String(u.extension || '').trim(); "
    "const by = u.uuid || u.user_uuid || u.userUuid || ''; "
    "data.domain = dom; data.requested_by = by; data.requested_extension = ext; "
    "data.supervisor_extension = ext; "
    "try { if (typeof SocketController.mcmMonitorScopeNow === 'function') { "
    "const sc = await SocketController.mcmMonitorScopeNow(socket); "
    "data.allowed_queue_uuids = (sc && sc.may_monitor === true) ? sc.queue_uuids : []; } } catch (e2) { } "
    "if (dom && ext) { data.tenant_proof = 'socket-api'; return true; } "
    "console.warn(JSON.stringify({ kind: 'transcript-identity', "
    "decision: (String(process.env.HANGUP_IDENTITY_ENFORCE || '').trim() === 'enforce') ? 'refused' : 'would-refuse', "
    "reason: 'no-verified-tenant', event: event, requested_by: by, "
    "target_uuid: (data && (data.sipCallId || data.value || '')) || '', domain: dom, "
    "at: new Date().toISOString() })); "
    "return String(process.env.HANGUP_IDENTITY_ENFORCE || '').trim() !== 'enforce'; "
    "} catch (e1) { return false; } } "
    + OLD_HELPER
)

# ---------------------------------------------------------------- anchor E2
# The transcript loop. `socket.on(event, async (_event) => {` alone occurs five
# times in this bundle, so the anchor carries the tail of THIS loop's event
# array AND its body - the transcript loop is the only one using `let data`.
OLD_TRANSCRIPT = (
    '\\"transcript-prerecorded\\",\\n        ]) {\\n'
    '            socket.on(event, async (_event) => {\\n'
    '                let data = _event === null || _event === void 0 ? void 0 : _event.data;\\n'
    '                if (data) {\\n'
    '                    data.type = event;\\n'
    '                    NatsController_1.NatsController.eslTranscriptEvents(data);'
)
NEW_TRANSCRIPT = (
    '\\"transcript-prerecorded\\",\\n        ]) {\\n'
    '            socket.on(event, async (_event) => {\\n'
    '                let data = _event === null || _event === void 0 ? void 0 : _event.data;\\n'
    '                if (data) {\\n'
    '                    data.type = event;\\n'
    "                    /*" + MARKER + " -- starting or stopping a transcription is acting on"
    " somebody's call audio. The tenant comes from the verified token; the browser's domain and"
    " every uuid alias it could have named are deleted first.*/\\n"
    "                    const mcmOkT = await SocketController.mcmStampTenant(socket, data, event);\\n"
    "                    if (!mcmOkT) { SocketController.mcmRefuseHangup(socket, undefined, event, data, 401, "
    "'Sign in again to record or transcribe a call.'); return; }\\n"
    '                    NatsController_1.NatsController.eslTranscriptEvents(data);'
)

# ---------------------------------------------------------------- anchor E3
# The cache loop. The only loop in the bundle using `const data` with
# eslPublishCacheEvents.
OLD_CACHE = (
    '\\"update-queue\\",\\n        ]) {\\n'
    '            socket.on(event, async (_event) => {\\n'
    '                const data = _event === null || _event === void 0 ? void 0 : _event.data;\\n'
    '                if (data) {\\n'
    '                    data.type = event;\\n'
    '                    NatsController_1.NatsController.eslPublishCacheEvents(data);'
)
NEW_CACHE = (
    '\\"update-queue\\",\\n        ]) {\\n'
    '            socket.on(event, async (_event) => {\\n'
    '                const data = _event === null || _event === void 0 ? void 0 : _event.data;\\n'
    '                if (data) {\\n'
    '                    data.type = event;\\n'
    "                    /*" + MARKER + " -- the cache loop reloads a queue by name AND domain."
    " The domain comes from the verified token, never from the browser.*/\\n"
    "                    const mcmOkQ = await SocketController.mcmStampTenant(socket, data, event);\\n"
    "                    if (!mcmOkQ) { SocketController.mcmRefuseHangup(socket, undefined, event, data, 401, "
    "'Sign in again to change a contact centre.'); return; }\\n"
    '                    NatsController_1.NatsController.eslPublishCacheEvents(data);'
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    # Informational. require_md5 is what refuses.
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 + e14 + e16 and on nothing else.
    # ONE base only, unlike e14 and e16, and that is measured rather than
    # assumed: e16 refuses the 15 Sep pinned replica (`conf-member-control`
    # found 0, wanted 1 - that event joined the nine-event loop in the 21 Sep
    # bundle), so no 15 Sep chain carrying e16 can exist to pin.
    "require_md5": [
        "39b897ab3dc21a226755fdecec80594b",
        "9355ece3a312e4564e9ab7a837df6981",
        "8036a95500ad12882a7a8a429a7dab9b",
        "93cbaeb393a61aa93b7dae342656f5a4",
    ],
    "require_md5_notes": {
        "8036a95500ad12882a7a8a429a7dab9b":
            "the 22 Sep 11:40 live bytes with e09, e14 and e16 applied",
        "93cbaeb393a61aa93b7dae342656f5a4":
            "the SAME bytes redacted, with e09, e14 and e16 applied",
        "39b897ab3dc21a226755fdecec80594b": "the 21 Sep 14:03 live bytes with e09, e14 and e16 applied",
        "9355ece3a312e4564e9ab7a837df6981":
            "the SAME bytes with the 259-byte secret redacted - the replica in this repository. See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md",
    },
    "anchors": [
        (OLD_HELPER, 1),
        (OLD_TRANSCRIPT, 1),
        (OLD_CACHE, 1),
        # e16 must already be on the file: this edit reuses its refusal contract.
        ("MCM_CALLCTL_IDENTITY_V1", 1),
        ("call-control-refused", 1),
        # e14 must already be on the file: this edit calls mcmRefuseHangup.
        ("mcmRefuseHangup", 2),
        # e09 must already be on the file: the helper mints its reach.
        ("mcmMonitorScopeNow", 4),
        # The four transcript events and the five cache events must really be
        # in those two loops.
        ('\\"transcript\\",', 1),
        ('\\"transcript-stop\\",', 1),
        ('\\"transcript-restart\\",', 1),
        ('\\"update-queue\\",', 1),
        # The carrier and the two publishers this edit sits in front of.
        ("eslTranscriptEvents", 3),
        ("eslPublishCacheEvents", 3),
        # Positive controls, in the same file, that the search can see presence.
        ("ensureVerifiedUser", 5),
        ("MCM_VERIFIED_TENANT_V1", 4),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("mcmStampTenant beside ensureVerifiedUser", OLD_HELPER, NEW_HELPER, 1),
        ("stamp the transcript loop", OLD_TRANSCRIPT, NEW_TRANSCRIPT, 1),
        ("stamp the queue cache loop", OLD_CACHE, NEW_CACHE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
