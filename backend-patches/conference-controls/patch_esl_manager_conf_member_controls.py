#!/usr/bin/env python3
"""esl-manager: mute or hold ONE person on a conference, and a member ceiling the server enforces.

Applies to the DEPLOYED bundle on 104.194.8.181:
    /opt/esl-manager/lib/index.js      (systemd esl-manager.service)
Written and tested against the snapshot in ../esl-manager/running/index.js
(md5 b32471afe45c1d8a20d3d6c269627cc8, copied from 181 on 21 Sep 2026).

Why
---
The reference platform's conference roster has three controls on every
participant: mute, hold, disconnect. Ours had only disconnect. The in-call
screen built on 21 Sep shows mute and hold greyed out with the reason "not built
yet - needs the switch", because there was no event for either. And the
conference size limit (5) lived ONLY in the browser: nothing here counted
anybody, so a hand-made socket event could add a sixth, a tenth, a fiftieth.

What it adds
------------
A. NATS dispatch: one new case, "conf-member-control", -> CallController.confMemberControl.

B. CallController.confMemberControl(data)   data = {confId, uniqueId, action,
   domain, requested_extension}; action is mute | unmute | hold | unhold | drop.

   It REFUSES unless every one of these holds, and logs each refusal as one JSON
   line (kind "conf-member-control"):
     - the action is one of the four
     - `uniqueId` is a CURRENT member of conference `confId`
     - that member's tenant equals `domain`
     - the requester (`requested_extension`) is themselves in that conference
     - the switch has reported a numeric member id for that person
   `domain` and `requested_extension` are stamped by socket-api FROM THE VERIFIED
   TOKEN - never the browser's word. Until socket-api carries its half of this
   patch they arrive empty and EVERYTHING is refused: fail closed, on purpose.
   The FreeSWITCH node is read from the member record, never from the request.

E. removeCallToConf ITSELF is now gated the same way. Reported 21 Sep 2026: it
   ran uuid_kill on whatever uuid the browser sent, with no tenant or
   membership check at all - any signed-in user who knew or guessed a
   FreeSWITCH channel uuid could end any call on the platform, in any company.
   It now calls __mcmConfCtl.decide(...) with action "drop" before doing
   anything, and refuses exactly like a mute or a hold does. `drop` maps to
   the sentinel command "KICK", which the handler recognises and turns into
   the original uuid_kill - conference kick would only remove the LEG, not
   tear the whole channel down, and the existing behaviour (a real hangup) is
   kept on purpose, just gated now instead of ungated.

   mute   -> conference <id> mute <member>
   unmute -> conference <id> unmute <member>
   hold   -> mute + deaf   (they cannot be heard and hear nothing)
   unhold -> unmute + undeaf
   HONEST LIMIT: a held participant hears SILENCE, not hold music. Playing music
   to one conference member is a separate piece of work. Say so on the screen.

   The member record gains isMuted / isOnHold and a conference-update goes out,
   so EVERY participant's roster shows it, not only the presser's.

C. The ceiling. __addCallToConf counts current members and refuses at
   MCM_MAX_CONFERENCE_MEMBERS (env, default 5 - the number the browser already
   shows as "n of 5"). Refusal is logged as kind "conf-add-refused".

D. The roster payload carries `muted` and `held` per member.

The DECISION in B is a pure function, __mcmConfCtl.decide(members, request), so
it is unit-tested with node (tests/conf_member_controls.test.cjs) rather than
buried untestably in a minified bundle. `--print-snippet` prints it for the test.

Usage
-----
    python3 patch_esl_manager_conf_member_controls.py --check [BUNDLE]
    python3 patch_esl_manager_conf_member_controls.py [BUNDLE]
Safe to re-run (no-op once applied). Every anchor must match exactly once or
nothing is written. Dated backup beside the bundle. `node --check` before the
new file is left in place; the backup is restored if that fails.
"""
import io
import os
import shutil
import subprocess
import sys
import time

BUNDLE_DEFAULT = "/opt/esl-manager/lib/index.js"
APPLIED_MARKER = "MCM_CONF_MEMBER_CTL_START"

# ---- the pure decision ------------------------------------------------------
DECIDE_SNIPPET = (
    '/*MCM_CONF_MEMBER_CTL_START*/'
    'const __mcmConfCtl={'
    'norm:v=>String(v==null?"":v).trim().replace(/_web$|_hw$|_p\\d+$/,""),'
    'actions:{mute:["mute"],unmute:["unmute"],hold:["mute","deaf"],unhold:["unmute","undeaf"],drop:["KICK"]},'
    'state:{mute:{isMuted:true},unmute:{isMuted:false},hold:{isMuted:true,isOnHold:true},unhold:{isMuted:false,isOnHold:false}},'
    'max:function(){const v=Number(process.env.MCM_MAX_CONFERENCE_MEMBERS);return isFinite(v)&&v>=2?Math.floor(v):5},'
    'decide:function(members,req){'
    'const r=req||{};const confId=String(r.confId||"").trim();const uniqueId=String(r.uniqueId||"").trim();const action=String(r.action||"").trim();'
    'const no=reason=>({ok:false,reason:reason,confId:confId,uniqueId:uniqueId,action:action});'
    'if(!confId||!uniqueId||!Object.prototype.hasOwnProperty.call(__mcmConfCtl.actions,action))return no("bad-request");'
    'const list=Array.isArray(members)?members:[];'
    'const m=list.find(x=>x&&x.uniqueId===uniqueId);if(!m)return no("not-a-member");'
    'const dom=String(r.domain||"").trim();if(!dom)return no("no-tenant-on-request");'
    'if(String(m.domain||"").trim()!==dom)return no("wrong-tenant");'
    'const who=__mcmConfCtl.norm(r.requested_extension);if(!who)return no("no-requester-on-request");'
    'const inIt=list.some(x=>x&&(__mcmConfCtl.norm(x.userNumber)===who||__mcmConfCtl.norm(x.userName)===who));'
    'if(!inIt)return no("requester-not-in-conference");'
    'const id=String(m.memberId==null?"":m.memberId).trim();if(!/^\\d+$/.test(id))return no("no-member-id");'
    'return{ok:true,confId:confId,uniqueId:uniqueId,action:action,memberId:id,fsServer:m.fsServer||"",'
    'commands:__mcmConfCtl.actions[action].map(k=>confId+" "+k+" "+id),state:__mcmConfCtl.state[action]}}'
    '};'
    '/*MCM_CONF_MEMBER_CTL_END*/'
)

# ---- A. dispatch ------------------------------------------------------------
A_OLD = 'case"remove-call-conf":i.CallController.removeCallToConf(n);break;'
A_NEW = A_OLD + 'case"conf-member-control":i.CallController.confMemberControl(n);break;'

# ---- B. the handler, inserted before the existing remove handler -------------
B_OLD = 'static async removeCallToConf(e){'
# `action` on the incoming request decides what happens: mute/unmute/hold/
# unhold reach confMemberControl unchanged; drop AND the original
# remove-call-conf event (which never carried an `action` at all) both run
# the SAME gate with action "drop" forced, so the ungated code path this
# replaces cannot be reached by any route.
B_NEW = (
    'static async confMemberControl(e){'
    'const req=Object.assign({},e,{action:String((e&&e.action)||"drop").trim()||"drop"});'
    'const d=__mcmConfCtl.decide(Le(String((req&&req.confId)||"").trim()),req);'
    'const line=Object.assign({kind:"conf-member-control",at:(new Date).toISOString(),'
    'domain:String((req&&req.domain)||""),requested_extension:String((req&&req.requested_extension)||"")},d);'
    'if(!d.ok){line.result="refused";console.warn(JSON.stringify(line));return}'
    'if(d.action==="drop"){'
    'o.ESLController.event({command:"uuid_kill",arg:d.uniqueId+" NORMAL_CLEARING ",fsServer:d.fsServer});'
    'line.result="done";delete line.commands;console.log(JSON.stringify(line));return}'
    'd.commands.forEach(a=>o.ESLController.event({command:"conference",arg:a,fsServer:d.fsServer}));'
    'l.store.dispatch((0,l.updateConfMember)(Object.assign({uniqueId:d.uniqueId},d.state)));'
    'en(d.confId);line.result="done";delete line.commands;console.log(JSON.stringify(line))}'
    '/*MCM_REMOVE_GATED_START*/static async removeCallToConf(e){'
    'return this.confMemberControl(Object.assign({},e,{action:"drop"}))}'
    '/*MCM_REMOVE_GATED_END*/'
    'static async __removeCallToConf_UNGATED_DO_NOT_CALL(e){'
)

# ---- C. the ceiling ----------------------------------------------------------
C_OLD = 'if(!n)return void console.warn("Missing confId or fsServer. Aborting call transfer.");'
C_NEW = C_OLD + (
    'if(Le(n).length>=__mcmConfCtl.max())return void console.warn(JSON.stringify({kind:"conf-add-refused",'
    'reason:"full",confId:n,members:Le(n).length,limit:__mcmConfCtl.max(),at:(new Date).toISOString()}));'
)

# ---- D. the roster payload ----------------------------------------------------
D_OLD = 'joined:e.joined,left:e.left}))}'
D_NEW = ('joined:e.joined,left:e.left,'
         'muted:!!((n.find(m=>m&&m.uniqueId===e.unique_id)||{}).isMuted),'
         'held:!!((n.find(m=>m&&m.uniqueId===e.unique_id)||{}).isOnHold)}))}')

# The pure helper goes at module scope, just before the class that uses it. The
# park-lots patch put its own helper at the same seam, so this anchor is that
# patch's start marker: present exactly once on any bundle this can apply to.
E_OLD = '/*MCM_PARK_LOTS_START*/'


def main():
    if "--print-snippet" in sys.argv:
        print(DECIDE_SNIPPET)
        return
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    bundle = args[0] if args else BUNDLE_DEFAULT
    with io.open(bundle, encoding="utf-8") as handle:
        src = handle.read()

    if APPLIED_MARKER in src:
        print("already applied - %s already carries %s" % (bundle, APPLIED_MARKER))
        return

    out = src
    for label, old, new in (("A dispatch", A_OLD, A_NEW), ("B handler", B_OLD, B_NEW),
                            ("C ceiling", C_OLD, C_NEW), ("D payload", D_OLD, D_NEW)):
        if out.count(old) != 1:
            raise SystemExit("ABORT: anchor '%s' matched %d times, need exactly 1 - nothing written" % (label, out.count(old)))
        out = out.replace(old, new, 1)
    for needed in ("Le=e=>l.store.getState().conferenceMembers.filter(", "en=(e,n=Le(e),t={})=>{", "(0,l.updateConfMember)("):
        if needed not in out:
            raise SystemExit("ABORT: the bundle no longer has %r, which the new code calls - nothing written" % needed)
    if out.count(E_OLD) != 1:
        raise SystemExit("ABORT: module-scope seam %r matched %d times, need exactly 1 - nothing written" % (E_OLD, out.count(E_OLD)))
    out = out.replace(E_OLD, DECIDE_SNIPPET + E_OLD, 1)

    if check_only:
        print("check OK - all anchors match exactly once; would add %d bytes to %s" % (len(out) - len(src), bundle))
        return

    backup = "%s.bak-confctl-%s" % (bundle, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(bundle, backup)
    with io.open(bundle, "w", encoding="utf-8") as handle:
        handle.write(out)
    verdict = subprocess.run(["node", "--check", bundle], capture_output=True, text=True)
    if verdict.returncode != 0:
        shutil.copy2(backup, bundle)
        raise SystemExit("ABORT: node --check failed, the backup was restored.\n" + verdict.stderr[-600:])
    print("patched %s (+%d bytes). Backup: %s" % (bundle, len(out) - len(src), backup))
    print("Restart to load it: systemctl restart esl-manager   - it sits in the live call path; pick a quiet moment.")


if __name__ == "__main__":
    main()
