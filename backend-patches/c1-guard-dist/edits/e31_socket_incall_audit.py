"""socket-api dist/src/index.js - audit every in-call verb that can move,
mute, park, transfer, join, drop or end a channel, PLUS the new record-control
event (recording pause/resume/start/stop with a required reason), before the
NATS publish that tells esl-manager to act.

Chained AFTER e18 (MCM_TRANSCRIPT_IDENTITY_V1) and BEFORE e21
(MCM_INTERNAL_CALL_AUTH_V1) - e21's own chain pin is re-measured onto THIS
edit's output in the same commit that adds this file (its old pin is kept as
history in require_md5_notes). Contract: docs/INCALL-AUDIT-CONTRACT-2026-09-24.md
(amended twice on 24 Sep: commits 988fc730 adds S3a - pause dispatches first
and is audited in parallel - and f983985a adds the prevention-vs-detection
statement and the audit_id-stability rule. Both are folded in below).

Live on 104.194.8.181 (`mcm-api-new`, hostname `reliablesite`) at
/var/www/prod/socket-api/dist/src/index.js: re-read 24 Sep 2026, md5
176612e08ce51561a59db93e21803e85, 111,142 bytes, mtime 2026-09-23 13:10:20 -
this IS the post-e09+e14+e16+e18 state the FACTS for this build named. Byte
copy not re-taken here; the four already-committed live-bytes copies plus this
patcher's own require_md5 chain pin are the record of it, per the standing
rule that a fifth read-only cat does not get a sixth directory - see git log
for prior live-bytes captures on this md5's predecessors.

================================================================================
WHERE THE SEVEN LOOP VERBS LIVE - MEASURED, NOT ASSUMED
================================================================================

call-hangup, call-transfer, park-call, add-call-conf, remove-call-conf and
conf-member-control are SIX of the nine events in the ONE shared loop e14 and
e16 already stamp (`['call-hangup','remove-call-conf','call-transfer',
'call-seperate','merge-call','add-call-conf','park-call','conf-member-control']`
plus `presence`, which carries no stamp). This edit adds ONE audit call to that
loop, immediately before the single call to
`NatsController_1.NatsController.eslPublishConfernceEvents(data)` that already
ends it, guarded so it only fires for the six named verbs - `call-seperate`,
`merge-call` and `presence` are not in the contract's action table and are left
untouched, exactly as read.

`held-calls` was in this build's brief as "held-calls (hold/unhold)". MEASURED:
it is read-only. `socket.on("held-calls", ...)` calls
`NatsController.publishEvent("callcenter.held.calls", data, 8000)` and answers
the console strip's Take list; it does not put a call on hold or take it off.
`hold`, `unhold`, `isHold`, `is_hold` and `unpark` are all 0 in this bundle
(control: `held` 11, all inside that one read-only handler and its neighbours).
There is no hold/unhold ACTION event in socket-api today. THIS EDIT DOES NOT
AUDIT held-calls, because there is no mutation there to audit - wiring a write
onto a read would manufacture an audit row for something that did not happen.
OPEN, and named rather than quietly skipped: a hold/unhold action verb is not
built yet; when it is, it gets its own edit and its own row here.

`park-call` carries no field distinguishing park from unpark (`park_action`,
`parkAction` both 0). Every `park-call` event is recorded as `call.park`; if a
future edit adds an unpark discriminator this file's action map is the one
line to change.

`record-control` did not exist (0 occurrences). It is a new handler, added
after `held-calls` and before the transcript loop, in the same file.

`company_uuid`: NOT on any browser payload and NOT read anywhere in this
bundle before this edit, but it IS on the verified token. Measured on 181:
default-api's `AuthController.verifySocketToken` (routers/authRoute.js:101,
controllers/AuthController.js:3584) returns `user: req.auth` whole - the same
claims object `x-user-company_uuid` and every other authenticated default-api
route already reads `company_uuid` off of. socket-api assigns that object to
`socket.user` verbatim (see e09/e14/e16). So `socket.user.company_uuid` is
read here for the first time in this bundle, never invented, never taken from
the browser.

================================================================================
THE AUDIT CALL ITSELF
================================================================================

axios, not MainApiService.callMainApi. MainApiService's `mainApi` instance is
wrapped in axios-retry (3 retries, 2^n seconds backoff - up to 14s idle before
giving up), which would blow the contract's 1500ms budget on the FIRST retry.
A dedicated call is used instead, sharing the SAME already-bundled axios
module via `__webpack_require__("axios")` - the identical call
`./src/services/MainApiService.ts` already makes for its own import, just
issued from `SocketController.ts`'s copy of the shared webpack require
function (every module in this bundle receives the same one; this is not a
new dependency). NOT independently runtime-verified here - `node --check`
proves it parses, not that `__webpack_require__("axios")` resolves at
runtime from this second call site. Flagged, not assumed proven.

PRECONDITION (learned on 181, 24 Sep - CA-Q25): README step 35 must have run
FIRST - `PRIVATE_CALL_SECRET` in socket-api's environment (.env line + one
reload). socket-api ships with NO such variable (it sends a compiled-in
literal), so without step 35 this edit refuses `secret-not-configured` on
every verb and writes nothing; in report mode that is 0 rows and a
`would-refuse` line per verb in the ERROR log, in enforce mode it is every
in-call verb refused. Check by hash, never by printing: see step 35.

THE SECRET. `process.env.PRIVATE_CALL_SECRET` ONLY, per e21/e22's own rule:
`secret_1.default.PRIVATE_CALL_SECRET` still resolves to the compiled-in
literal until e22 runs, and e22 runs AFTER this edit in the chain. A second
value is supported: this edit's build brief named it `INTERNAL_SECRET_NEXT`,
but the only rotation variable that exists anywhere in this codebase is
`PRIVATE_CALL_SECRET_NEXT` (e22, e24, e25 - all three use that exact name).
That is a naming mismatch in the brief, not a second variable to add; this
edit uses `PRIVATE_CALL_SECRET_NEXT` so it lines up with the variable e22
actually creates. Named here rather than silently resolved either way.
Preference order for the OUTGOING bearer is NEXT-if-set else PRIMARY, so a
holder can be moved onto a new value by setting the NEXT var alone; the
receiving route (backend-patches/default-api/incall-audit/) accepts either.

THE UUID. `crypto` is not in this bundle (e21/e22, measured: 0). `audit_id`
is a Math.random-seeded v4-shaped string - fine for a correlation id that is
never used as a credential or a security boundary, wrong for anything that
would be. Said here so nobody upgrades its trust level without reading this.

FAIL MODE. `INCALL_AUDIT_FAILCLOSED` unset or anything but the literal word
`enforce` is REPORT: the verb proceeds, one `console.warn` JSON line records
what would have refused. `enforce` makes an audit failure refuse the six loop
verbs (`call-control-refused`, e16's shape, status 503) and refuse
`record-control` (`record-control-refused {code:"audit-unavailable"}`,
contract S3 point 4). Ships UNSET - report mode - same standing rule every
edit in this chain ships under.

================================================================================
S3a - PAUSE IS DISPATCHED FIRST, AUDITED IN PARALLEL
================================================================================

Shape and identity checks (no domain/extension -> `identity`; action outside
the closed set, or a missing/blank reason on pause/stop, or OTHER without
reason_text -> `reason-required`) are LOCAL and run before anything else,
so a pause without a reason still never reaches the switch - unconditionally,
in both modes, per the contract's own words that this is a payload-shape
check and not an enforcement switch.

Once shape+identity pass, for `pause` ONLY: socket-api mints `audit_id`
itself, publishes to esl-manager IMMEDIATELY carrying it, acks the browser,
and starts the audit write in the background with that same id. The row is
tracked in `SocketController.mcmPendingPause` (call_uuid -> {audit_id, actor,
at}) until the write confirms. While a call's pause is unconfirmed: `resume`
and `stop` on that call (in the loop above) and the call's own `call-hangup`
refuse `audit-unavailable` in enforce mode, proceed-with-warn in report mode -
recording cannot be told to restart over an unrecorded pause. A write that
keeps failing is retried every 2s, checked against the SAME pending-map entry
so a resume/stop/hangup that already reconciled it stops the retries; if the
call's own hangup arrives first, the entry is removed and ONE line -
`incall-audit: unreconciled pause` - is raised with the call uuid and actor,
per the contract's prevention-vs-detection split: **API-mediated endings
(resume/stop/hangup through this relay) are PREVENTED from outrunning the
audit; device, far-party and network endings are DETECTED and alerted, never
prevented, because they never pass through socket-api at all.**

Every other `record-control` action (start, resume, stop) and all six loop
verbs keep the S3 order: write, then dispatch, timeout 1500ms, a timeout is a
failure.

`audit_id` is minted once, before the first write attempt, by socket-api, and
never changes across retries - the NATS payload and every retry of the write
carry the same one, so `record-control-done {audit_id}` from esl-manager
correlates with the row even if the row lands late.

================================================================================
WHAT THIS FILE IS
================================================================================

A webpack bundle whose modules are eval()-wrapped string literals. Anchors
that must match EXISTING bytes carry the file's own escaping (backslash-n for
newline, backslash-quote for a quote). New JS this edit inserts is written as
ONE unbroken line per block, using single-quoted JS string literals only - the
same convention e14/e16/e18/e21/e22 use - so it needs neither escape.
"""

MARKER = "MCM_INCALL_AUDIT_V1"

# ---------------------------------------------------------------- anchor R1
# Helper insertion point: the class method e18 already anchors on, still
# unique after e09+e14+e16+e18 (its own OLD_HELPER text is the closing literal
# e18's NEW_HELPER re-emits). No bundle escaping needed: this substring has no
# quote and no newline.
OLD_HELPER = "static async ensureVerifiedUser(socket) {"

_MAP = "SocketController.mcmIncallActionMap"
_HELPERS_JS = (
    "static mcmIncallEnforce() { return String(process.env.INCALL_AUDIT_FAILCLOSED || '').trim() === 'enforce' ? 'enforce' : 'report'; } "
    "static mcmIncallUuid() { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8); return v.toString(16); }); } "
    "static get mcmPendingPause() { if (!SocketController._mcmPendingPause) { SocketController._mcmPendingPause = new Map(); } return SocketController._mcmPendingPause; } "
    "static mcmIncallActionMap(event) { return ({ 'call-hangup': 'call.hangup.other', 'call-transfer': 'call.transfer', 'park-call': 'call.park', 'add-call-conf': 'call.conference.add', 'remove-call-conf': 'call.conference.remove', 'conf-member-control': 'call.conference.member' })[event] || null; } "
    "static async mcmIncallWrite(row) { try { "
    "const mcmPrimary = String(process.env.PRIVATE_CALL_SECRET || '').trim(); "
    "const mcmNext = String(process.env.PRIVATE_CALL_SECRET_NEXT || '').trim(); "
    "const mcmToken = mcmNext || mcmPrimary; "
    "if (!mcmToken) { return { ok: false, why: 'secret-not-configured' }; } "
    "const mcmAx = __webpack_require__('axios'); "
    "const mcmUrl = String(process.env.MAIN_API_URL || '') + '/internal/audit/incall'; "
    "const mcmResp = await mcmAx.default.post(mcmUrl, row, { headers: { Authorization: 'Bearer ' + mcmToken, 'Content-Type': 'application/json' }, timeout: 1500 }); "
    "const mcmOk = !!(mcmResp && mcmResp.status >= 200 && mcmResp.status < 300); "
    "return { ok: mcmOk, audit_id: mcmOk ? (mcmResp.data && mcmResp.data.audit_id) : undefined, why: mcmOk ? 'ok' : ('http-' + (mcmResp && mcmResp.status)) }; "
    "} catch (mcmErr) { return { ok: false, why: (mcmErr && mcmErr.response && ('http-' + mcmErr.response.status)) || (mcmErr && mcmErr.code) || 'network-error' }; } } "
    "static mcmIncallActor(socket) { const u = (socket && socket.user) || {}; return { by: u.uuid || u.user_uuid || u.userUuid || '', ext: String(u.extension || '').trim(), domain: String(u.domain || '').trim(), company_uuid: u.company_uuid || u.companyUuid || '' }; } "
    "static mcmIncallRetryPause(callUuid, row) { setTimeout(function () { "
    "if (!SocketController.mcmPendingPause.has(callUuid)) { return; } "
    "SocketController.mcmIncallWrite(row).then(function (r) { "
    "if (r && r.ok) { SocketController.mcmPendingPause.delete(callUuid); return; } "
    "SocketController.mcmIncallRetryPause(callUuid, row); "
    "}); "
    "}, 2000); } "
)
NEW_HELPER = (
    "/*" + MARKER + " -- contract docs/INCALL-AUDIT-CONTRACT-2026-09-24.md."
    " Audits every in-call verb this bundle can act on before esl-manager is told,"
    " and the new record-control (pause/resume/start/stop) verb, with pause dispatched"
    " first and audited in parallel per S3a. See edits/e31_socket_incall_audit.py.*/ "
    + _HELPERS_JS
    + OLD_HELPER
)

# ---------------------------------------------------------------- anchor R2
# The nine-event loop's single publish call, made unique with its immediate
# predecessor (the call-transfer branch's own console.log). The HTTP-route
# occurrence of the same publish call, elsewhere in this file, is NOT this text.
OLD_LOOP_PUBLISH = (
    'console.log(`[take-call] ${data.domain} ext ${data.value} takes ${data.uuid || data.sipCallId || \\"?\\"}`);\\n'
    '                    }\\n'
    '                    NatsController_1.NatsController.eslPublishConfernceEvents(data);'
)
_LOOP_AUDIT_JS = (
    "{ const mcmAction = SocketController.mcmIncallActionMap(event); if (mcmAction) { "
    "const mcmActor = SocketController.mcmIncallActor(socket); "
    "const mcmTarget = String((data && (data.uuid || data.call_uuid || data.uniqueId || data.sipCallId)) || ''); "
    "const mcmMode = SocketController.mcmIncallEnforce(); "
    "if (event === 'call-hangup' && SocketController.mcmPendingPause.has(mcmTarget)) { "
    "const mcmPending = SocketController.mcmPendingPause.get(mcmTarget); "
    "console.warn(JSON.stringify({ kind: 'incall-audit', decision: 'unreconciled-pause', call_uuid: mcmTarget, actor: mcmPending && mcmPending.actor, audit_id: mcmPending && mcmPending.audit_id, at: new Date().toISOString() })); "
    "SocketController.mcmPendingPause.delete(mcmTarget); "
    "} "
    "const mcmAuditId = SocketController.mcmIncallUuid(); "
    "const mcmRow = { audit_id: mcmAuditId, action: mcmAction, outcome: 'succeeded', entity_type: 'call', entity_uuid: mcmTarget, actor_uuid: mcmActor.by, actor_extension: mcmActor.ext, company_uuid: mcmActor.company_uuid, domain: mcmActor.domain, meta: { permission: 'not-modelled', enforce_mode: mcmMode, action_detail: event }, refusal_code: null }; "
    "const mcmResult = await SocketController.mcmIncallWrite(mcmRow); "
    "if (!mcmResult.ok) { "
    "if (mcmMode === 'enforce') { SocketController.mcmRefuseHangup(socket, _ack, event, data, 503, 'This action could not be recorded and was not sent to the switch.'); return; } "
    "console.warn(JSON.stringify({ kind: 'incall-audit', decision: 'would-refuse', reason: 'audit-unavailable', event: event, target_uuid: mcmTarget, why: mcmResult.why, at: new Date().toISOString() })); "
    "} else { data.audit_id = mcmResult.audit_id || mcmAuditId; } "
    "} } "
)
NEW_LOOP_PUBLISH = (
    'console.log(`[take-call] ${data.domain} ext ${data.value} takes ${data.uuid || data.sipCallId || \\"?\\"}`);\\n'
    '                    }\\n'
    "                    " + _LOOP_AUDIT_JS
    + 'NatsController_1.NatsController.eslPublishConfernceEvents(data);'
)

# ---------------------------------------------------------------- anchor R3
# New handler insertion: between held-calls' close and the transcript loop's
# start. Extracted byte-for-byte from the post-e18 replica (bundle escaping).
OLD_RECORD_ANCHOR = (
    'socket.on(\\"held-calls\\", async (_event, callback) => {\\n'
    '            const user = (socket && socket.user) || {};\\n'
    '            const trustedDomain = String(user.domain || \\"\\").trim();\\n'
    '            const data = { type: \\"held-calls\\", domain: trustedDomain, requested_by: user.uuid || user.user_uuid || \\"\\" };\\n'
    '            const resp = await NatsController_1.NatsController.publishEvent(\\"callcenter.held.calls\\", data, 8000);\\n'
    '            const result = resp && typeof resp === \\"object\\" && \\"ok\\" in resp ? resp : { ok: false, rows: [], error: \\"call manager did not answer\\" };\\n'
    '            if (typeof callback === \\"function\\") {\\n'
    '                callback(Object.assign({ status: result.ok ? 200 : 422 }, result));\\n'
    '            }\\n'
    '        });\\n'
    '        for (let event of [\\n'
    '            \\"transcript\\",'
)
_RECORD_HANDLER_JS = (
    "socket.on('record-control', async (_event, _ack) => { "
    "const data = (_event && _event.data) || {}; "
    "const mcmActor = SocketController.mcmIncallActor(socket); "
    "const mcmMode = SocketController.mcmIncallEnforce(); "
    "const mcmCallUuid = String(data.call_uuid || '').trim(); "
    "const mcmRefuse = function (code) { "
    "const out = { code: code }; "
    "if (typeof _ack === 'function') { _ack(out); } "
    "if (socket && typeof socket.emit === 'function') { socket.emit('record-control-refused', out); } "
    "}; "
    "if (!mcmActor.domain || !mcmActor.ext) { mcmRefuse('identity'); return; } "
    "if (!mcmCallUuid) { mcmRefuse('reason-required'); return; } "
    "const mcmActionMap = { pause: 'call.record.pause', resume: 'call.record.resume', start: 'call.record.start', stop: 'call.record.stop' }; "
    "const mcmAction = mcmActionMap[String(data.action || '')]; "
    "if (!mcmAction) { mcmRefuse('reason-required'); return; } "
    "const mcmReasonCodes = ['PCI_CARD_ENTRY', 'CUSTOMER_REQUEST', 'PII_DISCLOSURE', 'LEGAL_PRIVILEGE', 'INTERNAL_CONSULT', 'OTHER']; "
    "const mcmReasonNeeded = (data.action === 'pause' || data.action === 'stop'); "
    "if (mcmReasonNeeded) { "
    "if (mcmReasonCodes.indexOf(data.reason_code) === -1) { mcmRefuse('reason-required'); return; } "
    "if (data.reason_code === 'OTHER') { const rt = String(data.reason_text || '').trim(); if (!(rt.length > 0 && rt.length <= 240)) { mcmRefuse('reason-required'); return; } } "
    "} "
    "const mcmMeta = { reason_code: data.reason_code || null, reason_text: data.reason_text ? String(data.reason_text).slice(0, 240) : null, client_ts: data.client_ts || null, target_uuid: mcmCallUuid, permission: 'not-modelled', enforce_mode: mcmMode }; "
    "if (data.action === 'pause') { "
    "const mcmAuditId = SocketController.mcmIncallUuid(); "
    "data.tenant_proof = 'socket-api'; data.domain = mcmActor.domain; data.requested_extension = mcmActor.ext; data.requested_by = mcmActor.by; data.audit_id = mcmAuditId; "
    "SocketController.mcmPendingPause.set(mcmCallUuid, { audit_id: mcmAuditId, actor: mcmActor.by, at: Date.now() }); "
    "NatsController_1.NatsController.eslPublishConfernceEvents(data); "
    "if (typeof _ack === 'function') { _ack({ status: 200, ok: true, audit_id: mcmAuditId }); } "
    "const mcmRow = { audit_id: mcmAuditId, action: mcmAction, outcome: 'succeeded', entity_type: 'call', entity_uuid: mcmCallUuid, actor_uuid: mcmActor.by, actor_extension: mcmActor.ext, company_uuid: mcmActor.company_uuid, domain: mcmActor.domain, meta: mcmMeta, refusal_code: null }; "
    "SocketController.mcmIncallWrite(mcmRow).then(function (r) { "
    "if (r && r.ok) { SocketController.mcmPendingPause.delete(mcmCallUuid); return; } "
    "SocketController.mcmIncallRetryPause(mcmCallUuid, mcmRow); "
    "}); "
    "return; "
    "} "
    "if ((data.action === 'resume' || data.action === 'stop') && SocketController.mcmPendingPause.has(mcmCallUuid)) { "
    "if (mcmMode === 'enforce') { mcmRefuse('audit-unavailable'); return; } "
    "console.warn(JSON.stringify({ kind: 'incall-audit', decision: 'would-refuse', reason: 'audit-unavailable', event: 'record-control', action: data.action, target_uuid: mcmCallUuid, at: new Date().toISOString() })); "
    "} "
    "const mcmAuditId2 = SocketController.mcmIncallUuid(); "
    "const mcmRow2 = { audit_id: mcmAuditId2, action: mcmAction, outcome: 'succeeded', entity_type: 'call', entity_uuid: mcmCallUuid, actor_uuid: mcmActor.by, actor_extension: mcmActor.ext, company_uuid: mcmActor.company_uuid, domain: mcmActor.domain, meta: mcmMeta, refusal_code: null }; "
    "const mcmResult2 = await SocketController.mcmIncallWrite(mcmRow2); "
    "if (!mcmResult2.ok) { "
    "if (mcmMode === 'enforce') { mcmRefuse('audit-unavailable'); return; } "
    "console.warn(JSON.stringify({ kind: 'incall-audit', decision: 'would-refuse', reason: 'audit-unavailable', event: 'record-control', action: data.action, target_uuid: mcmCallUuid, why: mcmResult2.why, at: new Date().toISOString() })); "
    "} "
    "data.tenant_proof = 'socket-api'; data.domain = mcmActor.domain; data.requested_extension = mcmActor.ext; data.requested_by = mcmActor.by; "
    "data.audit_id = (mcmResult2.ok && mcmResult2.audit_id) || mcmAuditId2; "
    "NatsController_1.NatsController.eslPublishConfernceEvents(data); "
    "if (typeof _ack === 'function') { _ack({ status: 200, ok: true, audit_id: data.audit_id }); } "
    "}); "
)
NEW_RECORD_ANCHOR = (
    'socket.on(\\"held-calls\\", async (_event, callback) => {\\n'
    '            const user = (socket && socket.user) || {};\\n'
    '            const trustedDomain = String(user.domain || \\"\\").trim();\\n'
    '            const data = { type: \\"held-calls\\", domain: trustedDomain, requested_by: user.uuid || user.user_uuid || \\"\\" };\\n'
    '            const resp = await NatsController_1.NatsController.publishEvent(\\"callcenter.held.calls\\", data, 8000);\\n'
    '            const result = resp && typeof resp === \\"object\\" && \\"ok\\" in resp ? resp : { ok: false, rows: [], error: \\"call manager did not answer\\" };\\n'
    '            if (typeof callback === \\"function\\") {\\n'
    '                callback(Object.assign({ status: result.ok ? 200 : 422 }, result));\\n'
    '            }\\n'
    '        });\\n'
    "        /*" + MARKER + " -- pause dispatches first and audits in parallel (S3a); every"
    " other action is audited before dispatch, 1500ms timeout, timeout = failure.*/\\n"
    "        " + _RECORD_HANDLER_JS + "\\n"
    '        for (let event of [\\n'
    '            \\"transcript\\",'
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "socket-api (104.194.8.181, /var/www/prod/socket-api/dist)",
    "target": "src/index.js",
    "expected_md5": "93518945669af4363c6c261adae54400",
    # THE CHAIN PIN. This edit stacks on e09 + e14 + e16 + e18 and on nothing
    # else - it is inserted BEFORE e21 in the ORDER, so its require_md5 is
    # exactly e21's OLD require_md5 (the post-e18 state e21 used to require).
    "require_md5": [
        "b9d62ca4000f4bf0dd131eef1501f4c3",
        "e2df35f7829118380afbdc9d8f4e1a4e",
        "176612e08ce51561a59db93e21803e85",
        "48e83effc555a86dc5d548e2bbe8be6b",
    ],
    "require_md5_notes": {
        "176612e08ce51561a59db93e21803e85":
            "the 22 Sep 11:40 live bytes with e09, e14, e16 and e18 applied - the post-Step-A state re-read live on 24 Sep",
        "48e83effc555a86dc5d548e2bbe8be6b":
            "the SAME bytes redacted, with e09, e14, e16 and e18 applied",
        "b9d62ca4000f4bf0dd131eef1501f4c3": "the 21 Sep 14:03 live bytes with e09, e14, e16 and e18 applied",
        "e2df35f7829118380afbdc9d8f4e1a4e":
            "the SAME bytes with the 259-byte secret redacted - the replica in this repository - MEASURED here by"
            " applying e09/e14/e16/e18 to the committed 21 Sep 14:03 replica",
    },
    "anchors": [
        (OLD_HELPER, 1),
        (OLD_LOOP_PUBLISH, 1),
        (OLD_RECORD_ANCHOR, 1),
        # e18 must already be on the file.
        ("MCM_TRANSCRIPT_IDENTITY_V1", 3),
        ("mcmStampTenant", 3),
        # e16/e14 must already be on the file: this edit reuses their refusal.
        # mcmRefuseHangup: 1 definition + 3 existing call sites (e18's
        # transcript and cache loops, e14's hangup-only branch is inline).
        ("MCM_CALLCTL_IDENTITY_V1", 1),
        ("mcmRefuseHangup", 4),
        ("call-control-refused", 1),
        # The nine-event loop must really carry these six verbs.
        ("'call-hangup', 'remove-call-conf', 'call-transfer', 'call-seperate', 'merge-call', 'add-call-conf', 'park-call', 'conf-member-control'", 1),
        # held-calls must really be the read-only handler this edit describes.
        ("callcenter.held.calls", 1),
        # Nothing named record-control or audits anything today. Zero here is
        # meaningful because every row above and below is positive.
        ("record-control", 0),
        ("INCALL_AUDIT_FAILCLOSED", 0),
        ("mcmIncallWrite", 0),
        # Positive controls, in the same file. eslPublishConfernceEvents: the
        # loop's own call, the HTTP-route twin and one more the sweep found -
        # this edit does not depend on which, only that the two anchors it
        # matches on are each unique (checked directly, above).
        ("eslPublishConfernceEvents", 3),
        # MAIN_API_URL is already a settings key (MainApiService.ts); this
        # edit reads it from process.env directly rather than through
        # secret_1.default, same discipline as e21/e22 for the secret.
        ("MAIN_API_URL", 3),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the audit helpers, beside mcmStampTenant", OLD_HELPER, NEW_HELPER, 1),
        ("audit the six loop verbs before publish", OLD_LOOP_PUBLISH, NEW_LOOP_PUBLISH, 1),
        ("the new record-control handler", OLD_RECORD_ANCHOR, NEW_RECORD_ANCHOR, 1),
    ],
    "install": [],
    "guard_keys": [],
}
