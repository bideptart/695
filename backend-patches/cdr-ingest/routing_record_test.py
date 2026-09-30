import importlib.util, json, sys, types
sys.modules.setdefault("pymysql", types.SimpleNamespace(cursors=types.SimpleNamespace(DictCursor=object), connect=lambda *a, **k: None))
sys.modules.setdefault("pymysql.cursors", types.SimpleNamespace(DictCursor=object))
spec = importlib.util.spec_from_file_location("cdr", "cdr-ingest.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
fail = 0
def ok(c, msg):
    global fail
    print(("PASS  " if c else "FAIL  ") + msg); fail += 0 if c else 1
g = lambda d: (lambda k: d.get(k))
ok(m.routing_fields(g({})) == {}, "ordinary call: nothing")
ok(m.routing_fields(g({"cc_queue_call": "true"})) == {}, "queue call without stamps (old script): nothing")
v = {"cc_queue_call": "true", "cc_route_polls": "7", "cc_route_round": "2", "cc_route_rounds": "3", "cc_route_skills": "Accounting|Billing",
     "cc_route_caller_skill": "Spanish", "cc_route_bar": "3", "cc_route_dropped": "false", "cc_route_waived": "false", "cc_route_held": "1",
     "cc_route_priority": "8", "cc_route_reason": "Round 2 of 3: Trying one at a time"}
rec = json.loads(m.routing_fields(g(v))["call_flow"])
ok(rec == {"round": 2, "rounds": 3, "skills": ["Accounting", "Billing"], "caller": ["Spanish"], "bar": 3, "dropped": False, "waived": False, "held": 1, "polls": 7, "priority": 8, "reason": "Round 2 of 3: Trying one at a time"}, "full record: %s" % rec)
ok("call_flow" in m.COLS and "call_flow" in m.MERGE_COLS, "column in COLS and MERGE_COLS")
ok(m.COLS.index("call_flow") == len(m.COLS) - 1, "column appended last")
print("FAILURES: %d" % fail if fail else "ALL PASS"); sys.exit(1 if fail else 0)
