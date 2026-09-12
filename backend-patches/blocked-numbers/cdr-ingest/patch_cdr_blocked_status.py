#!/usr/bin/env python3
"""A blocked call is filed as BLOCKED (or SPAM), never as a missed call.

Target: /opt/cdr-ingest.py on the switch box (the call_history writer).

WHY. The router stamps `call_blocked=<treatment>-<kind>` on every call it
stops for Directory > Blocked (reject-number, voicemail-prefix, spam-contact,
...). The loader never read it, so a rejected caller landed in call history
as an Inbound call with billsec 0 - i.e. a MISSED call, in the missed count
and the missed tab - which is the opposite of what a block is for. The
reference products file these under Blocked / Spam and keep them out of the
missed list.

WHAT. parse() reads the variable: status becomes "SPAM" for the spam
treatment and "BLOCKED" for the others, and is_missed is 0. merge_fields()
keeps that status if either leg carries it. Every other row is untouched.
The tenant-api list/stats query recognises the two statuses (its own patch).

    python3 patch_cdr_blocked_status.py --check [PATH]
    python3 patch_cdr_blocked_status.py [PATH]      # backup + write + py_compile
"""
import os, py_compile, shutil, sys, time

DEFAULT_TARGET = "/opt/cdr-ingest.py"
MARKER = "# blocked-numbers: a stopped call is BLOCKED/SPAM, not missed"

EDITS = [
    (
        '''    answered = bool(answer)
    status = "COMPLETED" if answered else (hangup or "NO_ANSWER")
''',
        '''    answered = bool(answer)
    status = "COMPLETED" if answered else (hangup or "NO_ANSWER")
    ''' + MARKER + '''
    # Only the block list's own stamps. The router also writes call_blocked
    # for unknown extensions, high-risk ranges and barred international
    # calls, and those are refusals of the company's OWN dialling, not a
    # blocked caller.
    blocked = str(g("call_blocked") or "").strip().lower()
    if blocked.split("-")[0] not in ("reject", "voicemail", "spam", "blocked"):
        blocked = ""
    if blocked:
        status = "SPAM" if blocked.startswith("spam") else "BLOCKED"
''',
    ),
    (
        '''        "is_missed": 0 if answered else 1,
''',
        '''        "is_missed": 0 if (answered or blocked) else 1,
''',
    ),
    (
        '''    status = "COMPLETED" if answered else (hangup_cause or "NO_ANSWER")
    duration = max(carrier["duration"] or 0, user["duration"] or 0)
''',
        '''    status = "COMPLETED" if answered else (hangup_cause or "NO_ANSWER")
    for leg in (carrier, user):
        if leg.get("status") in ("BLOCKED", "SPAM"):
            status = leg["status"]
    duration = max(carrier["duration"] or 0, user["duration"] or 0)
''',
    ),
    (
        '''    is_missed = 0 if answered else 1
    if queued.get("forward_type") == "QUEUE":
        is_missed = queued.get("is_missed", is_missed)
''',
        '''    is_missed = 0 if answered else 1
    if queued.get("forward_type") == "QUEUE":
        is_missed = queued.get("is_missed", is_missed)
    if status in ("BLOCKED", "SPAM"):
        is_missed = 0
''',
    ),
]


def patch_text(src):
    if MARKER in src:
        raise SystemExit("already applied")
    for old, new in EDITS:
        n = src.count(old)
        if n != 1:
            raise SystemExit("anchor found %d times: %r" % (n, old[:60]))
        src = src.replace(old, new)
    return src


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target).read()
    out = patch_text(src)
    if "--check" in sys.argv:
        print("ok: would patch %s" % target)
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-blocked-status-%s" % (target, stamp)
    shutil.copy2(target, backup)
    tmp = target + ".tmp-blocked"
    open(tmp, "w").write(out)
    py_compile.compile(tmp, doraise=True)
    os.replace(tmp, target)
    print("patched %s (backup %s)" % (target, backup))


if __name__ == "__main__":
    main()
