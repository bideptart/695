#!/usr/bin/env python3
"""esl-manager: a read-only "what is parked in this tenant's lot" feed.

Applies to the DEPLOYED bundle (production 104.194.8.181, and 121):
    /opt/esl-manager/lib/index.js      (systemd esl-manager.service)

Why
---
The console's Park button parks a call in the company lot and the switch READS
the slot number to the parker; a colleague has to be told "dial *7 and 3" by
voice. Established systems show the parked calls on screen with a pick-up
button. mod_valet_parking already knows the lot (`valet_info park-<domain>`);
nothing relayed it to the console.

What it adds (all inside /*MCM_PARK_LOTS_START*/ ... _END*/, inserted right
before the existing /*MCM_MONITOR_SUBS_END*/ marker, i.e. after the monitor
and live-snapshot subscriptions and before "cacheevents")
----------------------------------------------------------------------------
- __mcmPark helpers: parseValetInfo (one lot out of the XML, any attribute
  order, either tag form), secondsSince, lotNameFor, parkLots (valet_info,
  then uuid_getvar caller_id_number / caller_id_name / created_time per slot;
  only read-only ESL commands; sorted by slot; `pickup` = "*"+slot, e.g. *71).
- NATS request/reply subscription  callcenter.park.lots  {domain}
  -> {ok, lot, rows:[{slot, uuid, caller_number, caller_name, seconds, pickup}]}
  The domain is whatever the caller sends; socket-api stamps it from the
  verified token before publishing, exactly as it does for callcenter.monitor.
Same code in src/controllers/ParkController.ts + NatsController.ts (source).

Usage
-----
    python3 patch_park_lots.py --check [BUNDLE]
    python3 patch_park_lots.py [BUNDLE]
Safe to re-run (no-op once applied); the single anchor must match exactly once;
dated backup; node --check before the file is left in place.
"""
import hashlib
import io
import os
import shutil
import subprocess
import sys
import time

BUNDLE_DEFAULT = "/opt/esl-manager/lib/index.js"
VALIDATED_MD5 = "fe0d45b18183fbe5387709c8a01d5db3"  # production 14 Sep 2026 (monitor build)
APPLIED_MARKER = "MCM_PARK_LOTS_START"

ANCHOR = '/*MCM_MONITOR_SUBS_END*/const n=m.subscribe("cacheevents");'

PARK_SNIPPET = (
    '/*MCM_PARK_LOTS_START*/'
    'const __mcmPark={'
    'attr:(tag,name)=>{const r=new RegExp("\\\\b"+name+"=\\"([^\\"]*)\\"").exec(tag);return r?r[1]:""},'
    'parseValetInfo:function(xml,lot){const text=String(xml||"");const lotRe=/<lot\\b[^>]*>[\\s\\S]*?<\\/lot>/g;let mm;'
    'while((mm=lotRe.exec(text))){const open=mm[0].slice(0,mm[0].indexOf(">")+1);if(__mcmPark.attr(open,"name")!==lot)continue;'
    'const rows=[];const extRe=/<extension\\b([^>]*?)(?:\\/>|>([^<]*)<\\/extension>)/g;let e;while((e=extRe.exec(mm[0]))){const op="<extension"+e[1]+">";const slot=(__mcmPark.attr(op,"name")||e[2]||"").trim();const uuid=__mcmPark.attr(op,"uuid").trim();if(slot&&uuid)rows.push({slot:slot,uuid:uuid});}return rows;}return[];},'
    'secondsSince:function(us,now){now=now||Date.now();const v=Number(us);if(!isFinite(v)||v<=0)return 0;const s=Math.floor((now-v/1000)/1000);return s>0?s:0;},'
    'lotNameFor:d=>"park-"+String(d||"").trim(),'
    'clean:v=>{const s=String(v==null?"":v).trim();return(!s||s==="_undef_"||s.indexOf("-ERR")===0)?"":s;},'
    'person:v=>__mcmPark.clean(v).replace(/_(p\\d+|web)$/,""),'
    'parkLots:async function(input,sw,fsDefault){const domain=String((input&&input.domain)||"").trim();if(!domain)return{ok:false,lot:"",rows:[],error:"tenant unknown"};'
    'const lot=__mcmPark.lotNameFor(domain);const target=(input&&input.fsServer)||fsDefault;let xml="";'
    'try{xml=await sw.api("valet_info",lot,target);}catch(err){return{ok:false,lot:lot,rows:[],error:(err&&err.message)||"valet_info failed"};}'
    'const slots=__mcmPark.parseValetInfo(xml,lot);const rows=[];'
    'for(const s of slots){const r=await Promise.all([sw.api("uuid_getvar",s.uuid+" caller_id_number",target),sw.api("uuid_getvar",s.uuid+" caller_id_name",target),sw.api("uuid_getvar",s.uuid+" created_time",target)]);'
    'rows.push({slot:s.slot,uuid:s.uuid,caller_number:__mcmPark.person(r[0]),caller_name:__mcmPark.person(r[1]),seconds:__mcmPark.secondsSince(__mcmPark.clean(r[2])),pickup:"*"+s.slot});}'
    'rows.sort((a,b)=>Number(a.slot)-Number(b.slot));return{ok:true,lot:lot,rows:rows};}'
    '};/*MCM_PARK_HELPERS_END*/'
    'const parkSub=m.subscribe("callcenter.park.lots");(async()=>{try{for await(const e of parkSub){let n;'
    'try{const q=_.decode(e.data);const es=__mcmParkEsl();n=await __mcmPark.parkLots({domain:q&&q.domain,fsServer:q&&q.fsServer},es.ESLController,es.fsServer);}'
    'catch(err){n={ok:false,lot:"",rows:[],error:(err&&err.message)||"park lots failed"};}'
    'try{e.respond(_.encode({response:n}));}catch(err){console.warn("callcenter.park.lots respond failed:",(err&&err.message)||err);}}}'
    'catch(err){console.warn("callcenter.park.lots subscription error:",err);}})();'
    '/*MCM_PARK_LOTS_END*/'
)

# Module-scope resolver: `t` (webpack's require) is the module function's own
# parameter. The monitor helpers live in a closure `const __mcmMonitor=(function(t){...})(t);`
# and init()'s subscription code shadows `t`, so the resolver must sit at the
# module top level: right after the monitor snippet's end marker and before the
# NatsController class (`class f{`). Two earlier placements failed on the
# production NATS probe ("t is not a function", "__mcmParkEsl is not defined").
ESL_ANCHOR = '/*MCM_MONITOR_SNIPPET_END*/class f{'
ESL_HELPER = '/*MCM_PARK_ESL*/const __mcmParkEsl=()=>t(535);'
ESL_ANCHOR_NEW = '/*MCM_MONITOR_SNIPPET_END*/' + ESL_HELPER + 'class f{'
MISPLACED_HELPER = ESL_HELPER + 'class MonitorController{'   # the v2 placement, inside the closure
OLD_INLINE = 'const es=t(535);n=await __mcmPark.parkLots('  # the v1 subscription body
# v3 -> v4: the real valet_info shape is <extension uuid="…">71</extension> (slot = text, uuid = attribute;
# captured on production 14 Sep 03:08). The v1-v3 parser only read a name attribute and saw an empty lot.
OLD_PICKUP = 'pickup:"*7"+s.slot'
NEW_PICKUP = 'pickup:"*"+s.slot'
OLD_ROW = 'caller_number:__mcmPark.clean(r[0]),caller_name:__mcmPark.clean(r[1]),'
NEW_ROW = 'caller_number:__mcmPark.person(r[0]),caller_name:__mcmPark.person(r[1]),'
CLEAN_HELPER = 'clean:v=>{const s=String(v==null?"":v).trim();return(!s||s==="_undef_"||s.indexOf("-ERR")===0)?"":s;},'
PERSON_HELPER = CLEAN_HELPER + 'person:v=>__mcmPark.clean(v).replace(/_(p\\d+|web)$/,""),'
OLD_PARSE_START = 'parseValetInfo:function(xml,lot){'
PARSE_END = 'return rows;}return[];},'
def new_parse_fn():
    a = PARK_SNIPPET.index(OLD_PARSE_START); b = PARK_SNIPPET.index(PARSE_END, a) + len(PARSE_END)
    return PARK_SNIPPET[a:b]
NEW_INLINE = 'const es=__mcmParkEsl();n=await __mcmPark.parkLots('

NEEDED = ('sw=sw||t(535).ESLController', '_.decode(e.data)', 'callcenter.live.snapshot')


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    bundle = args[0] if args else BUNDLE_DEFAULT
    if not os.path.isfile(bundle):
        raise SystemExit("ABORT: not found: %s" % bundle)
    with io.open(bundle, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src and ESL_ANCHOR_NEW in src and OLD_INLINE not in src and MISPLACED_HELPER not in src and new_parse_fn() in src and NEW_ROW in src and PERSON_HELPER in src and OLD_PICKUP not in src:
        print("already applied, no-op")
        return
    if APPLIED_MARKER in src:
        # v1..v3 applied: move the resolver to module scope, fix the subscription body, replace the parser.
        out = src
        if new_parse_fn() not in out:
            a = out.index(OLD_PARSE_START); b = out.index(PARSE_END, a) + len(PARSE_END)
            out = out[:a] + new_parse_fn() + out[b:]
        if OLD_ROW in out:
            out = out.replace(OLD_ROW, NEW_ROW, 1)
        if OLD_PICKUP in out:
            out = out.replace(OLD_PICKUP, NEW_PICKUP, 1)
        if PERSON_HELPER not in out:
            if out.count(CLEAN_HELPER) != 1:
                raise SystemExit("ABORT: clean helper not found exactly once")
            out = out.replace(CLEAN_HELPER, PERSON_HELPER, 1)
        if MISPLACED_HELPER in out:
            out = out.replace(MISPLACED_HELPER, 'class MonitorController{', 1)
        if OLD_INLINE in out:
            out = out.replace(OLD_INLINE, NEW_INLINE, 1)
        if ESL_ANCHOR_NEW not in out:
            if out.count(ESL_ANCHOR) != 1:
                raise SystemExit("ABORT: module-scope anchor not found exactly once (%d)" % out.count(ESL_ANCHOR))
            out = out.replace(ESL_ANCHOR, ESL_ANCHOR_NEW, 1)
        if out.count("MCM_PARK_ESL") != 1 or NEW_INLINE not in out or out.count(new_parse_fn()) != 1:
            raise SystemExit("ABORT: upgrade did not produce the expected markers")
        if check_only:
            print("check ok: v1..v5 -> v6 upgrade would apply")
            return
        return write(bundle, src, out)
    if src.count(ANCHOR) != 1:
        raise SystemExit("ABORT: expected the monitor-subs end anchor exactly once, found %d" % src.count(ANCHOR))
    for ident in NEEDED:
        if ident not in src:
            raise SystemExit("ABORT: bundle lacks %s (not the build this patch was written for)" % ident)
    current = md5(bundle)
    print(("CHECK " if check_only else "APPLY ") + bundle + "  md5=" + current + ("" if current == VALIDATED_MD5 else "  (differs from the validated build; anchors still matched)"))
    if src.count(ESL_ANCHOR) != 1:
        raise SystemExit("ABORT: expected the module-scope anchor (snippet end + class f) exactly once, found %d" % src.count(ESL_ANCHOR))
    out = src.replace(ANCHOR, PARK_SNIPPET + ANCHOR, 1).replace(ESL_ANCHOR, ESL_ANCHOR_NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count("MCM_PARK_LOTS_END") != 1 or out.count("MCM_PARK_ESL") != 1:
        raise SystemExit("ABORT: result does not carry the markers exactly once")
    if check_only:
        print("check ok: anchors matched once, patch would apply")
        return
    return write(bundle, src, out)


def write(bundle, src, out):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-parklots-%s" % (bundle, stamp)
    shutil.copy2(bundle, backup)
    with io.open(bundle, "w", encoding="utf-8") as fh:
        fh.write(out)
    r = subprocess.run(["node", "--check", bundle], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        shutil.copy2(backup, bundle)
        raise SystemExit("ABORT: node --check failed, restored backup:\n%s" % r.stderr.decode("utf-8", "replace"))
    print("applied. backup: %s" % backup)
    print("next: systemctl restart esl-manager at 0 channels; probe: nats request callcenter.park.lots {domain}")


if __name__ == "__main__":
    main()
