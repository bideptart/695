#!/usr/bin/env python3
"""Loader tests with synthetic CDR XML (round 4).

    python3 -I test_loader.py <patched dir> <unpatched dir>

Each dir holds cdr_park.py and cdr-ingest.py. Each case is a CDR of the PARKED
leg written the way FreeSWITCH writes it (one <transfer_history> element per
transfer, URL-encoded values in <variables>, raw values in <callflow>). The
patched loader must find what is listed; the unpatched one is run too and
printed, so the difference is visible. All values are made up.
"""
import importlib.util
import os
import sys
import tempfile
import urllib.parse

PATCHED, ORIGINAL = sys.argv[1], sys.argv[2]


def load(directory, tag):
    sys.path.insert(0, directory)
    try:
        for name in ("cdr_park",):
            sys.modules.pop(name, None)
        spec = importlib.util.spec_from_file_location(f"cdr_ingest_{tag}", os.path.join(directory, "cdr-ingest.py"))
        ingest = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(ingest)
        return ingest
    finally:
        sys.path.remove(directory)


NEW = load(PATCHED, "new")
OLD = load(ORIGINAL, "old")

LEG = "11111111-2222-4333-8444-555555555555"
ORIG = "99999999-8888-4777-8666-555555555555"
PICK = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
EARLY = "cccccccc-dddd-4eee-8fff-000000000000"
LOT = "park-t1.example.test"
T = 1791640000


def cdr(variables, transfers=(), sources=(), destinations=("+15550100001",)):
    enc = lambda v: urllib.parse.quote(str(v), safe="")
    var = "".join(f"<{k}>{enc(v)}</{k}>" for k, v in variables.items())
    var += "".join(f"<transfer_history>{enc(t)}</transfer_history>" for t in transfers)
    var += "".join(f"<transfer_source>{enc(t)}</transfer_source>" for t in sources[:1])
    flows = ""
    for i, dest in enumerate(destinations):
        src = f"<transfer_source>{sources[i]}</transfer_source>" if i < len(sources) else ""
        flows += (f'<callflow dialplan="XML" unique-id="{LEG}"><caller_profile>'
                  f"<destination_number>{dest}</destination_number>{src}</caller_profile></callflow>")
    return f'<?xml version="1.0"?>\n<cdr core-uuid="x"><variables>{var}</variables>{flows}</cdr>'


BASE = {"uuid": LEG, "direction": "outbound", "domain_name": "t1.example.test", "accountcode": "acct",
        "start_epoch": T - 30, "end_epoch": T + 100, "caller_id_number": "+15550100001"}


def park_item(epoch, slot):
    return f"{epoch}:{LEG}:bl_xfer:valet_park:{LOT} {slot}/xfer/inline"


def bridge_item(epoch, other):
    return f"{epoch}:{LEG}:uuid_br:{other}"


CASES = [
    ("park after an earlier bridge (the 10 Oct miss)",
     cdr({**BASE, "park_log": f"{T}:72:1000", "park_origin_leg": ORIG, "last_app": "bridge"},
         transfers=[bridge_item(T - 20, EARLY), park_item(T, 72), bridge_item(T + 40, PICK)],
         sources=[bridge_item(T - 20, EARLY), park_item(T, 72), bridge_item(T + 40, PICK)]),
     [("72", "1000", "picked_up", 40, PICK)]),
    ("re-park: park, pickup, park again, pickup",
     cdr({**BASE, "park_log": f"{T}:71:1000|{T + 50}:73:5806", "park_origin_leg": ORIG},
         transfers=[park_item(T, 71), bridge_item(T + 20, PICK), park_item(T + 50, 73), bridge_item(T + 80, EARLY)]),
     [("71", "1000", "picked_up", 20, PICK), ("73", "5806", "picked_up", 30, EARLY)]),
    ("console park then pickup (regression: same as before)",
     cdr({**BASE, "park_log": f"{T}:71:1000", "park_origin_leg": ORIG},
         transfers=[park_item(T, 71), bridge_item(T + 15, PICK)],
         # as on a real CDR: <variables> holds the latest transfer_source, <callflow> each one
         sources=[bridge_item(T + 15, PICK), park_item(T, 71)]),
     [("71", "1000", "picked_up", 15, PICK)]),
    ("*70 dialled, with facts (option A), caller hung up in the slot",
     cdr({**BASE, "direction": "inbound", "park_log": f"|{T}:auto:1000", "park_parked_by": "1000",
          "valet_lot_extension": "71", "last_app": "valet_park"}, destinations=("*70",)),
     [("71", "1000", "abandoned", 100, None)]),
    ("*70 by blind transfer after a bridge, with facts, picked up",
     cdr({**BASE, "park_log": f"|{T + 1}:auto:5806", "park_parked_by": "5806", "valet_lot_extension": "74"},
         transfers=[bridge_item(T - 60, EARLY), f"{T}:{LEG}:bl_xfer:*70/XML/transfer", bridge_item(T + 31, PICK)],
         destinations=("+15550100001", "*70")),
     [("74", "5806", "picked_up", 30, PICK)]),
    ("plain *70 without facts: nobody known, nothing recorded",
     cdr({**BASE, "valet_lot_extension": "71", "last_app": "valet_park"}, destinations=("*70",)),
     None),
    ("a *71 pickup leg is never a park",
     cdr({**BASE, "park_log": f"{T}:71:1000"}, transfers=[park_item(T, 71)], destinations=("*71",)),
     None),
]


def events(ingest, path):
    row = ingest.parse(path)
    facts = row.get("_park") if row else None
    if not facts:
        return None
    return [(e["slot"], e["parked_by"], e["outcome"], e["seconds"], e["picked_up_leg"]) for e in facts["events"]]


def main():
    passed, failed = 0, 0
    with tempfile.TemporaryDirectory() as tmp:
        for i, (name, xml, want) in enumerate(CASES):
            path = os.path.join(tmp, f"{LEG}-{i}.cdr.xml")
            with open(path, "w") as fh:
                fh.write(xml)
            got, before = events(NEW, path), events(OLD, path)
            ok = got == want
            passed += ok
            failed += not ok
            print(f"{'ok  ' if ok else 'FAIL'} {name}\n       new: {got}\n       old: {before}" + ("" if ok else f"\n      want: {want}"))
        # field() keeps returning the first element for every other caller
        path = os.path.join(tmp, "first.cdr.xml")
        with open(path, "w") as fh:
            fh.write(CASES[0][1])
        import xml.etree.ElementTree as ET
        root = ET.parse(path).getroot()
        first = NEW.field(root, "transfer_history")
        ok = first == OLD.field(root, "transfer_history") and len(NEW.fields(root, "transfer_history")) == 3
        passed += ok
        failed += not ok
        print(f"{'ok  ' if ok else 'FAIL'} field() unchanged (first element); fields() returns all 3")
        # an old-style caller of park_facts(g) still works (no second accessor)
        g = lambda n: NEW.field(root, n)
        facts = NEW.cdr_park.park_facts(g)
        ok = facts is None  # first element is a bridge, so without `ga` it is missed, exactly as before
        passed += ok
        failed += not ok
        print(f"{'ok  ' if ok else 'FAIL'} park_facts(g) without the accessor behaves as before")
    print(f"{passed}/{passed + failed} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
