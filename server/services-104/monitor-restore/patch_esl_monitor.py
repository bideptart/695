#!/usr/bin/env python3
"""MCM_MONITOR_RESTORE_V1 - register lib/mcm-monitor.cjs from esl-manager's
compiled lib/index.js (webpack, minified).

Two insertions, both inside the NatsController module:
  A  module scope, after the codec / connection declarations
       m=(0,r.JSONCodec)();let g=null;
     gives the init code a getter for the ESL module:
       const __mcmMonitorEsl=()=>t(<ESL module id>);
     (`t` is the module's webpack require; inside init() a later `const t`
      shadows it, hence the getter at module scope.)
  B  inside NatsController.init(), just before the cacheevents subscription
       const t=g.subscribe("cacheevents");
     registers the responder on the live connection `g` with codec `m`:
       try{require("./mcm-monitor.cjs").register({nc:g,codec:m,esl:__mcmMonitorEsl})}catch(e){...}

Usage: patch_esl_monitor.py <lib/index.js> --check|--apply|--revert
  --check   prints what it found; exit 0 when --apply would succeed
  --apply   refuses when the marker is present or an anchor count != 1
  --revert  removes exactly the two insertions (byte-for-byte the original)
"""
import re
import sys

MARK = "MCM_MONITOR_RESTORE_V1"
ANCHOR_A = "m=(0,r.JSONCodec)();let g=null;"
ANCHOR_B = 'const t=g.subscribe("cacheevents");'
INIT = "static async init(){try{g=await(0,r.connect)(_);"
NATS_EXPORT = "n.NatsController=void 0"
ESL_EXPORT = "n.ESLController=n.fsServer=void 0"
MODULE_START = re.compile(r'(?:[{,])(\d+):(?:function\(e,n,t\)|\(e,n,t\)=>)\{')


def insert_a(esl_id):
    return "/*%s:A*/const __mcmMonitorEsl=()=>t(%s);/*%s:A_END*/" % (MARK, esl_id, MARK)


INSERT_B = (
    "/*%s:B*/try{require(\"./mcm-monitor.cjs\").register({nc:g,codec:m,esl:__mcmMonitorEsl})}"
    "catch(e){console.warn(\"[%s] monitor responder not registered:\",e&&e.message||e)}/*%s:B_END*/"
    % (MARK, MARK, MARK)
)


def module_of(text, pos):
    """(id, start) of the webpack module whose body contains pos."""
    best = None
    for m in MODULE_START.finditer(text, 0, pos):
        best = (m.group(1), m.start() + 1)
    return best


def analyse(text):
    problems = []
    info = {}
    for name, needle in (("A", ANCHOR_A), ("B", ANCHOR_B), ("init", INIT),
                         ("NatsController export", NATS_EXPORT), ("ESLController export", ESL_EXPORT)):
        n = text.count(needle)
        info[name] = n
        if n != 1:
            problems.append("anchor %s found %d times (need exactly 1): %s" % (name, n, needle))
    if problems:
        return info, problems
    a, b, i = text.find(ANCHOR_A), text.find(ANCHOR_B), text.find(INIT)
    nats_mod = module_of(text, text.find(NATS_EXPORT))
    esl_mod = module_of(text, text.find(ESL_EXPORT))
    if not nats_mod or not esl_mod:
        problems.append("could not locate the webpack modules")
        return info, problems
    info["nats_module"], info["esl_module"] = nats_mod[0], esl_mod[0]
    for label, pos in (("A", a), ("B", b), ("init", i)):
        if module_of(text, pos) != nats_mod:
            problems.append("anchor %s is not inside the NatsController module %s" % (label, nats_mod[0]))
    if not (a < i < b):
        problems.append("unexpected order: A=%d init=%d B=%d" % (a, i, b))
    elif b - i > 4000:
        problems.append("anchor B is %d bytes past init() - not the init body this patch knows" % (b - i))
    header = text[nats_mod[1]:a]
    if not header.startswith(nats_mod[0] + ":function(e,n,t){") and not header.startswith(nats_mod[0] + ":(e,n,t)=>{"):
        problems.append("NatsController module does not take (e,n,t) - `t` would not be webpack require")
    if "r=t(653)" not in header and not re.search(r"\br=t\(\d+\)", header):
        problems.append("NatsController module header changed (no r=t(<nats>))")
    if 'require("nats")' not in text:
        problems.append('bundle no longer requires "nats" directly')
    if not re.search(r"static async api\(e,t=\"\",a=n\.fsServer\)", text) or "static async event(e,t=null)" not in text:
        problems.append("ESLController.api/event signatures changed")
    return info, problems


def apply(text):
    if MARK in text:
        raise SystemExit("refusing: %s is already in this file" % MARK)
    info, problems = analyse(text)
    if problems:
        raise SystemExit("refusing:\n  " + "\n  ".join(problems))
    out = text.replace(ANCHOR_A, ANCHOR_A + insert_a(info["esl_module"]), 1)
    out = out.replace(ANCHOR_B, INSERT_B + ANCHOR_B, 1)
    return out, info


def revert(text):
    if MARK not in text:
        raise SystemExit("refusing: %s is not in this file" % MARK)
    pat_a = re.compile(r"/\*%s:A\*/const __mcmMonitorEsl=\(\)=>t\(\d+\);/\*%s:A_END\*/" % (MARK, MARK))
    if len(pat_a.findall(text)) != 1 or text.count(INSERT_B) != 1:
        raise SystemExit("refusing: the inserted blocks were edited by hand (A=%d, B=%d)"
                         % (len(pat_a.findall(text)), text.count(INSERT_B)))
    out = pat_a.sub("", text, count=1).replace(INSERT_B, "", 1)
    if MARK in out:
        raise SystemExit("refusing: %s still present after taking the blocks out" % MARK)
    return out


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        raise SystemExit(__doc__)
    path, mode = sys.argv[1], sys.argv[2]
    text = open(path, encoding="utf-8").read()
    if mode == "--check":
        if MARK in text:
            print("already patched (%s present)" % MARK)
            return
        info, problems = analyse(text)
        print("anchors: " + ", ".join("%s=%s" % kv for kv in info.items()))
        if problems:
            print("WOULD REFUSE:\n  " + "\n  ".join(problems))
            sys.exit(1)
        print("would insert A (ESL getter -> module %s) and B (register in init) in module %s"
              % (info["esl_module"], info["nats_module"]))
        return
    if mode == "--apply":
        out, info = apply(text)
        open(path, "w", encoding="utf-8").write(out)
        print("patched: A (+%d bytes, ESL module %s), B (+%d bytes) in NatsController module %s"
              % (len(insert_a(info["esl_module"])), info["esl_module"], len(INSERT_B), info["nats_module"]))
        return
    out = revert(text)
    open(path, "w", encoding="utf-8").write(out)
    print("reverted: both %s blocks removed" % MARK)


if __name__ == "__main__":
    main()
