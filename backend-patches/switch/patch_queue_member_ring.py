#!/usr/bin/env python3
"""Tell the queue script how long each agent leg may ring (audit row 2.13).

Target (the live router on the switch):
    /opt/fs-xml-api-1.2.5/dialplan_service.py
Pair: patch_lua_agent_leg_timeout.py (the script half). Either half alone is
harmless: the router sets two variables nobody reads, or the script reads two
variables nobody sets, and every leg rings exactly as today.

Why
---
callcenter-queue.lua rings an agent for `cc_call_timeout`, else 45 s, unless
the queue member row carries its own `timeout`. Two saved settings never got
there for an ordinary inbound queue:
  * the person's own ring time - their Call Rules device timeout, the same
    figure person_ring_seconds() gives a direct call to them;
  * the queue's per-attempt limit, settings.member_ring_timeout, which the
    router exported for campaign calls only.

What this does
--------------
Two variables now travel with the caller into the script, set beside the
queue's audio variables on both ways into a queue (a number/menu/transfer
routed to it, and an accepted in-queue callback rejoining it):
    cc_member_ring=<ext>:<seconds>,<ext>:<seconds>   members with a ring time
                                                     set in their Call Rules
    cc_call_timeout=<seconds>                        the queue's per-attempt
                                                     limit, when it saved one
One Mongo read (members' extensions + the limit) and one MySQL read
(users.call_forwarding for those extensions), cached 30 s per queue, so a
busy queue costs nothing extra per call. Any failure sets neither variable and
the script rings as today. The campaign path is not touched.

Apply / check
-------------
    python3 patch_queue_member_ring.py --check [DIALPLAN_PATH]
    python3 patch_queue_member_ring.py [DIALPLAN_PATH]
Idempotent, asserts each anchor once, backs up, py_compiles the result.
Restart fs-xml-api afterwards.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
APPLIED_MARKER = "def queue_member_ring_actions(queue_id, db_name, company_uuid):"

HELPERS_ANCHOR = "def caller_in_blocklist_settings(settings, caller):\n"

FUNC = '''# ---------------------------------------------------------------------------
# How long a queue's agent legs ring (patch_queue_member_ring.py)
# ---------------------------------------------------------------------------
#
# callcenter-queue.lua rang every agent for a fixed 45 s unless the queue
# member row carried its own `timeout`. A person's own ring time (their Call
# Rules device timeout, the figure person_ring_seconds gives a direct call)
# never reached the queue leg, and the queue's per-attempt limit
# (settings.member_ring_timeout) was exported for campaign calls only. Two
# variables now travel with the caller into the script:
#   cc_member_ring=<ext>:<seconds>,...   each member's own ring time, when set
#   cc_call_timeout=<seconds>            the queue's per-attempt limit, when set
# The script takes the shortest figure it has for each leg and keeps its 45 s
# when nothing is set anywhere. Any failure here sets neither variable.

QUEUE_MEMBER_RING_VARIABLE = "cc_member_ring"
QUEUE_ATTEMPT_VARIABLE = "cc_call_timeout"
QUEUE_MEMBER_RING_CACHE_SECONDS = 30
_member_ring_cache = {}
_member_ring_cache_time = {}


def queue_member_ring_actions(queue_id, db_name, company_uuid):
    """Set actions for the queue's per-attempt limit and each member's own
    ring time; [] whenever anything is missing or fails, so the script rings
    exactly as today."""
    try:
        return _queue_member_ring_actions(queue_id, db_name, company_uuid)
    except Exception as e:
        log("warn", "queue member ring lookup failed, ringing as today: %s" % e, queue=queue_id)
        return []


def _queue_member_ring_actions(queue_id, db_name, company_uuid):
    key = (str(queue_id or ""), str(company_uuid or ""))
    now = time.time()
    if key in _member_ring_cache and (now - _member_ring_cache_time.get(key, 0)) < QUEUE_MEMBER_RING_CACHE_SECONDS:
        return list(_member_ring_cache[key])
    actions = []
    doc = queue_member_document(queue_id)
    if doc:
        attempt = campaign_queue_timing(doc, "member_ring_timeout", 0)
        if attempt > 0:
            actions.append({"application": "set", "data": "%s=%d" % (QUEUE_ATTEMPT_VARIABLE, attempt)})
        pairs = member_ring_pairs(member_extensions(doc), company_uuid)
        if pairs:
            actions.append({"application": "set", "data": "%s=%s" % (QUEUE_MEMBER_RING_VARIABLE, ",".join(pairs))})
    _member_ring_cache[key] = list(actions)
    _member_ring_cache_time[key] = now
    return actions


def queue_member_document(queue_id):
    """The queue's member extensions and per-attempt limit, or None."""
    key = str(queue_id or "").strip()
    if not key:
        return None
    from queue_media import _queues_collection
    from bson import ObjectId
    collection = _queues_collection()
    if collection is None:
        return None
    return collection.find_one({"_id": ObjectId(key)},
                               {"members.extension": 1, "settings.member_ring_timeout": 1})


def member_extensions(doc):
    """The distinct member extensions on a queue record, sorted. An extension
    that could not be written into the ext:seconds list is left out."""
    exts = set()
    for member in (doc or {}).get("members") or []:
        if not isinstance(member, dict):
            continue
        ext = str(member.get("extension") or "").strip()
        if ext and ":" not in ext and "," not in ext:
            exts.add(ext)
    return sorted(exts)


def member_ring_pairs(extensions, company_uuid):
    """["<ext>:<seconds>", ...] for the members whose Call Rules set a ring
    time for their own devices, read in one query. A member with nothing set
    is left out, so the script uses only the queue's own numbers for them."""
    if not extensions or not company_uuid:
        return []
    conn = get_db()
    marks = ",".join(["%s"] * len(extensions))
    with conn.cursor() as cur:
        cur.execute(
            "SELECT extension, call_forwarding FROM users "
            "WHERE company_uuid = %s AND status = 'ACTIVE' AND extension IN (" + marks + ")",
            [company_uuid] + list(extensions))
        rows = cur.fetchall() or []
    pairs = []
    for row in rows:
        ext = str(row.get("extension") or "").strip()
        # RING_SECONDS_MAX as the "company" figure: the second value returned
        # is then the person's own device timeout, untouched by the company's.
        _, own = person_ring_seconds(_person_dict(row.get("call_forwarding")), ext, RING_SECONDS_MAX)
        if ext and own:
            pairs.append("%s:%d" % (ext, own))
    return sorted(pairs)


'''

INBOUND_OLD = '''        ] + queue_audio + queue_welcome + (
            recording_actions(company_uuid) if should_record(company_recording_policy(db_name), "inbound") else []
'''
INBOUND_NEW = '''        ] + queue_member_ring_actions(route_value, db_name, company_uuid) + queue_audio + queue_welcome + (
            recording_actions(company_uuid) if should_record(company_recording_policy(db_name), "inbound") else []
'''

CALLBACK_OLD = '''    ] + queue_audio + (
        recording_actions(company_uuid, direction="outbound")
'''
CALLBACK_NEW = '''    ] + queue_member_ring_actions(queue_uuid, db_name, company_uuid) + queue_audio + (
        recording_actions(company_uuid, direction="outbound")
'''

REPLACEMENTS = [
    ("helper block (before caller_in_blocklist_settings)", HELPERS_ANCHOR, FUNC + HELPERS_ANCHOR),
    ("inbound queue actions", INBOUND_OLD, INBOUND_NEW),
    ("callback rejoin actions", CALLBACK_OLD, CALLBACK_NEW),
]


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
    for name in ("def person_ring_seconds(", "def _person_dict(", "def campaign_queue_timing(", "def get_db(", "RING_SECONDS_MAX = "):
        if src.count(name) != 1:
            raise SystemExit("ABORT: expected exactly one %s in the router, found %d" % (name, src.count(name)))
    for what, old, _ in REPLACEMENTS:
        n = src.count(old)
        if n != 1:
            raise SystemExit("ABORT: anchor for %s matched %d times, expected 1" % (what, n))
    out = src
    for _, old, new in REPLACEMENTS:
        out = out.replace(old, new, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count("] + queue_member_ring_actions(") != 2:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: all %d anchors matched once, patch would apply" % len(REPLACEMENTS))
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-member-ring-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart fs-xml-api; apply patch_lua_agent_leg_timeout.py for the script half.")


if __name__ == "__main__":
    main()
