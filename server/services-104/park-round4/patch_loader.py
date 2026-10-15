#!/usr/bin/env python3
"""Call Park, round 4: the CDR loader reads EVERY transfer record.

    python3 patch_loader.py <dir holding cdr_park.py and cdr-ingest.py>

FreeSWITCH writes one <transfer_history> (and <transfer_source>) element per
transfer. cdr-ingest's field() returns the FIRST element of a name, so a park
that came after an earlier bridge or transfer, and the second park of a
re-parked call, were never seen (spec section g.2; 10 Oct 2026 a park was
logged +OK and picked up but left no call_park_events row).

  cdr-ingest.py  (MCM_PARK_ROUND4_FIELDS)
      adds fields(root, name): every element of that name, decoded, in
      document order. field() and every other caller are unchanged; only the
      park hook passes the multi accessor to cdr_park.park_facts.
  cdr_park.py    (MCM_PARK_ROUND4_LOADER)
      park_facts(g, ga=None): with `ga` it reads all transfer_history /
      transfer_source elements (without it, as before: the first only).
      A *70 park that the dialplan stamped with facts (kit option
      --star70=facts: park_log "<epoch>:auto:<ext>", no transfer record of
      its own) is recognised from park_log on a leg that dialled or was
      transferred to *70. A plain *70 park without facts is still not
      recorded (nobody known to have parked it).
      backfill(): --offline (no database), --dir <processed CDR dir> and
      --ingest <path to cdr-ingest.py> so it can be dry-run on copies.

Exact anchors; refuses (exit 1) if one is missing; exit 3 "already patched"
when both markers are present. Both files are checked before either is written.
"""
import sys
from pathlib import Path

PARK_MARKER = "MCM_PARK_ROUND4_LOADER"
INGEST_MARKER = "MCM_PARK_ROUND4_FIELDS"

INGEST_EDITS = [
    (
        "fields()",
        '''def field(root, name):
    el = root.find(f".//{name}")
    if el is None or el.text is None:
        return None
    val = dec(el.text).strip()
    return val or None
''',
        '''def field(root, name):
    el = root.find(f".//{name}")
    if el is None or el.text is None:
        return None
    val = dec(el.text).strip()
    return val or None


def fields(root, name):
    """MCM_PARK_ROUND4_FIELDS: EVERY element called `name`, decoded, in
    document order. field() returns the first only; FreeSWITCH writes one
    <transfer_history> per transfer, so a park after an earlier transfer was
    missed. Only the park hook uses this."""
    out = []
    for el in root.iter(name):
        if el.text is None:
            continue
        val = dec(el.text).strip()
        if val:
            out.append(val)
    return out
''',
    ),
    (
        "park hook",
        "    park = cdr_park.park_facts(g) if cdr_park else None\n",
        "    # MCM_PARK_ROUND4_FIELDS: every transfer record, not only the first.\n"
        "    park = ((cdr_park.park_facts(g, lambda n: fields(root, n))\n"
        "             if getattr(cdr_park, \"MULTI_FIELDS\", False) else cdr_park.park_facts(g))\n"
        "            if cdr_park else None)\n",
    ),
]

PARK_EDITS = [
    (
        "constants",
        '_UUID = re.compile(r"^[0-9a-fA-F-]{36}$")\n',
        '_UUID = re.compile(r"^[0-9a-fA-F-]{36}$")\n'
        "# MCM_PARK_ROUND4_LOADER: park_facts() takes a second accessor that returns\n"
        "# EVERY element of a name; cdr-ingest checks this flag before passing it.\n"
        "MULTI_FIELDS = True\n"
        '_STAR70_XFER = re.compile(r"^\\*70/")\n',
    ),
    (
        "*70 with facts",
        "def is_pickup_leg(g):\n",
        '''def _star70_items(every, items, log):
    """MCM_PARK_ROUND4_LOADER: a park by feature code. The dialplan (kit option
    --star70=facts) stamps park_log "<epoch>:auto:<ext>" on the leg it parks
    with the valet_park APPLICATION, which leaves no bl_xfer:valet_park record.
    On a leg that dialled *70, or was transferred to *70, every "auto" entry
    of park_log with no console park within 5 s is a park. Without facts
    (plain *70) there is no park_log and nothing is invented."""
    dialled = any(str(d or "").strip() == "*70" for d in every("destination_number"))
    moved = any(kind == "bl_xfer" and _STAR70_XFER.match(rest) for _, kind, rest in items)
    if not (dialled or moved):
        return []
    console = [epoch for epoch, kind, rest in items if kind == "bl_xfer" and _PARK.match(rest)]
    out = []
    for epoch, slot, _who in log:
        if slot == "auto" and not any(abs(epoch - at) <= 5 for at in console):
            out.append((epoch, "bl_xfer", "valet_park:star70 auto"))
    return out


def is_pickup_leg(g):
''',
    ),
    ("signature", "def park_facts(g):\n", "def park_facts(g, ga=None):\n"),
    (
        "every transfer record",
        '''    items = _items(g("transfer_history"), g("transfer_source"))
    if not any(kind == "bl_xfer" and _PARK.match(rest) for _, kind, rest in items):
        return None
    log = _park_log(g("park_log"))
''',
        '''    # MCM_PARK_ROUND4_LOADER: with `ga`, every transfer_history /
    # transfer_source element (FreeSWITCH writes one per transfer); without
    # it, the first of each as before.
    every = ga or (lambda name: [g(name)])
    items = _items(*every("transfer_history"), *every("transfer_source"))
    log = _park_log(g("park_log"))
    items = sorted(items + _star70_items(every, items, log), key=lambda item: item[0])
    if not any(kind == "bl_xfer" and _PARK.match(rest) for _, kind, rest in items):
        return None
''',
    ),
    (
        "backfill signature",
        "def backfill(apply_):\n",
        'def backfill(apply_, ingest_path="/opt/cdr-ingest.py", done_dir=None, offline=False):\n',
    ),
    (
        "backfill ingest path",
        '    spec = importlib.util.spec_from_file_location("cdr_ingest", "/opt/cdr-ingest.py")\n',
        "    # MCM_PARK_ROUND4_LOADER: --ingest / --dir / --offline for a dry run on copies.\n"
        '    spec = importlib.util.spec_from_file_location("cdr_ingest", ingest_path)\n',
    ),
    (
        "backfill offline",
        '''    env = ingest.load_env(ingest.ENV_FILE)
    with ingest.connect(env).cursor() as cur:
        cur.execute("select uuid, db_name from companies where db_name is not null and db_name <> ''")
        by_uuid = {r["uuid"]: r["db_name"] for r in cur.fetchall()}
''',
        '''    if offline:
        apply_, env, by_uuid = False, None, {}
    else:
        env = ingest.load_env(ingest.ENV_FILE)
        with ingest.connect(env).cursor() as cur:
            cur.execute("select uuid, db_name from companies where db_name is not null and db_name <> ''")
            by_uuid = {r["uuid"]: r["db_name"] for r in cur.fetchall()}
''',
    ),
    (
        "backfill dir",
        '    for path in sorted(glob.glob(os.path.join(ingest.DONE_DIR, "*.cdr.xml"))):\n',
        '    for path in sorted(glob.glob(os.path.join(done_dir or ingest.DONE_DIR, "*.cdr.xml"))):\n',
    ),
    (
        "backfill offline tenant",
        '''        if not db:
            continue
        if row.get("_park_pickup"):
''',
        '''        if offline:
            db = db or "(offline)"
        if not db:
            continue
        if row.get("_park_pickup"):
''',
    ),
    (
        "backfill arguments",
        '''    if "--backfill" in sys.argv:
        backfill("--apply" in sys.argv)
''',
        '''    if "--backfill" in sys.argv:
        def _arg(name, default=None):
            return sys.argv[sys.argv.index(name) + 1] if name in sys.argv[:-1] else default
        backfill("--apply" in sys.argv, ingest_path=_arg("--ingest", "/opt/cdr-ingest.py"),
                 done_dir=_arg("--dir"), offline="--offline" in sys.argv)
''',
    ),
]


def patch(text, edits, name):
    for label, old, new in edits:
        count = text.count(old)
        if count != 1:
            raise SystemExit(f"loader: {name}: anchor '{label}' found {count} times (expected 1) - nothing written")
        text = text.replace(old, new)
    return text


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    root = Path(sys.argv[1])
    park_path, ingest_path = root / "cdr_park.py", root / "cdr-ingest.py"
    park, ingest = park_path.read_text(), ingest_path.read_text()
    if PARK_MARKER in park and INGEST_MARKER in ingest:
        print("loader: already patched - nothing changed")
        sys.exit(3)
    if PARK_MARKER in park or INGEST_MARKER in ingest:
        raise SystemExit("loader: only one of the two files is patched - nothing written (restore both first)")
    if "MCM_CDR_PARK" not in ingest:
        raise SystemExit("loader: cdr-ingest.py has no park hook (round 2 not installed) - nothing written")
    new_park = patch(park, PARK_EDITS, "cdr_park.py")
    new_ingest = patch(ingest, INGEST_EDITS, "cdr-ingest.py")
    park_path.write_text(new_park)
    ingest_path.write_text(new_ingest)
    print(f"  loader: cdr_park.py ({len(PARK_EDITS)} edits), cdr-ingest.py ({len(INGEST_EDITS)} edits)")


if __name__ == "__main__":
    main()
