#!/usr/bin/env python3
"""Turn a file of company UUIDs (one per line) into the card-block list JSON.

    python3 build_list.py uuids.txt --expect 24 > card-blocked-companies.json

Refuses on anything that is not a UUID, on duplicates, and on a count that
differs from --expect.
"""
import argparse
import json
import re
import sys

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source")
    parser.add_argument("--expect", type=int, required=True)
    parser.add_argument("--note", default="")
    args = parser.parse_args()
    seen = []
    with open(args.source, encoding="utf-8") as handle:
        for number, raw in enumerate(handle, 1):
            line = raw.strip().lower()
            if not line or line.startswith("#"):
                continue
            if not UUID.match(line):
                sys.exit("REFUSING: line %d is not a UUID: %r" % (number, raw.strip()))
            if line in seen:
                sys.exit("REFUSING: duplicate on line %d" % number)
            seen.append(line)
    if len(seen) != args.expect:
        sys.exit("REFUSING: %d UUIDs, expected %d" % (len(seen), args.expect))
    out = {"company_uuids": seen}
    if args.note:
        out["note"] = args.note
    json.dump(out, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
