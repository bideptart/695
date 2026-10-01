#!/usr/bin/env python3
"""LOAD dialplan_service.py for real, with heavy deps stubbed - the python
mirror of scripts/module-load-gate.cjs.

`python3 -m py_compile` proves the file PARSES. It cannot catch a NameError
that only fires when the module body actually RUNS: a name used before its
own def/assignment, a typo'd top-level name, a sibling import that resolves
to nothing at runtime. This gate imports the module for real, in a throwaway
process, with `pymysql` (the one pip package the router crosses into)
stubbed so no MySQL server is needed. Every sibling file beside it -
routing_options, group_mailbox, the two c12 modules, queue_media,
channel_limit, person_endpoints, toll_fraud, consent_notice,
voicemail_inbox, call_waiting, mwi - is loaded for real, because that is the
code this release patches and the code that can be wrong.

USAGE
  python3 scripts/python-module-load-gate.py <replica-root> --service fs-xml-api
  python3 scripts/python-module-load-gate.py <replica-root> --service fs-xml-api --control

<replica-root> holds dialplan_service.py directly (the fs-xml-api install
root, e.g. /opt/fs-xml-api-1.2.5 or a local replica of it). --control plants
a NameError in a scratch COPY of the replica and requires the gate to catch
it - a gate that cannot fail proves nothing.

Contacts no host, listens on no port. --control writes only under its own
mkdtemp scratch directory, removed before exit.
"""
import argparse
import importlib.util
import os
import py_compile
import shutil
import sys
import tempfile
import types

SERVICE_ENTRY = {"fs-xml-api": "dialplan_service.py"}


def install_pymysql_stub():
    """Answers `import pymysql` / `pymysql.connect` / `pymysql.cursors.DictCursor`
    with a permissive fake - no network, no database - same boundary rule as
    module-load-gate.cjs: stub the pip package, load everything inside the
    service's own tree for real."""
    class DictCursor:
        pass

    class _FakeCursor:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def execute(self, *a, **k):
            pass

        def fetchone(self):
            return None

        def fetchall(self):
            return []

        def close(self):
            pass

    class _FakeConn:
        def cursor(self, *a, **k):
            return _FakeCursor()

        def close(self):
            pass

        def commit(self):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    class MySQLError(Exception):
        pass

    cursors = types.ModuleType("pymysql.cursors")
    cursors.DictCursor = DictCursor
    err = types.ModuleType("pymysql.err")
    err.MySQLError = MySQLError

    stub = types.ModuleType("pymysql")
    stub.connect = lambda *a, **k: _FakeConn()
    stub.cursors = cursors
    stub.err = err
    stub.MySQLError = MySQLError

    sys.modules["pymysql"] = stub
    sys.modules["pymysql.cursors"] = cursors
    sys.modules["pymysql.err"] = err


def load(root, service):
    entry = SERVICE_ENTRY.get(service)
    if not entry:
        print("REFUSED: unknown --service %s (known: %s)" % (service, ", ".join(SERVICE_ENTRY)))
        return 1
    path = os.path.join(root, entry)
    if not os.path.isfile(path):
        print("REFUSED: %s not found under %s" % (entry, root))
        return 1

    install_pymysql_stub()
    # So the router's own `from routing_options import ...` etc. resolve
    # against the sibling files beside it, not against anything on the path.
    sys.path.insert(0, root)

    name = os.path.splitext(entry)[0]
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except Exception as exc:  # the gate: ANY throw at load is a failure
        print("LOAD FAILED: %s: %s" % (type(exc).__name__, exc))
        return 1
    finally:
        sys.path.pop(0)

    print("loaded %s  OK  (%d top-level names bound)" % (path, len(dir(module))))
    return 0


def plant_control(root):
    """A fault py_compile cannot see: a name referenced before it exists, at
    module scope. Valid syntax, so it PARSES; NameError only when it RUNS."""
    target = os.path.join(root, "dialplan_service.py")
    with open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    anchor = 'LISTEN_ADDR = os.environ.get("HTTP_LISTEN_ADDR", "localhost:9000")'
    if src.count(anchor) != 1:
        raise SystemExit("REFUSED: control anchor found %d times, expected 1" % src.count(anchor))
    planted = "_MCM_GATE_CONTROL = _mcm_gate_control_undefined_name  # planted by --control\n" + anchor
    src = src.replace(anchor, planted, 1)
    with open(target, "w", encoding="utf-8") as fh:
        fh.write(src)


def run_control(root, service):
    scratch = tempfile.mkdtemp(prefix="fsxml-gate-control-")
    try:
        for name in os.listdir(root):
            src = os.path.join(root, name)
            if os.path.isfile(src):
                shutil.copy2(src, os.path.join(scratch, name))
        plant_control(scratch)

        target = os.path.join(scratch, "dialplan_service.py")
        try:
            py_compile.compile(target, cfile=os.path.join(scratch, "x.pyc"), doraise=True)
            print("node --check equivalent (py_compile) on the planted file: exit 0 (it parses)")
        except py_compile.PyCompileError as exc:
            print("py_compile unexpectedly failed on the planted file: %s" % exc)
            return 1

        rc = load(scratch, service)
        if rc == 0:
            print("CONTROL FAILED TO FAIL: the gate did not catch the planted NameError")
            return 1
        print("CONTROL OK: the gate caught the planted fault that py_compile alone would not have")
        return 0
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("root")
    ap.add_argument("--service", default="fs-xml-api")
    ap.add_argument("--control", action="store_true")
    args = ap.parse_args(argv)
    root = os.path.abspath(args.root)

    if args.control:
        return run_control(root, args.service)
    return load(root, args.service)


if __name__ == "__main__":
    raise SystemExit(main())
