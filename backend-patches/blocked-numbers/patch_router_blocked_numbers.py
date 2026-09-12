#!/usr/bin/env python3
"""Directory > Blocked becomes real on the switch: the block list, with its
treatments, replaces the contact-tag-only check.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py on the switch box.

WHY. Until now the router refused only callers saved as a Blocked CONTACT
(caller_is_blocked: busy tone + 603). The screen lets people block any
number, a prefix, or every anonymous caller, choose what the caller gets
(out-of-service tone, voicemail, voicemail filed as spam), what to stop
(calls / texts / both) and whose line it protects (everyone / just me). Those
records live in `<tenant db>.blocked_numbers` (Mongo, written by
contact-api). This patch makes the router read them.

WHAT IT DOES.
  * blocked_caller_rule(db_name, company_uuid, caller, did_user_uuid) - the
    entry that stops this caller, or None. One Mongo query narrowed to the
    exact digits, the same nine-digit tail, every prefix and the anonymous
    entry; then matched in Python (scope calls/both; a personal block only
    when the dialled number belongs to that person; prefix = startswith on
    every written form of the number). The contact-tag check is kept as the
    last resort, so a contact tagged Blocked still works as it did.
  * blocked_caller_actions(rule, ...) - "reject": the three-tone
    out-of-service signal, then 603; "voicemail" / "spam": straight to the
    mailbox of the person the number rings (the number's EXTENSION route, or
    the number's owner), using the same voicemail actions a missed call
    uses. No mailbox to send to means reject.
  * The entry's `hits` / `last_hit_at` are bumped in a background thread so
    the screen can say how often each block has worked.
  * Fails OPEN and is cached 60 s per caller, as before. An unreadable list
    never refuses a call.

Idempotent: a marker records that the patch is present. Every anchor must
match exactly once or nothing is written.

    python3 patch_router_blocked_numbers.py --check [PATH]   # dry run
    python3 patch_router_blocked_numbers.py [PATH]           # backup + write + py_compile
"""
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"
MARKER = "# --- blocked-numbers patch (Directory > Blocked) ---"

OLD_BLOCK_START = "def caller_is_blocked(db_name, company_uuid, caller):"
OLD_BLOCK_END = '''        {"application": "respond", "data": "603 Decline"},
        {"application": "hangup", "data": "CALL_REJECTED"},
    ]
'''

NEW_BLOCK = MARKER + '''
# The out-of-service signal every phone network uses: three rising tones
# (the "special information tone"). A caller who hears it stops trying, which
# a plain busy tone never achieves.
SIT_TONE = "tone_stream://%(274,0,913.8);%(274,0,1370.6);%(380,0,1776.7);loops=2"

# What a switch shows for a caller who withheld their number. Any of these,
# or no digits at all, is "anonymous".
ANONYMOUS_CALLER_IDS = {"anonymous", "restricted", "unknown", "private", "unavailable", "withheld"}


def _caller_digits(caller):
    return "".join(c for c in str(caller or "") if c.isdigit())


def _caller_tail(digits):
    return digits[-9:] if len(digits) > 9 else digits


def caller_is_anonymous(caller):
    text = str(caller or "").strip().lower()
    return (not _caller_digits(caller)) or text in ANONYMOUS_CALLER_IDS


def blocked_number_entries(db_name, company_uuid, caller):
    """Every block-list entry that could stop this caller. [] when the list
    cannot be read - which must never refuse a call."""
    if not db_name or not company_uuid:
        return []
    try:
        client = _mongo()
        if client is None:
            return []
        digits = _caller_digits(caller)
        ors = [{"kind": "prefix"}, {"kind": "anonymous"}]
        if digits:
            ors.append({"digits": {"$in": _number_variants(caller)}})
            ors.append({"tail": _caller_tail(digits)})
        cursor = client[db_name]["blocked_numbers"].find(
            {"companyId": str(company_uuid), "$or": ors},
            {"_id": 1, "kind": 1, "digits": 1, "tail": 1, "scope": 1, "treatment": 1,
             "line": 1, "user_uuid": 1, "number": 1},
        ).limit(500)
        return list(cursor)
    except Exception as exc:
        log("warn", "block list unreadable", error=str(exc), caller=caller)
        return []


def block_entry_matches(entry, caller, did_user_uuid=None):
    """Whether one block-list entry stops this caller ringing this number."""
    scope = str(entry.get("scope") or "both")
    if scope not in ("calls", "both"):
        return False
    if str(entry.get("line") or "company") == "personal":
        if not did_user_uuid or str(entry.get("user_uuid") or "") != str(did_user_uuid):
            return False
    kind = str(entry.get("kind") or "number")
    digits = _caller_digits(caller)
    entry_digits = str(entry.get("digits") or "")
    if kind == "anonymous":
        return caller_is_anonymous(caller)
    if not digits:
        return False
    if kind == "prefix":
        return bool(entry_digits) and any(v.startswith(entry_digits) for v in _number_variants(caller))
    if entry_digits in _number_variants(caller):
        return True
    tail = _caller_tail(digits)
    return bool(tail) and str(entry.get("tail") or "") == tail


def _contact_is_blocked(db_name, company_uuid, caller):
    """The older rule: the caller is saved as a Blocked contact."""
    variants = _number_variants(caller)
    if not variants:
        return False
    try:
        client = _mongo()
        if client is None:
            return False
        hit = client[db_name]["contacts"].find_one(
            {
                "companyId": str(company_uuid),
                "$and": [
                    {"$or": [{"tag": "BLOCK"}, {"is_blocked": True}]},
                    {"$or": [
                        {"contact.phone": {"$in": variants}},
                        {"contact.phones.number": {"$in": variants}},
                    ]},
                ],
            },
            {"_id": 1},
        )
        return hit is not None
    except Exception as exc:
        log("warn", "blocked-caller lookup failed", error=str(exc), caller=caller)
        return False


def _count_block_hit(db_name, entry_id):
    """hits + 1 and last_hit_at = now on the entry, off the call path."""
    def run():
        try:
            client = _mongo()
            if client is None:
                return
            client[db_name]["blocked_numbers"].update_one(
                {"_id": entry_id},
                {"$inc": {"hits": 1}, "$set": {"last_hit_at": datetime.datetime.utcnow()}})
        except Exception as exc:
            log("warn", "block hit not counted", error=str(exc))
    try:
        threading.Thread(target=run, daemon=True).start()
    except Exception:
        run()


def blocked_caller_rule(db_name, company_uuid, caller, did_user_uuid=None):
    """The block that stops this caller reaching this number, or None.

    {"treatment": reject|voicemail|spam, "kind": number|prefix|anonymous|contact,
     "id": <entry id or None>}. Cached for BLOCKED_CACHE_SECONDS per caller
    and number owner; a hit is counted on every call, cached or not."""
    if not db_name or not company_uuid:
        return None
    key = (db_name, company_uuid, str(caller or "").strip().lower(), str(did_user_uuid or ""))
    now = time.time()
    if key in _blocked_cache and (now - _blocked_time.get(key, 0)) < BLOCKED_CACHE_SECONDS:
        rule = _blocked_cache[key]
    else:
        rule = None
        for entry in blocked_number_entries(db_name, company_uuid, caller):
            if block_entry_matches(entry, caller, did_user_uuid):
                rule = {
                    "treatment": str(entry.get("treatment") or "reject"),
                    "kind": str(entry.get("kind") or "number"),
                    "id": entry.get("_id"),
                }
                break
        if rule is None and _contact_is_blocked(db_name, company_uuid, caller):
            rule = {"treatment": "reject", "kind": "contact", "id": None}
        _blocked_cache[key] = rule
        _blocked_time[key] = now
    if rule and rule.get("id") is not None:
        _count_block_hit(db_name, rule["id"])
    return rule


def caller_is_blocked(db_name, company_uuid, caller):
    """Kept for older callers: True when anything blocks this caller."""
    return blocked_caller_rule(db_name, company_uuid, caller) is not None


_user_ext_cache = {}
_user_ext_time = {}


def user_extension(user_uuid):
    """The extension of a person, by uuid, or None."""
    uuid = str(user_uuid or "").strip()
    if not uuid:
        return None
    now = time.time()
    if uuid in _user_ext_cache and (now - _user_ext_time.get(uuid, 0)) < BLOCKED_CACHE_SECONDS:
        return _user_ext_cache[uuid]
    ext = None
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("SELECT extension FROM users WHERE uuid = %s LIMIT 1", (uuid,))
            row = cur.fetchone() or {}
        ext = str(row.get("extension") or "").strip() or None
    except Exception as exc:
        log("warn", "extension lookup failed", user=uuid, error=str(exc))
    _user_ext_cache[uuid] = ext
    _user_ext_time[uuid] = now
    return ext


def blocked_caller_actions(rule=None, company_uuid=None, domain=None, route_type=None,
                           route_value=None, did_row=None):
    """What a blocked caller gets.

    reject (and anything unknown): the out-of-service tones, then 603.
    voicemail / spam: the mailbox of the person the number rings - its
    EXTENSION route, else its owner - with `call_blocked` on the channel so
    the record says why. No mailbox means reject."""
    rule = rule or {}
    treatment = str(rule.get("treatment") or "reject")
    kind = str(rule.get("kind") or "contact")
    if treatment in ("voicemail", "spam"):
        ext = None
        if str(route_type or "") == "EXTENSION" and route_value:
            ext = str(route_value)
        if not ext and did_row:
            ext = user_extension(did_row.get("user_uuid"))
        if ext and company_uuid:
            return [
                {"application": "set", "data": "call_blocked=%s-%s" % (treatment, kind)},
                {"application": "set", "data": "sip_h_X-Domain=%s" % (domain or "")},
                {"application": "set", "data": "company_uuid=%s" % company_uuid},
            ] + person_after_ring_actions(_own_voicemail(ext), ext, domain, company_uuid)
        log("info", "blocked caller: no mailbox to send to, rejecting", treatment=treatment)
    return [
        {"application": "set", "data": "call_blocked=reject-%s" % kind},
        {"application": "pre_answer", "data": ""},
        {"application": "playback", "data": SIT_TONE},
        {"application": "respond", "data": "603 Decline"},
        {"application": "hangup", "data": "CALL_REJECTED"},
    ]
'''

OLD_CALL = '''        if caller_is_blocked(db_name, company_uuid, caller_number):
            log("info", "blocked caller", did=dest, caller=caller_number, company=company_uuid)
            return build_internal_xml(params.get("Caller-Context", "public"), "blocked-caller", blocked_caller_actions())
'''
NEW_CALL = '''        block_rule = blocked_caller_rule(db_name, company_uuid, caller_number, did_row.get("user_uuid"))
        if block_rule:
            log("info", "blocked caller", did=dest, caller=caller_number, company=company_uuid,
                treatment=block_rule.get("treatment"), kind=block_rule.get("kind"))
            return build_internal_xml(
                params.get("Caller-Context", "public"), "blocked-caller",
                blocked_caller_actions(block_rule, company_uuid, domain, route_type, route_value, did_row))
'''


def patch_text(src):
    if MARKER in src:
        raise SystemExit("already applied")
    start = src.count(OLD_BLOCK_START)
    if start != 1:
        raise SystemExit("anchor caller_is_blocked found %d times" % start)
    i = src.index(OLD_BLOCK_START)
    j = src.index(OLD_BLOCK_END, i)
    if src.count(OLD_BLOCK_END, i, i + 6000) != 1:
        raise SystemExit("blocked_caller_actions end anchor not found once")
    j += len(OLD_BLOCK_END)
    out = src[:i] + NEW_BLOCK + src[j:]
    if out.count(OLD_CALL) != 1:
        raise SystemExit("call-site anchor found %d times" % out.count(OLD_CALL))
    out = out.replace(OLD_CALL, NEW_CALL)
    for name in ("def _number_variants(", "def person_after_ring_actions(", "def _own_voicemail(",
                 "import threading", "import datetime", "def _mongo("):
        if name not in out:
            raise SystemExit("expected helper missing: %s" % name)
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    check = "--check" in sys.argv
    target = args[0] if args else DEFAULT_TARGET
    src = open(target).read()
    out = patch_text(src)
    if check:
        print("ok: %s would change (%d -> %d bytes)" % (target, len(src), len(out)))
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-blocked-numbers-%s" % (target, stamp)
    shutil.copy2(target, backup)
    tmp = target + ".tmp-blocked-numbers"
    with open(tmp, "w") as fh:
        fh.write(out)
    py_compile.compile(tmp, doraise=True)
    os.replace(tmp, target)
    print("patched %s (backup %s)" % (target, backup))


if __name__ == "__main__":
    main()
