"""Build the patched router in a temp directory and import it.

Two copies are built: the file exactly as it runs on 181, and the same file
with patch_admission.py applied. Tests compare the two, so "this changes
nothing when the flag is off" is proved rather than asserted.

Nothing here touches 181, a database or a switch.
"""

import importlib.util
import os
import shutil
import subprocess
import sys

import pytest

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNNING = os.path.join(REPO, "running")
ADMISSION = os.path.join(REPO, "router", "admission.py")
PATCHER = os.path.join(REPO, "patch_admission.py")


def _build(dest, patched):
    os.makedirs(dest, exist_ok=True)
    for name in os.listdir(RUNNING):
        if name.endswith(".py"):
            shutil.copy(os.path.join(RUNNING, name), os.path.join(dest, name))
    shutil.copy(ADMISSION, os.path.join(dest, "admission.py"))
    if patched:
        out = subprocess.run(
            [sys.executable, PATCHER, os.path.join(dest, "dialplan_service.py"), "--apply"],
            capture_output=True, text=True)
        assert out.returncode == 0, out.stdout + out.stderr
    return dest


def _import(dest, modname):
    sys.path.insert(0, dest)
    try:
        spec = importlib.util.spec_from_file_location(
            modname, os.path.join(dest, "dialplan_service.py"))
        mod = importlib.util.module_from_spec(spec)
        sys.modules[modname] = mod
        spec.loader.exec_module(mod)
        return mod
    finally:
        sys.path.remove(dest)


@pytest.fixture(scope="session")
def patched_dir(tmp_path_factory):
    return _build(str(tmp_path_factory.mktemp("patched")), patched=True)


@pytest.fixture(scope="session")
def plain_dir(tmp_path_factory):
    return _build(str(tmp_path_factory.mktemp("plain")), patched=False)


@pytest.fixture(scope="session")
def router(patched_dir):
    return _import(patched_dir, "dp_patched")


@pytest.fixture(scope="session")
def plain_router(plain_dir):
    return _import(plain_dir, "dp_plain")


@pytest.fixture(scope="session")
def admission(patched_dir):
    sys.path.insert(0, patched_dir)
    try:
        spec = importlib.util.spec_from_file_location(
            "admission_under_test", os.path.join(patched_dir, "admission.py"))
        mod = importlib.util.module_from_spec(spec)
        sys.modules["admission_under_test"] = mod
        spec.loader.exec_module(mod)
        return mod
    finally:
        sys.path.remove(patched_dir)
