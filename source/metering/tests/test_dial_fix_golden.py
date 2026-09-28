"""Golden for the dial fix: every row the untouched meter rates is unchanged, except the listed fixes.

Runs the FIRST COMMIT's usage-meter.py (= /opt/usage-meter.py, sha bd151f57) and
the patched live file over one fixture, on 181's schema (pre-migration), and
the repository's newer meter on the migrated schema. Only ENV_FILE is redirected.
"""
import subprocess

import pytest

from conftest import ROOT, run_sql_file, TENANT_DB
import seed
from test_outbound_regression import (FIRST_COMMIT, build_call_fixture, ledger_rows, redirect_env_file,
                                      run_meter_script)

PATCHED_LIVE = ROOT / "patches" / "meter-dial-normalise" / "usage-meter.py"

# The intended fixes: destination -> (old klass, new klass, new iso2). Nothing else may change.
INTENDED = {
    "\\919876543210": ("INTERNAL", "INTERNATIONAL", "IN"),
    "919876543210#": ("INTERNAL", "INTERNATIONAL", "IN"),
    # Python's \d accepts full-width digits, but no rate prefix matches them: UNRATED, not INTERNAL.
    "９１９８７６５４３２１０": ("UNRATED", "INTERNATIONAL", "IN"),
    "003545551234": ("DOMESTIC", "INTERNATIONAL", "IS"),
    "006834001": ("UNRATED", "INTERNATIONAL", "NU"),
    "+6834001": ("INTERNAL", "INTERNATIONAL", "NU"),
}
# Shapes that must NOT move: letters keep the meter's reading; ambiguous forms stay as they were.
UNCHANGED = ["dd82b70b-4c1e-4a55-9c1e-777016a99368", "777016a99368abc", "+3545551234", "3545551234",
             "6834001", "1001", "*97"]


def add_rates(main):
    for uid, prefix, iso2, rate in (("r-in-91", "91", "IN", "0.0200"), ("r-is-354", "354", "IS", "0.3000"),
                                    ("r-nu-683", "683", "NU", "1.5000")):
        seed.insert(main, "call_rates", uuid=uid, ratecard_uuid=seed.OUT_CARD, dialprefix=prefix,
                    alpha2code=iso2, type="Mobile", rate=rate, billingblock=60, progressiveblock=60, status="A")


def add_dial_calls(tenant, minutes_from=25):
    for i, dest in enumerate(list(INTENDED) + UNCHANGED):
        seed.add_call(tenant, direction="Outbound", destination=dest, billsec=7 + i,
                      minutes_ago=minutes_from - i, uuid=f"cdr-dial-{minutes_from}-{i}")


def script_copy(tmp_path, source_text):
    evidence = subprocess.run(["git", "-C", str(ROOT), "show", f"{FIRST_COMMIT}:usage_rating_evidence.py"],
                              capture_output=True, text=True, check=True).stdout
    (tmp_path / "usage_rating_evidence.py").write_text(evidence)
    path = tmp_path / "usage-meter.py"
    path.write_text(redirect_env_file(source_text))
    return path


def first_commit_meter(tmp_path):
    d = tmp_path / "first"
    d.mkdir()
    src = subprocess.run(["git", "-C", str(ROOT), "show", f"{FIRST_COMMIT}:usage-meter.py"],
                         capture_output=True, text=True, check=True).stdout
    return script_copy(d, src)


def patched_live_meter(tmp_path):
    d = tmp_path / "patched"
    d.mkdir()
    return script_copy(d, PATCHED_LIVE.read_text())


@pytest.fixture()
def fixture(db):
    seed.seed_main(db["main"], TENANT_DB)
    add_rates(db["main"])
    build_call_fixture(db["tenant"])
    add_dial_calls(db["tenant"])
    return db


def by_dest(rows):
    return {r["destination"]: r for r in rows}


def test_only_the_intended_rows_change_on_181s_schema(tmp_path, fixture):
    first = first_commit_meter(tmp_path)
    old = by_dest(run_meter_script(str(first), fixture, cwd=first.parent))
    with fixture["main"].cursor() as cur:
        cur.execute("truncate table usage_meter")
        cur.execute("truncate table usage_meter_rating_snapshots")
    patched = patched_live_meter(tmp_path)
    new = by_dest(run_meter_script(str(patched), fixture, cwd=patched.parent))

    assert set(old) == set(new), "the patched meter wrote a different set of calls"
    changed = {d for d in old if old[d] != new[d]}
    assert changed == {d[:32] for d in INTENDED}, f"unexpected changes: {sorted(changed ^ set(INTENDED))}"
    for dest, (was, now, iso2) in INTENDED.items():
        assert (old[dest]["klass"], new[dest]["klass"], new[dest]["iso2"]) == (was, now, iso2), dest
        assert float(new[dest]["would_charge"]) > 0, f"{dest} is still free"
    for dest in UNCHANGED:
        assert old[dest[:32]] == new[dest[:32]], dest


def test_the_repository_meter_rates_like_the_patched_live_file(tmp_path, db):
    """Same fixture, migrated schema, the newer repo meter: the same answers as the live patch."""
    for name in sorted(p.name for p in (ROOT / "schema").glob("*.up.sql")):
        run_sql_file(db["main"], ROOT / "schema" / name)
    seed.seed_main(db["main"], TENANT_DB)
    add_rates(db["main"])
    build_call_fixture(db["tenant"])
    add_dial_calls(db["tenant"])
    patched = patched_live_meter(tmp_path)
    live = by_dest(run_meter_script(str(patched), db, cwd=patched.parent))
    with db["main"].cursor() as cur:
        cur.execute("truncate table usage_meter")
        cur.execute("truncate table usage_meter_rating_snapshots")
    repo = by_dest(run_meter_script(str(ROOT / "usage-meter.py"), db, cwd=ROOT))
    assert live == repo


def full_rows(main):
    with main.cursor() as cur:
        cur.execute("select * from usage_meter order by id")
        return cur.fetchall()


def test_history_is_never_re_rated(tmp_path, fixture):
    """The meter only inserts (insert ignore on (db_name, call_history_id)) above its
    watermark, so a row written by the old meter is never touched by the new one."""
    first = first_commit_meter(tmp_path)
    run_meter_script(str(first), fixture, cwd=first.parent)
    before = full_rows(fixture["main"])
    assert by_dest([{k: str(v) if v is not None else None for k, v in r.items()} for r in before])[
        "\\919876543210"]["klass"] == "INTERNAL", "control: the old meter misses it"

    seed.add_call(fixture["tenant"], direction="Outbound", destination="\\919876543210", billsec=7,
                  minutes_ago=1, uuid="cdr-after-deploy")
    patched = patched_live_meter(tmp_path)
    for _ in range(2):
        run_meter_script(str(patched), fixture, cwd=patched.parent)
    after = full_rows(fixture["main"])
    assert after[:len(before)] == before, "a row written before the patch was changed"
    [new] = after[len(before):]
    assert (new["klass"], new["iso2"]) == ("INTERNATIONAL", "IN")
