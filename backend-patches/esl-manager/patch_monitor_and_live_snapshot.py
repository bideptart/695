#!/usr/bin/env python3
"""esl-manager: supervisor listen/whisper/barge/takeover + a live-calls snapshot.

Applies to the DEPLOYED bundle on mcm-new:
    /opt/esl-manager/lib/index.js      (systemd esl-manager.service)

That file is a plain webpack bundle (no eval-devtool wrapping, unlike
socket-api's dist), so anchors below are ordinary substrings of the live
minified text -- no JSON escaping needed. Every anchor was read off THIS
build (md5 8419e20e...) and is asserted to occur exactly once before any
write; the patch aborts loudly otherwise instead of guessing.

What it adds
------------
1. NatsController module: a self-contained helper library (__mcmMonitor),
   between /*MCM_MONITOR_SNIPPET_START*/ ... _END*/ markers, covering:
     - resolveMonitorMode / MONITOR_STAR_CODES / MONITOR_MODE_VARS
     - parseShowChannels / findAgentChannel  (uuid-or-extension -> live channel,
       scoped to the requesting tenant's domain)
     - buildMonitorOriginate  (mode -> the FreeSWITCH `originate ... &eavesdrop(uuid)`
       / `&intercept(<partner uuid>)` command; takeover resolves the agent's
       bridge_uuid first because originate splits `&app(a b)` on the space,
       so `-bleg <uuid>` reached intercept as just `-bleg` -- found live 10 Sep)
     - MonitorController.monitorCall  (validates, resolves the target channel,
       proves tenant ownership via sip_h_X-Domain, then originates)
     - filterSnapshotRows / snapshotStatus  (used by CallController.liveSnapshot)
   Exported on the module's exports object as `n.__mcmMonitor` so the
   CallController module (which already holds a reference to this module,
   alias `c`) can reach it as `c.__mcmMonitor`.

2. NatsController.init(): two new NATS request/reply subscriptions, between
   /*MCM_MONITOR_SUBS_START*/ ... _END*/ markers, inserted right after the
   existing "callfsevents" subscriber and before "cacheevents":
     - callcenter.monitor          {mode, domain, supervisor_extension, ...}
     - callcenter.live.snapshot    {domain}
   Plus a new `case"call-monitor":` in the existing callfsevents switch, for
   the fire-and-forget path some callers already use.

3. CallController module: a new static `liveSnapshot(filter)` method, between
   /*MCM_SNAPSHOT_START*/ ... _END*/ markers -- every call this process is
   still tracking (aLegMap) plus in-flight bridge/conference calls, filtered
   to the requester's domain and cross-checked against `show channels` when
   the switch answers (unverified, not dropped, when it does not).

4. NatsController.publishCallcenterEvents: a call-end for an UNTRACKED leg
   used to go out with domain "" and get silently dropped by socket-api's
   emitRoom ("room is empty"). One line, between /*MCM_DOMAIN_FALLBACK_START*/
   markers, falls back to the tracked call's own domain when the outgoing
   event doesn't carry one, plus the wiring line right after the existing
   sip_call_id resolution.

None of this touches the router, FreeSWITCH config, or any other service.

Usage
-----
    python3 patch_monitor_and_live_snapshot.py --check [BUNDLE]
    python3 patch_monitor_and_live_snapshot.py [BUNDLE]

Safe to re-run (no-op once applied); every anchor must match exactly once or
nothing is written. Backs up to <bundle>.bak-monitor-<stamp>, `node --check`s
the result, restoring the backup on any failure.

After applying:  systemctl restart esl-manager   (0-call window: this drops
                  the ESL connection for a moment while the process restarts)
Rollback:         cp <bundle>.bak-monitor-<stamp> <bundle> && systemctl restart esl-manager
"""

import hashlib
import io
import os
import shutil
import subprocess
import sys
import time

BUNDLE_DEFAULT = "/opt/esl-manager/lib/index.js"
VALIDATED_MD5 = "8419e20ee2844786fda78e0a584eb4c7"  # pulled from mcm-new 10 Sep 2026, 14:20 UTC
APPLIED_MARKER = "MCM_MONITOR_SNIPPET_START"

# ---------------------------------------------------------------------------
# 1. The monitor helper library, inserted into the NatsController module.
#    `t` is that module's own require function (already in scope at the
#    insertion point); t(535) resolves to ESLController, matched against the
#    live bundle's own module id for it (confirmed via `o=t(535)` in the
#    CallController module and `o.ESLController.api(...)` call sites).
# ---------------------------------------------------------------------------
MONITOR_SNIPPET = (
    'const __mcmMonitor=(function(t){'
    '"use strict";'
    'const MONITOR_STAR_CODES={"*87":"listen","*86":"whisper","*88":"barge","*89":"takeover"};'
    'const MODE_ALIASES={listen:"listen",monitor:"listen",spy:"listen",whisper:"whisper",coach:"whisper",barge:"barge",join:"barge",takeover:"takeover",intercept:"takeover",steal:"takeover"};'
    'const MONITOR_MODE_VARS={'
    'listen:{eavesdrop_enable_dtmf:"false",eavesdrop_whisper_aleg:"false",eavesdrop_whisper_bleg:"false"},'
    'whisper:{eavesdrop_enable_dtmf:"false",eavesdrop_whisper_aleg:"true",eavesdrop_whisper_bleg:"false"},'
    'barge:{eavesdrop_enable_dtmf:"false",eavesdrop_whisper_aleg:"true",eavesdrop_whisper_bleg:"true"},'
    'takeover:{}'
    '};'
    'const MODE_CALLER_NAME={listen:"Listen",whisper:"Whisper",barge:"Barge",takeover:"Takeover"};'
    'const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;'
    'const EXT_RE=/^\\d{3,6}$/;'
    'const DOMAIN_RE=/^[a-z0-9][a-z0-9.-]{0,253}$/i;'
    'const ENDPOINT_RE=/^user\\/\\d{3,6}(_web|_mobile|_p\\d{1,3})?@[a-z0-9][a-z0-9.-]{0,253}$/i;'
    'const normalizeDomain=function(v){return String(v==null?"":v).trim().toLowerCase().split(";")[0].split(":")[0].trim();};'
    'const normalizeExtension=function(v){return String(v==null?"":v).trim().replace(/^sip:/i,"").split("@")[0].replace(/_(web|mobile|pstn|hw|p\\d{1,3})$/i,"");};'
    'const resolveMonitorMode=function(v){'
    'const raw=String(v==null?"":v).trim().toLowerCase();'
    'if(!raw)return null;'
    'if(MONITOR_STAR_CODES[raw])return MONITOR_STAR_CODES[raw];'
    'const star=raw.slice(0,3);'
    'if(raw.charAt(0)==="*"&&MONITOR_STAR_CODES[star])return MONITOR_STAR_CODES[star];'
    'return MODE_ALIASES[raw]||null;'
    '};'
    'const channelDomain=function(name){'
    'const s=String(name==null?"":name);'
    'const at=s.lastIndexOf("@");'
    'if(at<0)return"";'
    'return normalizeDomain(s.slice(at+1));'
    '};'
    'const channelExtension=function(name){'
    'const s=String(name==null?"":name);'
    'if(s.indexOf("/")<0||s.indexOf("@")<0)return"";'
    'const user=(s.split("/").pop()||"").split("@")[0];'
    'const ext=normalizeExtension(user);'
    'return EXT_RE.test(ext)?ext:"";'
    '};'
    'const parseShowChannels=function(body){'
    'const text=String(body==null?"":body).trim();'
    'if(!text||text.indexOf("-ERR")===0)return[];'
    'let parsed;'
    'try{parsed=JSON.parse(text);}catch(e){return[];}'
    'const rows=Array.isArray(parsed&&parsed.rows)?parsed.rows:[];'
    'return rows.filter(function(row){return row&&typeof row==="object"&&row.uuid;}).map(function(row){'
    'const name=String(row.name||"");'
    'return{uuid:String(row.uuid||""),call_uuid:String(row.call_uuid||""),name:name,direction:String(row.direction||""),state:String(row.state||""),callstate:String(row.callstate||""),context:String(row.context||""),cid_num:String(row.cid_num||""),dest:String(row.dest||""),accountcode:String(row.accountcode||""),domain:channelDomain(name),extension:channelExtension(name)};'
    '});'
    '};'
    'const findAgentChannel=function(channels,lookup){'
    'const domain=normalizeDomain(lookup.domain);'
    'if(!domain)return null;'
    'const list=Array.isArray(channels)?channels:[];'
    'if(lookup.uuid){'
    'const uuid=String(lookup.uuid).trim().toLowerCase();'
    'const hit=list.find(function(c){return c.uuid.toLowerCase()===uuid;});'
    'if(!hit)return null;'
    'if(hit.extension&&hit.domain===domain)return hit;'
    'if(!hit.extension&&hit.call_uuid){'
    'const partner=list.find(function(c){return c.uuid!==hit.uuid&&c.call_uuid===hit.call_uuid&&c.extension&&c.domain===domain;});'
    'return partner||null;'
    '}'
    'return null;'
    '}'
    'const ext=normalizeExtension(lookup.extension);'
    'if(!EXT_RE.test(ext))return null;'
    'const mine=list.filter(function(c){return c.domain===domain&&c.extension===ext;});'
    'if(mine.length===0)return null;'
    'const rank=function(c){'
    'const cs=String(c.callstate||"").toUpperCase();'
    'const st=String(c.state||"").toUpperCase();'
    'if(cs==="ACTIVE"&&st.indexOf("EXECUTE")>=0)return 0;'
    'if(cs==="ACTIVE")return 1;'
    'if(cs==="HELD"||cs==="UNHELD")return 2;'
    'return 9;'
    '};'
    'return mine.slice().sort(function(a,b){return rank(a)-rank(b);})[0];'
    '};'
    'const buildMonitorEndpoint=function(supervisorExtension,domain,override){'
    'const candidate=String(override||"").trim();'
    'if(candidate){'
    'if(!ENDPOINT_RE.test(candidate)||channelDomain(candidate)!==normalizeDomain(domain)){throw new Error("endpoint must be user/<ext>[_web|_pN]@<your domain>");}'
    'return candidate;'
    '}'
    'return "user/"+supervisorExtension+"_web@"+domain;'
    '};'
    'function __mcmFsServer(){const esl=t(535);return esl&&esl.fsServer;}'
    'const buildMonitorOriginate=function(input){'
    'const mode=resolveMonitorMode(input.mode);'
    'if(!mode)throw new Error("unknown mode");'
    'const supervisor=normalizeExtension(input.supervisorExtension);'
    'if(!EXT_RE.test(supervisor))throw new Error("supervisor extension is required");'
    'const domain=normalizeDomain(input.domain);'
    'if(!DOMAIN_RE.test(domain))throw new Error("domain is required");'
    'const target=String(input.targetUuid||"").trim().toLowerCase();'
    'if(!UUID_RE.test(target))throw new Error("target uuid is required");'
    'const endpoint=buildMonitorEndpoint(supervisor,domain,input.endpoint);'
    'const callerNumber=normalizeExtension(input.targetExtension)||"monitor";'
    'const vars=Object.assign({origination_caller_id_name:MODE_CALLER_NAME[mode],origination_caller_id_number:callerNumber,"sip_h_X-Domain":domain,"sip_h_X-Monitor":mode,"sip_h_X-MonitorTarget":target,monitor_mode:mode,monitor_target_uuid:target,monitor_supervisor:supervisor,ignore_early_media:"true",originate_timeout:"30",hangup_after_bridge:"true"},MONITOR_MODE_VARS[mode]);'
    'const varBlock=Object.keys(vars).map(function(k){return k+"="+vars[k];}).join(",");'
    'let app="&eavesdrop("+target+")";'
    'if(mode==="takeover"){'
    'const partner=String(input.interceptUuid||"").trim().toLowerCase();'
    'if(!UUID_RE.test(partner))throw new Error("that call is not connected to anyone yet");'
    'if(partner===target)throw new Error("intercept target must be the other party");'
    'app="&intercept("+partner+")";'
    '}'
    'return{command:"originate",arg:"{"+varBlock+"}"+endpoint+" "+app,fsServer:input.fsServer||__mcmFsServer(),mode:mode,endpoint:endpoint,target:target};'
    '};'
    'const varValue=function(raw){'
    'const v=String(raw==null?"":raw).trim();'
    'if(!v||v==="_undef_"||v.indexOf("-ERR")===0)return"";'
    'return v;'
    '};'
    'class MonitorController{'
    'static async monitorCall(data,sw){'
    'sw=sw||t(535).ESLController;'
    'const mode=resolveMonitorMode(data&&(data.mode||data.code||data.action));'
    'if(!mode)return{ok:false,error:"mode must be listen, whisper, barge or takeover"};'
    'const domain=normalizeDomain(data&&data.domain);'
    'if(!DOMAIN_RE.test(domain))return{ok:false,error:"domain is required"};'
    'const supervisor=normalizeExtension(data&&(data.supervisor_extension||data.extension));'
    'if(!EXT_RE.test(supervisor))return{ok:false,error:"supervisor extension is required"};'
    'const requestedUuid=String((data&&(data.target_uuid||data.call_uuid||data.uuid))||"").trim();'
    'const requestedExt=normalizeExtension(data&&(data.agent_extension||data.target_extension));'
    'if(requestedUuid&&!UUID_RE.test(requestedUuid))return{ok:false,error:"target uuid is malformed"};'
    'if(!requestedUuid&&!EXT_RE.test(requestedExt))return{ok:false,error:"target uuid or agent extension is required"};'
    'const targetFs=(data&&data.fsServer)||__mcmFsServer();'
    'const channels=parseShowChannels(await sw.api("show channels as json","",targetFs));'
    'if(channels.length===0)return{ok:false,error:"no live calls on the switch"};'
    'const target=findAgentChannel(channels,{uuid:requestedUuid||undefined,extension:requestedUuid?undefined:requestedExt,domain:domain});'
    'if(!target)return{ok:false,error:"target call not found in your company"};'
    'const xDomain=normalizeDomain(varValue(await sw.api("uuid_getvar",target.uuid+" sip_h_X-Domain",targetFs)));'
    'const provenDomain=xDomain||target.domain;'
    'if(!provenDomain||provenDomain!==domain){'
    'console.warn("Monitor refused: tenant mismatch requested="+domain+" channel="+(provenDomain||"unknown")+" uuid="+target.uuid);'
    'return{ok:false,error:"target call not found in your company"};'
    '}'
    'const targetExtension=target.extension||normalizeExtension(target.cid_num);'
    'if(targetExtension&&targetExtension===supervisor)return{ok:false,error:"you cannot monitor your own call"};'
    'let interceptUuid="";'
    'if(mode==="takeover"){'
    'interceptUuid=String(varValue(await sw.api("uuid_getvar",target.uuid+" bridge_uuid",targetFs))||"").trim().toLowerCase();'
    'if(!UUID_RE.test(interceptUuid))return{ok:false,error:"that call is not connected to anyone yet"};'
    '}'
    'let originate;'
    'try{'
    'originate=buildMonitorOriginate({mode:mode,supervisorExtension:supervisor,domain:domain,targetUuid:target.uuid,targetExtension:targetExtension,interceptUuid:interceptUuid,endpoint:data&&data.endpoint,fsServer:targetFs});'
    '}catch(err){return{ok:false,error:err.message};}'
    'console.log("Monitor "+mode+": supervisor="+supervisor+" target="+target.uuid+" ("+(targetExtension||target.name)+") domain="+domain+" by="+((data&&data.requested_by)||"?"));'
    'await sw.event({command:originate.command,arg:originate.arg,fsServer:originate.fsServer},function(result){'
    'const body=(result&&typeof result.getBody==="function")?result.getBody():((result&&result.body)||result);'
    'console.log("Monitor "+mode+" originate result target="+target.uuid+":",body);'
    '});'
    'return{ok:true,mode:mode,target_uuid:target.uuid,target_extension:targetExtension,supervisor_extension:supervisor,domain:domain,endpoint:originate.endpoint,command:originate.command+" "+originate.arg};'
    '}'
    '}'
    'const filterSnapshotRows=function(rows,filter){'
    'filter=filter||{};'
    'const domain=normalizeDomain(filter.domain);'
    'const live=(filter.liveUuids instanceof Set)?filter.liveUuids:(Array.isArray(filter.liveUuids)?new Set(filter.liveUuids.map(function(u){return String(u).toLowerCase();})):null);'
    'const seen=new Set();'
    'const out=[];'
    'const list=Array.isArray(rows)?rows:[];'
    'for(let idx=0;idx<list.length;idx++){'
    'const row=list[idx];'
    'if(!row||typeof row!=="object")continue;'
    'const callUuid=String(row.call_uuid||"").toLowerCase();'
    'if(!callUuid||seen.has(callUuid))continue;'
    'if(domain&&normalizeDomain(row.domain)!==domain)continue;'
    'if(live&&live.size>0){'
    'const legs=[callUuid,String(row.b_leg_uuid||"").toLowerCase(),String(row.other_leg_uuid||"").toLowerCase()];'
    'let alive=false;'
    'for(let j=0;j<legs.length;j++){if(legs[j]&&live.has(legs[j])){alive=true;break;}}'
    'if(!alive)continue;'
    '}'
    'seen.add(callUuid);'
    'out.push(row);'
    '}'
    'return out;'
    '};'
    'const snapshotStatus=function(tracked){'
    'if(!tracked)return"connecting";'
    'if(tracked.on_hold)return"on_hold";'
    'return tracked.answered_time?"answered":"connecting";'
    '};'
    'return{MONITOR_MODES:["listen","whisper","barge","takeover"],MONITOR_STAR_CODES:MONITOR_STAR_CODES,MONITOR_MODE_VARS:MONITOR_MODE_VARS,normalizeDomain:normalizeDomain,normalizeExtension:normalizeExtension,resolveMonitorMode:resolveMonitorMode,channelDomain:channelDomain,channelExtension:channelExtension,parseShowChannels:parseShowChannels,findAgentChannel:findAgentChannel,buildMonitorEndpoint:buildMonitorEndpoint,buildMonitorOriginate:buildMonitorOriginate,MonitorController:MonitorController,filterSnapshotRows:filterSnapshotRows,snapshotStatus:snapshotStatus};'
    '})(t);'
)

SNIPPET_ANCHOR = 't.direction=p(t.direction),t};class f{'
SNIPPET_INSERT = (
    't.direction=p(t.direction),t};'
    '/*MCM_MONITOR_SNIPPET_START*/' + MONITOR_SNIPPET + '/*MCM_MONITOR_SNIPPET_END*/'
    'class f{'
)

EXPORT_ANCHOR = 'n.NatsController=f;const b=e=>new Promise(n=>setTimeout(n,e))}'
EXPORT_INSERT = (
    'n.NatsController=f;n.__mcmMonitor=__mcmMonitor;'
    'const b=e=>new Promise(n=>setTimeout(n,e))}'
)

# ---------------------------------------------------------------------------
# 2. Two new NATS request/reply subscribers + the fire-and-forget case, both
#    inside NatsController.init(). `m`=nc, `_`=jc (JSONCodec), `i`=CallController
#    module alias -- all already in scope at this point in the live bundle.
# ---------------------------------------------------------------------------
CASE_ANCHOR = 'case"merge-call":i.CallController.mergeCall(n)}}}'
CASE_INSERT = (
    'case"merge-call":i.CallController.mergeCall(n);break;'
    'case"call-monitor":__mcmMonitor.MonitorController.monitorCall(n).then(function(e){console.log("call-monitor result:",JSON.stringify(e));})'
    '}}}'
)

SUBS_ANCHOR = '})();const n=m.subscribe("cacheevents");'
SUBS_SNIPPET = (
    'const monitorSub=m.subscribe("callcenter.monitor");'
    '(async()=>{try{for await(const e of monitorSub){'
    'let n;'
    'try{const t=_.decode(e.data);n=await __mcmMonitor.MonitorController.monitorCall(t);}'
    'catch(t){n={ok:false,error:(t&&t.message)||"monitor failed"};}'
    'try{e.respond(_.encode({response:n}));}'
    'catch(t){console.warn("callcenter.monitor respond failed:",(t&&t.message)||t);}'
    '}}catch(e){console.warn("callcenter.monitor subscription error:",e);}})();'
    'const snapshotSub=m.subscribe("callcenter.live.snapshot");'
    '(async()=>{try{for await(const e of snapshotSub){'
    'let n;'
    'try{const t=_.decode(e.data);'
    'const snap=await i.CallController.liveSnapshot({domain:t&&t.domain,fsServer:t&&t.fsServer});'
    'n=Object.assign({status:200},snap);'
    '}catch(t){n={status:500,verified:false,count:0,rows:[],error:(t&&t.message)||"snapshot failed"};}'
    'try{e.respond(_.encode({response:n}));}'
    'catch(t){console.warn("callcenter.live.snapshot respond failed:",(t&&t.message)||t);}'
    '}}catch(e){console.warn("callcenter.live.snapshot subscription error:",e);}})();'
)
SUBS_INSERT = (
    '})();'
    '/*MCM_MONITOR_SUBS_START*/' + SUBS_SNIPPET + '/*MCM_MONITOR_SUBS_END*/'
    'const n=m.subscribe("cacheevents");'
)

# ---------------------------------------------------------------------------
# 3. CallController.liveSnapshot -- aLegMap is `O`, the payload builder is
#    `Te(uuid, trackedData, overrides)`, the store module is `l`, ESLController
#    is `o`, and the NatsController module (which now carries __mcmMonitor) is
#    `c` -- all confirmed against this exact build via transferUuid/hangupUuid/
#    mergeCall/parkCall, which already use every one of these aliases.
# ---------------------------------------------------------------------------
SNAPSHOT_ANCHOR = 'static getSentimentCallPayload(e){return xe(e)}static async eslEvent(e){'
SNAPSHOT_METHOD = (
    'static async liveSnapshot(e={}){'
    'const h=c.__mcmMonitor;'
    'const n=[];'
    'for(const[e,t]of O.entries())n.push(Object.assign(Object.assign({},Te(e,t)),{other_leg_uuid:(null==t?void 0:t.other_leg_uuid)||"",status:h.snapshotStatus(t),source:"tracked"}));'
    'for(const e of(l.store.getState().bridgeCalls||[]))(null==e?void 0:e.callerUniqueId)&&n.push({call_uuid:e.callerUniqueId,b_leg_uuid:e.calledUniqueId||"",sip_call_id:e.sipCallId||"",caller_number:e.callerUser||"",called_number:e.calledUser||"",direction:e.direction||(e.calledDialed?"outbound":"inbound"),call_type:e.call_type||"direct",domain:e.domain||"",agent_extension:e.calledUser||"",start_time:e.start_time||e.startTime||"",answered_time:e.answered_time||e.answeredTime||"",status:"answered",source:"bridge"});'
    'let s=false;'
    'let t=null;'
    'try{'
    'const raw=await o.ESLController.api("show channels as json","",e.fsServer||o.fsServer);'
    'const trimmed=String(raw==null?"":raw).trim();'
    'if(trimmed){'
    's=true;'
    'const r=h.parseShowChannels(trimmed);'
    't=r.length>0?r.map(function(x){return x.uuid;}):["__mcm_no_live_channels__"];'
    '}'
    '}catch(err){s=false;}'
    'const r=h.filterSnapshotRows(n,{domain:e.domain,liveUuids:s?t:null});'
    'return{verified:s,count:r.length,rows:r};'
    '}'
)
SNAPSHOT_INSERT = (
    '/*MCM_SNAPSHOT_START*/' + SNAPSHOT_METHOD + '/*MCM_SNAPSHOT_END*/'
    'static getSentimentCallPayload(e){return xe(e)}static async eslEvent(e){'
)

# ---------------------------------------------------------------------------
# 4. NatsController.publishCallcenterEvents domain fallback. Self-contained
#    (does not depend on the module-scope `p` helper) so it can also be
#    exercised in isolation by tests/snapshot.bundle.test.cjs.
# ---------------------------------------------------------------------------
DOMAIN_METHOD_ANCHOR = '(null==e?void 0:e.message)||e),""}}static async init(){'
DOMAIN_METHOD = (
    'static resolveDomainFromTrackedCall(e){'
    'if(!e||"object"!=typeof e)return"";'
    'const n=e.call_uuid||e.callUuid||e.member_uuid||e.memberUuid||"",'
    't=e.channel_uuid||e.channelUuid||"",'
    'a=e.b_leg_uuid||e.bLegUuid||e.bridge_uuid||e.bridgeUuid||"";'
    'if(!n&&!t&&!a)return"";'
    'try{'
    'const e=i.CallController.getSentimentCallPayload({callUUID:n,calledUniqueId:t,bLegUuid:a}),'
    'd=null==e?void 0:e.domain;'
    'if(!d)return"";'
    'const u=String(d).trim();'
    'if(!u)return"";'
    'const w=u.toLowerCase();'
    'return"unknown"===w||"undefined"===w||"null"===w?"":u;'
    '}catch(e){return"";}'
    '}'
)
DOMAIN_METHOD_INSERT = (
    '(null==e?void 0:e.message)||e),""}}'
    '/*MCM_DOMAIN_FALLBACK_START*/' + DOMAIN_METHOD + '/*MCM_DOMAIN_FALLBACK_END*/'
    'static async init(){'
)

DOMAIN_WIRING_ANCHOR = 'i&&(a.sip_call_id=i);'
DOMAIN_WIRING_INSERT = 'i&&(a.sip_call_id=i);a.domain||(a.domain=this.resolveDomainFromTrackedCall(a)||"");'

STEPS = [
    (SNIPPET_ANCHOR, SNIPPET_INSERT, "monitor helper snippet"),
    (EXPORT_ANCHOR, EXPORT_INSERT, "export __mcmMonitor from NatsController module"),
    (CASE_ANCHOR, CASE_INSERT, "call-monitor case in callfsevents switch"),
    (SUBS_ANCHOR, SUBS_INSERT, "callcenter.monitor / callcenter.live.snapshot subscriptions"),
    (SNAPSHOT_ANCHOR, SNAPSHOT_INSERT, "CallController.liveSnapshot"),
    (DOMAIN_METHOD_ANCHOR, DOMAIN_METHOD_INSERT, "resolveDomainFromTrackedCall method"),
    (DOMAIN_WIRING_ANCHOR, DOMAIN_WIRING_INSERT, "domain fallback wiring in publishCallcenterEvents"),
]


def read(path):
    with io.open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def write(path, text):
    with io.open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        h.update(fh.read())
    return h.hexdigest()


def once(src, needle, label):
    n = src.count(needle)
    if n != 1:
        raise SystemExit("ABORT: anchor for [%s] expected exactly once, found %d" % (label, n))


def verify(path):
    try:
        subprocess.run(["node", "--check", path], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        return True
    except FileNotFoundError:
        print("  (node not on PATH; syntax check skipped)")
        return True
    except subprocess.CalledProcessError as exc:
        print("verification FAILED:\n%s" % exc.stderr.decode("utf-8", "replace"))
        return False


def build(src):
    if APPLIED_MARKER in src:
        return src, False
    for anchor, _insert, label in STEPS:
        once(src, anchor, label)
    out = src
    for anchor, insert, _label in STEPS:
        assert out.count(anchor) == 1
        out = out.replace(anchor, insert, 1)
    if out.count(APPLIED_MARKER) != 1:
        raise SystemExit("ABORT: result should carry the marker once, has %d" % out.count(APPLIED_MARKER))
    return out, True


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    bundle = args[0] if args else BUNDLE_DEFAULT
    if not os.path.isfile(bundle):
        raise SystemExit("ABORT: not found: %s" % bundle)
    current = md5(bundle)
    print(("CHECK " if check_only else "APPLY ") + bundle + "  md5=" + current)
    if current != VALIDATED_MD5:
        print("  note: bundle differs from the rehearsed build (%s); anchors decide" % VALIDATED_MD5)
    src = read(bundle)
    out, changed = build(src)
    if not changed:
        print("already applied, no-op")
        return
    if check_only:
        print("check ok: all anchors present, %d bytes would be added" % (len(out) - len(src)))
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-monitor-%s" % (bundle, stamp)
    shutil.copy2(bundle, backup)
    write(bundle, out)
    if not verify(bundle):
        shutil.copy2(backup, bundle)
        raise SystemExit("ABORT: restored %s from %s" % (bundle, backup))
    print("applied. backup: %s" % backup)
    print("next: systemctl restart esl-manager   (0-call window)")
    print("rollback: cp %s %s && systemctl restart esl-manager" % (backup, bundle))


if __name__ == "__main__":
    main()
