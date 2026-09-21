"""Lift named functions and constants out of the router and run them.

The switch has no source repository and no import surface: dialplan_service.py
opens a database and starts an HTTP server at import time. So the tests run the
REAL function bodies, parsed out of the real file with `ast`, rather than a copy
of them typed into a test. A copy is a second opinion, not a proof.
"""

import ast
import os

HERE = os.path.dirname(os.path.abspath(__file__))
PACKAGE = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(PACKAGE)))

# THIS package's own copy of the live bytes, not C10's. C10's copy is the
# 20 September file (md5 390acb43…) and the live router moved on at 14:02 UTC on
# 21 September when another session applied three unrelated patches. Reading
# another lane's `live/` would have meant testing against a file that is no
# longer on the switch.
LIVE_ROUTER = os.path.join(PACKAGE, "live", "dialplan_service.py")


def live_source():
    with open(LIVE_ROUTER, "r", encoding="utf-8") as handle:
        return handle.read()


def lift(source, names, namespace=None):
    """Execute just the named top-level defs/assignments in `namespace`.

    Order is the file's own, so a helper defined above its caller is defined
    first here too. A name that is not in the file is an error, never a skip.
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
        raise AssertionError("not in the router: %s" % ", ".join(missing))

    module = ast.Module(body=picked, type_ignores=[])
    ast.fix_missing_locations(module)
    space = namespace if namespace is not None else {}
    exec(compile(module, "<router>", "exec"), space)
    return space


def function_source(source, name):
    """The exact text of one top-level function, for a byte comparison."""
    tree = ast.parse(source)
    lines = source.split("\n")
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return "\n".join(lines[node.lineno - 1:node.end_lineno])
    raise AssertionError("no function %s in this source" % name)


def resolver_namespace(source):
    """`resolve_policy_node` and the two helpers it needs, ready to call."""
    return lift(source, ["_as_object", "_rule_flags", "resolve_policy_node"])


def edit1_only(source):
    """The live file with ONLY the resolver correction applied.

    The parity driver uses this rather than the whole stack: the resolver edit's
    anchor and body are identical with or without C10/C4/C13, and
    test_switch_policy_parity.py asserts that the fully stacked function is
    byte-identical to this one, so the shortcut cannot hide a difference.
    """
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        "c14patch", os.path.join(PACKAGE, "patch_switch_policy_parity.py"))
    patcher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(patcher)
    for name, old, new in patcher.EDITS:
        if name == "a lock asserts no value":
            assert source.count(old) == 1, "the resolver anchor is not unique"
            return source.replace(old, new, 1)
    raise AssertionError("the resolver edit is no longer in EDITS")
