#!/usr/bin/env python3
"""Bring the older tenant databases up to the schema the current tenant databases use.

    python3 top-up-old-tenant-schema.py            # dry run: prints the statements, changes nothing
    python3 top-up-old-tenant-schema.py --apply    # runs them

WHY
83 tenant databases (mcm_*) live here. 63 were copied from unified and carry the current
schema; 20 are older and are missing `call_history.vm_target_extension` (and, in 17 of them,
two small tables). The fs-xml-api voicemail sweep asks every tenant for that column every
20 seconds, so for those 20 it logs "Unknown column 'vm_target_extension'" forever and the
message-waiting lamp never lights for them. Refreshing the 20 from unified would overwrite
data that only exists here; adding what is missing does not.

WHAT IT DOES - ADDITIVE ONLY
  * "expected" = a table / column that at least 90% of the current-schema databases have, so
    one odd tenant cannot define the standard.
  * a missing table is created empty with CREATE TABLE ... LIKE <a current database>.
  * a missing column is added, nullable or with its default, in the position it has in the
    current schema (AFTER the column before it).
  * nothing is dropped, renamed, retyped or backfilled. Rows are not touched.
  * a column that could not be added safely (NOT NULL with no default, generated, auto-increment)
    is reported and left for a person.
Idempotent: a second run finds nothing to do.
"""
import collections
import subprocess
import sys

APPLY = "--apply" in sys.argv
NULL_MARK = "@@NULL@@"                 # what a NULL column_default is read back as (a real default can never be this)
MARKER_COLUMN = "vm_target_extension"   # a database is "current-schema" when call_history carries this


def mysql(sql, check=True):
    p = subprocess.run(["mysql", "-N", "-B", "-e", sql], capture_output=True, text=True)
    if check and p.returncode != 0:
        sys.exit(f"mysql failed: {p.stderr.strip()[:300]}\n  statement: {sql[:200]}")
    return [l.split("\t") for l in p.stdout.splitlines() if l]


def ident(name):
    if not name.replace("_", "").isalnum():
        sys.exit(f"refusing odd identifier {name!r}")
    return f"`{name}`"


dbs = [r[0] for r in mysql("select schema_name from information_schema.schemata where schema_name like 'mcm\\_%'")]
current = {r[0] for r in mysql(
    f"select distinct table_schema from information_schema.columns "
    f"where table_name='call_history' and column_name='{MARKER_COLUMN}' and table_schema like 'mcm\\_%'")}
old = sorted(set(dbs) - current)
current = sorted(current)
print(f"{len(dbs)} tenant databases: {len(current)} current-schema, {len(old)} older")
if not current or not old:
    print("nothing to do")
    sys.exit(0)

cols = collections.defaultdict(lambda: collections.defaultdict(list))   # db -> table -> [(name, pos, type, nullable, default, extra)]
for db, t, c, pos, typ, nul, dflt, extra in mysql(
        "select table_schema, table_name, column_name, ordinal_position, column_type, is_nullable, "
        "ifnull(column_default,'@@NULL@@'), extra from information_schema.columns "
        "where table_schema like 'mcm\\_%' and table_name in (select table_name from information_schema.tables "
        "where table_type='BASE TABLE') order by table_schema, table_name, ordinal_position"):
    cols[db][t].append((c, int(pos), typ, nul, dflt, extra))

table_n, col_n = collections.Counter(), collections.Counter()
for db in current:
    for t, cs in cols[db].items():
        table_n[t] += 1
        for c in cs:
            col_n[(t, c[0])] += 1
need = 0.9 * len(current)
exp_tables = {t for t, n in table_n.items() if n >= need}
exp_cols = {k for k, n in col_n.items() if n >= need and k[0] in exp_tables}

# the reference used for CREATE TABLE LIKE and for column definitions: the current database with most expected tables
ref = max(current, key=lambda d: len(exp_tables & set(cols[d])))
ref_cols = {t: {c[0]: c for c in cs} for t, cs in cols[ref].items()}
ref_order = {t: [c[0] for c in cs] for t, cs in cols[ref].items()}
print(f"expected: {len(exp_tables)} tables / {len(exp_cols)} columns; reference database: {ref}\n")

statements, skipped = [], []
for db in old:
    have = cols[db]
    for t in sorted(exp_tables - set(have)):
        statements.append((db, f"CREATE TABLE IF NOT EXISTS {ident(db)}.{ident(t)} LIKE {ident(ref)}.{ident(t)}"))
    for (t, c) in sorted(exp_cols):
        if t not in have or any(x[0] == c for x in have[t]):
            continue
        name, pos, typ, nul, dflt, extra = ref_cols[t][c]
        if extra.strip() or (nul == "NO" and dflt == NULL_MARK):
            skipped.append((db, t, c, f"needs a person: null={nul} default={dflt} extra={extra!r}"))
            continue
        order = ref_order[t]
        prev = order[order.index(c) - 1] if order.index(c) > 0 else None
        prev_ok = prev is not None and any(x[0] == prev for x in have[t])
        if nul == "YES":
            tail = "NULL" + ("" if dflt == NULL_MARK else f" DEFAULT '{dflt}'")
        else:
            tail = f"NOT NULL DEFAULT '{dflt}'"
        stmt = f"ALTER TABLE {ident(db)}.{ident(t)} ADD COLUMN {ident(c)} {typ} {tail}"
        if prev_ok:
            stmt += f" AFTER {ident(prev)}"
        statements.append((db, stmt))

for db, stmt in statements:
    print(("RUN   " if APPLY else "PLAN  ") + stmt)
for db, t, c, why in skipped:
    print(f"SKIP  {db}.{t}.{c}: {why}")
print(f"\n{len(statements)} statement(s) across {len({d for d, _ in statements})} database(s); {len(skipped)} skipped")

if not APPLY:
    print("DRY RUN - nothing changed. Re-run with --apply.")
    sys.exit(0)

failed = 0
for db, stmt in statements:
    p = subprocess.run(["mysql", "-e", stmt], capture_output=True, text=True)
    if p.returncode != 0:
        failed += 1
        print(f"FAILED {stmt[:110]}\n       {p.stderr.strip()[:200]}")
print(f"applied {len(statements) - failed}, failed {failed}")
sys.exit(1 if failed else 0)
