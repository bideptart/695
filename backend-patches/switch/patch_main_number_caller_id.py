#!/usr/bin/env python3
"""The company's chosen main number is the company caller ID, not "the oldest row".

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py (the live FreeSWITCH router)

Why
---
Eight places in the router need "the company's number": the caller ID on an
outside forward, the press-1 leg to somebody's mobile, the home country for
the international rule, and so on. Until now get_caller_did() answered with
the company's OLDEST active number (ORDER BY id LIMIT 1). That is an accident
of insertion order, not a decision anybody made, and a company with several
numbers had no way to change it.

How
---
Company > Numbers lets an admin mark one number as the main number. It is
stored as company_settings section "numbers":
    {"main_did_uuid": "<did uuid>", "main_did_number": "+1415…"}
(no schema change - the same per-section table every other company rule uses,
read through company_section()). get_caller_did() now prefers that number
when it is still one of the company's active numbers; otherwise it answers
exactly as before. Unset, unreadable, released or re-assigned all fall back
to today's behaviour, so nothing changes for a company that never chose.

Apply / check
-------------
    python3 patch_main_number_caller_id.py --check [PATH]
    python3 patch_main_number_caller_id.py [PATH]
Idempotent, asserts each anchor exactly once, backs up, py_compiles.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

OLD = '''def get_caller_did(company_uuid):
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT did_number FROM did_numbers
                WHERE company_uuid = %s AND status = 'A'
                ORDER BY id LIMIT 1
            """, (company_uuid,))
            row = cur.fetchone()
        return row["did_number"] if row else None
    except Exception as e:
        log("error", f"caller DID lookup error: {e}")
        return None
'''

NEW = '''def company_main_number(company_uuid):
    """The number the company marked as its main number, or None.

    Stored as company_settings section "numbers" -> main_did_number (see
    Company > Numbers > "Make main number"). Honoured only while it is still
    one of this company's ACTIVE numbers, so a released or re-assigned number
    can never be presented as the company's caller ID. Any failure is None:
    the caller then falls back to the oldest number exactly as before."""
    try:
        db_name = company_db_name(company_uuid)
        if not db_name:
            return None
        section = _as_object(company_section(db_name, "numbers"))
        number = str(section.get("main_did_number") or "").strip()
        if not number:
            return None
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT did_number FROM did_numbers
                WHERE company_uuid = %s AND status = 'A' AND did_number = %s
                LIMIT 1
            """, (company_uuid, number))
            row = cur.fetchone()
        return row["did_number"] if row else None
    except Exception as e:
        log("warn", f"main number lookup error: {e}", company=company_uuid)
        return None


def get_caller_did(company_uuid):
    main = company_main_number(company_uuid)
    if main:
        return main
    try:
        conn = get_db()
        with conn.cursor() as cur:
            cur.execute("""
                SELECT did_number FROM did_numbers
                WHERE company_uuid = %s AND status = 'A'
                ORDER BY id LIMIT 1
            """, (company_uuid,))
            row = cur.fetchone()
        return row["did_number"] if row else None
    except Exception as e:
        log("error", f"caller DID lookup error: {e}")
        return None
'''

APPLIED_MARKER = "def company_main_number("
NEEDED = ("def company_db_name(", "def company_section(", "def _as_object(")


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
    if src.count(OLD) != 1:
        raise SystemExit("ABORT: expected one get_caller_did anchor, found %d" % src.count(OLD))
    for ident in NEEDED:
        if ident not in src:
            raise SystemExit("ABORT: router lacks %s" % ident)
    out = src.replace(OLD, NEW, 1)
    if out.count(APPLIED_MARKER) != 1 or out.count("def get_caller_did(") != 1:
        raise SystemExit("ABORT: result did not contain the expected markers")
    if check_only:
        print("check ok: anchor matched once, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-mainnumber-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("restart fs-xml-api in a 0-call window; verify: an outbound-forward lookup carries the chosen number as caller ID.")


if __name__ == "__main__":
    main()
