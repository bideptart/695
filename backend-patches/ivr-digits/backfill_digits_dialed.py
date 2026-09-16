#!/usr/bin/env python3
"""Fill in the menu key presses that were never loaded.

The switch kept writing <digits_dialed> on every CDR while the loader ignored
it, so every call since 9 Sep 2026 has an empty column. The raw CDR files are
still on disk, so the history can be recovered rather than lost.

This reads each archived CDR, finds the row it produced, and writes the value
only where the column is currently empty. It never overwrites an existing
value and never touches any other column.

Run AFTER patch_digits_dialed.py (the column has to be written by the loader
first, or new calls will just go blank again).

Usage:  backfill_digits_dialed.py [--apply] [--limit N]
  default is a DRY RUN: it reports what it would write and changes nothing.
"""
import argparse
import glob
import importlib.util
import os
import sys

LOADER = "/opt/cdr-ingest.py"
CDR_DIRS = ["/opt/call-recordings/cdr/processed",
            "/opt/call-recordings/cdr/skipped",
            "/opt/call-recordings/cdr"]


def load_loader():
    """Reuse the loader's own parser so this cannot drift from it."""
    spec = importlib.util.spec_from_file_location("cdr_ingest", LOADER)
    mod = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(mod)
    except SystemExit:
        pass
    return mod


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true", help="actually write (default: dry run)")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    mod = load_loader()
    if "digits_dialed" not in getattr(mod, "COLS", []):
        print("ABORT: %s has not been patched yet - run patch_digits_dialed.py first." % LOADER)
        return 1

    files = []
    for d in CDR_DIRS:
        files.extend(sorted(glob.glob(os.path.join(d, "*.xml"))))
    if args.limit:
        files = files[:args.limit]
    print("raw CDR files to read: %d" % len(files))

    env = mod.load_env(mod.ENV_FILE)
    main_db = mod.connect(env)
    with main_db.cursor() as cur:
        cur.execute("select schema_name from information_schema.schemata "
                    "where schema_name like %s", ("mcm\\_%",))
        # MySQL 8 returns this column as SCHEMA_NAME; take the row's only
        # value rather than guessing the case.
        tenants = [list(r.values())[0] for r in cur.fetchall()]
    print("tenants: %d" % len(tenants))

    conns = {}
    seen = filled = already = norow = nodigits = 0

    for path in files:
        try:
            row = mod.parse(path)
        except Exception:
            continue
        if not row:
            continue
        seen += 1
        digits = row.get("digits_dialed")
        uuid = row.get("xml_cdr_uuid")
        if not digits or not uuid:
            nodigits += 1
            continue

        # Same mapping the loader itself uses: mcm_<first label of the domain>.
        # Falling back to every tenant keeps a row findable when the leg has no
        # usable domain, at the cost of a slower pass.
        domain = row.get("domain_name") or ""
        db = ("mcm_" + str(domain).split(".")[0]) if domain else None
        targets = [db] if db in tenants else tenants

        for t in targets:
            if t not in conns:
                try:
                    conns[t] = mod.connect(env, t)
                except Exception:
                    conns[t] = None
            c = conns[t]
            if c is None:
                continue
            try:
                with c.cursor() as cur:
                    cur.execute(
                        "select id, digits_dialed from call_history "
                        "where xml_cdr_uuid=%s or b_leg_uuid=%s limit 1", (uuid, uuid))
                    hit = cur.fetchone()
                    if not hit:
                        continue
                    if hit["digits_dialed"]:
                        already += 1
                        break
                    if args.apply:
                        cur.execute("update call_history set digits_dialed=%s where id=%s",
                                    (digits[:10], hit["id"]))
                    filled += 1
                    if filled <= 10:
                        print("  %s %s.id=%s -> %r" %
                              ("wrote" if args.apply else "would write", t, hit["id"], digits))
                    break
            except Exception as exc:
                print("  skip %s: %s" % (t, exc))
        else:
            norow += 1

    print("\nrows parsed:            %d" % seen)
    print("no digits on the CDR:   %d" % nodigits)
    print("already had a value:    %d" % already)
    print("%s %d" % ("FILLED:                " if args.apply else "WOULD fill:            ", filled))
    if not args.apply:
        print("\nDry run - nothing was written. Re-run with --apply to write.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
