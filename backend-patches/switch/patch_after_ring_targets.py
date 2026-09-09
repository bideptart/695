#!/usr/bin/env python3
"""Let a missed personal call fall through to an outside number, a queue, or a menu.

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py

Why
---
When a person does not answer, the router only offered three failover
destinations: their voicemail, a colleague's extension, or hang up
(PERSON_AFTER_RING_TYPES). The Call Rules screen also lets a person send a missed
call to an outside number, a queue, or a menu, and the router recorded those as
`after_ring_skipped` and dropped them — the "saved and ignored" gap (rows 2.13 /
3.12).

This adds all three, each by reusing machinery that already exists and is proven:
  * PHONE  — reuses person_external_leg (company caller ID, billing headers,
             G.711, press-1 confirmation), the same outside-number leg used for
             simultaneous ring.
  * QUEUE / IVR — a `transfer` into the "queue" / "ivr" context, exactly what a
             menu key press does: the dispatcher routes those contexts to
             build_transfer_dialplan, so the caller lands in the queue or menu
             the same way a number pointed straight at it would. CONTEXT_FOR_ROUTE
             is the module's own route-type -> context map.

Apply / check
-------------
    python3 patch_after_ring_targets.py --check [DIALPLAN_PATH]
    python3 patch_after_ring_targets.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result. Needs a
live test after: a person whose missed-call rule is an outside number / a queue /
a menu, called and not answered, should reach that destination.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

TYPES_OLD = 'PERSON_AFTER_RING_TYPES = ("VOICEMAIL", "EXTENSION", "HANGUP")'
TYPES_NEW = 'PERSON_AFTER_RING_TYPES = ("VOICEMAIL", "EXTENSION", "PHONE", "QUEUE", "IVR", "HANGUP")'

BRANCH_OLD = '''    if kind == "HANGUP":
        return [{"application": "hangup", "data": "NORMAL_CLEARING"}]
    return []'''

BRANCH_NEW = '''    if kind == "PHONE":
        # The outside number the person chose as their missed-call destination.
        # Reuses the simultaneous-ring outside-number renderer, so this leg
        # carries the same caller ID, billing headers, codecs and press-1
        # confirmation. No provider (or no company caller ID) means no leg, and
        # the caller falls through to their voicemail as before.
        render = person_external_leg(company_uuid)
        dialstring = render(value, RING_SECONDS_MAX) if render else None
        if dialstring:
            return [{"application": "bridge", "data": dialstring}]
        return []
    if kind in ("QUEUE", "IVR"):
        # Route the caller into the queue or menu exactly the way a menu key
        # press does: transfer into that route type's context, which the
        # dispatcher hands to build_transfer_dialplan. company_uuid and the
        # billing owner travel as channel variables, so the target routes with
        # the right tenant. An unknown route type leaves the call as today.
        ctx = CONTEXT_FOR_ROUTE.get(kind)
        if ctx:
            return [{"application": "transfer", "data": "%s XML %s" % (value, ctx)}]
        return []
    if kind == "HANGUP":
        return [{"application": "hangup", "data": "NORMAL_CLEARING"}]
    return []'''

APPLIED_MARKER = 'if kind in ("QUEUE", "IVR"):'


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    if src.count(TYPES_OLD) != 1:
        raise SystemExit("ABORT: expected one PERSON_AFTER_RING_TYPES anchor, found %d" % src.count(TYPES_OLD))
    if src.count(BRANCH_OLD) != 1:
        raise SystemExit("ABORT: expected one after-ring HANGUP branch anchor, found %d" % src.count(BRANCH_OLD))
    out = src.replace(TYPES_OLD, TYPES_NEW, 1).replace(BRANCH_OLD, BRANCH_NEW, 1)
    if TYPES_NEW not in out or APPLIED_MARKER not in out:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: both anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-afterring-targets-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart the router, then test a missed call with an outside-number / queue / menu rule.")


if __name__ == "__main__":
    main()
