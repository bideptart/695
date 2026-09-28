"""The meter and the router's credit gate must read every dialled number the same way.

The router rule lives in dialplan-router router/admission.py (branch
build/intl-credit-block-20260924 @ d51467d): gate_dial_digits() + gate_number(),
falling back to meter_normalise() = this meter's normalise(). The meter carries
a verbatim copy. These tests prove the copy is the same code (AST), give the
same answer on a shared vector, and on 20,000 random strings.
"""
import ast
import importlib.util
import json
import os
import pathlib
import random
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
ROUTER_REPO = pathlib.Path(os.environ.get("ROUTER_REPO", "/home/ucaas/UCAAS/mcm-repos/dialplan-router"))
ROUTER_COMMIT = "d51467d"
VECTOR = json.loads((ROOT / "tests" / "fixtures" / "dial-vector.json").read_text())
SHARED = ("GATE_MIN_E164_DIGITS", "gate_dial_digits", "gate_number")


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def router_source(tmp_path_factory):
    proc = subprocess.run(["git", "-C", str(ROUTER_REPO), "show", f"{ROUTER_COMMIT}:router/admission.py"],
                          capture_output=True, text=True)
    if proc.returncode != 0:
        if os.environ.get("PA4_ALLOW_SKIP") == "1":
            pytest.skip(f"router repo not available: {proc.stderr}")
        pytest.fail(f"router source at {ROUTER_COMMIT} not readable from {ROUTER_REPO}: {proc.stderr}",
                    pytrace=False)
    return proc.stdout


@pytest.fixture(scope="module")
def router(router_source, tmp_path_factory):
    path = tmp_path_factory.mktemp("router") / "admission.py"
    path.write_text(router_source)
    return _load("router_admission", path)


@pytest.fixture(scope="module", params=["repo meter", "live patch"])
def meter(request, tmp_path_factory):
    d = tmp_path_factory.mktemp("meter")
    evidence = subprocess.run(["git", "-C", str(ROOT), "show", "a6f710d:usage_rating_evidence.py"],
                              capture_output=True, text=True, check=True).stdout
    (d / "usage_rating_evidence.py").write_text(evidence)
    import sys
    sys.path.insert(0, str(d))
    sys.path.insert(0, str(ROOT))
    path = ROOT / "usage-meter.py" if request.param == "repo meter" \
        else ROOT / "patches" / "meter-dial-normalise" / "usage-meter.py"
    return _load(f"meter_{request.param.replace(' ', '_')}", path)


def _defs(source):
    out = {}
    for node in ast.parse(source).body:
        if isinstance(node, ast.FunctionDef):
            out[node.name] = node
        elif isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
            out[node.targets[0].id] = node
    return out


def _body(fn):
    body = fn.body[1:] if isinstance(fn.body[0], ast.Expr) and isinstance(fn.body[0].value, ast.Constant) \
        else fn.body
    return [ast.dump(n) for n in body]


@pytest.mark.parametrize("path", ["usage-meter.py", "patches/meter-dial-normalise/usage-meter.py"])
def test_the_copied_rule_is_the_routers_code(router_source, path):
    mine, theirs = _defs((ROOT / path).read_text()), _defs(router_source)
    for name in SHARED:
        assert ast.dump(mine[name]) == ast.dump(theirs[name]), f"{name} differs from the router @ {ROUTER_COMMIT}"
    # The fallback: the router's meter_normalise() is this meter's normalise().
    assert _body(mine["normalise"]) == _body(theirs["meter_normalise"])


def test_control_the_ast_check_can_fail(router_source):
    altered = router_source.replace("GATE_MIN_E164_DIGITS = 7", "GATE_MIN_E164_DIGITS = 8")
    mine = _defs((ROOT / "usage-meter.py").read_text())
    assert ast.dump(mine["GATE_MIN_E164_DIGITS"]) != ast.dump(_defs(altered)["GATE_MIN_E164_DIGITS"])


@pytest.mark.parametrize("case", VECTOR, ids=[c["note"] for c in VECTOR])
def test_shared_vector(meter, router, case):
    assert meter.carrier_number(case["dial"]) == case["expect"]
    assert router.gate_number(case["dial"]) == case["expect"]


def test_the_two_reported_blind_spots_by_hand(meter):
    assert meter.normalise("\\919876543210") is None, "control: the old reading misses it"
    assert meter.carrier_number("\\919876543210") == "919876543210"
    assert meter.normalise("003545551234") == "13545551234", "control: the old reading adds a 1"
    assert meter.carrier_number("003545551234") == "3545551234"
    for token in ("dd82b70b-4c1e-4a55-9c1e-777016a99368", "777016a99368abc"):
        assert meter.carrier_number(token) == meter.normalise(token)


def test_twenty_thousand_random_strings_agree(meter, router):
    rnd = random.Random(20260924)
    alphabet = list("0123456789" * 4) + list("+ -().#*;\\/,") + ["​", "‎", "１", "٣",
                                                                   "a", "F", "x", "́", "\U0001F1FA"]
    for _ in range(20000):
        s = "".join(rnd.choice(alphabet) for _ in range(rnd.randint(0, 18)))
        for prefix in ("", "00", "011", "+"):
            assert meter.carrier_number(prefix + s) == router.gate_number(prefix + s), repr(prefix + s)
