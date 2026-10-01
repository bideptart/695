"""Load the switch's dialplan service for a test, whatever it has grown since.

Every test in this folder loads `dialplan_service.py` from a path and pokes at
its functions. The live service keeps gaining sibling imports - channel_limit
with the licence work, queue_media with the queue work, person_endpoints with
the desk-phone work - and each time it did, every older test started dying on
import, against the unpatched AND the patched file. The apply scripts run those
tests as their gate, so a patch that was correct would have been refused for a
reason that had nothing to do with it. Found 21 Sep 2026 while reviewing the
voicemail-email patch.

A hand-kept stub list is how this broke, so the list is READ FROM THE TARGET:
every top-level import is tried; a sibling beside the target wins when it is
there; whatever still cannot be imported is stubbed with exactly the names the
target asks for. The apply scripts fetch only dialplan_service.py into their
work directory, so "alone in a folder" is the case that has to work.

    from _target_loader import load_target
    dps = load_target(sys.argv[1] if len(sys.argv) > 1 else "dialplan_service.py")
"""

import ast
import importlib
import importlib.util
import os
import sys
import types


def _stub_missing_imports(path):
    with open(path, encoding="utf-8") as handle:
        tree = ast.parse(handle.read())
    stubbed = []
    for node in tree.body:
        if isinstance(node, ast.Import):
            for alias in node.names:
                try:
                    importlib.import_module(alias.name)
                except Exception:
                    sys.modules[alias.name] = types.ModuleType(alias.name)
                    stubbed.append(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            try:
                importlib.import_module(node.module)
            except Exception:
                module = types.ModuleType(node.module)
                for alias in node.names:
                    setattr(module, alias.name, lambda *args, **kwargs: None)
                sys.modules[node.module] = module
                stubbed.append(node.module)
    return stubbed


def load_target(path, name="dps"):
    """Import the service at `path`, stubbing only what genuinely is not there."""
    if "pymysql" not in sys.modules:
        try:
            importlib.import_module("pymysql")
        except Exception:
            stub = types.ModuleType("pymysql")
            stub.cursors = types.ModuleType("pymysql.cursors")
            stub.cursors.DictCursor = object
            sys.modules["pymysql"] = stub
            sys.modules["pymysql.cursors"] = stub.cursors
    sys.path.insert(0, os.path.dirname(os.path.abspath(path)))
    load_target.stubbed = _stub_missing_imports(path)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


load_target.stubbed = []
