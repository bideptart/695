#!/usr/bin/env python3
"""Old loader vs round-4 loader on COPIES of real processed CDRs (read-only).

    python3 -I compare_real_cdrs.py <patched dir> <unpatched dir> <dir of copied *.cdr.xml>

Prints how many parks each loader finds and which legs differ (first 8
characters of the leg id only; no numbers, names or tenants are printed).
Nothing is written anywhere.
"""
import glob
import importlib.util
import os
import sys


def load(directory, tag):
    sys.path.insert(0, directory)
    sys.modules.pop("cdr_park", None)
    try:
        spec = importlib.util.spec_from_file_location(f"cdr_ingest_{tag}", os.path.join(directory, "cdr-ingest.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    finally:
        sys.path.remove(directory)


def main():
    new, old = load(sys.argv[1], "new"), load(sys.argv[2], "old")
    files = sorted(glob.glob(os.path.join(sys.argv[3], "*.cdr.xml")))
    totals = {"new": [0, 0], "old": [0, 0]}
    changed = []
    for path in files:
        out = {}
        for tag, ingest in (("new", new), ("old", old)):
            try:
                row = ingest.parse(path)
            except Exception:
                row = None
            facts = (row or {}).get("_park")
            events = [(e["slot"], e["outcome"], e["seconds"]) for e in (facts or {}).get("events", [])]
            out[tag] = events
            if events:
                totals[tag][0] += 1
                totals[tag][1] += len(events)
        if out["new"] != out["old"]:
            changed.append((os.path.basename(path).replace("a_", "")[:8], out["old"], out["new"]))
    print(f"CDR copies read: {len(files)}")
    print(f"old loader: {totals['old'][0]} parked legs, {totals['old'][1]} park events")
    print(f"new loader: {totals['new'][0]} parked legs, {totals['new'][1]} park events")
    for leg, before, after in changed:
        print(f"  differs {leg}...: old {before} -> new {after}")
    lost = [c for c in changed if len(c[2]) < len(c[1])]
    if lost:
        print(f"LOST BY THE NEW LOADER: {len(lost)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
