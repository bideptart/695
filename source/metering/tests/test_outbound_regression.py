"""The regression that matters most: outbound rating must not have moved.

Everything else in this repository is additive. If any of it changed what the
outbound meter produces for a call, seven weeks of shadow billing would stop
being comparable with itself, and the ledger the owner is being asked to read
for a week before charging is switched on would not mean what it says.

The golden file is produced by the UNTOUCHED first commit of usage-meter.py, on
a fixture of calls that reaches every one of the six buckets it can assign. The
test then runs the CURRENT script over an identical fixture and compares, field
by field.

The control: the same comparison with one rate deliberately changed must FAIL.
A comparison that cannot fail proves nothing.
"""
import json
import os
import pathlib
import subprocess
import sys

import pytest

from conftest import connect_raw, run_script, run_sql_file, MAIN_DB, TENANT_DB, ROOT
import seed

GOLDEN = ROOT / "tests" / "fixtures" / "outbound-golden.json"

# The fields that are the rating answer. created_at and id are not compared:
# one is a clock and the other is an auto-increment.
COMPARED = ("db_name", "call_history_id", "company_uuid", "plan_uuid", "direction",
            "destination", "iso2", "dest_type", "klass", "billsec", "billed_sec",
            "minutes", "rate", "covered_min", "would_charge", "mode")


LIVE_ENV_LINE = 'ENV_FILE = "/var/www/prod/default-api/.env"'
TEST_ENV_LINE = 'ENV_FILE = __import__("os").environ["METERING_ENV_FILE"]'


def redirect_env_file(source):
    """Point the original script at the fixture env, and change nothing else.

    The first commit hardcodes the live path, which does not exist on 215. This
    is the ONE line the test is allowed to alter, and the assertions below make
    a wider edit impossible: exactly one line changes, and it is that one. No
    rating logic is touched, so the golden really is the untouched script's
    answer."""
    assert source.count(LIVE_ENV_LINE) == 1, "the original ENV_FILE line is not where expected"
    patched = source.replace(LIVE_ENV_LINE, TEST_ENV_LINE)
    differing = [(a, b) for a, b in zip(source.splitlines(), patched.splitlines()) if a != b]
    assert len(differing) == 1, f"expected exactly one changed line, got {len(differing)}"
    assert differing[0] == (LIVE_ENV_LINE, TEST_ENV_LINE)
    return patched


def build_call_fixture(tenant):
    """Calls that reach every bucket the outbound meter can assign."""
    seed.add_call(tenant, direction="Outbound", destination="15551234567", billsec=65, minutes_ago=90)
    seed.add_call(tenant, direction="Outbound", destination="15559876543", billsec=30, minutes_ago=80)
    seed.add_call(tenant, direction="Outbound", destination="442071234567", billsec=125, minutes_ago=70)
    seed.add_call(tenant, direction="Outbound", destination="442079999999", billsec=5, minutes_ago=60)
    seed.add_call(tenant, direction="Outbound", destination="447700900123", billsec=45, minutes_ago=55)
    seed.add_call(tenant, direction="Outbound", destination="1001", billsec=40, minutes_ago=50)
    seed.add_call(tenant, direction="Outbound", destination="15551112222", billsec=200,
                  minutes_ago=40, forward_type="CAMPAIGN")
    seed.add_call(tenant, direction="Outbound", destination="99912345678901", billsec=20, minutes_ago=30)
    # Not metered at all: unanswered, deleted, voicemail.
    seed.add_call(tenant, direction="Outbound", destination="15550000000", billsec=0, minutes_ago=20)


def ledger_rows(main):
    with main.cursor() as cur:
        cur.execute("select * from usage_meter order by call_history_id")
        return [{k: (str(v) if v is not None else None) for k, v in r.items() if k in COMPARED}
                for r in cur.fetchall()]


def meter_with(script_path, db):
    """Run a given usage-meter.py against the clean fixture and read the ledger."""
    proc = run_script(script_path, "--apply")
    assert proc.returncode == 0, f"{script_path} failed:\n{proc.stdout}\n{proc.stderr}"
    return ledger_rows(db["main"])


@pytest.fixture(params=["pre-migration", "migrated"])
def outbound_fixture(request, db):
    """D-PA4-5. The golden used to run only on the pre-migration schema, so
    nothing proved outbound rating was unchanged AFTER schema/002 - which is the
    state the host is actually deployed in. It now runs on both."""
    if request.param == "migrated":
        for name in sorted(p.name for p in (ROOT / "schema").glob("*.up.sql")):
            run_sql_file(db["main"], ROOT / "schema" / name)
    seed.seed_main(db["main"], TENANT_DB)
    build_call_fixture(db["tenant"])
    db["schema"] = request.param
    return db


def test_golden_file_is_from_the_untouched_script(tmp_path, outbound_fixture):
    """Regenerate the golden from the first commit, and compare the current one.

    The golden is produced here rather than trusted from disk, so the test can
    never pass because somebody regenerated the golden from the changed script.
    """
    for name in ("usage-meter.py", "usage_rating_evidence.py"):
        blob = subprocess.run(["git", "-C", str(ROOT), "show", f"{FIRST_COMMIT}:{name}"],
                              capture_output=True, text=True, check=True).stdout
        if name == "usage-meter.py":
            blob = redirect_env_file(blob)
        (tmp_path / name).write_text(blob)
    original = tmp_path / "usage-meter.py"

    # The untouched script, on the untouched schema.
    golden = run_meter_script(str(original), outbound_fixture, cwd=tmp_path)
    assert golden, "the original script wrote no ledger rows - the fixture is wrong"

    # Reset the ledger and run the current script over the identical fixture.
    with outbound_fixture["main"].cursor() as cur:
        cur.execute("truncate table usage_meter")
        cur.execute("truncate table usage_meter_rating_snapshots")
    current = run_meter_script(str(ROOT / "usage-meter.py"), outbound_fixture, cwd=ROOT)

    assert current == golden, (
        f"outbound rating changed on the {outbound_fixture['schema']} schema.\n"
        f"original: {json.dumps(golden, indent=2)}\n"
        f"current:  {json.dumps(current, indent=2)}")

    # D-PA4-10. The tracked file used to be written on every run and read by
    # nothing - it looked like the proof and was decorative. It is now COMPARED.
    # Regenerate deliberately with PA4_WRITE_GOLDEN=1 and review the diff.
    expected = json.dumps(golden, indent=2, sort_keys=True) + "\n"
    if os.environ.get("PA4_WRITE_GOLDEN") == "1":
        GOLDEN.write_text(expected)
    assert GOLDEN.exists(), f"{GOLDEN} is missing; regenerate with PA4_WRITE_GOLDEN=1"
    assert GOLDEN.read_text() == expected, (
        f"{GOLDEN.name} does not match what the first commit's script produces. "
        "If this change is intended, re-run with PA4_WRITE_GOLDEN=1 and review the diff.")


def test_control_a_changed_rate_is_caught(outbound_fixture):
    """CONTROL. The comparison above must be able to fail."""
    before = meter_with(str(ROOT / "usage-meter.py"), outbound_fixture)
    with outbound_fixture["main"].cursor() as cur:
        cur.execute("truncate table usage_meter")
        cur.execute("truncate table usage_meter_rating_snapshots")
        cur.execute("update call_rates set rate = '0.9900' where ratecard_uuid = %s and dialprefix = '44'",
                    (seed.OUT_CARD,))
    after = meter_with(str(ROOT / "usage-meter.py"), outbound_fixture)
    assert before != after, "a deliberately changed rate produced an identical ledger"


FIRST_COMMIT = subprocess.run(
    ["git", "-C", str(ROOT), "rev-list", "--max-parents=0", "HEAD"],
    capture_output=True, text=True, check=True).stdout.strip()


def run_meter_script(script, db, cwd):
    import os
    env = {**os.environ, "METERING_ENV_FILE": os.environ["METERING_ENV_FILE"],
           "PYTHONPATH": str(cwd)}
    proc = subprocess.run([sys.executable, script, "--apply"],
                          capture_output=True, text=True, env=env, cwd=str(cwd), timeout=300)
    assert proc.returncode == 0, f"{script} failed:\n{proc.stdout}\n{proc.stderr}"
    return ledger_rows(db["main"])
