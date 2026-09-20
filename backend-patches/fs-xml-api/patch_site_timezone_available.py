#!/usr/bin/env python3
"""Make a location's timezone READABLE by the switch. Change no call.

-------------------------------------------------------------------------------
WHAT IS WRONG

The product says opening hours are judged on the location's timezone. The switch
never reads `sites.timezone`.

Measured on 181 (`reliablesite`) in /opt/fs-xml-api-1.2.5/dialplan_service.py:

    sites.*timezone   0 occurrences
    timezone          7 occurrences        <- the CONTROL

So the switch does use timezones. It never uses the LOCATION's. `dialplan_service`
selects from `sites` in exactly two places -- once for caller ID, once to check
tenant ownership of an office policy row -- and neither takes the column.

A location's clock reaches a real call by exactly one route: it is COPIED onto a
person's `operational_hours.regional.timezone` when they are assigned. A copy,
taken once. Change the location afterwards and nobody moves. Measured across the
146 live people who have a location: 131 carry a clock, 127 match their
location, 4 do not, and 15 carry none at all and are judged on UTC.

-------------------------------------------------------------------------------
WHAT THIS PATCH DOES, AND THE LINE IT DELIBERATELY DOES NOT CROSS

It makes the column available and it changes NO CALL.

    1. adds `timezone` to the existing `sites` SELECT in `site_caller_id_rule`
    2. caches it beside the caller-id rule, in a new dict of its own
    3. adds `site_timezone(site_uuid, company_uuid)`, which NOTHING CALLS YET

It does not touch `business_hours_state`, it does not change which clock any
call is judged on, and it does not alter the value `site_caller_id_rule`
returns. Deciding that a location's clock should start governing a real call
moves somebody's working hours by several hours without telling them, which is
a behavioural change the owner has to want and the VoIP Engineer has to land.
This patch is the prerequisite for that, not that.

-------------------------------------------------------------------------------
WHY ADDING A COLUMN IS SAFE HERE, WITH THE EVIDENCE

The danger with widening a SELECT is a positional consumer: `a, b = row` breaks
the moment a third column arrives. This one is not positional. The consumer is:

        rule_type = str(row.get("caller_id_type") or "").strip().upper()
        rule = {"type": rule_type, "name": _caller_id_text(row.get("caller_id_name"))}

`row.get(...)` -- a dict cursor, read BY NAME. A third column is invisible to
it. `--verify` below proves this on the real file rather than asking you to
believe it: it parses both versions with `ast` and prints, function by function,
which bodies are byte-identical. Every function except `site_caller_id_rule`
must come back identical, and `site_caller_id_rule`'s returned `rule` dict must
be unchanged in shape.

-------------------------------------------------------------------------------
WHY THE TIMEZONE GETS ITS OWN CACHE

`site_caller_id_rule` returns None when a location has no caller-id rule, and it
CACHES that None. Hanging the timezone off the returned dict would therefore
lose it for exactly the locations most likely to have one and no caller-id rule.
A separate dict, filled on the same query, keeps both answers and adds no second
round trip to the database on the critical path of every outbound call.

-------------------------------------------------------------------------------
ANCHORS, AND WHY NOT LINE NUMBERS

The anchor is the four-line SELECT, asserted to appear EXACTLY ONCE. Line
numbers are not used and must not be: this exact anchor text appears in EIGHT
different mirrors of this file in backend-patches/, at eight different line
numbers, none of them the live one. See the report.

Excluding `.bak` and `.candidate` on every search is not optional here. A plain
`grep -rl` over a deploy directory returns stale artefacts first, and a patch
anchored on one applies cleanly to a file nothing runs. That has now happened
four times on this project.

-------------------------------------------------------------------------------
USAGE -- `--check` IS THE DEFAULT.

    python3 patch_site_timezone_available.py                   # report, writes nothing
    python3 patch_site_timezone_available.py --verify          # report + ast body diff
    python3 patch_site_timezone_available.py --apply           # back up, patch, py_compile

Re-running with --apply prints ALREADY APPLIED and leaves the md5 unchanged.

THIS SCRIPT NEVER RESTARTS THE SERVICE. A patch on disk is not a patch in the
running process, and restarting fs-xml-api drops every call in progress.
"""

import argparse
import ast
import hashlib
import io
import os
import py_compile
import shutil
import sys
import tempfile
import time

TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

MARKER = "MCM_SITE_TIMEZONE_AVAILABLE_V1"

# Recorded from the live file on 181, 20 September 2026. INFORMATIONAL: it is
# printed and compared, and a mismatch WARNS rather than refusing, because any
# other patch landing first legitimately changes it. The gates that actually
# decide are the control string, the single-occurrence anchor, and the marker.
EXPECTED_MD5 = "390acb4386a1696ad8fb7ade24bd4449"

# The anchor: the existing SELECT, exactly as it stands in the live bytes.
ANCHOR = (
    '                SELECT caller_id_type, caller_id_name FROM sites\n'
    '                WHERE uuid = %s AND company_uuid = %s\n'
    '                LIMIT 1\n'
)

REPLACEMENT = (
    '                SELECT caller_id_type, caller_id_name, timezone FROM sites\n'
    '                WHERE uuid = %s AND company_uuid = %s\n'
    '                LIMIT 1\n'
)

# Where the timezone is remembered. Inserted next to the caches it travels with.
CACHE_ANCHOR = (
    '_site_caller_id_cache = {}\n'
    '_site_caller_id_time = {}\n'
)

CACHE_REPLACEMENT = (
    '_site_caller_id_cache = {}\n'
    '_site_caller_id_time = {}\n'
    '# ' + MARKER + ': the location\'s own clock, filled by the same query that\n'
    '# fills the caller-id cache above. It is kept SEPARATELY because\n'
    '# `site_caller_id_rule` returns and caches None for a location with no\n'
    '# caller-id rule, which would throw the timezone away for exactly the\n'
    '# locations most likely to have one. Nothing reads this yet.\n'
    '_site_timezone_cache = {}\n'
)

# Filled on the same row, immediately before the existing cache writes so it
# lands whether or not a caller-id rule was found.
STORE_ANCHOR = (
    '    _site_caller_id_cache[key] = rule\n'
    '    _site_caller_id_time[key] = now\n'
    '    return rule\n'
)

STORE_REPLACEMENT = (
    '    # ' + MARKER + '\n'
    '    _site_timezone_cache[key] = str((row or {}).get("timezone") or "").strip() or None\n'
    '    _site_caller_id_cache[key] = rule\n'
    '    _site_caller_id_time[key] = now\n'
    '    return rule\n'
    '\n'
    '\n'
    'def site_timezone(site_uuid, company_uuid):\n'
    '    """The location\'s own timezone, or None. ' + MARKER + '\n'
    '\n'
    '    NOTHING CALLS THIS YET, and that is deliberate. Wiring it into\n'
    '    `business_hours_state` changes which clock a real call is judged on,\n'
    '    which moves people\'s working hours by hours without telling them. That\n'
    '    is an owner decision and a VoIP Engineer change; this only makes the\n'
    '    column reachable.\n'
    '\n'
    '    Shares `site_caller_id_rule`\'s cache entry, so calling it costs no\n'
    '    extra query on the critical path. Returns None rather than raising, on\n'
    '    the same reasoning as the lookup it rides on: a database hiccup must\n'
    '    never be able to silence a company\'s calls.\n'
    '\n'
    '    KNOWN LIMIT, for whoever wires this up: the timezone rides on the\n'
    '    caller-id cache but has no expiry test of its own, so it is refreshed\n'
    '    only when `site_caller_id_rule` next misses its TTL. An admin who\n'
    '    changes a location\'s timezone can therefore see it take up to\n'
    '    CALLING_RULES_CACHE_SECONDS to be visible here. That is harmless while\n'
    '    nothing reads it; anything that starts judging a CALL on it should\n'
    '    check the TTL here first rather than assume this is fresh.\n'
    '    """\n'
    '    if not site_uuid or not company_uuid:\n'
    '        return None\n'
    '    key = "%s:%s" % (company_uuid, site_uuid)\n'
    '    if key not in _site_timezone_cache:\n'
    '        site_caller_id_rule(site_uuid, company_uuid)\n'
    '    return _site_timezone_cache.get(key)\n'
)

# A string known to be in the file. A zero from the anchors means nothing until
# the same read finds something we are certain is there.
CONTROL = "def site_caller_id_rule("

# The second control, for the claim this patch exists to fix: the switch DOES
# use timezones, just never the location's.
CONTROL_TIMEZONE = "timezone"


def md5_of(path):
    with io.open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with io.open(path, encoding="utf-8") as handle:
        return handle.read()


def function_bodies(source):
    """Every top-level function's exact source segment, by name.

    `ast.get_source_segment` returns the real bytes, so comparing these answers
    "what actually changed" rather than "what I meant to change".
    """
    bodies = {}
    try:
        tree = ast.parse(source)
    except SyntaxError as error:
        return {"<unparseable>": str(error)}
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            bodies[node.name] = ast.get_source_segment(source, node) or ""
    return bodies


def report_bodies(before, after):
    """Print which function bodies survived byte-identical, and which did not."""
    before_bodies = function_bodies(before)
    after_bodies = function_bodies(after)

    names = sorted(set(before_bodies) | set(after_bodies))
    changed = []
    identical = 0
    added = []
    for name in names:
        if name not in before_bodies:
            added.append(name)
            continue
        if name not in after_bodies:
            changed.append("%s (REMOVED)" % name)
            continue
        if before_bodies[name] == after_bodies[name]:
            identical += 1
        else:
            changed.append(name)

    print("functions parsed      : %d before, %d after" % (len(before_bodies), len(after_bodies)))
    print("byte-identical bodies : %d" % identical)
    print("changed bodies        : %s" % (", ".join(changed) or "none"))
    print("added functions       : %s" % (", ".join(added) or "none"))
    return changed, added


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="actually write. Without it this reports and changes nothing.")
    parser.add_argument("--verify", action="store_true",
                        help="also parse both versions and print the per-function body diff.")
    parser.add_argument("--target", default=TARGET)
    args = parser.parse_args()

    target = args.target
    if not os.path.isfile(target):
        print("MISSING: %s" % target)
        return 2

    if ".bak" in target or ".candidate" in target:
        print("REFUSING: %s looks like a stale artefact, not a running file." % target)
        print("A patch anchored on a .bak applies cleanly to a file nothing runs.")
        return 7

    before_md5 = md5_of(target)
    source = read(target)

    print("target        : %s" % target)
    print("md5           : %s" % before_md5)
    print("md5 expected  : %s%s" % (EXPECTED_MD5,
                                    "" if before_md5 == EXPECTED_MD5 else "   <-- DIFFERENT"))
    if before_md5 != EXPECTED_MD5:
        print("NOTE: the file is not byte-for-byte what this patch was written")
        print("      against. That is legitimate if another patch landed first.")
        print("      The anchors below decide, not this hash.")
    print("bytes         : %d" % len(source.encode("utf-8")))

    # Controls first.
    control_hits = source.count(CONTROL)
    tz_hits = source.count(CONTROL_TIMEZONE)
    print("control       : %d occurrence(s) of %r" % (control_hits, CONTROL))
    print("control       : %d occurrence(s) of 'timezone' (the switch DOES use clocks)" % tz_hits)
    print("the gap       : %d occurrence(s) of 'sites.timezone'" % source.count("sites.timezone"))
    if control_hits < 1:
        print("REFUSING: the control is absent, so this is not the file this patch")
        print("          was written against. Nothing was changed.")
        return 3
    if tz_hits < 1:
        print("REFUSING: 'timezone' appears zero times, which contradicts the")
        print("          recorded control of 7. Nothing was changed.")
        return 3

    if MARKER in source:
        print("")
        print("ALREADY APPLIED (marker %s present)" % MARKER)
        print("md5 unchanged : %s" % md5_of(target))
        return 0

    select_hits = source.count(ANCHOR)
    cache_hits = source.count(CACHE_ANCHOR)
    store_hits = source.count(STORE_ANCHOR)
    print("anchor SELECT : %d" % select_hits)
    print("anchor caches : %d" % cache_hits)
    print("anchor store  : %d" % store_hits)

    if select_hits != 1 or cache_hits != 1 or store_hits != 1:
        print("REFUSING: expected exactly one of each anchor. Nothing was changed.")
        return 4

    patched = source.replace(ANCHOR, REPLACEMENT, 1)
    patched = patched.replace(CACHE_ANCHOR, CACHE_REPLACEMENT, 1)
    patched = patched.replace(STORE_ANCHOR, STORE_REPLACEMENT, 1)

    if patched == source:
        print("REFUSING: substitution produced no change. Nothing was changed.")
        return 5

    print("would add     : %d bytes"
          % (len(patched.encode("utf-8")) - len(source.encode("utf-8"))))

    if args.verify:
        print("")
        print("---- what actually changes, from ast, not from intent ----")
        changed, added = report_bodies(source, patched)
        unexpected = [name for name in changed if name != "site_caller_id_rule"]
        if unexpected:
            print("REFUSING: these bodies changed and should not have: %s"
                  % ", ".join(unexpected))
            return 6
        if added != ["site_timezone"]:
            print("REFUSING: expected to add exactly site_timezone, got %s" % added)
            return 6
        print("OK: only site_caller_id_rule changed, and only site_timezone was added.")

    if not args.apply:
        print("")
        print("CHECK ONLY. Nothing was written. Re-run with --apply to patch.")
        return 0

    # Back up in the SAME operation that writes.
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-sitetimezone-%s" % (target, stamp)
    shutil.copy2(target, backup)
    print("backup        : %s" % backup)

    # Compile the PATCHED text before it becomes the live file. The temp name
    # ends in .py for the same reason lane H's node --check needed .js: the
    # tool decides what it is looking at from the extension.
    handle, tmp = tempfile.mkstemp(suffix=".py", dir=os.path.dirname(target))
    os.close(handle)
    with io.open(tmp, "w", encoding="utf-8") as out:
        out.write(patched)

    try:
        py_compile.compile(tmp, cfile=tmp + "c", doraise=True)
    except py_compile.PyCompileError as error:
        os.remove(tmp)
        print("REFUSING: py_compile failed on the patched file: %s" % error)
        print("The live file is untouched and the backup is at %s" % backup)
        return 6
    finally:
        if os.path.exists(tmp + "c"):
            os.remove(tmp + "c")
    print("py_compile    : OK")

    os.replace(tmp, target)
    print("md5 before    : %s" % before_md5)
    print("md5 after     : %s" % md5_of(target))
    print("")
    print("APPLIED ON DISK. THIS SCRIPT DID NOT RESTART ANYTHING, on purpose:")
    print("restarting fs-xml-api drops every call in progress, and nothing here")
    print("changes behaviour, so there is no hurry. A patch on disk is not a")
    print("patch in the running process -- compare the file mtime against")
    print("ExecMainStartTimestamp before claiming this is live.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
