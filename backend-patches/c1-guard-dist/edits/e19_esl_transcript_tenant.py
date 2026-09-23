"""esl-manager lib/index.js - prove whose channel it is before uuid_audio_stream
and uuid_setvar, and prove whose queue it is before callcenter_config.

CA-Q9, 23 Sep 2026, DECIDED: this revision does NOT put a tenant proof in front
of the other lane's conference-member decision any more. See Row 9 below.

Chained AFTER e17 (MCM_CALLCTL_TENANT_ESL_V1), which is chained after e15 and
e10. Live on 104.194.8.181 (`mcm-api-new`, hostname `reliablesite`) at
/opt/esl-manager/lib/index.js. SYSTEMD, not pm2. Re-hashed at the start of this
work: md5 1d1c58dc0c1da978fae1f559970d5753, 217,738 bytes, mtime 2026-09-21
14:03:32 - unchanged. Byte copy in live-bytes/20260921-1403/.

================================================================================
ROW 12 - WHAT THE LIVE BYTES ACTUALLY DO, AND WHAT IS WORSE THAN THE SWEEP SAID
================================================================================

WHERE THE AUDIO GOES, first, because it decides how bad this is. The stream
target is a STRING LITERAL: `ws://localhost:5555 mono 16k`, two occurrences in
the whole bundle, built by
`(e,n)=>e+" start ws://localhost:5555 mono 16k "+JSON.stringify({...})`.
No env var and no payload field can move it; the only `AUDIO_STREAM` env names
in the bundle are three timing numbers. A BROWSER CANNOT STEER THE AUDIO
ANYWHERE. This is not call-audio exfiltration to an attacker-named endpoint.

What it IS: a signed-in person of company A who knows an identifier from
company B can start that call streaming to the platform transcriber, stop a
transcription that is running, and have the text filed under a tenant of their
choosing. `startTrans` takes `v=String(e.domain||u.domain||"").trim()` - the
BROWSER's domain first, the resolved call's second - and that `v` becomes `j`,
which is written into the JSON metadata beside the audio (`domain:j`) and into
every transcript and sentiment event published afterwards. So the text lands in
the tenant the caller named, not the tenant whose call it is.

AND ONE THING THE SWEEP UNDERSTATED. `_resolveTranscriptionTargets(state,
payload)` seeds its id set from the PAYLOAD before it looks at the resolved
call at all:

    i(n?.callerUniqueId), i(n?.calledUniqueId),      <- n is the browser payload
    i(t?.callerUniqueId), i(t?.calledUniqueId),      <- t is the resolved call

`stopTrans` and `cleanupTrans` act on every id in that set and return early
only when the set is EMPTY. So `transcript-stop` with
`{callerUniqueId: <any uuid>}` issues `uuid_audio_stream <that uuid> pause`
with NO store lookup and NO match required - a raw pass-through from the
browser to an ESL command line. `restartTrans` requires a call to be found
first, but then uses the same set, so finding your OWN call unlocks acting on
anyone's uuid.

HOW BUSY THIS PATH IS. `journalctl -u esl-manager` for the seven days to 21 Sep
on 104.194.8.181: `transcript.request received` **439**, against the control
`CHANNEL_BRIDGE` **20,086**. This is not a dormant path. It must ship in
report mode and be watched before anything refuses.

WHO CAN READ THE TEXT AFTERWARDS is NOT decided here and is not closed by this
edit: the transcript is published on `transcript.events` /
`transcript.transcript-event` / `transcript.transcript-sentiment` carrying
`domain`, `company_uuid` and `accountcode`, and what consumes those subjects is
another service's access control. This edit makes the domain on those events
true; it does not audit the readers. Named, not closed - see ../README.md.

================================================================================
WHY THIS GUARD IS SELF-CONTAINED, AND NOT A CALL INTO __mcmHangup
================================================================================

This is the lesson of the other lane's `__mcmConfCtl` defect, applied rather
than repeated. `TranscriptController` is webpack module **926**. Its import
line, read off the live bytes, is exactly:

    926:(e,n,t)=>{...n.TranscriptController=void 0;
      const a=t(280),r=t(737),i=t(535),l=t(313),o=t(923),s=t(925),c=t(970);

`__mcmHangup` and `__mcmCallCtl` are `const`s in the scope of module **693**
(the module holding `n.CallController=class{static testing(){`, at byte 37079,
between the module 693 header at 10405 and the next at 121640) and neither is
exported. Module 926 cannot see either name. A reference to one from here would
be a static ReferenceError - the exact defect this package documented in
another lane's patch and must not reproduce.

So `__mcmTrans` is declared INSIDE module 926, immediately before
`class w{static _resolveTranscriptionTargets`, and every name it touches is
either its own or one of module 926's OWN import bindings, reached lazily in a
try/catch: `i` for the ESL api, and `i.__mcmMonitor` for the normalisers when
that module happens to export them, with the same fallbacks e15 uses when it
does not. It cannot throw out of a lazy accessor, so a future bundle that moves
anything degrades to a reason string, never to a crash.

THE RULE IS STILL ONE RULE. exercise/verify-callctl-tenant.cjs asserts PARITY:
for the same inputs `__mcmTrans.decide` and `__mcmHangup.decide` return the
same verdict and the same reason. A copy that drifts fails the harness.

================================================================================
WHAT THIS EDIT DOES, IN FIVE PLACES
================================================================================

 1  `__mcmTrans`, inside module 926. Same shape as `__mcmHangup.decide`: only
    `tenant_proof === "socket-api"` counts as a tenant; the target's tenant is
    read off the LIVE CHANNEL with `uuid_getvar <uuid> sip_h_X-Domain`; your
    own leg is always allowed; somebody else's call in your own company
    follows the monitoring reach under `MONITOR_QUEUE_ENFORCE`; a different
    company is refused under `HANGUP_TENANT_ENFORCE`; anything but the exact
    word `enforce` logs one `would-refuse` line and allows.

 2  `startTrans` is gated on the RESOLVED call's legs before any
    `uuid_audio_stream`, and the domain it files under becomes the stamped
    tenant, never `e.domain`.

 3  `stopTrans` and `restartTrans` are gated on EVERY id they would act on -
    including the payload-seeded ones - each proved independently off the live
    channel. An action is atomic: one refused leg refuses all of it.

    TWO THINGS I TRIED AND THEN DID NOT DO, because the command-string sweep
    showed they would break a working path:

    a · I first made `_resolveTranscriptionTargets` stop seeding from the
        payload at all. That is the cleanest reading of the defect, but it is
        wrong here: `cleanupTrans` is called from the CHANNEL_HANGUP handler
        with `{sipCallId, callerUniqueId, calledUniqueId}` taken off the
        tracked call, and by then the call may already be out of the
        `bridgeCalls` store - so the ids would come back empty and automatic
        cleanup would silently stop. The input is therefore kept and PROVED
        instead of removed, which is what this package's method says anyway:
        guard the input, do not delete it and hope.

    b · I first gated `cleanupTrans` too. It has exactly ONE caller in the
        whole bundle, at byte 93197 in `__onChannelHangup`, and no browser can
        reach it: the NATS `transcript.request` dispatcher has cases for
        `transcript`, `transcript-stop` and `transcript-restart` only, and
        warns on anything else. That caller carries no stamp, so under enforce
        the gate would have refused every automatic cleanup on every hangup -
        a false positive on the busiest path in the module. Gating it adds no
        security and takes a working thing away, so it is not gated, and that
        is recorded here rather than left as a silent omission.

 4  Row 16: `addQueue`/`updateQueue`/`removeQueue` prove the domain is the
    stamped tenant and that the queue name is safe for a command line, before
    `callcenter_config queue load|reload|unload <value>@<domain>`. A queue is
    not a channel, so there is no live channel to read: the proof is that the
    domain on the command is the STAMPED one and never the browser's.

 5  Row 9 is NOT edited by this revision. CA-Q9, 23 Sep 2026, DECIDED (the
    same rule CA-Q6 already settled for e15's `removeCallToConf`): today's live
    bytes (`3b77824f...`, 181, 23 Sep 08:56:44, the
    `codex/multileg-controls-20260922` deploy) already rewrote
    `confMemberControl` to normalise the request and call the other lane's
    `__mcmConfCtl.decide(Le(...),req)` FOR REAL, and that decide REFUSES
    unconditionally - `if(!d.ok){...return}` before any switch command runs,
    and one of its own reasons is literally `requester-not-in-conference`. The
    ReferenceError this section used to describe (`__mcmConfCtl` declared in
    module 263, exported zero times, referenced bare from module 693) is GONE
    on today's bytes: `__mcmConfCtl` is now declared and used correctly, right
    beside `confMemberControl`, inside the same module. A second tenant proof
    in front of an already-refusing gate is a second source of truth for one
    decision - the exact shape of bug this whole package exists to close, not
    to reproduce - so this revision proves the gate is present and functioning
    instead of duplicating it. Positive-control anchors below REFUSE the whole
    apply if that gate, or its `requester-not-in-conference` refusal reason,
    is ever missing from the bundle again.

WHAT THIS FILE IS. The esl bundle is plainly minified and uses real double
quotes. The insert uses real double quotes and contains no newline.
"""

MARKER = "MCM_TRANSCRIPT_TENANT_ESL_V1"

# ---------------------------------------------------------------- anchor T1
# The head of the TranscriptController class, inside module 926.
CLASS_HEAD = "class w{static _resolveTranscriptionTargets(e,n){"

# ---------------------------------------------------------------- anchor T3
OLD_START = ('static async startTrans(e){var n,t,a,r;'
             'console.log("TranscriptController ~ startTrans ~ data:",e);')

# ---------------------------------------------------------------- anchor T4
# The line that lets the browser's domain win.
OLD_DOMAIN = 'v=String(e.domain||u.domain||"").trim()'
NEW_DOMAIN = 'v=String(__mcmTrans.tenantOf(e)||u.domain||"").trim()'

# ---------------------------------------------------------------- anchor T5
OLD_STOP = ("static async stopTrans(e){const n=o.store.getState(),"
            "t=w._resolveTranscriptionTargets(n,e);if(0===t.ids.length)return!1;")

# ---------------------------------------------------------------- anchor T7
OLD_RESTART = ("static async restartTrans(e){const n=o.store.getState(),"
               "t=w._findCallByIdentifier(n,e);if(t){")

# ---------------------------------------------------------------- anchor T8
# Row 16. All three queue commands, in module 693.
OLD_QUEUE = ('static async addQueue(e){const n={command:"callcenter_config",'
             'arg:"queue load "+(null==e?void 0:e.value)+"@"+(null==e?void 0:e.domain),'
             'fsServer:process.env.FSSERVER};a.ESLController.event(n)}'
             'static async updateQueue(e){const n={command:"callcenter_config",'
             'arg:"queue reload "+(null==e?void 0:e.value)+"@"+(null==e?void 0:e.domain),'
             'fsServer:process.env.FSSERVER};a.ESLController.event(n)}'
             'static async removeQueue(e){const n={command:"callcenter_config",'
             'arg:"queue unload "+(null==e?void 0:e.value)+"@"+(null==e?void 0:e.domain),'
             'fsServer:process.env.FSSERVER};a.ESLController.event(n)}')
NEW_QUEUE = ('/*' + MARKER + ' -- a queue is reloaded in the tenant the TOKEN named,'
             ' never the one the browser sent, and its name must be safe on a command line.'
             ' __mcmQueueCtl lives in this module, beside __mcmCallCtl.*/'
             'static async addQueue(e){const g=__mcmQueueCtl.gate("add-queue",e);if(!g.allow)return;'
             'const n={command:"callcenter_config",arg:"queue load "+g.value+"@"+g.domain,'
             'fsServer:process.env.FSSERVER};a.ESLController.event(n)}'
             'static async updateQueue(e){const g=__mcmQueueCtl.gate("update-queue",e);if(!g.allow)return;'
             'const n={command:"callcenter_config",arg:"queue reload "+g.value+"@"+g.domain,'
             'fsServer:process.env.FSSERVER};a.ESLController.event(n)}'
             'static async removeQueue(e){const g=__mcmQueueCtl.gate("remove-queue",e);if(!g.allow)return;'
             'const n={command:"callcenter_config",arg:"queue unload "+g.value+"@"+g.domain,'
             'fsServer:process.env.FSSERVER};a.ESLController.event(n)}')

# anchor T9 (OLD_CONFMEM/NEW_CONFMEM) retired 23 Sep 2026, CA-Q9: Row 9 is not
# edited any more. The positive-control anchors that replace it are beside the
# other anchors below, not here - there is no edit text left to keep near.

# ------------------------------------------------------- the queue guard, 693
QUEUE_GUARD = (
    "/*MCM_QUEUE_GUARD_SNIPPET_START*/"
    "/*" + MARKER + " -- whose contact centre is this? `callcenter_config queue load@domain`"
    " took a browser name AND a browser domain, so one company could reload another company's"
    " queue configuration. The domain is now the tenant socket-api stamped from the verified"
    " token and nothing else, and the name must pass the same command-line allowlist every"
    " other argument does. Report by default under HANGUP_TENANT_ENFORCE."
    " See edits/e19_esl_transcript_tenant.py.*/"
    "const __mcmQueueCtl=(function(){"
    "\"use strict\";"
    "const SAFE=/^[A-Za-z0-9._@:+*#|-]{1,128}$/;"
    "const enforcing=function(){return String(process.env.HANGUP_TENANT_ENFORCE||\"\").trim()===\"enforce\";};"
    "const nd=function(v){try{const m=c&&c.__mcmMonitor;"
    "if(m&&typeof m.normalizeDomain===\"function\")return m.normalizeDomain(v);}catch(err){}"
    "return String(v==null?\"\":v).trim().toLowerCase().split(\";\")[0].split(\":\")[0].trim();};"
    "function gate(event,req){"
    "const r=(req&&typeof req===\"object\")?req:{};"
    "const stamped=String(r.tenant_proof||\"\")===\"socket-api\";"
    "const domain=stamped?nd(r.domain):\"\";"
    "const value=String(r.value==null?\"\":r.value).trim();"
    "const by=String(r.requested_by||\"\");"
    "const no=function(reason){"
    "const hard=enforcing();"
    "console.warn(JSON.stringify({kind:\"queue-cache\",decision:hard?\"refused\":\"would-refuse\","
    "reason:reason,gate:\"HANGUP_TENANT_ENFORCE\",event:event,requested_by:by,"
    "queue_value:value,domain:domain,at:new Date().toISOString()}));"
    "return{allow:!hard,decision:hard?\"refused\":\"would-refuse\",reason:reason,"
    "value:value,domain:domain||nd(r.domain)};};"
    "if(!stamped||!domain)return no(\"no-tenant-on-request\");"
    "if(!value)return no(\"no-queue-name\");"
    "if(!SAFE.test(value))return no(\"unsafe-argument\");"
    "if(!SAFE.test(domain))return no(\"unsafe-domain\");"
    # The queue name may itself carry a domain. It must be the stamped one.
    "if(value.indexOf(\"@\")!==-1&&nd(value.split(\"@\")[1])!==domain)return no(\"queue-other-tenant\");"
    "return{allow:true,decision:\"allowed\",reason:\"in-tenant\",value:value,domain:domain};}"
    "return{gate:gate};})();"
    "/*MCM_QUEUE_GUARD_SNIPPET_END*/"
)

# --------------------------------------------------- the transcript guard, 926
TRANS_GUARD = (
    "/*MCM_TRANSCRIPT_GUARD_SNIPPET_START*/"
    "/*" + MARKER + " -- whose call audio is this, and may you stream or stop it?"
    " Starting a transcription is recording somebody's conversation and stopping one is"
    " destroying their record of it, so every uuid that can reach uuid_audio_stream or"
    " uuid_setvar is proved off the LIVE CHANNEL against the tenant socket-api stamped from"
    " the verified token. Your own leg is always allowed; a colleague's call follows the"
    " monitoring reach; another company is refused. SELF-CONTAINED ON PURPOSE: this is webpack"
    " module 926 and __mcmHangup is a const in module 693, invisible from here - referencing it"
    " would be the ReferenceError another lane's patch already shipped. The harness asserts"
    " this copy and that one decide alike. See edits/e19_esl_transcript_tenant.py.*/"
    "const __mcmTrans=(function(){"
    "\"use strict\";"
    "const EXT_RE=/^\\d{3,6}$/;"
    "const QID_RE=/^[0-9a-f]{24}$/i;"
    "const STAMP=\"socket-api\";"
    "const fallbackDomain=function(v){return String(v==null?\"\":v).trim().toLowerCase()"
    ".split(\";\")[0].split(\":\")[0].trim();};"
    "const fallbackExt=function(v){return String(v==null?\"\":v).trim().replace(/^sip:/i,\"\")"
    ".split(\"@\")[0].replace(/_(web|mobile|pstn|hw|p\\d{1,3})$/i,\"\");};"
    "const varValue=function(raw){const v=String(raw==null?\"\":raw).trim();"
    "if(!v||v===\"_undef_\"||v.indexOf(\"-ERR\")===0)return\"\";return v;};"
    "const enforcing=function(n){return String(process.env[n]||\"\").trim()===\"enforce\";};"
    # Module 926's OWN bindings, reached lazily. i is its ESL import; the
    # monitor helpers are taken from the same module object when it has them.
    "const mon=function(){try{return(i&&i.__mcmMonitor)||null;}catch(err){return null;}};"
    "const eslApi=function(){try{return(i.ESLController&&i.ESLController.api)?"
    "i.ESLController.api.bind(i.ESLController):null;}catch(err){return null;}};"
    "const nd=function(v){const m=mon()||{};return typeof m.normalizeDomain===\"function\""
    "?m.normalizeDomain(v):fallbackDomain(v);};"
    "const ne=function(v){const m=mon()||{};return typeof m.normalizeExtension===\"function\""
    "?m.normalizeExtension(v):fallbackExt(v);};"
    "const say=function(fields){console.warn(JSON.stringify(fields));};"
    "const identity=function(data){const s=String((data&&data.tenant_proof)||\"\")===STAMP;"
    "return{stamped:s,domain:s?nd(data&&data.domain):\"\",ext:s?ne(data&&data.requested_extension):\"\","
    "by:String((data&&data.requested_by)||\"\")};};"
    # The tenant a transcript is FILED under. Never the browser's field.
    "const tenantOf=function(data){const me=identity(data);return me.stamped?me.domain:\"\";};"
    # ------------------------------------------------------------------ one id
    "async function decide(input){"
    "const i2=input||{};"
    "const data=(i2.data&&typeof i2.data===\"object\")?i2.data:{};"
    "const who=identity(data);"
    "const api=typeof i2.api===\"function\"?i2.api:null;"
    "const fsServer=i2.fsServer;"
    "const event=String(i2.event||\"transcript\");"
    "const tenantEnforce=enforcing(\"HANGUP_TENANT_ENFORCE\");"
    "const reachEnforce=enforcing(\"MONITOR_QUEUE_ENFORCE\");"
    "const targetUuid=String(i2.requestedUuid||\"\").trim().toLowerCase();"
    "const out=function(allow,decision,reason,gate,extra){"
    "if(decision)say(Object.assign({kind:\"transcript-tenant\",decision:decision,reason:reason,"
    "gate:gate||\"\",event:event,requested_by:who.by,requested_extension:who.ext,"
    "target_uuid:targetUuid,domain:who.domain,at:new Date().toISOString()},extra||{}));"
    "return{allow:allow,decision:decision||\"allowed\",reason:reason,target_uuid:targetUuid};};"
    "if(!who.stamped||!who.domain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"no-tenant-on-request\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"no-tenant-on-request\",\"HANGUP_TENANT_ENFORCE\");}"
    "if(!targetUuid){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"no-target-uuid\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"no-target-uuid\",\"HANGUP_TENANT_ENFORCE\");}"
    "const m=mon()||{};"
    "let rows=[];"
    "if(api&&typeof m.parseShowChannels===\"function\"){"
    "try{rows=m.parseShowChannels(await api(\"show channels as json\",\"\",fsServer));}catch(err){rows=[];}}"
    "let chan=null;"
    "if(rows.length&&typeof m.findAgentChannel===\"function\"){"
    "try{chan=m.findAgentChannel(rows,{uuid:targetUuid,domain:who.domain});}catch(err){chan=null;}}"
    "let xRaw=\"\";"
    "if(api){try{xRaw=String(await api(\"uuid_getvar\",targetUuid+\" sip_h_X-Domain\",fsServer)||\"\");}"
    "catch(err){xRaw=\"\";}}"
    "const provenDomain=nd(varValue(xRaw))||(chan?nd(chan.domain):\"\");"
    "const chanExt=chan?ne(chan.extension||chan.cid_num):\"\";"
    "const mine=!!(who.ext&&EXT_RE.test(who.ext));"
    "if(!provenDomain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"channel-unreadable\",\"HANGUP_TENANT_ENFORCE\");"
    "const tr=i2.tracked||null;"
    "const tDom=nd((tr&&tr.domain)||\"\");"
    "const tExt=ne((tr&&(tr.agent_extension||tr.agentExtension))||\"\");"
    "if(mine&&tDom&&tDom===who.domain&&tExt&&tExt===who.ext)"
    "return out(true,\"allowed\",\"own-leg-unreadable-channel\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"channel-unreadable\",\"HANGUP_TENANT_ENFORCE\");}"
    "if(provenDomain!==who.domain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"tenant-mismatch\",\"HANGUP_TENANT_ENFORCE\","
    "{channel_domain:provenDomain});"
    "return out(false,\"refused\",\"tenant-mismatch\",\"HANGUP_TENANT_ENFORCE\",{channel_domain:provenDomain});}"
    "if(mine&&chanExt&&chanExt===who.ext)"
    "return{allow:true,decision:\"allowed\",reason:\"own-leg\",target_uuid:targetUuid};"
    "const hasReach=Object.prototype.hasOwnProperty.call(data,\"allowed_queue_uuids\");"
    "const reach=hasReach?data.allowed_queue_uuids:undefined;"
    "let why=\"\";let queueId=\"\";"
    "if(!hasReach){why=\"no-reach-on-request\";}"
    "else if(reach===null){}"
    "else if(!Array.isArray(reach)){why=\"reach-malformed\";}"
    "else if(reach.length===0){why=\"reach-empty\";}"
    "else{let qRaw=\"\";"
    "if(api){try{qRaw=String(await api(\"uuid_getvar\",targetUuid+\" cc_queue_id\",fsServer)||\"\");}"
    "catch(err){qRaw=\"-ERR read failed\";}}"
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
    "return{allow:true,decision:\"allowed\",reason:\"in-reach\",target_uuid:targetUuid};}"
    # ----------------------------------------------------------------- every id
    # A transcription action is ATOMIC: one refused leg refuses the action, so
    # one company can never half-start or half-stop another company's recording.
    "async function decideIds(input){"
    "const i2=input||{};"
    "const list=Array.isArray(i2.ids)?i2.ids:[];"
    "const seen={};const uniq=[];"
    "for(let n=0;n<list.length;n++){const u=String(list[n]||\"\").trim();"
    "if(!u||seen[u.toLowerCase()])continue;seen[u.toLowerCase()]=true;uniq.push(u);}"
    "if(!uniq.length){"
    "const hard=enforcing(\"HANGUP_TENANT_ENFORCE\");"
    "say({kind:\"transcript-tenant\",decision:hard?\"refused\":\"would-refuse\",reason:\"no-target-uuid\","
    "gate:\"HANGUP_TENANT_ENFORCE\",event:String(i2.event||\"transcript\"),"
    "requested_by:identity(i2.data).by,target_uuid:\"\",domain:identity(i2.data).domain,"
    "at:new Date().toISOString()});"
    "return{allow:!hard,ids:[],reason:\"no-target-uuid\"};}"
    "const keep=[];"
    "for(let n=0;n<uniq.length;n++){"
    "const d=await decide({data:i2.data,requestedUuid:uniq[n],tracked:i2.tracked,"
    "api:i2.api===undefined?eslApi():i2.api,fsServer:i2.fsServer,event:i2.event});"
    "if(d.allow)keep.push(uniq[n]);}"
    "if(keep.length!==uniq.length)return{allow:false,ids:[],reason:\"target-not-yours\"};"
    "return{allow:true,ids:keep,reason:\"allowed\"};}"
    "return{decide:decide,decideIds:decideIds,identity:identity,tenantOf:tenantOf};})();"
    "/*MCM_TRANSCRIPT_GUARD_SNIPPET_END*/"
)

# --------------------------------------------------------------------- edits
NEW_START = (
    OLD_START
    + "/*" + MARKER + "*/const mcmIdsT=[String((e&&e.sipCallId)||\"\").trim()];"
    "{const st=o.store.getState();const c0=w._findCallByIdentifier(st,e);"
    "if(c0){mcmIdsT.length=0;"
    "if(c0.callerUniqueId)mcmIdsT.push(String(c0.callerUniqueId));"
    "if(c0.calledUniqueId)mcmIdsT.push(String(c0.calledUniqueId));}}"
    "const mcmOkT=await __mcmTrans.decideIds({event:\"transcript\",data:e,ids:mcmIdsT});"
    "if(!mcmOkT.allow)return;"
)

NEW_STOP = (
    OLD_STOP
    + "/*" + MARKER + "*/const mcmOkS=await __mcmTrans.decideIds({event:\"transcript-stop\","
    "data:e,ids:t.ids});if(!mcmOkS.allow)return!1;"
)

NEW_RESTART = (
    OLD_RESTART
    + "/*" + MARKER + "*/const mcmOkR=await __mcmTrans.decideIds({event:\"transcript-restart\","
    "data:e,ids:w._resolveTranscriptionTargets(n,e).ids});if(!mcmOkR.allow)return;"
)

SPEC = {
    "marker": MARKER,
    "rollback_markers": [],
    "service": "esl-manager (104.194.8.181, /opt/esl-manager/lib) - SYSTEMD, not pm2",
    "target": "index.js",
    # Informational. require_md5 is what refuses.
    "expected_md5": "1d1c58dc0c1da978fae1f559970d5753",
    # THE CHAIN PIN. CA-Q9, 23 Sep 2026: today's base, measured after
    # e10+e15+e17 (the same value e17's own require_md5 pins as ITS post-md5),
    # is now both necessary AND sufficient - Row 9 no longer targets
    # confMemberControl, so there is no anchor left that only the 23 Sep
    # deploy satisfies. The 21 Sep pin stays as documented history: the 15 Sep
    # pinned replica still can't reach it (`confMemberControl` 0 times there,
    # control `static async startTrans` 1 in both).
    "require_md5": [
        "f3c89ff3524e7ea0e2616aa396de7844",
        "07109d3b50df7f94c908ce2941734155",
    ],
    "require_md5_notes": {
        "f3c89ff3524e7ea0e2616aa396de7844":
            "181 on 23 Sep 08:56:44 (3b77824f..., codex/multileg-controls deploy) with e10+e15+e17 applied, measured",
        "07109d3b50df7f94c908ce2941734155": "the 21 Sep 14:03 live bytes with e10, e15 and e17 applied (history)",
    },
    "anchors": [
        (CLASS_HEAD, 1),
        (OLD_START, 1),
        (OLD_DOMAIN, 1),
        (OLD_STOP, 1),
        (OLD_RESTART, 1),
        (OLD_QUEUE, 1),
        # CA-Q9, 23 Sep 2026, DECIDED: Row 9 is retired (see the docstring).
        # These three anchors are its replacement - a positive-control proof
        # that section 7's OWN gate is present and refuses, so a bundle that
        # ever loses that gate REFUSES this whole apply instead of installing
        # nothing in front of an open door.
        ("static async confMemberControl(e){", 1),
        ("MCM_CONF_MEMBER_CTL_START", 1),
        # 2, not 1: measured, not the number CA-Q9 assumed. One is section 7's
        # OWN gate refusing a non-member (the anchor's reason for existing);
        # the other is e15's dormant, unused `decideConfRemoval` (kept per
        # CA-Q6, never wired into removeCallToConf), which happens to use the
        # identical English reason string for the identical English reason. A
        # `1` here would have refused this apply on the box it was written
        # for - proof this anchor was actually run, not assumed.
        ("requester-not-in-conference", 2),
        # e17 must already be on the file: the conference gate reuses its decision.
        ("MCM_CALLCTL_TENANT_ESL_V1", 7),
        ("const __mcmCallCtl=(function(){", 1),
        ("decideAct:decideAct", 1),
        # e15 and e10 must already be on the file.
        # 2, not 3: CA-Q6 dropped e15's 4th edit. Measured, not assumed.
        ("MCM_HANGUP_TENANT_ESL_V2", 2),
        ("MCM_C2_ESL_MONITOR_REACH_V1", 1),
        # The module-926 bindings the transcript guard reaches lazily.
        ("i.ESLController.event", 10),
        ("n.TranscriptController=void 0", 1),
        # The commands this edit sits in front of.
        ("uuid_audio_stream", 8),
        ("callcenter_config", 3),
        # The stream target is a literal and nothing can move it. Two
        # occurrences, and no env var names it - the negative control below.
        ("ws://localhost:5555 mono 16k ", 2),
        ("AUDIO_STREAM_URL", 0),
        # The other lane's defect (the EXPORT bug, "n.__mcmConfCtl") is fixed
        # on today's bytes - see the docstring - but this anchor still checks
        # for its absence, because a re-introduced export bug is exactly the
        # shape of regression this package watches for.
        ("n.__mcmConfCtl", 0),
        # Positive controls in the same file.
        ("sip_h_X-Domain", 17),
        ("MCM_MONITOR_SNIPPET_START", 1),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the queue guard, beside the call-control guard", "const __mcmCallCtl=(function(){",
         QUEUE_GUARD + "const __mcmCallCtl=(function(){", 1),
        ("the transcript guard, inside the transcript module", CLASS_HEAD, TRANS_GUARD + CLASS_HEAD, 1),
        ("prove the resolved legs before any audio stream starts", OLD_START, NEW_START, 1),
        ("file the transcript under the stamped tenant, never the browser's", OLD_DOMAIN, NEW_DOMAIN, 1),
        ("prove every leg before pausing an audio stream", OLD_STOP, NEW_STOP, 1),
        ("prove every leg before resuming an audio stream", OLD_RESTART, NEW_RESTART, 1),
        ("prove the tenant before callcenter_config reloads a queue", OLD_QUEUE, NEW_QUEUE, 1),
    ],
    "install": [],
    "guard_keys": [],
}
