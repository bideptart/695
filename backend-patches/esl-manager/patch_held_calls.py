#!/usr/bin/env python3
"""esl-manager: calls on hold anywhere in the tenant, and a guard so "Take" only takes a HELD call.

Applies to the DEPLOYED bundle (production 104.194.8.181):
    /opt/esl-manager/lib/index.js      (systemd esl-manager.service)
Requires the park feed patch (patch_park_lots.py v3+) already applied: it reuses
its module-scope resolver __mcmParkEsl and sits beside its subscription.

Why
---
Hold is private to the phone that holds; a caller an agent put on hold is
invisible to every colleague. The console strip now lists held calls (who
waits, who holds, for how long) with a Take button. Take = the existing
supervisor takeover (intercept the holder's bridge partner), which this patch
gates with `require_held`: refused unless the target channel's callstate is
HELD, so nobody can grab a live conversation through the strip.

What it adds
------------
1. MonitorController.monitorCall: after the self-monitor check, one line —
   `data.require_held` and callstate != HELD -> {ok:false, error:"that call is not on hold"}.
2. __mcmHeld helpers (buildHeldRows: HELD channels of the tenant, partner by
   call_uuid, held-since remembered in-process) + NATS request/reply
   subscription  callcenter.held.calls {domain} -> {ok, rows:[{holder_uuid,
   holder_extension, caller_uuid, caller_number, caller_name, seconds}]}.
Same code in src/controllers/HeldController.ts + MonitorController.ts + NatsController.ts.

Usage
-----
    python3 patch_held_calls.py --check [BUNDLE]
    python3 patch_held_calls.py [BUNDLE]
Idempotent; every anchor asserted exactly once; dated backup; node --check.
"""
import hashlib, io, os, shutil, subprocess, sys, time

BUNDLE_DEFAULT = "/opt/esl-manager/lib/index.js"
APPLIED_MARKER = "MCM_HELD_CALLS_START"

GUARD_ANCHOR = 'if(targetExtension&&targetExtension===supervisor)return{ok:false,error:"you cannot monitor your own call"};'
GUARD_INSERT = '/*MCM_HELD_GUARD*/if(data&&data.require_held&&String(target.callstate||"").toUpperCase()!=="HELD")return{ok:false,error:"that call is not on hold"};'

SUBS_ANCHOR = '/*MCM_MONITOR_SUBS_END*/const n=m.subscribe("cacheevents");'
HELD_SNIPPET = (
    '/*MCM_HELD_CALLS_START*/'
    'const __mcmHeldSince=new Map();'
    'const __mcmHeld={'
    'person:v=>String(v==null?"":v).trim().replace(/_(p\\d+|web)$/,""),'
    'clean:v=>{const s=String(v==null?"":v).trim();return(!s||s==="_undef_"||s.indexOf("-ERR")===0)?"":s;},'
    'buildHeldRows:function(channels,domain,now,firstSeen){now=now||Date.now();firstSeen=firstSeen||__mcmHeldSince;const dom=__mcmMonitor.normalizeDomain(domain);const rows=[];const seen=new Set();'
    'const partnerOf=ch=>channels.find(c=>c.uuid!==ch.uuid&&c.call_uuid&&c.call_uuid===ch.call_uuid);'
    'const numberOf=c=>{if(!c)return"";if(c.extension)return c.extension;const n=c.direction==="inbound"?c.cid_num:(c.dest||c.cid_num);return String(n||"").replace(/_(p\\d+|web)$/,"");};'
    'for(const ch of channels){if(String(ch.callstate||"").toUpperCase()!=="HELD")continue;if(!dom||!ch.extension)continue;const partner=partnerOf(ch);if(ch.domain!==dom&&(!partner||partner.domain!==dom))continue;seen.add(ch.uuid);if(!firstSeen.has(ch.uuid))firstSeen.set(ch.uuid,now);'
    'rows.push({holder_uuid:ch.uuid,holder_extension:ch.extension,caller_uuid:partner?partner.uuid:"",caller_number:numberOf(partner),caller_name:"",seconds:Math.max(0,Math.floor((now-(firstSeen.get(ch.uuid)||now))/1000))});}'
    'for(const k of Array.from(firstSeen.keys()))if(!seen.has(k))firstSeen.delete(k);rows.sort((a,b)=>b.seconds-a.seconds);return rows;},'
    'heldCalls:async function(input,sw,fsDefault){const domain=__mcmMonitor.normalizeDomain(String((input&&input.domain)||""));if(!domain)return{ok:false,rows:[],error:"tenant unknown"};const target=(input&&input.fsServer)||fsDefault;'
    'try{const channels=__mcmMonitor.parseShowChannels(await sw.api("show channels as json","",target));const rows=__mcmHeld.buildHeldRows(channels,domain);'
    'for(const r of rows){if(!r.caller_uuid)continue;const nm=__mcmHeld.clean(await sw.api("uuid_getvar",r.caller_uuid+" caller_id_name",target));r.caller_name=__mcmHeld.person(nm);}'
    'return{ok:true,rows:rows};}catch(err){return{ok:false,rows:[],error:(err&&err.message)||"held calls failed"};}}'
    '};/*MCM_HELD_HELPERS_END*/'
    'const heldSub=m.subscribe("callcenter.held.calls");(async()=>{try{for await(const e of heldSub){let n;'
    'try{const q=_.decode(e.data);const es=__mcmParkEsl();n=await __mcmHeld.heldCalls({domain:q&&q.domain,fsServer:q&&q.fsServer},es.ESLController,es.fsServer);}'
    'catch(err){n={ok:false,rows:[],error:(err&&err.message)||"held calls failed"};}'
    'try{e.respond(_.encode({response:n}));}catch(err){console.warn("callcenter.held.calls respond failed:",(err&&err.message)||err);}}}'
    'catch(err){console.warn("callcenter.held.calls subscription error:",err);}})();'
    '/*MCM_HELD_CALLS_END*/'
)
PARTNER_ANCHOR = 'if(hit.extension&&hit.domain===domain)return hit;'
PARTNER_INSERT = '/*MCM_HELD_PARTNER*/if(hit.extension&&hit.call_uuid&&list.some(function(c){return c.uuid!==hit.uuid&&c.call_uuid===hit.call_uuid&&c.domain===domain;}))return hit;'
FN_START = 'buildHeldRows:function('
FN_END = ',heldCalls:'
def new_build_fn():
    a = HELD_SNIPPET.index(FN_START); b = HELD_SNIPPET.index(FN_END, a)
    return HELD_SNIPPET[a:b]

NEEDED = ('parseShowChannels:parseShowChannels', 'normalizeDomain:normalizeDomain', 'const __mcmParkEsl=()=>t(535);', 'MCM_PARK_LOTS_START')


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
    if APPLIED_MARKER in src and "MCM_HELD_GUARD" in src and "MCM_HELD_PARTNER" in src and new_build_fn() in src:
        print("already applied, no-op")
        return
    for ident in NEEDED:
        if ident not in src:
            raise SystemExit("ABORT: bundle lacks %s (apply patch_park_lots.py first / not the validated build)" % ident)
    out = src
    if "MCM_HELD_GUARD" not in out:
        if out.count(GUARD_ANCHOR) != 1:
            raise SystemExit("ABORT: expected the self-monitor guard anchor exactly once, found %d" % out.count(GUARD_ANCHOR))
        out = out.replace(GUARD_ANCHOR, GUARD_ANCHOR + GUARD_INSERT, 1)
    if APPLIED_MARKER not in out:
        if out.count(SUBS_ANCHOR) != 1:
            raise SystemExit("ABORT: expected the monitor-subs end anchor exactly once, found %d" % out.count(SUBS_ANCHOR))
        out = out.replace(SUBS_ANCHOR, HELD_SNIPPET + SUBS_ANCHOR, 1)
    if new_build_fn() not in out:
        # v1 applied with the first builder (tenant by the holder leg's name only): replace it.
        a = out.index(FN_START); b = out.index(FN_END, a)
        out = out[:a] + new_build_fn() + out[b:]
    if "MCM_HELD_PARTNER" not in out:
        if out.count(PARTNER_ANCHOR) != 1:
            raise SystemExit("ABORT: expected the findAgentChannel uuid anchor exactly once, found %d" % out.count(PARTNER_ANCHOR))
        out = out.replace(PARTNER_ANCHOR, PARTNER_ANCHOR + PARTNER_INSERT, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count("MCM_HELD_GUARD") != 1 or out.count("MCM_HELD_PARTNER") != 1 or out.count(new_build_fn()) != 1:
        raise SystemExit("ABORT: result does not carry the markers exactly once")
    print(("CHECK " if check_only else "APPLY ") + bundle + "  md5=" + md5(bundle))
    if check_only:
        print("check ok: anchors matched once, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-heldcalls-%s" % (bundle, stamp)
    shutil.copy2(bundle, backup)
    with io.open(bundle, "w", encoding="utf-8") as fh:
        fh.write(out)
    r = subprocess.run(["node", "--check", bundle], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        shutil.copy2(backup, bundle)
        raise SystemExit("ABORT: node --check failed, restored backup:\n%s" % r.stderr.decode("utf-8", "replace"))
    print("applied. backup: %s" % backup)
    print("next: systemctl restart esl-manager at 0 channels; probe: nats request callcenter.held.calls {domain}")


if __name__ == "__main__":
    main()
