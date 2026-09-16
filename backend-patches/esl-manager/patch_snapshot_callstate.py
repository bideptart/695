#!/usr/bin/env python3
"""esl-manager: the live-call snapshot says "answered" when the switch says so (15 Sep 2026).

`callcenter.live.snapshot` (what the monitoring board uses to show calls that
were already in progress when the screen opened) builds each row's status from
esl-manager's own tracked-call record: answered only once `answered_time` was
stamped on it. Measured on production 15 Sep: for browser-dialled outbound
calls that stamp never lands, and three snapshots taken 3 s after
`call-answered` all still said "connecting". A supervisor who opened
Monitoring during a conversation saw it as a call still being placed.

The snapshot already runs `show channels as json` to decide which calls are
alive; each channel row carries its `callstate`. This reads it:

  any leg HELD                                  -> on_hold
  two or more legs, every one ACTIVE            -> answered
  two or more legs, any RINGING / EARLY         -> ringing
  a single leg                                  -> unchanged

A single leg is left alone on purpose: a caller waiting in a queue is one
ACTIVE channel (the switch answered it to play hold music), and calling that
"answered" would hide the wait. Rows the switch does not list are unchanged.

Restart esl-manager only when `show channels count` is 0.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/opt/esl-manager/lib/index.js"
MARKER = "MCM_SNAPSHOT_STATE_V1"

DECL_OLD = 'let s=false;let t=null;try{const raw=await o.ESLController.api("show channels as json"'
DECL_NEW = 'let s=false;let t=null;let pc=[];try{const raw=await o.ESLController.api("show channels as json"'
KEEP_OLD = 't=r.length>0?r.map(function(x){return x.uuid;}):["__mcm_no_live_channels__"];'
KEEP_NEW = 'pc=r;t=r.length>0?r.map(function(x){return x.uuid;}):["__mcm_no_live_channels__"];'
RET_OLD = 'const r=h.filterSnapshotRows(n,{domain:e.domain,liveUuids:s?t:null});return{verified:s,count:r.length,rows:r};'
RET_NEW = (
    'const r0=h.filterSnapshotRows(n,{domain:e.domain,liveUuids:s?t:null});'
    '/*' + MARKER + ': status from the switch callstate, not only the tracked record*/'
    'const r=s?r0.map(function(row){'
    'const ids=[row.call_uuid,row.b_leg_uuid,row.other_leg_uuid].map(function(v){return String(v||"").toLowerCase();}).filter(Boolean);'
    'const legs=pc.filter(function(ch){const u=String(ch.uuid||"").toLowerCase();const cu=String(ch.call_uuid||"").toLowerCase();return ids.indexOf(u)>=0||(cu&&ids.indexOf(cu)>=0);});'
    'if(!legs.length)return row;'
    'const st=legs.map(function(ch){return String(ch.callstate||"").toUpperCase();});'
    'let next=row.status;'
    'if(st.indexOf("HELD")>=0)next="on_hold";'
    'else if(legs.length>=2&&st.every(function(x){return x==="ACTIVE";}))next="answered";'
    'else if(legs.length>=2&&st.some(function(x){return x==="RINGING"||x==="EARLY"||x==="RING_WAIT";}))next="ringing";'
    'return next===row.status?row:Object.assign({},row,{status:next,switch_callstate:st.join(",")});'
    '}):r0;'
    'return{verified:s,count:r.length,rows:r};'
)


def patch(text):
    if MARKER in text:
        return text, "already applied"
    for name, old in (("declaration", DECL_OLD), ("keep channels", KEEP_OLD), ("return", RET_OLD)):
        if text.count(old) != 1:
            raise SystemExit("REFUSING (%s): expected 1 anchor, found %d" % (name, text.count(old)))
    out = text.replace(DECL_OLD, DECL_NEW, 1).replace(KEEP_OLD, KEEP_NEW, 1).replace(RET_OLD, RET_NEW, 1)
    if out.count(MARKER) != 1:
        raise SystemExit("REFUSING: marker count")
    return out, "patched"


def main():
    text = open(TARGET).read()
    out, state = patch(text)
    print("%s %s -> %s" % (state, hashlib.md5(text.encode()).hexdigest(), hashlib.md5(out.encode()).hexdigest()))
    if patch(out)[1] != "already applied":
        raise SystemExit("REFUSING: not idempotent")
    if "--apply" not in sys.argv:
        open("/tmp/esl-index.snapshotstate.js", "w").write(out)
        print("dry run: /tmp/esl-index.snapshotstate.js")
        return 0
    if state == "patched":
        backup = TARGET + ".bak-snapshotstate-" + time.strftime("%Y%m%d-%H%M%S")
        shutil.copy2(TARGET, backup)
        open(TARGET, "w").write(out)
        print("installed (backup %s). Restart esl-manager at 0 channels." % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
