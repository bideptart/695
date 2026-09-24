"""Lift named functions out of the PATCHED router and run them.

Same reason as c14-switch-policy-parity/tools/lift.py: dialplan_service.py
opens a database and starts an HTTP server at import time, so tests run the
REAL function bodies, parsed out of the real patched file with `ast`, rather
than a copy of them typed into a test. A copy is a second opinion, not proof.
"""

import ast
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(PACKAGE)))
PATCHER = os.path.join(PACKAGE, "patch_caller_id_policy.py")

# THIS package's own copy of the live bytes - rung 6 of the router ladder,
# read read-only from 104.194.8.181 on 24 September 2026.
LIVE_ROUTER = os.path.join(PACKAGE, "live", "dialplan_service.py")


def patched_source():
    """The live router with THIS package's own patcher applied, in a scratch
    copy. Nothing under the package or /opt is touched."""
    root = tempfile.mkdtemp(prefix="cip-lift-")
    target = os.path.join(root, "dialplan_service.py")
    import shutil
    shutil.copy2(LIVE_ROUTER, target)
    result = subprocess.run(
        [sys.executable, PATCHER, "--root", root, "--apply"],
        capture_output=True, text=True)
    if result.returncode != 0:
        raise AssertionError("patch failed:\n%s\n%s" % (result.stdout, result.stderr))
    with open(target, encoding="utf-8") as handle:
        return handle.read()


def lift(source, names, namespace=None):
    """Execute just the named top-level defs/assignments in `namespace`.

    Order is the file's own. A name not in the file is an error, never a skip.
    """
    tree = ast.parse(source)
    wanted = list(names)
    picked, found = [], set()
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in wanted:
            picked.append(node)
            found.add(node.name)
        elif isinstance(node, ast.Assign):
            targets = [t.id for t in node.targets if isinstance(t, ast.Name)]
            if any(name in wanted for name in targets):
                picked.append(node)
                found.update(name for name in targets if name in wanted)
    missing = [name for name in wanted if name not in found]
    if missing:
        raise AssertionError("not in the patched router: %s" % ", ".join(missing))

    module = ast.Module(body=picked, type_ignores=[])
    ast.fix_missing_locations(module)
    space = namespace if namespace is not None else {}
    exec(compile(module, "<router>", "exec"), space)
    return space


def policy_namespace(source, env=None, company_settings=None, owned_dids=None, logged=None):
    """The two readers, the gate and their two helpers, ready to call, with
    the router's own database/log calls stubbed:

      company_settings  {db_name: {"caller_id": {...}}} - what
                         company_section(db_name, "company_calling_permissions")
                         would return.
      owned_dids        set of numbers company_owns_did() should say yes to.
      logged            a list appended to by every log() call, (level, msg, kw).
    """
    import os as os_module
    company_settings = company_settings or {}
    owned_dids = owned_dids or set()
    logged = logged if logged is not None else []

    def fake_company_section(db_name, section):
        assert section == "company_calling_permissions"
        return company_settings.get(db_name)

    def fake_as_object(value):
        return value or {}

    def fake_company_owns_did(company_uuid, number):
        return number in owned_dids

    def fake_log(level, message, **kw):
        logged.append((level, message, kw))

    space = {
        "os": os_module,
        "company_section": fake_company_section,
        "_as_object": fake_as_object,
        "company_owns_did": fake_company_owns_did,
        "log": fake_log,
    }
    saved_environ = dict(os_module.environ)
    try:
        os_module.environ.clear()
        os_module.environ.update(saved_environ)
        if env:
            for key in ("CALLER_ID_POLICY_ENFORCE",):
                os_module.environ.pop(key, None)
            os_module.environ.update(env)
        else:
            os_module.environ.pop("CALLER_ID_POLICY_ENFORCE", None)
        lift(source, [
            "CALLER_ID_POLICY_ENFORCE", "EMERGENCY_DESTINATIONS",
            "is_emergency_destination", "hidden_caller_id_allowed",
            "office_or_group_caller_id_allowed", "caller_id_policy_gate",
        ], space)
    finally:
        os_module.environ.clear()
        os_module.environ.update(saved_environ)
    space["_logged"] = logged
    return space
