#!/usr/bin/env python3
"""Runs the real cdr-ingest main() over real CDR files against an in-memory
call_history, before and after patch_hide_ring_legs.py.

    python3 hide_ring_legs_test.py PATCHED_INGEST.py CDR_FIXTURE_DIR

The fixture dir holds live CDRs (kept out of the repo - they carry customer
numbers):
    a_e0d56af0-...  6670 -> 1000, caller leg      (internal, answered)
    4d9556b2-...    1000's browser leg, token dest (internal, answered)
    d8bc5cb2-...    campaign ring attempt, NUMBER_CHANGED
    a_f15fd122-...  browser leg of an outbound call to +91
    3ee4dff6-...    its carrier leg
pymysql need not be installed: a stub is injected.
"""
import copy
import importlib.util
import os
import re
import shutil
import sys
import tempfile
import types

INGEST, FIX = sys.argv[1], sys.argv[2]
A = "e0d56af0-b425-4e36-bb53-237abefbb4ad"
B = "4d9556b2-deb4-4add-bf56-31d76d2c0995"
CAMP = "d8bc5cb2-5157-4a7f-ba4e-e458939363b4"
OUT_USER = "f15fd122-ba9f-41ea-8ade-5b1ae96e4a23"
OUT_CARR = "3ee4dff6-8718-4d3d-b675-f35ad2248bea"
FILES = {A: "a_%s.cdr.xml" % A, B: "%s.cdr.xml" % B, CAMP: "%s.cdr.xml" % CAMP,
         OUT_USER: "a_%s.cdr.xml" % OUT_USER, OUT_CARR: "%s.cdr.xml" % OUT_CARR}

# Every company the fixtures belong to maps to the one in-memory tenant
# (filled from the writer's own parse() in run()).
ACCOUNTS = set()

pm = types.ModuleType("pymysql")
pm.err = types.SimpleNamespace(DataError=type("DataError", (Exception,), {}))
pm.cursors = types.SimpleNamespace(DictCursor=object)
pm.connect = lambda **k: None
sys.modules["pymysql"] = pm


class Cur:
    def __init__(self, db):
        self.db, self.rows, self.lastrowid = db, None, 0

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def execute(self, sql, args=()):
        s = " ".join(sql.split()).lower()
        t = self.db.table
        if s.startswith("select uuid, db_name from companies"):
            self.rows = [{"uuid": u, "db_name": d} for u, d in ACCOUNTS]
        elif s.startswith("select 1 from call_history"):
            self.rows = [{"1": 1} for r in t if args[0] in (r.get("xml_cdr_uuid"), r.get("b_leg_uuid"))][:1]
        elif s.startswith("select * from call_history"):
            self.rows = [copy.deepcopy(r) for r in t if r.get("xml_cdr_uuid") == args[0]][:1]
        elif s.startswith("insert into call_history"):
            cols = re.findall(r"`([^`]+)`", sql.split("values")[0])
            row = dict(zip(cols, args))
            row.setdefault("is_deleted", "N")
            row["id"] = len(t) + 1
            t.append(row)
            self.lastrowid = row["id"]
        elif s.startswith("update call_history set is_deleted = 'y'"):
            for r in t:
                if r["xml_cdr_uuid"] == args[0]:
                    r["is_deleted"] = "Y"
        elif s.startswith("update call_history set"):
            cols = re.findall(r"`([^`]+)` = %s", sql)
            for r in t:
                if r["xml_cdr_uuid"] == args[-1]:
                    r.update(dict(zip(cols, args[:-1])))
        else:
            self.rows = []

    def fetchone(self):
        return (self.rows or [None])[0]

    def fetchall(self):
        return self.rows or []


class Conn:
    def __init__(self):
        self.table = []

    def cursor(self):
        return Cur(self)

    def close(self):
        pass


def run(ingest, order):
    """Feed files one per run, in order, like the 10 s timer would."""
    spec = importlib.util.spec_from_file_location("ingest_%d" % id(order), ingest)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    for f in FILES.values():
        leg = m.parse(os.path.join(FIX, f))
        tenant = "mcm_" + (leg["domain_name"] or "none").split(".")[0]
        ACCOUNTS.add((leg["accountcode"] or "domain-only-" + tenant, tenant))
    work = tempfile.mkdtemp()
    m.CDR_DIR = work
    m.DONE_DIR = os.path.join(work, "processed")
    m.SKIP_DIR = os.path.join(work, "skipped")
    conn = Conn()
    m.load_env = lambda p: {}
    m.connect = lambda env, db=None: conn
    m.load_routing_prefixes = lambda c: None
    m.column_widths = lambda c, db: {}
    m.ensure_call_history_columns = lambda c, db: None
    m.push_call_update = lambda *a, **k: None
    m.missed_call_alert = lambda *a, **k: None
    m.note_failure = lambda p: 99
    argv = sys.argv
    sys.argv = ["cdr-ingest", "--apply"]
    try:
        for u in order:
            shutil.copy(os.path.join(FIX, FILES[u]), work)
            m.main()
    finally:
        sys.argv = argv
        shutil.rmtree(work)
    return {r["xml_cdr_uuid"]: r for r in conn.table}


fails = []


def check(name, cond):
    print(("ok   " if cond else "FAIL ") + name)
    if not cond:
        fails.append(name)


orig = os.path.join(os.path.dirname(os.path.abspath(INGEST)), "cdr-ingest.orig.py")
before = run(orig, [B, A]) if os.path.exists(orig) else None
if before is not None:
    check("before: receiving leg B is visible (the bug)", before[B]["is_deleted"] == "N")

for label, order in (("B then A (live order)", [B, A]), ("A then B", [A, B])):
    rows = run(INGEST, order)
    check(label + ": two rows stored", set(rows) == {A, B})
    check(label + ": caller row visible", rows[A]["is_deleted"] == "N")
    check(label + ": caller row says 6670 -> 1000",
          (rows[A]["extension"], rows[A]["destination_number"]) == ("6670", "1000"))
    check(label + ": token leg hidden", rows[B]["is_deleted"] == "Y")

rows = run(INGEST, [CAMP])
check("campaign ring attempt hidden", rows[CAMP]["is_deleted"] == "Y")

for label, order in (("outbound user then carrier", [OUT_USER, OUT_CARR]),
                     ("outbound carrier then user", [OUT_CARR, OUT_USER])):
    rows = run(INGEST, order)
    visible = [r for r in rows.values() if r["is_deleted"] == "N"]
    check(label + ": one visible row", len(visible) == 1)
    check(label + ": shows the dialled number, not a token",
          visible and visible[0]["display_caller_number"] == "919594799501")
    if before is not None:
        old = run(orig, order)
        same = {k: {c: v for c, v in r.items() if c != "id"} for k, r in old.items()} == \
               {k: {c: v for c, v in r.items() if c != "id"} for k, r in rows.items()}
        check(label + ": identical to unpatched writer", same)

print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
