"""The /opt/usage-meter.py patch: reproducible, idempotent, and apply.sh behaves in a sandbox."""
import hashlib
import os
import pathlib
import shutil
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
PKG = ROOT / "patches" / "meter-dial-normalise"
LIVE_SHA = "bd151f57979a145199e2d21ad416e6ba62c8883bfb7a97d0d073712387b28d26"


def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


def git_show(rev, name):
    return subprocess.run(["git", "-C", str(ROOT), "show", f"{rev}:{name}"], capture_output=True,
                          check=True).stdout


def run_patcher(src, dst):
    subprocess.run([sys.executable, str(PKG / "patch_meter.py"), str(src), str(dst)], check=True)


@pytest.fixture()
def live_copy(tmp_path):
    """A stand-in /opt: the first commit's meter (= 181's bytes) and its evidence module."""
    opt = tmp_path / "opt"
    opt.mkdir()
    (opt / "usage-meter.py").write_bytes(git_show("a6f710d", "usage-meter.py"))
    (opt / "usage_rating_evidence.py").write_bytes(git_show("a6f710d", "usage_rating_evidence.py"))
    assert sha(opt / "usage-meter.py") == LIVE_SHA
    return opt


def test_the_shipped_file_is_the_patcher_applied_to_181s_bytes(live_copy, tmp_path):
    out = tmp_path / "rebuilt.py"
    run_patcher(live_copy / "usage-meter.py", out)
    assert out.read_bytes() == (PKG / "usage-meter.py").read_bytes()
    run_patcher(out, tmp_path / "twice.py")
    assert (tmp_path / "twice.py").read_bytes() == out.read_bytes(), "patching twice changed the file"


def test_the_patcher_edits_in_place_without_losing_the_file(live_copy):
    target = live_copy / "usage-meter.py"
    run_patcher(target, target)
    assert target.read_bytes() == (PKG / "usage-meter.py").read_bytes()


def test_the_patcher_refuses_a_file_it_does_not_recognise(tmp_path):
    odd = tmp_path / "odd.py"
    odd.write_text("import re\nprint('not the meter')\n")
    proc = subprocess.run([sys.executable, str(PKG / "patch_meter.py"), str(odd), str(odd)],
                          capture_output=True, text=True)
    assert proc.returncode != 0 and "anchor" in proc.stderr + proc.stdout
    assert odd.read_text() == "import re\nprint('not the meter')\n", "a refused patch still touched the file"


def test_the_only_differences_from_live_are_the_intended_ones(live_copy):
    old = (live_copy / "usage-meter.py").read_text().splitlines()
    new = (PKG / "usage-meter.py").read_text().splitlines()
    removed = [l for l in old if l not in new]
    assert removed == ['    digits = normalise(row.get("destination_number"))',
                       '            digits = normalise(r.get("destination_number"))']


def apply(live_copy, *args, patched=None):
    env = {**os.environ, "METER_TARGET": str(live_copy / "usage-meter.py"), "PYTHON": sys.executable}
    script = PKG / "apply.sh"
    if patched is not None:
        box = live_copy.parent / "pkg"
        shutil.copytree(PKG, box, dirs_exist_ok=True)
        (box / "usage-meter.py").write_text(patched)
        script = box / "apply.sh"
    return subprocess.run(["bash", str(script), *args], capture_output=True, text=True, env=env, timeout=60)


def test_check_writes_nothing(live_copy):
    before = sorted(p.name for p in live_copy.iterdir())
    proc = apply(live_copy)
    assert proc.returncode == 0 and "original" in proc.stdout and "load test" in proc.stdout, proc.stdout
    assert sorted(p.name for p in live_copy.iterdir()) == before
    assert sha(live_copy / "usage-meter.py") == LIVE_SHA


def test_apply_then_rollback_restores_the_exact_bytes(live_copy):
    proc = apply(live_copy, "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert (live_copy / "usage-meter.py").read_bytes() == (PKG / "usage-meter.py").read_bytes()
    assert "Already applied" in apply(live_copy, "--apply").stdout
    proc = apply(live_copy, "--rollback")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert sha(live_copy / "usage-meter.py") == LIVE_SHA


def test_apply_refuses_an_unknown_live_file(live_copy):
    target = live_copy / "usage-meter.py"
    target.write_text(target.read_text() + "\n# someone else's hand edit\n")
    before = target.read_bytes()
    proc = apply(live_copy, "--apply")
    assert proc.returncode == 1 and "REFUSED" in proc.stdout
    assert target.read_bytes() == before
    assert apply(live_copy, "--rollback").returncode == 1


def test_control_a_tampered_patch_is_refused(live_copy):
    tampered = (PKG / "usage-meter.py").read_text().replace("GATE_MIN_E164_DIGITS = 7", "GATE_MIN_E164_DIGITS = 6")
    proc = apply(live_copy, "--apply", patched=tampered)
    assert proc.returncode == 1 and "not the reviewed patched file" in proc.stdout
    assert sha(live_copy / "usage-meter.py") == LIVE_SHA
