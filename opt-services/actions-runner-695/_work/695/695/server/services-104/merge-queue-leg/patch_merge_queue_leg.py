#!/usr/bin/env python3
"""MCM_MERGE_QUEUE_LEG_V1 patcher for /opt/esl-manager/lib/index.js (the
webpack bundle pm2 runs). Three marked replacements in the CallController
module (webpack id 179); each anchor must occur exactly once.

  E  CallController.eslEvent: note every event's channel (own SIP Call-ID,
     domains) before the existing switch - wrapped in try/catch.
  A  a new const `mcmQueueLeg` (mcm-merge-queue-leg.js) in the same const
     chain as T / mcmLegBySipCallId / q.
  B  q (__createConferenceFromBridgedCalls): duplicate guard, and the two
     legs resolved by mcmQueueLeg.resolve (which still calls T and the 7 Oct
     mcmLegBySipCallId, then asks the switch).
  C  the child uuid_transfer argument passes through mcmQueueLeg.childArg
     (only changes a "-bleg" whose partner is a queue loopback leg).

usage: patch_merge_queue_leg.py FILE --check|--apply|--revert
"""
import os
import sys

MARK = "MCM_MERGE_QUEUE_LEG_V1"
HERE = os.path.dirname(os.path.abspath(__file__))
REQUIRES = "MCM_MERGE_INCOMING_V1"


def factory():
    with open(os.path.join(HERE, "mcm-merge-queue-leg.js"), encoding="utf-8") as f:
        return f.read().strip()


def pairs():
    fac = factory()
    e_old = 'static async eslEvent(e){switch('
    e_new = ('static async eslEvent(e){/*%s:E*/try{mcmQueueLeg.note(e)}catch(_mq){}/*%s:E_END*/switch('
             % (MARK, MARK))
    b_old = ('q=async e=>{const n=sn(e.conferenceOwner),'
             't=e.callerUniqueId||T(e.callerSipCallId,n)||await mcmLegBySipCallId(e.callerSipCallId,e.requester_domain),'
             'a=e.childUniqueId||T(e.childSipCallId,n)||await mcmLegBySipCallId(e.childSipCallId,e.requester_domain);')
    b_new = ('/*%s:A*/mcmQueueLeg=(%s)({T:T,legacy:mcmLegBySipCallId,own:mcmMergeOwnLegs,'
             'getState:()=>l.store.getState(),esl:()=>o.ESLController}),/*%s:A_END*/'
             'q=async e=>{/*%s:B*/if(mcmQueueLeg.duplicate(e))return;const n=sn(e.conferenceOwner),'
             't=e.callerUniqueId||await mcmQueueLeg.resolve(e.callerSipCallId,n,e.requester_domain),'
             'a=e.childUniqueId||await mcmQueueLeg.resolve(e.childSipCallId,n,e.requester_domain);/*%s:B_END*/'
             % (MARK, fac, MARK, MARK, MARK))
    c_old = '_={command:"uuid_transfer",arg:d,fsServer:o.fsServer},o.ESLController.event(_);'
    c_new = ('_={command:"uuid_transfer",arg:/*%s:C*/await mcmQueueLeg.childArg(a,d,r)/*%s:C_END*/,'
             'fsServer:o.fsServer},o.ESLController.event(_);' % (MARK, MARK))
    return [("E", e_old, e_new), ("A+B", b_old, b_new), ("C", c_old, c_new)]


def module_179(text):
    start = text.find(",179:function(e,n,t){")
    end = text.find(",122:function(e,n,t){", start + 1)
    return start, end


def check(text, quiet=False):
    errs = []
    if MARK in text:
        errs.append("already carries %s" % MARK)
    if REQUIRES not in text:
        errs.append("%s (7 Oct merge fix) is not in this file - the kit builds on it" % REQUIRES)
    s, e = module_179(text)
    if s < 0 or e < 0:
        errs.append("CallController webpack module (179) not found")
    for name, old, _ in pairs():
        n = text.count(old)
        if n != 1:
            errs.append("anchor %s found %d times (need exactly 1)" % (name, n))
        elif not (s < text.find(old) < e):
            errs.append("anchor %s is outside the CallController module" % name)
    if not quiet:
        for x in errs:
            print("refused: " + x)
    return errs


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    path, mode = sys.argv[1], sys.argv[2]
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if mode == "--revert":
        if MARK not in text:
            print("refused: %s is not in the file" % MARK)
            return 1
        out = text
        for name, old, new in pairs():
            if out.count(new) != 1:
                print("refused: block %s is not present exactly once (edited by hand?)" % name)
                return 1
            out = out.replace(new, old, 1)
        if MARK in out:
            print("refused: %s still present after taking the blocks out" % MARK)
            return 1
        with open(path, "w", encoding="utf-8") as f:
            f.write(out)
        print("reverted: 3 blocks taken out")
        return 0
    errs = check(text)
    if errs:
        return 1
    if mode == "--check":
        print("ok: anchors E, A+B, C each found once in the CallController module; %s present" % REQUIRES)
        return 0
    out = text
    for _, old, new in pairs():
        out = out.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(out)
    print("applied: E (event note), A+B (resolver + duplicate guard), C (child transfer) - +%d bytes"
          % (len(out.encode()) - len(text.encode())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
