"""esl-manager lib/index.js - prove whose call it is BEFORE uuid_kill.

Chained AFTER e10 (MCM_C2_ESL_MONITOR_REACH_V1). Live on 104.194.8.181
(`mcm-api-new`, hostname `reliablesite`) at /opt/esl-manager/lib/index.js.
esl-manager is a SYSTEMD service, not pm2.

THE BYTES MOVED UNDER THIS LANE. The replica the guard package pinned
(md5 b32471afe45c1d8a20d3d6c269627cc8, 215,054 bytes, mtime 15 Sep 16:41) is no
longer what is running: another lane applied a conference-control patch at
2026-09-21 14:03:32 UTC and left `index.js.bak-confctl-20260921-140332`, whose
size is exactly those 215,054 bytes. The running file is now
md5 1d1c58dc0c1da978fae1f559970d5753, 217,738 bytes; a byte copy is in
live-bytes/20260921-1403/. Both anchors below occur EXACTLY ONCE in BOTH
copies, so this edit is pinned to either chain base (see `require_md5`).

THE FINDING, re-derived from the running bytes on 21 Sep 2026, with controls.

  hangupUuid             5   (definition, two log strings, one warn, one caller)
  uuid_kill              2
  sip_h_X-Domain        16   <- positive control: the tenant proof, in this file
  cc_queue_id            3   <- positive control: the queue proof, in this file
  callcenter.monitor     3   <- positive control
  zzqq_not_in_this_bundle 0  <- negative control

`CallController.hangupUuid` copies `e.domain` into the payload it publishes to
the live board and NEVER compares it with the target channel. There is no
`show channels`, no `uuid_getvar`, no role read, no queue read. The very proof
it lacks exists sixteen times elsewhere in this same file, so the zero is real.

WHO CAN REACH IT, measured on 181 on 21 Sep, read-only.

  * `hangupUuid` has exactly ONE caller in the whole bundle: the
    `case "call-hangup"` arm of the `callfsevents` NATS subscription.
  * `call-hangup` is named in exactly TWO files on the box:
    /var/www/prod/socket-api/dist/src/index.js and this bundle. The control
    search for `callfsevents` finds socket-api, socket-presence-api and this
    bundle; socket-presence-api has the publish helper but names `call-hangup`
    ZERO times (its own `presence` string is the positive control, 2).
  * So today the ONLY publisher of a `call-hangup` on `callfsevents` is
    socket-api. There is NO internal publisher of hang-ups to exempt, and this
    edit therefore adds NO internal-publisher marker. If one is ever added it
    must be updated before `HANGUP_TENANT_ENFORCE=enforce`.
  * Real traffic, 7 days of `journalctl -u esl-manager`: 5 hangupUuid requests,
    all `fsServer:"127.0.0.1"`, positive control `NatsController callfsevents:
    call-hangup` also 5, negative control 0. This is not a hot path, so the two
    extra `uuid_getvar` calls cost nothing.

WHAT "YOUR OWN LEG" MEANS, and why it is the extension.

  The dialplan service on 181 sets 23 `X-Domain` headers and NO per-user
  header: `grep -oE "X-[A-Za-z0-9_-]+" /opt/fs-xml-api-1.2.5/dialplan_service.py`
  lists X-Domain, X-Billing-Owner-UUID, X-DID, X-Queue, X-CampaignUuid and so
  on, and `sip_h_X-User*` is absent. The only per-person identifier ON the
  channel is the EXTENSION, carried in the channel name
  `sofia/internal/<ext>@<domain>` and in `cid_num`.

  So "own" is: the target channel's extension equals the extension on the
  caller's verified token. That is the same definition the LIVE monitor guard
  already uses for "you cannot monitor your own call" - a positive control in
  the running bytes - and the real shapes are in the journal:

    Monitor takeover: supervisor=9717 target=702226f0-... (3640) domain=1789455782231.mycountrymobile.com
    rescue-action ... "supervisor_extension":"4251" ... "domain":"1789462060143.mycountrymobile.com"

  Four-digit extensions, numeric-prefixed domains - both fit the bundle's own
  EXT_RE /^\\d{3,6}$/ and normalizeDomain.

  NOTE, and it matters for the blast radius: the agent's OWN hang-up on the web
  phone does NOT come through here at all. src/context/dialpad-context.tsx ends
  a call with JsSIP `session.terminate()` - a SIP BYE straight to the switch.
  `call-hangup` is the SUPERVISOR/BOARD path. Even a guard that refused
  everything would leave the ordinary agent's own hang-up button working.

THE DECISION, in order.

  1. No stamped tenant (an unpatched socket-api, or anything else).
     report: allow + `no-tenant-on-request`.  enforce: REFUSE.
     There is no internal-publisher exemption because there is no internal
     publisher (measured above).
  2. The target channel cannot be read at all - `show channels` empty AND
     `uuid_getvar sip_h_X-Domain` empty or -ERR. ESLController.api never
     throws; it RESOLVES "" on a dead connection or a foreign fsServer, so
     "unreadable" is an empty string, not an exception.
     report: allow + `channel-unreadable`.
     enforce: allow if esl-manager's OWN tracked record says the caller's
     extension is the agent on this call (never strand somebody who cannot end
     their own call); otherwise REFUSE.
  3. The proven tenant (X-Domain, else the channel-name domain - the same
     `xDomain || target.domain` fallback the live monitor guard uses) is not
     the caller's.  report: allow + `tenant-mismatch`.  enforce: REFUSE.
     TENANT MISMATCH IS NEVER A POLICY CHOICE. The switch exists only so the
     rollout can be watched; there is no mode in which a cross-company hang-up
     is intended.
  4. Own leg -> ALLOWED, always, in every mode, and the reach is never
     consulted.
  5. Somebody ELSE's call inside your own company -> the SAME reach rule as
     monitoring, under the SAME `MONITOR_QUEUE_ENFORCE` switch and the same
     `data.allowed_queue_uuids` contract (README section 6.1): absent refuses,
     `null` is every contact centre, `[]` is none, a list is those, and the
     queue comes off the LIVE CHANNEL (`uuid_getvar cc_queue_id`), never from
     the browser.

  The decision is taken ONCE, on the requested uuid, and it governs the whole
  request. It is placed BEFORE `Ne(l, ...s)` - the call that tells the live
  board and the CDR side that this call has hung up - so a refusal does not
  leave a call marked ended that is still up.

TWO SWITCHES, ON PURPOSE.

  `HANGUP_TENANT_ENFORCE` - steps 1, 2 and 3. Default report.
  `MONITOR_QUEUE_ENFORCE` - step 5, shared with the monitor guard, because it
  is the same question about the same reach. Default report.

  Anything but the exact word `enforce` is report. Flip the tenant one first
  and the reach one later; that ordering is in ../README.md.

WHERE THE CODE LIVES. `hangupUuid` is in webpack module 551 (`n.CallController`),
and `__mcmMonitor` is exported by module 737, which module 551 already imports
as `c` - the live `liveSnapshot` method does `const h=c.__mcmMonitor;`, one
occurrence, a positive control. So the audited helpers `parseShowChannels`,
`findAgentChannel`, `normalizeDomain` and `normalizeExtension` are reachable
here without duplicating them. `varValue` is NOT exported, so it is duplicated,
byte for byte, in the snippet.

The guard itself is a self-contained IIFE, `__mcmHangup`, with SNIPPET markers
so the harness can lift it out of the REAL patched bundle and drive it, the
same rig `verify-esl-monitor-reach.cjs` uses for `__mcmMonitor`. It takes its
ESL access and its monitor helpers as ARGUMENTS, so it can be run with stubs
and has no hidden dependency on module scope.

This file is NOT an eval() string - the esl bundle is plainly minified and uses
real double quotes. The insert uses real double quotes and contains no newline,
so the file stays one line.
"""

MARKER = "MCM_HANGUP_TENANT_ESL_V1"

# ---------------------------------------------------------------- anchor B1
# Module 551's class head. Exactly once in both chain bases.
CLASS_HEAD = "n.CallController=class{static testing(){"

# ---------------------------------------------------------------- anchor B2
# The end of hangupUuid's const list, immediately before the tracker update and
# the kill loop. Exactly once in both chain bases.
PRE_KILL = ');Ne(l,...s),console.log("CallController.hangupUuid request:"'

GUARD = (
    "/*MCM_HANGUP_GUARD_SNIPPET_START*/"
    "/*" + MARKER + " -- whose call is this, and may you end it?"
    " The tenant is read off the LIVE CHANNEL and compared with the tenant socket-api stamped"
    " from the verified token. Ending your OWN leg is always allowed. Ending somebody else's"
    " follows the monitoring reach, data.allowed_queue_uuids. Report by default:"
    " HANGUP_TENANT_ENFORCE for the tenant, MONITOR_QUEUE_ENFORCE for the reach."
    " See edits/e15_esl_hangup_tenant.py.*/"
    "const __mcmHangup=(function(){"
    "\"use strict\";"
    "const EXT_RE=/^\\d{3,6}$/;"
    "const QID_RE=/^[0-9a-f]{24}$/i;"
    "const fallbackDomain=function(v){return String(v==null?\"\":v).trim().toLowerCase().split(\";\")[0].split(\":\")[0].trim();};"
    "const fallbackExt=function(v){return String(v==null?\"\":v).trim().replace(/^sip:/i,\"\").split(\"@\")[0].replace(/_(web|mobile|pstn|hw|p\\d{1,3})$/i,\"\");};"
    # varValue is defined inside the monitor IIFE and not exported, so it is duplicated here.
    "const varValue=function(raw){const v=String(raw==null?\"\":raw).trim();"
    "if(!v||v===\"_undef_\"||v.indexOf(\"-ERR\")===0)return\"\";return v;};"
    "const enforcing=function(name){return String(process.env[name]||\"\").trim()===\"enforce\";};"
    "async function decide(input){"
    "const i=input||{};"
    "const data=(i.data&&typeof i.data===\"object\")?i.data:{};"
    "const mon=i.monitor||{};"
    "const nd=typeof mon.normalizeDomain===\"function\"?mon.normalizeDomain:fallbackDomain;"
    "const ne=typeof mon.normalizeExtension===\"function\"?mon.normalizeExtension:fallbackExt;"
    "const api=typeof i.api===\"function\"?i.api:null;"
    "const fsServer=i.fsServer;"
    "const tenantEnforce=enforcing(\"HANGUP_TENANT_ENFORCE\");"
    "const reachEnforce=enforcing(\"MONITOR_QUEUE_ENFORCE\");"
    "const askedDomain=nd(data.domain);"
    "const askedExt=ne(data.requested_extension||data.supervisor_extension||data.extension);"
    "const askedBy=String(data.requested_by||\"\");"
    "const targetUuid=String(i.requestedUuid||\"\").trim().toLowerCase();"
    "const tracked=i.tracked||null;"
    "const out=function(allow,decision,reason,gate,extra){"
    "if(decision)console.warn(JSON.stringify(Object.assign({kind:\"hangup-tenant\",decision:decision,"
    "reason:reason,gate:gate||\"\",requested_by:askedBy,requested_extension:askedExt,"
    "target_uuid:targetUuid,domain:askedDomain,at:new Date().toISOString()},extra||{})));"
    "return{allow:allow,decision:decision||\"allowed\",reason:reason};};"
    # 1. nothing proved the tenant. No internal publisher exists to exempt.
    "if(!askedDomain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"no-tenant-on-request\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"no-tenant-on-request\",\"HANGUP_TENANT_ENFORCE\");}"
    # 2. read the target channel. api() resolves "" on failure and never throws.
    "let rows=[];"
    "if(api&&typeof mon.parseShowChannels===\"function\"){"
    "try{rows=mon.parseShowChannels(await api(\"show channels as json\",\"\",fsServer));}catch(err){rows=[];}}"
    "let chan=null;"
    "if(rows.length&&typeof mon.findAgentChannel===\"function\"){"
    "try{chan=mon.findAgentChannel(rows,{uuid:targetUuid,domain:askedDomain});}catch(err){chan=null;}}"
    "let xRaw=\"\";"
    "if(api){try{xRaw=String(await api(\"uuid_getvar\",targetUuid+\" sip_h_X-Domain\",fsServer)||\"\");}catch(err){xRaw=\"\";}}"
    "const xDomain=nd(varValue(xRaw));"
    "const provenDomain=xDomain||(chan?nd(chan.domain):\"\");"
    "const chanExt=chan?ne(chan.extension||chan.cid_num):\"\";"
    "const trackedExt=ne((tracked&&(tracked.agent_extension||tracked.agentExtension))||\"\");"
    "const trackedDomain=nd((tracked&&tracked.domain)||\"\");"
    "const mine=!!(askedExt&&EXT_RE.test(askedExt));"
    "const ownByChannel=!!(mine&&chanExt&&chanExt===askedExt);"
    "const ownByTracked=!!(mine&&trackedExt&&trackedExt===askedExt&&(!trackedDomain||trackedDomain===askedDomain));"
    # 3. the switch could not tell us whose call this is.
    "if(!provenDomain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"channel-unreadable\",\"HANGUP_TENANT_ENFORCE\");"
    "if(ownByTracked)return out(true,\"allowed\",\"own-leg-unreadable-channel\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"channel-unreadable\",\"HANGUP_TENANT_ENFORCE\");}"
    # 4. a different company. Never a policy choice; report only makes it visible first.
    "if(provenDomain!==askedDomain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"tenant-mismatch\",\"HANGUP_TENANT_ENFORCE\",{channel_domain:provenDomain});"
    "return out(false,\"refused\",\"tenant-mismatch\",\"HANGUP_TENANT_ENFORCE\",{channel_domain:provenDomain});}"
    # 5. your own leg. Always, in every mode, without consulting the reach.
    "if(ownByChannel)return{allow:true,decision:\"allowed\",reason:\"own-leg\"};"
    # 6. somebody else's call in your own company: the monitoring reach decides.
    "const hasReach=Object.prototype.hasOwnProperty.call(data,\"allowed_queue_uuids\");"
    "const reach=hasReach?data.allowed_queue_uuids:undefined;"
    "let why=\"\";let queueId=\"\";"
    "if(!hasReach){why=\"no-reach-on-request\";}"
    "else if(reach===null){}"
    "else if(!Array.isArray(reach)){why=\"reach-malformed\";}"
    "else if(reach.length===0){why=\"reach-empty\";}"
    "else{let qRaw=\"\";"
    "if(api){try{qRaw=String(await api(\"uuid_getvar\",targetUuid+\" cc_queue_id\",fsServer)||\"\");}catch(err){qRaw=\"-ERR read failed\";}}"
    "queueId=varValue(qRaw);"
    "if(qRaw.trim().indexOf(\"-ERR\")===0){why=\"queue-unreadable\";}"
    "else if(!queueId){why=\"not-a-queue-call\";}"
    "else if(!QID_RE.test(queueId)){why=\"queue-id-malformed\";}"
    "else{const allowed=reach.map(function(q){return String(q==null?\"\":q).trim().toLowerCase();})"
    ".filter(function(q){return QID_RE.test(q);});"
    "if(allowed.indexOf(queueId.toLowerCase())===-1){why=\"queue-not-in-reach\";}}}"
    "if(why){const extra={queue_uuid:queueId||\"\",target_extension:chanExt};"
    "if(!reachEnforce)return out(true,\"would-refuse\",why,\"MONITOR_QUEUE_ENFORCE\",extra);"
    "return out(false,\"refused\",why,\"MONITOR_QUEUE_ENFORCE\",extra);}"
    "return{allow:true,decision:\"allowed\",reason:\"in-reach\"};}"
    "return{decide:decide,varValue:varValue};})();"
    "/*MCM_HANGUP_GUARD_SNIPPET_END*/"
)

CALL = (
    ");/*" + MARKER + "*/const mcmHangupDecision=await __mcmHangup.decide({data:e,requestedUuid:t,"
    "tracked:r,api:o.ESLController&&o.ESLController.api?o.ESLController.api.bind(o.ESLController):null,"
    "fsServer:n,monitor:c&&c.__mcmMonitor});"
    "if(!mcmHangupDecision.allow)return;"
    'Ne(l,...s),console.log("CallController.hangupUuid request:"'
)

SPEC = {
    "marker": MARKER,
    "service": "esl-manager (104.194.8.181, /opt/esl-manager/lib) - SYSTEMD, not pm2",
    "target": "index.js",
    # Informational. The live file moved on 21 Sep 14:03; require_md5 is what refuses.
    "expected_md5": "1d1c58dc0c1da978fae1f559970d5753",
    # THE CHAIN PIN. This edit stacks on e10 and on nothing else that was tested.
    "require_md5": [
        "0bb599e1e1ba91775e760d24c22143e3",
        "9c308f797e2ea3149a9ab77b0aa5afe9",
    ],
    "require_md5_notes": {
        "0bb599e1e1ba91775e760d24c22143e3": "the 21 Sep 14:03 live bytes with e10 applied",
        "9c308f797e2ea3149a9ab77b0aa5afe9": "the 15 Sep pinned replica with e10 applied",
    },
    "anchors": [
        (CLASS_HEAD, 1),
        (PRE_KILL, 1),
        # e10 must already be on the file. This edit does not call its code, but
        # the ORDER is minter -> socket-api -> esl-manager reach -> this.
        ("MCM_C2_ESL_MONITOR_REACH_V1", 1),
        # The bridge this edit relies on: module 551 already reaches __mcmMonitor.
        ("const h=c.__mcmMonitor;", 1),
        ("n.__mcmMonitor=__mcmMonitor", 1),
        # Positive controls in the same file.
        ("sip_h_X-Domain", 16),
        ("cc_queue_id", 4),
        ("uuid_kill", 2),
        ("MCM_MONITOR_SNIPPET_START", 1),
        # The retired S-3 guard must not be on the bundle.
        ("MCM_MONITOR_QUEUE_V1", 0),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the hang-up guard, self-contained beside CallController", CLASS_HEAD, GUARD + CLASS_HEAD, 1),
        ("decide before the tracker update and before uuid_kill", PRE_KILL, CALL, 1),
    ],
    "install": [],
    "guard_keys": [],
}
