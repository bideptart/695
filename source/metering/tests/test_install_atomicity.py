"""D-PA4-2: a broken module must leave the host completely untouched.

The audit's reproduction: break `usage_meter_extras.py`, run `--apply`, and the
old script replaced both live production files before it noticed. Because
`usage-meter.py` imports `usage_meter_extras` at module level, the result on 181
would be the 60-second metering timer crashing on every tick with
ModuleNotFoundError.

These tests run install.sh against a SCRATCH directory with a stub `systemctl`
on PATH. Nothing here touches /opt, /etc/systemd or 104.194.8.181.
"""
import os
import shutil
import subprocess

import pytest

from conftest import ROOT

LIVE_SCRIPTS = ("cdr-ingest.py", "usage-meter.py")
ALL_INSTALLED = LIVE_SCRIPTS + (
    "usage_rating_evidence.py", "carrier_attribution.py", "usage_meter_extras.py",
    "message_sources.py", "metering_lock.py", "cost-meter.py", "charge-ledger.py")


@pytest.fixture()
def sandbox(tmp_path):
    """A copy of the repository, a scratch /opt, and a stub systemctl."""
    repo = tmp_path / "repo"
    shutil.copytree(ROOT, repo, ignore=shutil.ignore_patterns(".venv", ".git", "__pycache__",
                                                              ".pytest_cache", "bench-out"))
    target = tmp_path / "opt"
    units = tmp_path / "units"
    target.mkdir()
    units.mkdir()
    binv = tmp_path / "bin"
    binv.mkdir()
    (binv / "systemctl").write_text('#!/bin/sh\necho "[stub systemctl $*]"\n')
    (binv / "systemctl").chmod(0o755)

    # The host starts with the two live scripts on it, as 181 does.
    for name in LIVE_SCRIPTS:
        (target / name).write_text(f"# the file that was on the host before: {name}\n")

    env = {**os.environ, "METERING_TARGET": str(target), "METERING_UNIT_DIR": str(units),
           "PATH": f"{binv}:{os.environ['PATH']}"}
    return {"repo": repo, "target": target, "units": units, "env": env}


def run_install(sandbox, *args):
    return subprocess.run(["bash", str(sandbox["repo"] / "install.sh"), *args],
                          capture_output=True, text=True, env=sandbox["env"], timeout=300)


def host_state(target):
    return {p.name: p.read_text() for p in target.iterdir() if p.is_file()}


def test_a_broken_module_leaves_the_host_completely_untouched(sandbox):
    """The proof. This is the audit's exact reproduction."""
    broken = sandbox["repo"] / "usage_meter_extras.py"
    broken.write_text(broken.read_text() + "\nthis is not valid python(\n")

    before = host_state(sandbox["target"])
    proc = run_install(sandbox, "--apply")

    assert proc.returncode == 1, f"a broken module must fail the install:\n{proc.stdout}"
    assert "REFUSING TO INSTALL" in proc.stdout, proc.stdout
    assert "usage_meter_extras.py" in proc.stdout

    after = host_state(sandbox["target"])
    assert after == before, (
        "the host changed despite the refusal. Files now present: "
        f"{sorted(after)} - was {sorted(before)}")
    for name in LIVE_SCRIPTS:
        assert "the file that was on the host before" in after[name], \
            f"{name} was replaced before the broken module was noticed"
    staged = list(sandbox["target"].glob("*.new-*"))
    assert staged == [], f"staged files were left behind: {staged}"


def test_control_an_unbroken_tree_does_install(sandbox):
    """CONTROL. The refusal above must not be the script simply never working."""
    before = host_state(sandbox["target"])
    proc = run_install(sandbox, "--apply")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    after = host_state(sandbox["target"])
    assert after != before, "nothing was installed at all"
    for name in ALL_INSTALLED:
        assert name in after, f"{name} was not installed"
        assert "the file that was on the host before" not in after[name], \
            f"{name} was not actually replaced"
    assert list(sandbox["target"].glob("*.new-*")) == [], "staging files were left behind"
    for name in LIVE_SCRIPTS:
        assert list(sandbox["target"].glob(f"{name}.bak-*")), f"no backup taken for {name}"


def test_a_broken_live_script_also_refuses_before_touching_anything(sandbox):
    """The same must hold when the broken file is one of the two that come
    FIRST in the list - that ordering is what made the original defect bite."""
    broken = sandbox["repo"] / "cdr-ingest.py"
    broken.write_text("def oops(:\n")
    before = host_state(sandbox["target"])
    proc = run_install(sandbox, "--apply")
    assert proc.returncode == 1
    assert host_state(sandbox["target"]) == before


def test_check_is_the_default_and_writes_nothing(sandbox):
    before = host_state(sandbox["target"])
    proc = run_install(sandbox)
    assert proc.returncode == 0
    assert "CHECK" in proc.stdout
    assert host_state(sandbox["target"]) == before
    assert list(sandbox["units"].iterdir()) == []


def test_rollback_restores_the_previous_live_scripts(sandbox):
    assert run_install(sandbox, "--apply").returncode == 0
    assert run_install(sandbox, "--rollback").returncode == 0
    after = host_state(sandbox["target"])
    for name in LIVE_SCRIPTS:
        assert "the file that was on the host before" in after[name], \
            f"{name} was not restored by --rollback"


def test_the_new_timer_cannot_be_enabled_by_accident(sandbox):
    """D-PA4-4. A unit with an [Install] section is switched on by
    `systemctl preset-all` or any wildcard enable. The cost timer must not have
    one, so turning it on has to be deliberate."""
    timer = (sandbox["repo"] / "systemd" / "cost-meter.timer").read_text()
    # A section header is a line that IS the header - not the word appearing in
    # a comment explaining why the section is absent.
    sections = [line.strip() for line in timer.splitlines()
                if line.strip().startswith("[") and line.strip().endswith("]")]
    assert "[Install]" not in sections, \
        f"cost-meter.timer has an [Install] section and can be enabled by accident: {sections}"
    assert "[Timer]" in sections, f"the timer lost its [Timer] section: {sections}"
    assert "Unit=cost-meter.service" in timer

    # CONTROL: the check must be able to see a section that IS there.
    service = (sandbox["repo"] / "systemd" / "cost-meter.service").read_text()
    service_sections = [line.strip() for line in service.splitlines()
                        if line.strip().startswith("[") and line.strip().endswith("]")]
    assert "[Service]" in service_sections, \
        "the section detector found nothing in a file that definitely has sections"
