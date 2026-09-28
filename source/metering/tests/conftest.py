"""Test harness for the metering lane.

Everything runs against a THROWAWAY MySQL 8 container on 215
(134.119.214.215), named `pa-test-pa4` on 127.0.0.1:33614. It is never 181,
never `ucaas-mysql` and never `c12-rehearsal`. The schemas come from
`SHOW CREATE TABLE` on 181 - DDL only, no customer data - and every row in
every test is invented here.

Start it with:
    docker run -d --name pa-test-pa4 -p 127.0.0.1:33614:3306 \
      -e MYSQL_ROOT_PASSWORD=pa4test -e MYSQL_DATABASE=mycountrymobile_db mysql:8.0
and remove it afterwards with `docker rm -f pa-test-pa4`.
"""
import os
import pathlib
import subprocess
import sys

import pymysql
import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"
sys.path.insert(0, str(ROOT))

HOST = os.environ.get("PA4_DB_HOST", "127.0.0.1")
PORT = int(os.environ.get("PA4_DB_PORT", "33614"))
USER = os.environ.get("PA4_DB_USER", "root")
PASSWORD = os.environ.get("PA4_DB_PASSWORD", "pa4test")
MAIN_DB = "mycountrymobile_db"
TENANT_DB = "mcm_testtenant"

# The env file the scripts read. Pointing METERING_ENV_FILE at this keeps the
# live mechanism - a file of KEY=VALUE lines - while never touching
# /var/www/prod/default-api/.env and never carrying a real credential.
ENV_PATH = None


def connect_raw(db=None):
    return pymysql.connect(host=HOST, port=PORT, user=USER, password=PASSWORD,
                           database=db, charset="utf8mb4",
                           cursorclass=pymysql.cursors.DictCursor, autocommit=True)


def run_sql_file(conn, path):
    """Apply a .sql file. Splits on ';' at end of line, which is enough for the
    dumped DDL and the migrations in schema/ - neither uses stored routines."""
    text = pathlib.Path(path).read_text()
    statement = []
    with conn.cursor() as cur:
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("--"):
                continue
            statement.append(line)
            if stripped.endswith(";"):
                sql = "\n".join(statement).strip().rstrip(";")
                statement = []
                if sql:
                    cur.execute(sql)


@pytest.fixture(scope="session")
def env_file(tmp_path_factory):
    """A fixture .env in the live format, pointed at the throwaway container."""
    global ENV_PATH
    path = tmp_path_factory.mktemp("env") / "test.env"
    path.write_text(
        f"DB_HOST={HOST}\nDB_PORT={PORT}\nDB_USER={USER}\n"
        f"DB_PASSWORD={PASSWORD}\nDB_NAME={MAIN_DB}\n"
    )
    ENV_PATH = str(path)
    os.environ["METERING_ENV_FILE"] = str(path)
    return str(path)


@pytest.fixture()
def db(env_file):
    """A clean main database and one clean tenant database, per test."""
    try:
        root = connect_raw()
    except Exception as exc:                                     # pragma: no cover
        # D-PA4-6. This used to call pytest.skip(), so a wrong port produced
        # "6 passed, 27 skipped" and exit code 0 - a green light over nothing.
        # A missing database is now a FAILURE, because a suite that cannot
        # reach its database has proved nothing and must not say otherwise.
        message = (f"throwaway MySQL container pa-test-pa4 not reachable on {HOST}:{PORT} ({exc}).\n"
                   f"Start it:\n"
                   f"  docker run -d --name pa-test-pa4 -p 127.0.0.1:33614:3306 \\\n"
                   f"    -e MYSQL_ROOT_PASSWORD=pa4test -e MYSQL_DATABASE=mycountrymobile_db mysql:8.0\n"
                   f"Set PA4_ALLOW_SKIP=1 only if you deliberately want these tests skipped.")
        if os.environ.get("PA4_ALLOW_SKIP") == "1":
            pytest.skip(message)
        pytest.fail(message, pytrace=False)
    with root.cursor() as cur:
        for name in (MAIN_DB, TENANT_DB):
            cur.execute(f"drop database if exists `{name}`")
            cur.execute(f"create database `{name}` character set utf8mb4")
    root.close()

    main = connect_raw(MAIN_DB)
    run_sql_file(main, FIXTURES / "main-schema.sql")
    tenant = connect_raw(TENANT_DB)
    run_sql_file(tenant, FIXTURES / "tenant-schema.sql")
    yield {"main": main, "tenant": tenant, "main_db": MAIN_DB, "tenant_db": TENANT_DB}
    main.close()
    tenant.close()


@pytest.fixture()
def migrated(db):
    """The main database with every migration in schema/ applied, in order."""
    for name in sorted(p.name for p in (ROOT / "schema").glob("*.up.sql")):
        run_sql_file(db["main"], ROOT / "schema" / name)
    return db


def run_script(name, *args, env=None):
    """Run one of the scripts as the timer does, and capture what it printed."""
    environment = {**os.environ, "METERING_ENV_FILE": ENV_PATH, "PYTHONPATH": str(ROOT)}
    environment.update(env or {})
    proc = subprocess.run([sys.executable, str(ROOT / name), *args],
                          capture_output=True, text=True, env=environment, timeout=300)
    return proc
