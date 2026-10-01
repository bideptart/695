"""esl-manager lib/index.js - prove whose channel it is before uuid_transfer,
uuid_setvar, valet_park and `conference ... dial`, not only before uuid_kill.

Chained AFTER e15 (MCM_HANGUP_TENANT_ESL_V2), which is chained after e10. Live
on 104.194.8.181 (`mcm-api-new`, hostname `reliablesite`) at
/opt/esl-manager/lib/index.js. SYSTEMD, not pm2. Re-hashed at the start of this
revision: md5 1d1c58dc0c1da978fae1f559970d5753, 217,738 bytes, mtime
2026-09-21 14:03:32 - unchanged. Byte copy in live-bytes/20260921-1403/.

================================================================================
WHAT THE SWEEP FOUND, AND WHAT THIS CLOSES
================================================================================

The full table, with its controls, is in ../RESCUE-HANGUP-EVIDENCE.md. e15
closed the two kill paths. These five were left open, each taking a
BROWSER-supplied identifier with nothing comparing the target channel to the
caller's tenant:

  call-transfer   transferUuid    uuid_setvar x7, uuid_transfer
                  socket-api forces `value` to the caller's OWN extension and
                  refuses a blank one, so this is a denial of service on
                  somebody else's call, NOT a redirection to the attacker. That
                  is verified below, not assumed. But `forward_value`,
                  `forwardValue`, `name`, `forward_name`, `forwardName` and the
                  transfer TYPE are all browser fields, and `r=V(...)` decodes
                  percent-escapes before it is written to the channel by
                  `uuid_setvar ... sip_h_X-ForwardName`.
  call-seperate   seperateCall    uuid_setvar, uuid_transfer
                  THE WORST OF THE FIVE. `uuid_transfer ${uniqueId} ${newcall}
                  XML internal` - a browser-named channel sent to a
                  browser-named destination. socket-api stamps nothing on it
                  today. This is redirection, not denial of service.
  add-call-conf   addCallToConf   uuid_transfer, conference ... dial
                  `conference ${confId} dial {sip_from_user=${sipUser},
                  sip_h_X-Domain=${domain},conference_name=${confId}}loopback/
                  ${newcall}/internal` - four browser fields inside an
                  originate-style variable block.
  merge-call      mergeCall       uuid_transfer x2, conference ... dial
                  The legs come from the `bridgeCalls` store, but the store is
                  platform-wide and the KEY is a browser `sipCallId`.
  park-call       parkCall        valet_info, valet_park
                  The leg comes from server state, but `i=e.domain||r.domain`
                  lets the BROWSER name the park lot, so a call can be parked
                  into another tenant's lot for that tenant to pick up.

================================================================================
THE RULE, THE SAME ONE e15 IS BUILT ON
================================================================================

Enumerate every identifier that can reach a channel-affecting command, however
derived, and run the SAME per-target decision on EACH one. This edit does not
write a second guard: it reuses `__mcmHangup.decideTargets` and
`__mcmHangup.identity`, which e15 put in THIS module, so there is exactly one
tenant decision on the box and one place to audit.

  own leg            always allowed, in every mode - nobody is stranded acting
                     on their own call
  somebody else's    the monitoring reach rule, under MONITOR_QUEUE_ENFORCE
  tenant mismatch    refused under HANGUP_TENANT_ENFORCE
  all report-default anything but the exact word `enforce` logs one
                     `would-refuse` line and allows

Unlike a hang-up, which may kill a subset of its targets, a transfer, a merge,
a separation, a park and a conference add are ATOMIC: if any one target is
refused the whole action does not happen. That is why this file asks
`decideTargets` for the kept list and compares its LENGTH.

================================================================================
THREE THINGS THIS ADDS THAT e15 DID NOT NEED
================================================================================

1 · A CONFERENCE IS YOURS ONLY BY SWITCH STATE, NEVER BY NAME.

  Measured on the live bytes: esl-manager names a conference it creates itself
  `${callerUniqueId}_${childUniqueId}` (`I=async e=>{...const r=`${t}_${a}`...}`),
  so a conference name is NOT a guessable counter and is NOT shared across
  tenants - it is as unguessable as the two FreeSWITCH uuids in it. That is a
  real cost to an attacker, and it is NOT authorization: a name can be read off
  a CDR, a recording file or a support ticket exactly like a uuid.

  So the name is never the proof. `confOk` takes the LIVE member list
  (`Le(confId)`, the `conferenceMembers` store) and refuses if ANY member
  carries a domain that is not the caller's stamped tenant. When the member
  list is empty - a conference that has not been created yet - it falls back to
  the uuid parts of the name, and those parts are then proved as ordinary
  targets against the live channel. Neither path ever trusts the string.

2 · uuid_setvar MAY ONLY NAME A VARIABLE FROM A FIXED ALLOWLIST.

  No browser names a variable anywhere in this bundle today - every
  `uuid_setvar` arg is a template with a LITERAL name. `SETVAR_ALLOW` holds
  exactly those nine literals, the call sites pass what they will name, and
  exercise/verify-callctl-tenant.cjs asserts STATICALLY that every browser-
  reachable `uuid_setvar` in the patched bundle still names one of them. The
  runtime test is belt and braces; the static assertion is the proof.

3 · NO BROWSER STRING REACHES AN ESL COMMAND LINE UNVALIDATED.

  `ESLController.api` sends `[cmd, arg].join(" ")` to modesl, and
  `ESLController.event` sends `bgapi(command, arg)`. Both are ONE LINE on the
  ESL wire, so a newline in a value would end that line and begin another. The
  dial strings are worse: `{a=b,c=d}endpoint` means a `}` or a `,` in a browser
  value adds channel variables of the attacker's choosing.

  `SAFE_RE` is therefore a deliberately narrow allowlist -
  letters, digits and `. _ @ : + * # | / -` - which admits every legitimate
  value measured (an extension, an E.164 number, a `<uuid>_<uuid>` conference
  id, a `<digits>.mycountrymobile.com` domain, and the eight fixed transfer
  contexts) and admits no space, no brace, no comma, no equals sign and no
  newline. An empty value is not this check's business; the handlers already
  refuse the ones that are required.

================================================================================
NO HIDDEN MODULE DEPENDENCY - THE LESSON OF THE OTHER LANE'S DEFECT
================================================================================

Re-verified statically on the live bytes, with its control: `__mcmConfCtl` is
declared exactly ONCE, in the module loaded as `_=t(263)`, and that module
exports it ZERO times (`n.__mcmConfCtl` = 0) - against the control
`n.__mcmMonitor=__mcmMonitor` = 1, which is how this module legitimately
reaches the monitor helpers as `c.__mcmMonitor` (1 occurrence). Module 551
references `__mcmConfCtl` BARE three times, at byte 39935 in `confMemberControl`
and at 49014 and 49148 in `addCallToConf`'s conference branch. On a static
reading both handlers throw ReferenceError. NOT THIS LANE'S PATCH AND NOT FIXED
HERE.

`__mcmCallCtl` therefore depends on `__mcmConfCtl` for nothing, reaches `o`
(the ESL module) and `c` (the monitor module) ONLY through lazy accessors
evaluated at call time inside its own closure - never from a handler's scope,
where `c`, `i` and `e` are all shadowed by locals in at least one of the five
handlers - and wraps its one module-scope reference, `Le`, in try/catch so a
future bundle that drops it degrades to `conference-unreadable` instead of
throwing.

`__mcmHangup` is reached the same way, and it is in THIS module: e15 inserts it
immediately before `n.CallController=class`, which the anchor below pins.

This file is NOT an eval() string - the esl bundle is plainly minified and uses
real double quotes. The insert uses real double quotes and contains no newline.
"""

MARKER = "MCM_CALLCTL_TENANT_ESL_V1"

# ---------------------------------------------------------------- anchor D1
# e15 inserts __mcmHangup immediately before this, so __mcmCallCtl lands after it.
CLASS_HEAD = "n.CallController=class{static testing(){"

# ---------------------------------------------------------------- anchor D2
OLD_TRANSFER = ('const l=ye(n)||n,s=O.get(l),u=A(t),d=`${l} ${a} XML ${u}`,'
                '_=s?Object.assign(Object.assign({},s),{forward_type:t,')

# ---------------------------------------------------------------- anchor D3
OLD_SEPARATE = ("static async seperateCall(e){const n=e.fsServer,t=e.uniqueId,a=e.confId,r=e.newcall;")

# ---------------------------------------------------------------- anchor D4
OLD_CONF_ADD = "static async addCallToConf(e){(null==e?void 0:e.confId)?S(e):I(e)}"

# ---------------------------------------------------------------- anchor D5
OLD_CONF_CREATE = ');console.log(`Creating conference from bridged calls confId=${r} anchorUuid=${t}'

# ---------------------------------------------------------------- anchor D6
OLD_MERGE = ("static async mergeCall(e){const n=l.store.getState().bridgeCalls."
             "filter(n=>n.sipCallId===e.sipCallId);if(n.length>0){")

# ---------------------------------------------------------------- anchor D7
OLD_PARK = ('if(!a||!i)return void console.warn(`Park: cannot resolve leg or domain '
            'sipCallId=${t} leg=${a||"none"} domain=${i||"none"}`);const s=`park-${i}`')

GUARD = (
    "/*MCM_CALLCTL_GUARD_SNIPPET_START*/"
    "/*" + MARKER + " -- whose channel is this, and may you move, merge, park or separate it?"
    " Every identifier that can reach uuid_transfer, uuid_setvar, valet_park or a conference dial"
    " is put through the SAME per-target decision the hang-up guard uses, taken off the LIVE"
    " channel. A conference is yours only by switch state, never by the name a browser sent."
    " No browser string reaches an ESL command line outside a narrow allowlist, and no browser"
    " ever names a channel variable. Report by default: HANGUP_TENANT_ENFORCE for the tenant,"
    " MONITOR_QUEUE_ENFORCE for the reach. See edits/e17_esl_callctl_tenant.py.*/"
    "const __mcmCallCtl=(function(){"
    "\"use strict\";"
    "const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;"
    # Every variable name a browser-reachable uuid_setvar may name. Nothing lets
    # a browser choose one today; this makes that permanent.
    "const SETVAR_ALLOW=[\"conference_callback\",\"forward_type\",\"forward_value\",\"forward_name\","
    "\"sip_h_X-ForwardType\",\"sip_h_X-ForwardValue\",\"sip_h_X-ForwardName\",\"ai_agent_status\",\"transcript\"];"
    # An ESL command is one line, and a dial string is {a=b,c=d}endpoint.
    "const SAFE_RE=/^[A-Za-z0-9._@:+*#|\\/-]{1,256}$/;"
    "const safeArg=function(v){const s=String(v==null?\"\":v);return s.length===0||SAFE_RE.test(s);};"
    "const varAllowed=function(v){return SETVAR_ALLOW.indexOf(String(v==null?\"\":v))!==-1;};"
    "const enforcing=function(n){return String(process.env[n]||\"\").trim()===\"enforce\";};"
    # o and c are module bindings. Resolved lazily so no handler's local can
    # shadow them and nothing is dereferenced while the module is still loading.
    "const eslApi=function(){try{return(o.ESLController&&o.ESLController.api)?"
    "o.ESLController.api.bind(o.ESLController):null;}catch(err){return null;}};"
    "const monitor=function(){try{return c&&c.__mcmMonitor;}catch(err){return null;}};"
    "const fallbackDomain=function(v){return String(v==null?\"\":v).trim().toLowerCase()"
    ".split(\";\")[0].split(\":\")[0].trim();};"
    "const nd=function(v){const m=monitor()||{};return typeof m.normalizeDomain===\"function\""
    "?m.normalizeDomain(v):fallbackDomain(v);};"
    "const ne=function(v){const m=monitor()||{};return typeof m.normalizeExtension===\"function\""
    "?m.normalizeExtension(v):String(v==null?\"\":v).trim().split(\"@\")[0];};"
    "const who=function(data){return __mcmHangup.identity(data||{},nd,ne);};"
    # The live member list. One module-scope reference, and it cannot throw out.
    "const membersOf=function(id){try{const l=Le(String(id==null?\"\":id).trim());"
    "return Array.isArray(l)?l:[];}catch(err){return[];}};"
    "const say=function(fields){console.warn(JSON.stringify(fields));};"
    # -------------------------------------------------- the conference, by state
    "function confOk(confId,data,members){"
    "const id=String(confId==null?\"\":confId).trim();"
    "const me=who(data);"
    "if(!id)return{ok:false,reason:\"no-conference\",prove:[]};"
    "const list=Array.isArray(members)?members:[];"
    "if(list.length){"
    "for(let n=0;n<list.length;n++){const m=list[n];const d=m?nd(m.domain):\"\";"
    "if(d&&d!==me.domain)return{ok:false,reason:\"conference-other-tenant\",prove:[]};}"
    "return{ok:true,reason:\"conference-in-tenant\",prove:[]};}"
    # No members yet. esl-manager names a conference <a-leg-uuid>_<b-leg-uuid>,
    # so the parts are proved as ordinary targets against the live channel.
    "const parts=id.split(\"_\").filter(function(p){return UUID_RE.test(p);});"
    "if(parts.length)return{ok:true,reason:\"conference-by-uuid\",prove:parts};"
    "return{ok:false,reason:\"conference-unreadable\",prove:[]};}"
    # ------------------------------------------------------------ one decision
    "async function decideAct(i){"
    "const input=i||{};"
    "const data=(input.data&&typeof input.data===\"object\")?input.data:{};"
    "const event=String(input.event||\"call-control\");"
    "const me=who(data);"
    "const tenantEnforce=enforcing(\"HANGUP_TENANT_ENFORCE\");"
    "const out=function(allow,decision,reason,extra){"
    "if(decision)say(Object.assign({kind:\"call-control\",decision:decision,reason:reason,"
    "gate:\"HANGUP_TENANT_ENFORCE\",event:event,requested_by:me.by,requested_extension:me.ext,"
    "target_uuid:String(input.primary||\"\"),conf_id:String(input.confId==null?\"\":input.confId),"
    "domain:me.domain,at:new Date().toISOString()},extra||{}));"
    "return{allow:allow,decision:decision||\"allowed\",reason:reason,domain:me.domain};};"
    "const no=function(reason,extra){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",reason,extra);"
    "return out(false,\"refused\",reason,extra);};"
    # 1. nothing a browser wrote may reach an ESL command line unvalidated.
    "const args=Array.isArray(input.args)?input.args:[];"
    "for(let n=0;n<args.length;n++){const a=args[n]||{};"
    "if(!safeArg(a.value))return no(\"unsafe-argument\",{field:String(a.name||\"\")});}"
    # 2. no browser may name a channel variable.
    "const vars=Array.isArray(input.vars)?input.vars:[];"
    "for(let n=0;n<vars.length;n++){"
    "if(!varAllowed(vars[n]))return no(\"variable-not-allowed\",{field:String(vars[n]||\"\")});}"
    # 3. the conference, off switch state, never off the name.
    "let prove=[];"
    "if(input.confId!==undefined&&input.confId!==null){"
    "if(!me.stamped||!me.domain)return no(\"no-tenant-on-request\");"
    "const cf=confOk(input.confId,data,input.members===undefined?membersOf(input.confId):input.members);"
    "if(!cf.ok)return no(cf.reason);"
    "prove=cf.prove;}"
    # 4. every target uuid, through the one decision this box has.
    "const raw=(Array.isArray(input.targets)?input.targets:[]).concat("
    "prove.map(function(u){return{uuid:u,source:\"browser\"};}));"
    "const targets=[];const seen={};"
    "for(let n=0;n<raw.length;n++){const t=raw[n];"
    "const u=String((t&&t.uuid)||\"\").trim();"
    "if(!u||seen[u.toLowerCase()])continue;seen[u.toLowerCase()]=true;"
    "targets.push({uuid:u,source:(t&&t.source)||\"browser\",from:t&&t.from});}"
    "if(!targets.length)return no(\"no-target-uuid\");"
    "const keep=await __mcmHangup.decideTargets({data:data,targets:targets,tracked:input.tracked,"
    "api:input.api===undefined?eslApi():input.api,fsServer:input.fsServer,"
    "monitor:input.monitor===undefined?monitor():input.monitor,event:event});"
    # decideTargets has already applied report/enforce per target and written its
    # own line. An action is ATOMIC: one refused target refuses all of it.
    "if(keep.length!==targets.length)"
    "return out(false,\"refused\",\"target-not-yours\",{asked:targets.length,allowed:keep.length});"
    "return out(true,\"\",\"allowed\");}"
    # ------------------------------------------------------------- the handlers
    "async function gateTransfer(i){const x=i||{};return decideAct({event:\"call-transfer\",data:x.data,"
    "primary:x.requestedUuid,tracked:x.tracked,fsServer:x.fsServer,"
    "targets:[{uuid:x.requestedUuid,source:\"browser\"},"
    "{uuid:x.trackedUuid,source:\"derived\",from:x.requestedUuid}],"
    "args:[{name:\"value\",value:x.value},{name:\"name\",value:x.name},{name:\"context\",value:x.context},"
    "{name:\"type\",value:x.type}],"
    "vars:[\"forward_type\",\"forward_value\",\"forward_name\",\"sip_h_X-ForwardType\","
    "\"sip_h_X-ForwardValue\",\"sip_h_X-ForwardName\",\"ai_agent_status\"]});}"
    "async function gateSeparate(i){const x=i||{};return decideAct({event:\"call-seperate\",data:x.data,"
    "primary:x.uuid,fsServer:x.fsServer,confId:String(x.confId==null?\"\":x.confId),"
    "targets:[{uuid:x.uuid,source:\"browser\"}],"
    "args:[{name:\"confId\",value:x.confId},{name:\"newcall\",value:x.newcall}],"
    "vars:[\"conference_callback\"]});}"
    "async function gateConfAdd(i){const x=i||{};const d=(x.data&&typeof x.data===\"object\")?x.data:{};"
    "const has=Object.prototype.hasOwnProperty.call(d,\"confId\")&&String(d.confId||\"\").trim();"
    "return decideAct({event:\"add-call-conf\",data:d,primary:d.childUniqueId||d.callerUniqueId||\"\","
    "fsServer:d.fsServer,confId:has?String(d.confId).trim():undefined,"
    "targets:[{uuid:d.childUniqueId,source:\"browser\"},{uuid:d.callerUniqueId,source:\"browser\"},"
    "{uuid:d.uniqueId,source:\"browser\"}],"
    "args:[{name:\"confId\",value:d.confId},{name:\"newcall\",value:d.newcall},"
    "{name:\"sipUser\",value:d.sipUser},{name:\"domain\",value:d.domain}],vars:[]});}"
    "async function gateConfCreate(i){const x=i||{};"
    "return decideAct({event:\"add-call-conf\",data:x.data,primary:(x.uuids||[])[0]||\"\","
    "targets:(Array.isArray(x.uuids)?x.uuids:[]).map(function(u){return{uuid:u,source:\"browser\"};}),"
    "args:[{name:\"confId\",value:x.confId}],vars:[]});}"
    "async function gateMerge(i){const x=i||{};const d=(x.data&&typeof x.data===\"object\")?x.data:{};"
    "const me=who(d);const rowDomain=nd(x.rowDomain);"
    "if(me.stamped&&me.domain&&rowDomain&&rowDomain!==me.domain){"
    "if(!enforcing(\"HANGUP_TENANT_ENFORCE\")){say({kind:\"call-control\",decision:\"would-refuse\","
    "reason:\"tenant-mismatch\",gate:\"HANGUP_TENANT_ENFORCE\",event:\"merge-call\",requested_by:me.by,"
    "requested_extension:me.ext,target_uuid:String((x.uuids||[])[0]||\"\"),channel_domain:rowDomain,"
    "domain:me.domain,at:new Date().toISOString()});}"
    "else{say({kind:\"call-control\",decision:\"refused\",reason:\"tenant-mismatch\","
    "gate:\"HANGUP_TENANT_ENFORCE\",event:\"merge-call\",requested_by:me.by,requested_extension:me.ext,"
    "target_uuid:String((x.uuids||[])[0]||\"\"),channel_domain:rowDomain,domain:me.domain,"
    "at:new Date().toISOString()});return{allow:false,decision:\"refused\",reason:\"tenant-mismatch\"};}}"
    "return decideAct({event:\"merge-call\",data:d,primary:(x.uuids||[])[0]||\"\","
    "targets:(Array.isArray(x.uuids)?x.uuids:[]).map(function(u){return{uuid:u,source:\"browser\"};}),"
    "args:[{name:\"newcall\",value:x.newcall},{name:\"sipUser\",value:x.sipUser}],vars:[]});}"
    # The lot is ALWAYS the caller's own stamped tenant when there is one, so a
    # browser-named domain can never park a call into another tenant's lot.
    "async function gatePark(i){const x=i||{};const d=(x.data&&typeof x.data===\"object\")?x.data:{};"
    "const me=who(d);"
    "const r=await decideAct({event:\"park-call\",data:d,primary:x.uuid,fsServer:x.fsServer,"
    "targets:[{uuid:x.uuid,source:\"derived-state\"}],"
    "args:[{name:\"domain\",value:x.domain}],vars:[]});"
    "return{allow:r.allow,decision:r.decision,reason:r.reason,"
    "domain:(me.stamped&&me.domain)?me.domain:\"\"};}"
    "return{decideAct:decideAct,confOk:confOk,gateTransfer:gateTransfer,gateSeparate:gateSeparate,"
    "gateConfAdd:gateConfAdd,gateConfCreate:gateConfCreate,gateMerge:gateMerge,gatePark:gatePark,"
    "safeArg:safeArg,varAllowed:varAllowed,SETVAR_ALLOW:SETVAR_ALLOW};})();"
    "/*MCM_CALLCTL_GUARD_SNIPPET_END*/"
)

# --------------------------------------------------------------------- edits
NEW_TRANSFER = (
    'const l=ye(n)||n,s=O.get(l),u=A(t),d=`${l} ${a} XML ${u}`;'
    "/*" + MARKER + "*/const mcmOkT=await __mcmCallCtl.gateTransfer({data:e,requestedUuid:n,"
    "trackedUuid:l,value:a,name:r,context:u,type:t,tracked:s,fsServer:i});"
    "if(!mcmOkT.allow)return{ok:!1,reason:mcmOkT.reason};"
    'const _=s?Object.assign(Object.assign({},s),{forward_type:t,'
)

NEW_SEPARATE = (
    OLD_SEPARATE
    + "/*" + MARKER + "*/const mcmOkS=await __mcmCallCtl.gateSeparate({data:e,uuid:t,confId:a,"
    "newcall:r,fsServer:n});if(!mcmOkS.allow)return;"
)

NEW_CONF_ADD = (
    "static async addCallToConf(e){"
    "/*" + MARKER + "*/const mcmOkA=await __mcmCallCtl.gateConfAdd({data:e});"
    "if(!mcmOkA.allow)return;"
    "(null==e?void 0:e.confId)?S(e):I(e)}"
)

NEW_CONF_CREATE = (
    ");/*" + MARKER + "*/const mcmOkC=await __mcmCallCtl.gateConfCreate({data:e,uuids:[t,a],confId:r});"
    "if(!mcmOkC.allow)return;"
    'console.log(`Creating conference from bridged calls confId=${r} anchorUuid=${t}'
)

NEW_MERGE = (
    OLD_MERGE
    + "/*" + MARKER + "*/const mcmOkM=await __mcmCallCtl.gateMerge({data:e,"
    "uuids:[n[0].callerUniqueId,n[0].calledUniqueId],newcall:e.newcall,sipUser:e.sipUser,"
    "rowDomain:n[0].domain,fsServer:n[0].fsServer});if(!mcmOkM.allow)return;"
)

NEW_PARK = (
    'if(!a||!i)return void console.warn(`Park: cannot resolve leg or domain '
    'sipCallId=${t} leg=${a||"none"} domain=${i||"none"}`);'
    "/*" + MARKER + "*/const mcmOkP=await __mcmCallCtl.gatePark({data:e,uuid:a,domain:i});"
    "if(!mcmOkP.allow)return;"
    'const s=`park-${mcmOkP.domain||i}`'
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "esl-manager (104.194.8.181, /opt/esl-manager/lib) - SYSTEMD, not pm2",
    "target": "index.js",
    # Informational. The live file moved on 21 Sep 14:03; require_md5 is what refuses.
    "expected_md5": "1d1c58dc0c1da978fae1f559970d5753",
    "require_md5": [
        "f3dc9cf212351901e625b9aad8233932",
        "6e3aa2364909c5038d9a79cbc8de8f3f",
        "3ea4b5b9e3777a18ae45ca70ddcb26f5",
    ],
    "require_md5_notes": {
        "f3dc9cf212351901e625b9aad8233932":
            "181 on 23 Sep 08:56:44 (3b77824f..., codex/multileg-controls deploy) with e10+e15 applied, measured",
        "6e3aa2364909c5038d9a79cbc8de8f3f": "the 21 Sep 14:03 live bytes with e10 and e15 applied (history)",
        "3ea4b5b9e3777a18ae45ca70ddcb26f5": "the 15 Sep pinned replica with e10 and e15 applied (history)",
    },
    "anchors": [
        (CLASS_HEAD, 1),
        (OLD_TRANSFER, 1),
        (OLD_SEPARATE, 1),
        (OLD_CONF_ADD, 1),
        (OLD_CONF_CREATE, 1),
        (OLD_MERGE, 1),
        (OLD_PARK, 1),
        # e15 must already be on the file: this edit reuses its decision.
        # 2, not 3: CA-Q6 (23 Sep) dropped e15's 4th edit (removeCallToConf),
        # which carried the marker's 3rd occurrence. Measured, not assumed.
        ("MCM_HANGUP_TENANT_ESL_V2", 2),
        ("const __mcmHangup=(function(){", 1),
        ("decideTargets:decideTargets", 1),
        # e10 must already be on the file.
        ("MCM_C2_ESL_MONITOR_REACH_V1", 1),
        # The module-scope names this edit reaches lazily.
        ("Le=e=>l.store.getState().conferenceMembers.filter", 1),
        ("n.__mcmMonitor=__mcmMonitor", 1),
        ("const h=c.__mcmMonitor;", 1),
        # Positive controls in the same file.
        ("sip_h_X-Domain", 17),
        ("uuid_transfer", 7),
        ("uuid_setvar", 5),
        ("valet_park", 2),
        ("MCM_MONITOR_SNIPPET_START", 1),
        # The other lane's defect, re-verified with its control. This edit must
        # not be applied to a bundle where it has been repaired by re-declaring
        # __mcmConfCtl in this module, because then the byte layout has changed.
        ("n.__mcmConfCtl", 0),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the call-control guard, beside the hang-up guard", CLASS_HEAD, GUARD + CLASS_HEAD, 1),
        ("prove the channel before uuid_transfer in transferUuid", OLD_TRANSFER, NEW_TRANSFER, 1),
        ("prove the channel before uuid_setvar and uuid_transfer in seperateCall", OLD_SEPARATE, NEW_SEPARATE, 1),
        ("prove the conference and the legs before addCallToConf", OLD_CONF_ADD, NEW_CONF_ADD, 1),
        ("prove both resolved legs before creating a conference", OLD_CONF_CREATE, NEW_CONF_CREATE, 1),
        ("prove the bridged leg before merging", OLD_MERGE, NEW_MERGE, 1),
        ("prove the leg, and park only into your own tenant's lot", OLD_PARK, NEW_PARK, 1),
    ],
    "install": [],
    "guard_keys": [],
}
