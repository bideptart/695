#!/usr/bin/env python3
"""Feed a synthetic FreeSWITCH CDR through the LIVE /opt/cdr-ingest.py.

Read-only: it imports the running file and calls parse() on a file written to
/tmp, never touching the real CDR directory or any database."""
import importlib.util, json, os, sys, tempfile

spec = importlib.util.spec_from_file_location("cdr_live", "/opt/cdr-ingest.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

fail = 0
def ok(c, msg):
    global fail
    print(("PASS  " if c else "FAIL  ") + msg)
    if not c: fail += 1

def cdr(extra_vars):
    base = {
        "uuid": "zz-test-uuid-0001", "sip_call_id": "zz-callid-0001", "direction": "inbound",
        "caller_id_number": "441234567890", "destination_number": "7001", "context": "public",
        "start_epoch": "1800000000", "answer_epoch": "1800000001", "end_epoch": "1800000100",
        "start_stamp": "2026-09-09 07:00:00", "answer_stamp": "2026-09-09 07:00:01",
        "end_stamp": "2026-09-09 07:01:40", "duration": "100", "billsec": "99",
        "hangup_cause": "NORMAL_CLEARING", "domain_name": "acme.example.com",
        "accountcode": "acme.example.com",
    }
    base.update(extra_vars)
    body = "".join("<%s>%s</%s>" % (k, v, k) for k, v in base.items())
    path = os.path.join(tempfile.mkdtemp(), "zz.cdr.xml")
    open(path, "w").write("<?xml version='1.0'?><cdr><variables>%s</variables></cdr>" % body)
    return path

# an ordinary call
row = m.parse(cdr({}))
ok(row["call_flow"] is None, "ordinary call: no routing record")
ok("call_flow" in row, "ordinary call: the column is present on the row (no KeyError on insert)")

# a queue call routed with skills, widened once, one priority hold
row = m.parse(cdr({
    "cc_queue_call": "true", "cc_queue_id": "6a6c9063cbd65b771cae87e5", "cc_queue_name": "Billing",
    "cc_queue_joined_epoch": "1800000001", "cc_bridge_answer_epoch": "1800000031",
    "cc_agent": "1001", "cc_agent_bridged": "true",
    "cc_route_polls": "9", "cc_route_round": "2", "cc_route_rounds": "3",
    "cc_route_skills": "Accounting", "cc_route_caller_skill": "Spanish", "cc_route_bar": "1",
    "cc_route_dropped": "false", "cc_route_waived": "false", "cc_route_held": "2",
    "cc_route_priority": "8",
    "cc_route_reason": "Round 2 of 3: Ringing 3 together: 1001, 1002, 1004. (needs Accounting)",
}))
rec = json.loads(row["call_flow"])
ok(rec["round"] == 2 and rec["rounds"] == 3, "queue call: round 2 of 3")
ok(rec["skills"] == ["Accounting"] and rec["caller"] == ["Spanish"], "queue call: skills and the caller's choice")
ok(rec["bar"] == 1 and rec["held"] == 2 and rec["priority"] == 8 and rec["polls"] == 9, "queue call: bar, holds, priority, polls")
ok(rec["reason"].startswith("Round 2 of 3"), "queue call: the reason travels")
ok(row["forward_type"] == "QUEUE" and row["waitsec"] == "30" and row["is_missed"] == 0,
   "queue call: existing attribution still right (wait %s, missed %s)" % (row["waitsec"], row["is_missed"]))
ok(len(row["call_flow"]) < 500, "record is small enough for a text column (%d bytes)" % len(row["call_flow"]))

# a queue call from before the stamps existed
row = m.parse(cdr({"cc_queue_call": "true", "cc_queue_id": "6a6c9063cbd65b771cae87e5",
                   "cc_queue_joined_epoch": "1800000001", "cc_agent_bridged": "false"}))
ok(row["call_flow"] is None, "older queue call: no record, and no error")
ok(row["forward_type"] == "QUEUE" and row["is_missed"] == 1, "older queue call: still attributed and counted as abandoned")

ok("call_flow" in m.COLS and "call_flow" in m.MERGE_COLS, "column is written on insert and carried through a merge")
print("FAILURES: %d" % fail if fail else "ALL PASS")
sys.exit(1 if fail else 0)
