"""esl-manager lib/index.js - prove whose channel it is before EVERY uuid_kill.

V2. The independent security audit of 21 Sep 2026 confirmed the finding and
bounced V1 as OPEN. This revision answers D-A1, D-A3, D-A4, D-A5 and D-A7.
V1 (MCM_HANGUP_TENANT_ESL_V1) is superseded; the apply script's `--rollback`
accepts a V1 manifest so a box carrying V1 can be reversed with this script.

Chained AFTER e10 (the monitor-reach edit). Live on 104.194.8.181
(`mcm-api-new`, hostname `reliablesite`) at /opt/esl-manager/lib/index.js.
SYSTEMD, not pm2.

THE BYTES. The pinned replica (md5 b32471af…, 215,054 bytes) is not what is
running: another lane patched at 2026-09-21 14:03:32 UTC leaving
`index.js.bak-confctl-20260921-140332` at exactly those 215,054 bytes. Running
now, re-hashed at the start of this revision: md5
1d1c58dc0c1da978fae1f559970d5753, 217,738 bytes, mtime 14:03:32 - unchanged
since. Byte copy in live-bytes/20260921-1403/. Every anchor occurs EXACTLY
ONCE in BOTH copies, so both chain bases are pinned.

================================================================================
THE MISTAKE V1 MADE, IN ONE SENTENCE
================================================================================

V1 was written against the bytes the finding quoted, not against every input
that reaches `uuid_kill`. `hangupUuid` DECIDES on one uuid and KILLS three:

    i = e.b_leg_uuid || e.bLegUuid || ge(a, r)
    s = Array.from(new Set([t, a, i].filter(Boolean)))

`e.b_leg_uuid` is a browser field. `{uuid: <your own call>, b_leg_uuid: <a call
in company B>}` returned `{allow:true, reason:"own-leg"}` and killed both, in
FULL ENFORCE. And `remove-call-conf`, in the same nine-event loop, reached a
second `uuid_kill` that V1 never looked at.

THE RULE THIS REVISION IS BUILT ON. Enumerate every uuid the function can kill,
however derived, and run the SAME decision on EACH one independently, killing
only those that pass. A uuid the SERVER derived from a uuid that already passed
is allowed by derivation; a uuid the BROWSER supplied is just another target
and gets the full check.

================================================================================
THE SWEEP - every path from the nine-event loop to a channel-affecting command
================================================================================

Read from live-bytes/20260921-1403/esl-manager/lib/index.js, 21 Sep 2026. The
same table is in ../RESCUE-HANGUP-EVIDENCE.md with its controls.

  event               handler             command(s)              uuid input           proven?
  ------------------- ------------------- ----------------------- -------------------- --------------------
  call-hangup         hangupUuid          uuid_kill x3            t (browser),         V2: each target
                                                                  a=ye(t) (derived),   independently
                                                                  i=b_leg_uuid|bLeg
                                                                  Uuid (BROWSER)
                                                                  |ge(a,r) (derived)
  remove-call-conf    removeCallToConf    uuid_kill               uniqueId (browser)   CA-Q6, 23 Sep: NOT
                                                                                       edited here - today's
                                                                                       live bytes forward it
                                                                                       to section-07's
                                                                                       confMemberControl,
                                                                                       whose own gate already
                                                                                       refuses on mismatch
  call-transfer       transferUuid        uuid_transfer           uuid|call_uuid|      NO - separate lane.
                                                                  callUuid|uniqueId    socket-api DOES stamp
                                                                  (browser)            domain+value here and
                                                                                       refuses a blank one,
                                                                                       but esl-manager never
                                                                                       compares them
  call-seperate       seperateCall        uuid_setvar,            uniqueId (browser)   NO - not touched here
                                          uuid_transfer
  merge-call          mergeCall           uuid_transfer,          resolved from redux  partly - the leg is
                                          conference              bridgeCalls by       server state, keyed on
                                                                  sipCallId (browser)  a browser sipCallId
  park-call           parkCall            valet_park, valet_info  resolved via y() +   partly - refuses when
                                                                  redux bridgeCalls    leg or domain is
                                                                                       unresolvable
  add-call-conf       addCallToConf       conference dial         confId, sipCallIds   NO - not touched here
  conf-member-control confMemberControl   conference mute/deaf    confId+uniqueId      YES - the confctl lane
                                                                                       proves member+tenant+
                                                                                       requester off switch
                                                                                       state. See the WARNING
  presence            (not in the switch) -                       -                    n/a

  WARNING, found by this sweep and NOT this lane's to fix. `confMemberControl`
  and `addCallToConf` are in webpack module 551 and reference `__mcmConfCtl`
  BARE, three times. The bundle contains exactly ONE `const __mcmConfCtl`, at
  byte 157479, inside module 737, and module 737 does NOT export it (`grep -c
  "n.__mcmConfCtl"` = 0, against the control `n.__mcmMonitor=__mcmMonitor` = 1,
  which is how module 551 legitimately reaches the monitor helpers as
  `c.__mcmMonitor`). The name is not declared or imported anywhere inside
  module 551's body. On a static reading those two handlers throw
  ReferenceError when their event arrives. I did NOT run the bundle, and
  `journalctl -u esl-manager --since "2026-09-21 14:03"` shows 0 matches for
  `__mcmConfCtl is not defined` against 6,000 lines of control traffic - which
  is consistent with "no conference-member event has arrived since 14:03"
  rather than with "it works". Reported, not fixed: it is another lane's patch.
  THIS edit therefore depends on `__mcmConfCtl` for NOTHING and carries its own
  copy of the three member tests.

================================================================================
THE DECISION
================================================================================

  1. Tenant not SERVER-STAMPED. `data.tenant_proof === "socket-api"` AND a
     non-empty `data.domain`. e14 deletes `tenant_proof` on all nine events and
     writes it back only from a verified token, so a browser cannot forge it.
     D-A4: V1 trusted `data.domain` on its own, so with e14 rolled back and
     HANGUP_TENANT_ENFORCE=enforce the browser named its own tenant and the
     guard allowed it while logging a line that read like a legitimate allow.
     report: allow + `no-tenant-on-request`.   enforce: REFUSE.
     There is no internal-publisher exemption because there is no internal
     publisher: `call-hangup` is named in exactly two files on the box,
     socket-api's bundle and this one, and `hangupUuid` has exactly one caller.

  2. Channel unreadable. `show channels` empty AND `uuid_getvar sip_h_X-Domain`
     empty or -ERR. `ESLController.api` never throws - it RESOLVES "" on a dead
     connection or a foreign fsServer - so "" is the real failure shape.
     report: allow + `channel-unreadable`.
     enforce: allow ONLY if esl-manager's own tracked record carries a domain
     that EQUALS the stamped tenant and an agent extension that equals the
     stamped extension. D-A7: V1 skipped the domain test when the tracked row
     had no domain, and extensions repeat across companies, so a bare extension
     match allowed a kill on the one branch where the tenant could not be
     proven. A tracked row with no domain now refuses. Nobody is stranded by
     that: the agent's own red button is a SIP BYE
     (src/context/dialpad-context.tsx, JsSIP session.terminate) and never
     reaches this path at all.

  3. Tenant mismatch. The proven tenant is `sip_h_X-Domain` off the target
     channel, falling back to the channel-name domain - the same
     `xDomain || target.domain` the live monitor guard uses.
     report: allow + `tenant-mismatch`.   enforce: REFUSE.
     NEVER A POLICY CHOICE. The switch exists only so the rollout can be
     watched; there is no mode in which a cross-company hang-up is intended.

  4. Your own leg -> ALLOWED, always, in every mode, reach never consulted.
     Identity comes ONLY from `data.requested_extension`, and only when step 1
     passed. D-A3: V1 fell back to `data.supervisor_extension` and then to
     `data.extension`, and e14 V1 did not stamp the last of those.
     Own-leg is decided INSIDE the tenant proof - after step 3, never before.

  5. Somebody ELSE's call in your own company -> the SAME reach rule as
     monitoring, under the SAME `MONITOR_QUEUE_ENFORCE` switch and the same
     `data.allowed_queue_uuids` contract (../README.md section 6.1): absent
     refuses, `null` is every contact centre, `[]` is none, a list is those,
     and the queue comes off the LIVE CHANNEL, never from the browser.

  remove-call-conf (D-A5) is NOT edited by this revision. CA-Q6, 23 Sep 2026:
  today's live bytes (md5 3b77824f70499e575aaccdf566b028fd, 218,207 bytes,
  08:56:44, a deliberate deploy from codex/multileg-controls-20260922) already
  rewrote `removeCallToConf` to a one-line forward -
  `static async removeCallToConf(e){return this.confMemberControl(
  Object.assign({},e,{action:"drop"}))}` - onto section 7's
  `confMemberControl`, whose own gate REFUSES on a tenant mismatch
  (`requester-not-in-conference`) before any switch command runs. A second
  gate on `removeCallToConf` here would be a second source of truth for the
  same decision on the same call, so this revision does not add one. The old
  ungated body survives unreachable as `removeCallToConf_UNGATED_DO_NOT_CALL`,
  proof the forward is real and not a name coincidence.
  `decideConfRemoval` (below) stays in the guard, UNUSED: it is not wired into
  `removeCallToConf` and nothing on this bundle calls it. It is kept, not
  deleted, because it is already fully tested against real conference-member
  shapes and stands ready if CA-Q6 is ever revisited - deleting tested,
  correct logic to save bytes when the risk is a second gate, not a missing
  one, is the wrong trade. It costs nothing at runtime: an unused function in
  a closure that is never called is never evaluated.

TWO SWITCHES, both default report, anything but the exact word `enforce` is
report: `HANGUP_TENANT_ENFORCE` for steps 1-4 and the conference tests,
`MONITOR_QUEUE_ENFORCE` for step 5, shared with the monitor guard because it is
the same question about the same reach.

WHERE THE CODE LIVES. A self-contained `__mcmHangup` IIFE in module 551, beside
`CallController`, with SNIPPET markers so the harness can lift it out of the
REAL patched bundle and drive it. It takes its ESL access, its monitor helpers
and its conference member list as ARGUMENTS, so it can be run with stubs and
has no hidden dependency on module scope - which, per the WARNING above, is
exactly the bug this bundle already carries once.

The decision sits BEFORE `Ne(l, ...s)`, the call that tells the live board and
the CDR side the call ended, so a refusal never leaves a call marked ended that
is still up. `Ne` is now told only about the legs actually being killed.

This file is NOT an eval() string - the esl bundle is plainly minified and uses
real double quotes. The insert uses real double quotes and contains no newline.
"""

MARKER = "MCM_HANGUP_TENANT_ESL_V2"
SUPERSEDES = ["MCM_HANGUP_TENANT_ESL_V1"]

# ---------------------------------------------------------------- anchor B1
CLASS_HEAD = "n.CallController=class{static testing(){"

# ---------------------------------------------------------------- anchor B2
PRE_KILL = ');Ne(l,...s),console.log("CallController.hangupUuid request:"'

# ---------------------------------------------------------------- anchor B3
KILL_LOOP = 'for(const e of s){const t={command:"uuid_kill",arg:`${e} NORMAL_CLEARING`,fsServer:n};'

# anchor B4 (CONF_REMOVE) retired 23 Sep 2026, CA-Q6: today's live bytes already
# rewrote removeCallToConf to forward to section-07's confMemberControl, so the
# old ungated body this anchor matched is gone. See CONF_REMOVE_FORWARD below.

# Positive control that the forward is real: today's live bytes.
CONF_REMOVE_FORWARD = 'static async removeCallToConf(e){return this.confMemberControl('

GUARD = (
    "/*MCM_HANGUP_GUARD_SNIPPET_START*/"
    "/*" + MARKER + " -- whose channel is this, and may you end it?"
    " EVERY uuid that can be killed is decided independently: a browser-supplied uuid gets the"
    " full check, a server-derived partner leg inherits from the leg it came from."
    " The tenant is read off the LIVE CHANNEL and compared with the tenant socket-api stamped from"
    " the verified token, and only a payload carrying that stamp counts as stamped."
    " Ending your OWN leg is always allowed. Report by default: HANGUP_TENANT_ENFORCE for the"
    " tenant, MONITOR_QUEUE_ENFORCE for the reach. See edits/e15_esl_hangup_tenant.py.*/"
    "const __mcmHangup=(function(){"
    "\"use strict\";"
    "const EXT_RE=/^\\d{3,6}$/;"
    "const QID_RE=/^[0-9a-f]{24}$/i;"
    "const STAMP=\"socket-api\";"
    "const fallbackDomain=function(v){return String(v==null?\"\":v).trim().toLowerCase().split(\";\")[0].split(\":\")[0].trim();};"
    "const fallbackExt=function(v){return String(v==null?\"\":v).trim().replace(/^sip:/i,\"\").split(\"@\")[0].replace(/_(web|mobile|pstn|hw|p\\d{1,3})$/i,\"\");};"
    # varValue is defined inside the monitor IIFE and not exported, so it is duplicated here.
    "const varValue=function(raw){const v=String(raw==null?\"\":raw).trim();"
    "if(!v||v===\"_undef_\"||v.indexOf(\"-ERR\")===0)return\"\";return v;};"
    "const enforcing=function(name){return String(process.env[name]||\"\").trim()===\"enforce\";};"
    # The one place identity is read. Only a server stamp counts.
    "const identity=function(data,nd,ne){"
    "const stamped=String((data&&data.tenant_proof)||\"\")===STAMP;"
    "return{stamped:stamped,domain:stamped?nd(data&&data.domain):\"\","
    "ext:stamped?ne(data&&data.requested_extension):\"\","
    "by:String((data&&data.requested_by)||\"\")};};"
    "const helpers=function(mon){const m=mon||{};return{"
    "nd:typeof m.normalizeDomain===\"function\"?m.normalizeDomain:fallbackDomain,"
    "ne:typeof m.normalizeExtension===\"function\"?m.normalizeExtension:fallbackExt,"
    "parse:m.parseShowChannels,find:m.findAgentChannel};};"
    "const say=function(fields){console.warn(JSON.stringify(fields));};"
    # ---------------------------------------------------------------- one uuid
    "async function decide(input){"
    "const i=input||{};"
    "const data=(i.data&&typeof i.data===\"object\")?i.data:{};"
    "const h=helpers(i.monitor);"
    "const who=identity(data,h.nd,h.ne);"
    "const api=typeof i.api===\"function\"?i.api:null;"
    "const fsServer=i.fsServer;"
    "const event=String(i.event||\"call-hangup\");"
    "const tenantEnforce=enforcing(\"HANGUP_TENANT_ENFORCE\");"
    "const reachEnforce=enforcing(\"MONITOR_QUEUE_ENFORCE\");"
    "const targetUuid=String(i.requestedUuid||\"\").trim().toLowerCase();"
    "const tracked=i.tracked||null;"
    "const out=function(allow,decision,reason,gate,extra){"
    "if(decision)say(Object.assign({kind:\"hangup-tenant\",decision:decision,reason:reason,"
    "gate:gate||\"\",event:event,requested_by:who.by,requested_extension:who.ext,"
    "target_uuid:targetUuid,domain:who.domain,at:new Date().toISOString()},extra||{}));"
    "return{allow:allow,decision:decision||\"allowed\",reason:reason,target_uuid:targetUuid};};"
    # 1. nothing a server stamped.
    "if(!who.stamped||!who.domain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"no-tenant-on-request\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"no-tenant-on-request\",\"HANGUP_TENANT_ENFORCE\");}"
    "if(!targetUuid){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"no-target-uuid\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"no-target-uuid\",\"HANGUP_TENANT_ENFORCE\");}"
    # 2. read the target channel. api() resolves "" on failure and never throws.
    "let rows=[];"
    "if(api&&typeof h.parse===\"function\"){"
    "try{rows=h.parse(await api(\"show channels as json\",\"\",fsServer));}catch(err){rows=[];}}"
    "let chan=null;"
    "if(rows.length&&typeof h.find===\"function\"){"
    "try{chan=h.find(rows,{uuid:targetUuid,domain:who.domain});}catch(err){chan=null;}}"
    "let xRaw=\"\";"
    "if(api){try{xRaw=String(await api(\"uuid_getvar\",targetUuid+\" sip_h_X-Domain\",fsServer)||\"\");}catch(err){xRaw=\"\";}}"
    "const provenDomain=h.nd(varValue(xRaw))||(chan?h.nd(chan.domain):\"\");"
    "const chanExt=chan?h.ne(chan.extension||chan.cid_num):\"\";"
    "const mine=!!(who.ext&&EXT_RE.test(who.ext));"
    # 3. the switch could not tell us whose channel this is.
    "if(!provenDomain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"channel-unreadable\",\"HANGUP_TENANT_ENFORCE\");"
    "const tDom=h.nd((tracked&&tracked.domain)||\"\");"
    "const tExt=h.ne((tracked&&(tracked.agent_extension||tracked.agentExtension))||\"\");"
    "if(mine&&tDom&&tDom===who.domain&&tExt&&tExt===who.ext)"
    "return out(true,\"allowed\",\"own-leg-unreadable-channel\",\"HANGUP_TENANT_ENFORCE\");"
    "return out(false,\"refused\",\"channel-unreadable\",\"HANGUP_TENANT_ENFORCE\");}"
    # 4. a different company. Never a policy choice.
    "if(provenDomain!==who.domain){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",\"tenant-mismatch\",\"HANGUP_TENANT_ENFORCE\",{channel_domain:provenDomain});"
    "return out(false,\"refused\",\"tenant-mismatch\",\"HANGUP_TENANT_ENFORCE\",{channel_domain:provenDomain});}"
    # 5. your own leg, decided INSIDE the tenant proof.
    "if(mine&&chanExt&&chanExt===who.ext)return{allow:true,decision:\"allowed\",reason:\"own-leg\",target_uuid:targetUuid};"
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
    "return{allow:true,decision:\"allowed\",reason:\"in-reach\",target_uuid:targetUuid};}"
    # ------------------------------------------------------------ every uuid
    # D-A1. targets is [{uuid, source:"browser"|"derived", from:<parent uuid>}].
    # A browser uuid is decided on its own merits. A server-derived uuid is
    # allowed only if the uuid it was derived from was allowed.
    "async function decideTargets(input){"
    "const i=input||{};"
    "const list=Array.isArray(i.targets)?i.targets:[];"
    "const verdicts={};const keep=[];const seen={};"
    "for(let n=0;n<list.length;n++){"
    "const item=list[n]||{};"
    "const uuid=String(item.uuid||\"\").trim();"
    "if(!uuid||seen[uuid.toLowerCase()])continue;"
    "seen[uuid.toLowerCase()]=true;"
    "let ok;"
    "if(item.source===\"derived\"&&item.from&&Object.prototype.hasOwnProperty.call(verdicts,String(item.from)))"
    "{ok=verdicts[String(item.from)];}"
    "else{const d=await decide({data:i.data,requestedUuid:uuid,tracked:i.tracked,api:i.api,"
    "fsServer:i.fsServer,monitor:i.monitor,event:i.event});ok=d.allow;}"
    "verdicts[uuid]=ok;"
    "if(ok)keep.push(uuid);}"
    "return keep;}"
    # -------------------------------------------------- remove-call-conf, D-A5
    "async function decideConfRemoval(input){"
    "const i=input||{};"
    "const data=(i.data&&typeof i.data===\"object\")?i.data:{};"
    "const h=helpers(i.monitor);"
    "const who=identity(data,h.nd,h.ne);"
    "const tenantEnforce=enforcing(\"HANGUP_TENANT_ENFORCE\");"
    "const uniqueId=String(data.uniqueId||\"\").trim();"
    "const confId=String(data.confId||\"\").trim();"
    "const members=Array.isArray(i.members)?i.members:[];"
    "const out=function(allow,decision,reason,extra){"
    "if(decision)say(Object.assign({kind:\"hangup-tenant\",decision:decision,reason:reason,"
    "gate:\"HANGUP_TENANT_ENFORCE\",event:\"remove-call-conf\",requested_by:who.by,"
    "requested_extension:who.ext,target_uuid:uniqueId,conf_id:confId,domain:who.domain,"
    "at:new Date().toISOString()},extra||{}));"
    "return{allow:allow,decision:decision||\"allowed\",reason:reason};};"
    "const no=function(reason,extra){"
    "if(!tenantEnforce)return out(true,\"would-refuse\",reason,extra);"
    "return out(false,\"refused\",reason,extra);};"
    "if(!who.stamped||!who.domain)return no(\"no-tenant-on-request\");"
    "if(!uniqueId||!confId)return no(\"bad-request\");"
    "if(members.length===0)return no(\"conference-unreadable\");"
    "let target=null;"
    "for(let n=0;n<members.length;n++){const m=members[n];"
    "if(m&&String(m.uniqueId||\"\").trim()===uniqueId){target=m;break;}}"
    "if(!target)return no(\"not-a-member\");"
    "if(h.nd(target.domain)!==who.domain)"
    "return no(\"tenant-mismatch\",{channel_domain:h.nd(target.domain)});"
    "if(!who.ext)return no(\"no-requester-on-request\");"
    # Removing yourself is always allowed, inside the tenant proof above.
    "if(h.ne(target.userNumber)===who.ext||h.ne(target.userName)===who.ext)"
    "return{allow:true,decision:\"allowed\",reason:\"own-membership\"};"
    "let inIt=false;"
    "for(let n=0;n<members.length;n++){const m=members[n];"
    "if(m&&(h.ne(m.userNumber)===who.ext||h.ne(m.userName)===who.ext)){inIt=true;break;}}"
    "if(!inIt)return no(\"requester-not-in-conference\");"
    "return{allow:true,decision:\"allowed\",reason:\"same-conference\"};}"
    "return{decide:decide,decideTargets:decideTargets,decideConfRemoval:decideConfRemoval,"
    "varValue:varValue,identity:identity};})();"
    "/*MCM_HANGUP_GUARD_SNIPPET_END*/"
)

# `i` here is hangupUuid's companion leg. It is BROWSER-supplied when it equals
# the raw b_leg_uuid/bLegUuid the payload carried, and server-derived otherwise.
CALL = (
    ");/*" + MARKER + "*/const mcmApi=o.ESLController&&o.ESLController.api?"
    "o.ESLController.api.bind(o.ESLController):null;"
    "const mcmRawPartner=String(e.b_leg_uuid||e.bLegUuid||\"\").trim();"
    "const mcmKill=await __mcmHangup.decideTargets({data:e,tracked:r,api:mcmApi,fsServer:n,"
    "monitor:c&&c.__mcmMonitor,event:\"call-hangup\",targets:["
    "{uuid:t,source:\"browser\"},"
    "{uuid:a,source:\"derived\",from:t},"
    "{uuid:i,source:(mcmRawPartner&&i===mcmRawPartner)?\"browser\":\"derived\",from:t}]});"
    "if(!mcmKill.length)return;"
    'Ne(l,...mcmKill),console.log("CallController.hangupUuid request:"'
)

NEW_KILL_LOOP = 'for(const e of mcmKill){const t={command:"uuid_kill",arg:`${e} NORMAL_CLEARING`,fsServer:n};'

# No NEW_CONF_REMOVE, no 4th edit. CA-Q6, 23 Sep 2026: removeCallToConf already
# forwards to section-07's confMemberControl on today's live bytes, and that
# gate already refuses a tenant mismatch before any switch command runs. This
# revision must not add a second gate on removeCallToConf.

SPEC = {
    "marker": MARKER,
    "rollback_markers": SUPERSEDES,
    "service": "esl-manager (104.194.8.181, /opt/esl-manager/lib) - SYSTEMD, not pm2",
    "target": "index.js",
    # Informational. The live file moved on 21 Sep 14:03; require_md5 is what refuses.
    "expected_md5": "1d1c58dc0c1da978fae1f559970d5753",
    # THE BASE PIN. 23 Sep 2026: today's live bytes (3b77824f..., 218,207 bytes,
    # 08:56:44, a codex/multileg-controls deploy) with e10 applied, MEASURED.
    # The two 21/22 Sep pins are kept as documented history of earlier bases;
    # neither is the base this revision now ships against.
    "require_md5": [
        "80a34e2ba23e1a6b67307ad1b4d9a29b",
        "0bb599e1e1ba91775e760d24c22143e3",
        "9c308f797e2ea3149a9ab77b0aa5afe9",
    ],
    "require_md5_notes": {
        "80a34e2ba23e1a6b67307ad1b4d9a29b":
            "181 on 23 Sep 08:56:44 (3b77824f..., codex/multileg-controls deploy) with e10 applied, measured",
        "0bb599e1e1ba91775e760d24c22143e3": "the 21 Sep 14:03 live bytes with e10 applied (history)",
        "9c308f797e2ea3149a9ab77b0aa5afe9": "the 15 Sep pinned replica with e10 applied (history)",
    },
    "anchors": [
        (CLASS_HEAD, 1),
        (PRE_KILL, 1),
        (KILL_LOOP, 1),
        # removeCallToConf is not edited here (CA-Q6): prove the forward is
        # real, and prove the old ungated body is unreachable dead code, not
        # silently missing.
        (CONF_REMOVE_FORWARD, 1),
        ("MCM_CONF_MEMBER_CTL_START", 1),
        ("removeCallToConf_UNGATED_DO_NOT_CALL", 1),
        # The browser-supplied second uuid this revision exists for.
        ("e.b_leg_uuid||e.bLegUuid||ge(a,r)", 1),
        # The conference member list resolver, module 551 local.
        ("Le=e=>l.store.getState().conferenceMembers.filter", 1),
        # e10 must already be on the file.
        ("MCM_C2_ESL_MONITOR_REACH_V1", 1),
        # The bridge this edit relies on: module 551 already reaches __mcmMonitor.
        ("const h=c.__mcmMonitor;", 1),
        ("n.__mcmMonitor=__mcmMonitor", 1),
        # Positive controls in the same file.
        ("sip_h_X-Domain", 16),
        ("cc_queue_id", 4),
        # Today's live bytes already carry a 3rd uuid_kill (removeCallToConf's
        # forward target inside confMemberControl, section 07). Not this
        # revision's edit, but its count must be measured, not assumed.
        ("uuid_kill", 3),
        ("MCM_MONITOR_SNIPPET_START", 1),
        # V1 of this edit must not be on the bundle: it decides on one uuid and
        # would run before this one, allowing what this one refuses.
        ("MCM_HANGUP_TENANT_ESL_V1", 0),
        # The retired S-3 guard must not be on the bundle.
        ("MCM_MONITOR_QUEUE_V1", 0),
        # Negative control: the search can see an absence.
        ("zzqq_not_in_this_bundle", 0),
    ],
    "edits": [
        ("the hang-up guard, self-contained beside CallController", CLASS_HEAD, GUARD + CLASS_HEAD, 1),
        ("decide EVERY target before the tracker update", PRE_KILL, CALL, 1),
        ("kill only the targets that passed", KILL_LOOP, NEW_KILL_LOOP, 1),
    ],
    "install": [],
    "guard_keys": [],
}
