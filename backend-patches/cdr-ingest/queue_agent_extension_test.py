#!/usr/bin/env python3
"""Replay real CDR pairs through merge_fields() and check who the call is filed against.

CC-1 part 3. Two assertions, one of which is the control:

  THE FIX      For every bridged QUEUE pair, the merged row's `extension` must be
               the agent the CDR itself names (`agent_extension` / `cc_agent`),
               not the caller's number.

  THE CONTROL  For every pair that is NOT a queue call, the merged row must be
               byte-for-byte what the UNPATCHED merge produced. A fix that also
               moves direct calls, campaign calls or conferences has broken
               something; a test that only checks queue calls would not notice.

A third, weaker check runs first and fails the whole test if it does not hold:
the fixture directory must actually contain queue pairs. A green run over zero
queue calls proves nothing, which is the failure mode this exists to stop.

USAGE

    python3 queue_agent_extension_test.py <before.py> <after.py> <dir of *.cdr.xml>

  before.py  an UNPATCHED copy of cdr-ingest.py
  after.py   the same file with patch_queue_agent_extension.py applied
  dir        a directory of processed CDR files (on 181:
             /opt/call-recordings/cdr/processed)

Reads only. Touches no database - `pymysql` is stubbed out before import, so
this can run anywhere, including off the server.
"""

import importlib.util
import os
import re
import sys
import types
import urllib.parse


def load(path, name):
    """Import a copy of cdr-ingest.py without letting it reach a database."""
    if "pymysql" not in sys.modules:
        stub = types.ModuleType("pymysql")
        stub.cursors = types.SimpleNamespace(DictCursor=object)

        def _refuse(*_a, **_k):
            raise RuntimeError("this test must not open a database connection")

        stub.connect = _refuse
        sys.modules["pymysql"] = stub
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def cdr_value(text, key):
    found = re.search(r"<%s>([^<]*)</%s>" % (key, key), text)
    return urllib.parse.unquote(found.group(1)).strip() if found else ""


def pairs(module, directory):
    """Every (carrier, user) pair the ingest itself would merge, plus the raw
    text of the leg that names the agent."""
    legs = {}
    raw = {}
    for name in sorted(os.listdir(directory)):
        if not name.endswith(".cdr.xml"):
            continue
        path = os.path.join(directory, name)
        try:
            row = module.parse(path)
        except Exception:
            continue
        if not row:
            continue
        legs[row["xml_cdr_uuid"]] = row
        raw[row["xml_cdr_uuid"]] = open(path, encoding="utf-8", errors="replace").read()
    out = []
    seen = set()
    for uuid, row in legs.items():
        partner = row.get("_correlation_uuid") or row.get("bridge_uuid") or ""
        other = legs.get(partner)
        if not other or uuid in seen or partner in seen:
            continue
        # The partnership has to be MUTUAL. Over a whole archive a transferred
        # or re-queued call leaves legs whose correlation points onward rather
        # than back, and pairing those produces a merge of two different calls
        # - which then "fails" a test that was itself wrong. cdr-ingest merges
        # only a pair that agrees it is a pair, and so does this.
        back = other.get("_correlation_uuid") or other.get("bridge_uuid") or ""
        if back != uuid:
            continue
        roles = {module.leg_role(row): row, module.leg_role(other): other}
        if set(roles) != {"carrier", "user"}:
            continue
        seen.add(uuid)
        seen.add(partner)
        out.append((roles["carrier"], roles["user"], {uuid: raw[uuid], partner: raw[partner]}))
    return out


def main():
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    before = load(sys.argv[1], "cdr_before")
    after = load(sys.argv[2], "cdr_after")
    directory = sys.argv[3]

    queue_checked = queue_fixed = queue_failed = 0
    other_checked = other_moved = 0
    failures = []

    for carrier, user, raw in pairs(after, directory):
        was = before.merge_fields(dict(carrier), dict(user))
        now = after.merge_fields(dict(carrier), dict(user))
        queued = (carrier if str(carrier.get("forward_type")) == "QUEUE"
                  else (user if str(user.get("forward_type")) == "QUEUE" else None))
        if queued is not None:
            queue_checked += 1
            # The truth comes from the leg that ENTERED THE QUEUE, read straight
            # out of its own XML. Not from both legs concatenated: on a call
            # that rang several agents the two files can name different ones,
            # and the queue's own leg is the one that says who picked up.
            text = raw.get(queued["xml_cdr_uuid"], "")
            truth = (cdr_value(text, "cc_agent") or cdr_value(text, "agent_extension")).replace("_web", "")
            if not re.match(r"^\d{2,7}$", truth):
                continue  # the CDR names no agent, so there is nothing to require
            if str(now.get("extension") or "") == truth:
                if str(was.get("extension") or "") != truth:
                    queue_fixed += 1
            else:
                queue_failed += 1
                failures.append("QUEUE %s: expected extension %s, merge gave %r (was %r)"
                                % (carrier["xml_cdr_uuid"][:8], truth,
                                   now.get("extension"), was.get("extension")))
        else:
            other_checked += 1
            if was != now:
                other_moved += 1
                changed = [k for k in now if was.get(k) != now.get(k)]
                failures.append("NON-QUEUE %s changed: %s"
                                % (carrier["xml_cdr_uuid"][:8], ", ".join(changed)))

    print("queue pairs checked          : %d" % queue_checked)
    print("  newly attributed to the agent: %d" % queue_fixed)
    print("  still wrong                  : %d" % queue_failed)
    print("non-queue pairs checked      : %d   (control)" % other_checked)
    print("  changed by the patch         : %d   (must be 0)" % other_moved)

    ok = True
    if queue_checked == 0:
        print("\nFAIL: no queue pairs in this fixture set, so a pass would prove nothing.")
        ok = False
    if other_checked == 0:
        print("\nFAIL: no non-queue pairs, so the control never ran.")
        ok = False
    if queue_failed or other_moved:
        ok = False
    for line in failures[:20]:
        print("  " + line)
    print("\n%s" % ("PASS" if ok else "FAIL"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
