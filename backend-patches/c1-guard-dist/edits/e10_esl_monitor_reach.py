"""esl-manager lib/index.js - intersect the caller's reach with the call's queue.

Step 11 of the ORDER, the half the guard package deliberately left NOT BUILT.
Live on 104.194.8.181 (`mcm-api-new`, hostname `reliablesite`) at
/opt/esl-manager/lib/index.js, md5 b32471afe45c1d8a20d3d6c269627cc8, 215,054
bytes, one line, mtime 2026-09-15 16:41:55 UTC. Counted in it, 21 Sep 2026:

    allowed_queue_uuids   0        may_monitor   0        monitor_scope   0
    sip_h_X-Domain       16  <- control, the tenant proof it sits beside
    cc_queue_id           3  <- control, the queue-bridge and queue-hangup handlers
    callcenter.monitor    3  <- control, the two entry points into monitorCall
    zzqq_not_in_this_bundle 0  <- negative control, the search can see an absence

Today any signed-in person may listen, whisper, barge or take over ANY live call
in their own company. `MonitorController.monitorCall` proves the tenant domain
off the channel and refuses you your own call, and reads no role and no queue.

THE ONE WIRE CONTRACT. `data.allowed_queue_uuids`, and nothing else.

    absent   the carrier half is not deployed   REFUSE (report: log and allow)
    null     every contact centre in the tenant  no queue filter
    []       none, and that includes may_monitor false  REFUSE, always
    [ids]    those contact centres, 24-hex ObjectIds    resolve the call's queue
             off the channel and refuse unless it is in the list

`null` and `[]` are different values and stay different. Reading `[]` as "no
filter" is the exact shape of bug that turns a narrowing into a widening.

WHY THIS FIELD AND NOT S-3's `data.monitor_scope`. Measured, not assumed: the
audited socket-api edit (e09_socket_monitor_scope.py:114) always assigns
`data.allowed_queue_uuids`, and S-3's esl patcher read `data.monitor_scope`,
which nothing sends. Deployed as they stood, S-3's `!mcmScope` branch refused
every monitor request on the platform. Four reasons this lane moved the reader
rather than the sender:

  1. socket-api is the newer, audited half. Its live bytes are md5-pinned and
     its whole lifecycle exercised. Re-deriving anchors in 99,729 bytes of
     eval-wrapped webpack to add a redundant field buys no security.
  2. `may_monitor: false` is ALREADY encoded, in the safe direction, as `[]` -
     e09 line 114 writes `[]` for exactly that case, and `[]` means refuse.
     A separate boolean would be a SECOND source of truth for one decision, and
     when `may_monitor:true` meets `queue_uuids:[]` somebody has to pick a
     winner. That is how a narrowing becomes a widening.
  3. `undefined` and `null` survive JSON distinctly - JSON.stringify omits an
     undefined key - so "field missing, fail closed" needs no boolean.
  4. S-3's `monitor_scope` also carried `system_role`. The switch must not
     decide on a role: that belongs at the minter, where the role is resolved.

So `may_monitor false -> REFUSE` holds, by the encoding, and is tested.

THE QUEUE COMES OFF THE LIVE CHANNEL, NEVER FROM THE BROWSER. `uuid_getvar
<target> cc_queue_id`, beside the `sip_h_X-Domain` tenant proof, for the same
reason: esl-manager is the only participant that can read the truth of the
target channel instead of a claim about it. The chain that puts the variable
there was measured on 181 on 2026-09-20 and is recorded in
docs/CORRECTION-S3-2026-09-20.md: fs-xml-api sets `sip_h_X-Queue` to the queue
document's _id; callcenter-queue.lua reads it into `cc_queue_id`; and
`stamp_queue_bridge_vars` sets the same variable on the BRIDGED agent leg,
which is the leg a monitor targets.

REPORT THEN ENFORCE. `MONITOR_QUEUE_ENFORCE`, default report, the pattern
proven in c2-recordings-scope and used by e09. Anything but the exact word
`enforce` logs one `would-refuse` line and lets the request through, so a
supervisor whose real job is wider than their membership row says is SEEN
before they are refused. A wrong refusal here is a supervisor who cannot
listen to their own contact centre, so this ships in report.

It is deliberately NOT the same variable as socket-api's
`MONITOR_SCOPE_ENFORCE`: two processes, two unit files, and the order needs
them flipped independently.

WHERE IT SITS. Immediately after the tenant proof and before anything is
originated, so a refusal costs one `uuid_getvar` and never a channel. Both
entry points - the `callcenter.monitor` NATS request/reply and the
`case "call-monitor"` on the ESL event stream - call `monitorCall(data)`, so
one guard inside it covers both.

WHAT THIS DOES NOT COVER, stated so nobody reads a gap as a fix:

  * socket-api's `POST /api/v1/monitor-call` (behind `InternalServerCall`,
    internal hosts only) publishes to `callcenter.monitor` with a body-built
    payload and sets no reach. Under enforce it is refused as
    `no-reach-on-request`, which is fail-closed and correct, and which will
    stop that route working. Measured on 181: `monitor-call` appears in
    exactly ONE file under /var/www/prod, socket-api's own bundle, with
    `callcenter.monitor` finding the same one file as a control - so no other
    prod service calls it. That is not a proof that nothing outside
    /var/www/prod does. Watch report mode for it.
  * `CallController.hangupUuid` - the rescue hang-up from the live-calls board
    - is a DIFFERENT controller on a different event, with no tenant proof and
    no reach on its payload. It is not reachable from monitorCall and is not
    touched here. Ending a call you are already barged into is your own leg
    and needs nothing. See ../README.md section 6.1.

This file is NOT an eval() string - the esl bundle is plainly minified, and the
surrounding code uses real double quotes. The insert therefore uses real double
quotes and contains no newline, so the file stays one line.
"""

MARKER = "MCM_C2_ESL_MONITOR_REACH_V1"

# Exactly once in the live bytes; the spec asserts that, with controls.
ANCHOR = "const targetExtension=target.extension||normalizeExtension(target.cid_num);"

GUARD = (
    "/*" + MARKER + " -- which contact centre is this call in, and is it one of yours?"
    " The reach is data.allowed_queue_uuids: absent refuses, null is every queue, [] is none,"
    " a list is those. The queue is read off the LIVE CHANNEL, never from the browser."
    " Report by default; only the exact word enforce refuses. See edits/e10_esl_monitor_reach.py.*/"
    "const mcmEnforce=String(process.env.MONITOR_QUEUE_ENFORCE||\"\").trim()===\"enforce\";"
    "const mcmQueueIdLike=/^[0-9a-f]{24}$/i;"
    "const mcmHasReach=!!data&&typeof data===\"object\"&&Object.prototype.hasOwnProperty.call(data,\"allowed_queue_uuids\");"
    "const mcmReach=mcmHasReach?data.allowed_queue_uuids:undefined;"
    "let mcmQueueId=\"\";let mcmWhy=\"\";"
    "let mcmSay=\"You can only listen to calls in the contact centres you look after.\";"
    "if(!mcmHasReach){mcmWhy=\"no-reach-on-request\";mcmSay=\"Sign in again to monitor calls.\";}"
    "else if(mcmReach===null){}"
    "else if(!Array.isArray(mcmReach)){mcmWhy=\"reach-malformed\";}"
    "else if(mcmReach.length===0){mcmWhy=\"reach-empty\";}"
    "else{let mcmRaw=\"\";let mcmRead=true;"
    "try{mcmRaw=String(await sw.api(\"uuid_getvar\",target.uuid+\" cc_queue_id\",targetFs)||\"\");}"
    "catch(mcmErr){mcmRead=false;}"
    "mcmQueueId=varValue(mcmRaw);"
    "if(!mcmRead||mcmRaw.trim().indexOf(\"-ERR\")===0){mcmWhy=\"queue-unreadable\";"
    "mcmSay=\"We could not tell which contact centre that call is in, so it was not joined.\";}"
    "else if(!mcmQueueId){mcmWhy=\"not-a-queue-call\";}"
    "else if(!mcmQueueIdLike.test(mcmQueueId)){mcmWhy=\"queue-id-malformed\";"
    "mcmSay=\"We could not tell which contact centre that call is in, so it was not joined.\";}"
    "else{const mcmAllowed=mcmReach.map(function(q){return String(q==null?\"\":q).trim().toLowerCase();})"
    ".filter(function(q){return mcmQueueIdLike.test(q);});"
    "if(mcmAllowed.indexOf(mcmQueueId.toLowerCase())===-1){mcmWhy=\"queue-not-in-reach\";}}}"
    # One line, and it never names another contact centre - only the one this call is in.
    "if(mcmWhy){console.warn(JSON.stringify({kind:\"monitor-queue\","
    "decision:mcmEnforce?\"refused\":\"would-refuse\",reason:mcmWhy,"
    "requested_by:(data&&data.requested_by)||\"\",supervisor_extension:supervisor,"
    "target_uuid:target.uuid,queue_uuid:mcmQueueId||\"\",domain:domain,"
    "at:new Date().toISOString()}));"
    "if(mcmEnforce)return{ok:false,error:mcmSay};}"
    "else if(mcmQueueId){data.resolved_queue_uuid=mcmQueueId;}"
)

SPEC = {
    "marker": MARKER,
    "service": "esl-manager (104.194.8.181, /opt/esl-manager/lib) - SYSTEMD, not pm2",
    "target": "index.js",
    "expected_md5": "b32471afe45c1d8a20d3d6c269627cc8",
    # THE BASE PIN. Same reason as e09: another session rewrote this bundle on
    # 21 Sep at 14:03. Both bases are NAMED; neither replaces the other.
    "require_md5": [
        "b32471afe45c1d8a20d3d6c269627cc8",
        "1d1c58dc0c1da978fae1f559970d5753",
        "5e8f15b4636cbdf7844d165092731187",
        "3b77824f70499e575aaccdf566b028fd",
    ],
    "require_md5_notes": {
        "5e8f15b4636cbdf7844d165092731187":
            "181 on 22 Sep 11:40:52, 218,225 bytes, read read-only",
        "b32471afe45c1d8a20d3d6c269627cc8": "the 15 Sep pinned replica this edit was written against",
        "1d1c58dc0c1da978fae1f559970d5753": "181 on 21 Sep 14:03:32, 217,738 bytes, read read-only",
        "3b77824f70499e575aaccdf566b028fd":
            "181 on 23 Sep 08:56:44, 218,207 bytes, codex/multileg-controls deploy",
    },
    "anchors": [
        (ANCHOR, 1),
        ("class MonitorController{static async monitorCall(data,sw){", 1),
        ('console.warn("Monitor refused: tenant mismatch requested="', 1),
        ("const varValue=function(raw){", 1),
        ("varValue", 3),
        ("cc_queue_id", 3),
        ("sip_h_X-Domain", 16),
        ("callcenter.monitor", 3),
        ("MCM_MONITOR_SNIPPET_START", 1),
        # The retired S-3 guard must not be on the bundle: two guards would
        # refuse twice, and that one reads a field nothing sends. Zero here is
        # meaningful because every other row above is a positive control.
        ("MCM_MONITOR_QUEUE_V1", 0),
    ],
    "edits": [
        ("the reach guard, after the tenant proof and before any originate",
         ANCHOR, GUARD + ANCHOR, 1),
    ],
    "install": [],
    "guard_keys": [],
}
