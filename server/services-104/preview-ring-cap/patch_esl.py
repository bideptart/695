#!/usr/bin/env python3
"""MCM_PREVIEW_RING_CAP_V1 - esl-manager lib/index.js patcher (campaign outcome).

esl-manager reports a browser-dialled campaign call's outcome from the agent's
leg, and takes the cause from `originate_disposition` first. For a call that
only ever had early media that is "SUCCESS" (the originate succeeded on the
183), so an unanswered call was reported as cause=SUCCESS and the lead was
written as hangupCause/systemDisposition "ANSWERED" (3 Nov 2026: QA Exhaust
d63e38f8-..., QA Busy 57051269-... and ffbe4cc8-..., all billsec 0).

After the patch, a report whose cause is SUCCESS but whose leg was never
answered (billsec 0, Answered-Time 0) carries the real ending instead:
  USER_BUSY / NO_ANSWER / NO_USER_RESPONSE / ALLOTTED_TIMEOUT  on the agent's
                     leg (e.g. the ring cap of this kit), kept as they are
  ORIGINATOR_CANCEL  the agent hung up while it rang
  USER_BUSY ...      the same causes on the carrier leg (last_bridge_hangup_cause)
  anything else (NORMAL_CLEARING, NORMAL_TEMPORARY_FAILURE after ringing ...)
                     NO_ANSWER - the far end sent early media, so it was reached
The campaign service then counts it as one unanswered attempt and uses the
campaign's no-answer retry, instead of recording an answered call.

Answered calls, engine (server-dialled) legs, callback legs and calls with a
real failure cause from originate are not touched.

Usage: patch_esl.py <lib/index.js> --apply|--revert|--check
"""
import sys

MARK = "MCM_PREVIEW_RING_CAP_V1"

ANCHOR = ('S=l(e,"variable_originate_disposition")||l(e,"variable_last_bridge_hangup_cause")'
          '||l(e,"variable_hangup_cause")||l(e,"Hangup-Cause")||"NORMAL_CLEARING",'
          'N=E>0&&("SUCCESS"===S||"NORMAL_CLEARING"===S||!!h&&Number(h)>0)')
INSERT = ('/*MCM_PREVIEW_RING_CAP_V1:A*/,N||"SUCCESS"!==S||Number(h)>0||(S=((a,b)=>{'
          'const k=["USER_BUSY","NO_ANSWER","NO_USER_RESPONSE","ALLOTTED_TIMEOUT"];'
          'return k.includes(a)?a:"ORIGINATOR_CANCEL"===a||"ORIGINATOR_CANCEL"===b?"ORIGINATOR_CANCEL"'
          ':k.includes(b)?b:"NO_ANSWER"})('
          'String(l(e,"variable_hangup_cause")||l(e,"Hangup-Cause")||"").toUpperCase(),'
          'String(l(e,"variable_last_bridge_hangup_cause")||"").toUpperCase()))'
          '/*MCM_PREVIEW_RING_CAP_V1:A_END*/')


def apply(text):
    if MARK in text:
        raise SystemExit("already patched (%s present) - refusing" % MARK)
    n = text.count(ANCHOR)
    if n != 1:
        raise SystemExit("outcome anchor found %d times (want 1) - this bundle is not the one this kit knows; refusing" % n)
    return text.replace(ANCHOR, ANCHOR + INSERT, 1)


def revert(text):
    if MARK not in text:
        raise SystemExit("not patched - nothing to revert")
    if text.count(ANCHOR + INSERT) != 1:
        raise SystemExit("the patched block is not where this kit put it - refusing")
    out = text.replace(ANCHOR + INSERT, ANCHOR, 1)
    if MARK in out:
        raise SystemExit("marker still present after revert - refusing")
    return out


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--apply", "--revert", "--check"):
        raise SystemExit(__doc__)
    path, mode = sys.argv[1], sys.argv[2]
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if mode == "--check":
        if MARK in text:
            print("lib/index.js: already patched")
            return
        apply(text)
        print("lib/index.js: outcome anchor found once - --apply would patch it")
        return
    out = apply(text) if mode == "--apply" else revert(text)
    with open(path, "w", encoding="utf-8") as f:
        f.write(out)
    print("lib/index.js: %s" % ("patched (1 block)" if mode == "--apply" else "reverted"))


if __name__ == "__main__":
    main()
