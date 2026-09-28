#!/usr/bin/env python3
"""Two benchmarks the handover pack asks for (L2, L3). Writes BENCHMARKS.md input.

    L2  CDR ingest at 10x current volume. Current volume is ~1,700 calls a day
        and the timer fires every 10 seconds.
    L3  The meter over a full month of calls, which must finish inside its own
        60-second window with a watermark that survives a restart.

Runs against the throwaway container pa-test-pa4 on 215. Never 181.

    tools/benchmark.py ingest <pairs>
    tools/benchmark.py meter <calls>
"""
import os
import pathlib
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tests"))

import pymysql                                                    # noqa: E402

HOST, PORT, USER, PASSWORD = "127.0.0.1", 33614, "root", "pa4test"
MAIN_DB, TENANT_DB = "mycountrymobile_db", "mcm_testtenant"
SCRATCH = pathlib.Path(os.environ.get("PA4_SCRATCH", "/tmp/pa4-bench"))


def connect(db=None):
    return pymysql.connect(host=HOST, port=PORT, user=USER, password=PASSWORD, database=db,
                           charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor, autocommit=True)


def fresh():
    root = connect()
    with root.cursor() as cur:
        for name in (MAIN_DB, TENANT_DB):
            cur.execute(f"drop database if exists `{name}`")
            cur.execute(f"create database `{name}` character set utf8mb4")
    root.close()
    main, tenant = connect(MAIN_DB), connect(TENANT_DB)
    import conftest
    conftest.run_sql_file(main, ROOT / "tests" / "fixtures" / "main-schema.sql")
    conftest.run_sql_file(tenant, ROOT / "tests" / "fixtures" / "tenant-schema.sql")
    for name in sorted(p.name for p in (ROOT / "schema").glob("*.up.sql")):
        conftest.run_sql_file(main, ROOT / "schema" / name)
    return main, tenant


def env_file():
    SCRATCH.mkdir(parents=True, exist_ok=True)
    path = SCRATCH / "bench.env"
    path.write_text(f"DB_HOST={HOST}\nDB_PORT={PORT}\nDB_USER={USER}\n"
                    f"DB_PASSWORD={PASSWORD}\nDB_NAME={MAIN_DB}\n")
    return str(path)


def run(script, *args, extra_env=None):
    env = {**os.environ, "METERING_ENV_FILE": env_file(), "PYTHONPATH": str(ROOT),
           "METERING_LOCK_DIR": str(SCRATCH)}
    env.update(extra_env or {})
    started = time.time()
    proc = subprocess.run([sys.executable, str(ROOT / script), *args],
                          capture_output=True, text=True, env=env, cwd=str(ROOT), timeout=3600)
    return time.time() - started, proc


def bench_ingest(pairs):
    import seed
    main, tenant = fresh()
    seed.seed_main(main, TENANT_DB)
    cdr_dir = SCRATCH / "cdr"
    subprocess.run(["rm", "-rf", str(cdr_dir)], check=False)
    cdr_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run([sys.executable, str(ROOT / "tools" / "make-cdr-fixtures.py"),
                    str(ROOT / "tests" / "fixtures" / "sample-leg.cdr.xml"), str(cdr_dir),
                    str(pairs), seed.COMPANY, "testtenant.mycountrymobile.com"], check=True)
    files = len(list(cdr_dir.glob("*.cdr.xml")))
    elapsed, proc = run("cdr-ingest.py", "--apply", extra_env={"METERING_CDR_DIR": str(cdr_dir)})
    with tenant.cursor() as cur:
        cur.execute("select count(*) as n from call_history")
        rows = cur.fetchone()["n"]
    with main.cursor() as cur:
        cur.execute("select count(*) as n from call_carrier_attribution")
        attributed = cur.fetchone()["n"]
    print(f"INGEST  files={files}  seconds={elapsed:.2f}  files/sec={files / elapsed:.1f}  "
          f"call_history rows={rows}  attributions={attributed}  rc={proc.returncode}")
    if proc.returncode != 0:
        print(proc.stdout[-2000:], proc.stderr[-2000:])
    return elapsed, files, rows


def bench_meter(calls):
    import seed
    main, tenant = fresh()
    seed.seed_main(main, TENANT_DB)
    # Bulk insert: the benchmark is the meter, not the fixture builder.
    with tenant.cursor() as cur:
        batch = []
        for n in range(calls):
            batch.append((f"bench-{n}", seed.COMPANY, "Outbound",
                          f"1555010{n % 10000:04d}" if n % 3 else f"4420{n % 100000:08d}",
                          30 + (n % 240), "2026-09-10 12:00:00", "ANSWER", "N", 0))
            if len(batch) >= 5000:
                cur.executemany(
                    "insert into call_history (xml_cdr_uuid, accountcode, direction, "
                    "destination_number, billsec, start_stamp, status, is_deleted, is_voicemail) "
                    "values (%s,%s,%s,%s,%s,%s,%s,%s,%s)", batch)
                batch = []
        if batch:
            cur.executemany(
                "insert into call_history (xml_cdr_uuid, accountcode, direction, "
                "destination_number, billsec, start_stamp, status, is_deleted, is_voicemail) "
                "values (%s,%s,%s,%s,%s,%s,%s,%s,%s)", batch)

    total = 0.0
    runs = 0
    slowest = 0.0
    while True:
        elapsed, proc = run("usage-meter.py", "--apply")
        assert proc.returncode == 0, proc.stdout + proc.stderr
        runs += 1
        total += elapsed
        slowest = max(slowest, elapsed)
        with main.cursor() as cur:
            cur.execute("select count(*) as n from usage_meter")
            done = cur.fetchone()["n"]
        if done >= calls or runs > 60:
            break
    print(f"METER   calls={calls}  metered={done}  runs={runs}  total_seconds={total:.1f}  "
          f"slowest_run={slowest:.2f}s  calls/sec={calls / total:.0f}")
    return total, runs, slowest, done


if __name__ == "__main__":
    what = sys.argv[1]
    n = int(sys.argv[2])
    if what == "ingest":
        bench_ingest(n)
    else:
        bench_meter(n)
