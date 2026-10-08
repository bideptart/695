"""Call Park in the call records. Imported by cdr-ingest.py.

A parked call left no trace in call_history: no slot, no who, no how long, and
nothing to say whether somebody picked it up or the caller gave up. Worse, the
leg a colleague dials to pick a call up (`*71`) was merged over the call's own
row, which then read "destination *71" with the customer's number as the
extension (row 2615 of mcm_1787400463485, 2 Oct 2026).

Everything here is derived from the PARKED leg's own CDR, which the switch
writes whatever the console does:

  transfer_history / transfer_source
      "<epoch>:<id>:bl_xfer:valet_park:<lot> <slot>/xfer/inline"   parked
      "<epoch>:<id>:uuid_br:<leg uuid>"                            picked up
      "<epoch>:<id>:bl_xfer:<ext>/extension/XML"                   timed out,
                                                  sent back to who parked it
  park_log        "<epoch>:<slot>:<extension>|..."  who parked (esl-manager)
  park_origin_leg the first parker's leg, i.e. the call's other original leg

One row per park goes to `call_park_events`; the call's own row gets
park_count, park_seconds and park_outcome, so talk time can be told from time
spent in a slot. Pure functions first, the database last.
"""
import glob
import os
import re
import time
import urllib.parse
import xml.etree.ElementTree as ET

PARK_COLUMNS = [
    ("park_count", "smallint unsigned NULL"),
    ("park_seconds", "int unsigned NULL"),
    ("park_outcome", "varchar(16) NULL"),
]

EVENTS_DDL = """
create table if not exists `{db}`.`call_park_events` (
  `id` bigint unsigned not null auto_increment,
  `call_uuid` varchar(36) not null,
  `origin_uuid` varchar(36) null,
  `seq` smallint unsigned not null,
  `slot` varchar(4) null,
  `parked_by` varchar(16) null,
  `caller_number` varchar(32) null,
  `parked_at` datetime not null,
  `ended_at` datetime null,
  `park_seconds` int unsigned not null default 0,
  `outcome` varchar(16) not null,
  `picked_up_by` varchar(16) null,
  `picked_up_leg` varchar(36) null,
  `created_at` timestamp not null default current_timestamp,
  primary key (`id`),
  unique key `uq_call_seq` (`call_uuid`, `seq`),
  key `idx_parked_at` (`parked_at`)
)
"""

_ITEM = re.compile(r"^(\d{9,11}):[0-9a-fA-F-]{36}:([a-z_]+):(.*)$")
_PARK = re.compile(r"^valet_park:\S+\s+(\S+)")
_PICKUP_DEST = re.compile(r"^\*7[1-9]$")
_UUID = re.compile(r"^[0-9a-fA-F-]{36}$")


def _items(*values):
    """Every transfer record in the given variables, oldest first, no repeats.
    FreeSWITCH writes several values as "ARRAY::a|:b"."""
    seen, out = set(), []
    for value in values:
        text = str(value or "")
        if text.startswith("ARRAY::"):
            text = text[len("ARRAY::"):]
        for part in text.split("|:"):
            m = _ITEM.match(part.strip())
            if not m:
                continue
            key = (m.group(1), m.group(2), m.group(3))
            if key in seen:
                continue
            seen.add(key)
            out.append((int(m.group(1)), m.group(2), m.group(3)))
    return sorted(out, key=lambda item: item[0])


def _park_log(value):
    """[(epoch, slot, extension)] from "epoch:slot:extension|..."."""
    out = []
    for part in str(value or "").split("|"):
        bits = part.strip().split(":")
        if len(bits) >= 3 and bits[0].isdigit():
            out.append((int(bits[0]), bits[1], bits[2]))
    return out


def is_pickup_leg(g):
    """The leg a colleague dials to take a parked call: *71..*79. It is part of
    the parked call, never a call of its own - and that holds for a dial that
    found the slot already empty too. On 2 Oct 2026 a second *71 arrived 0.4 s
    after the first, heard "nothing is parked there" and was listed as a
    3-second outbound call to *71."""
    return bool(_PICKUP_DEST.match(str(g("destination_number") or "").strip()))


def park_facts(g):
    """The parks of one leg, or None when it was never parked.

    {"origin": uuid|None, "caller_number": str|None,
     "events": [{"seq", "slot", "parked_by", "parked_at", "ended_at",
                 "seconds", "outcome", "picked_up_leg"}]}
    outcome: picked_up | timed_out | abandoned | ended
    """
    if is_pickup_leg(g):
        return None
    items = _items(g("transfer_history"), g("transfer_source"))
    if not any(kind == "bl_xfer" and _PARK.match(rest) for _, kind, rest in items):
        return None
    log = _park_log(g("park_log"))
    try:
        end_epoch = int(str(g("end_epoch") or "0"))
    except ValueError:
        end_epoch = 0

    events, current = [], None

    def close(at, outcome, leg=None):
        nonlocal current
        if current is None:
            return
        current["ended_at"] = at or None
        current["seconds"] = max(0, (at or current["parked_at"]) - current["parked_at"])
        current["outcome"] = outcome
        current["picked_up_leg"] = leg
        events.append(current)
        current = None

    for epoch, kind, rest in items:
        park = _PARK.match(rest) if kind == "bl_xfer" else None
        if park:
            close(epoch, "ended")  # parked again before anything else happened
            slot = park.group(1)
            who = None
            near = [entry for entry in log if abs(entry[0] - epoch) <= 5]
            if near:
                if not slot.isdigit():
                    slot = near[0][1]
                who = near[0][2] if near[0][2] != "unknown" else None
            if not slot.isdigit():
                slot = str(g("valet_lot_extension") or "").strip() or None
            current = {"seq": len(events) + 1, "slot": slot, "parked_by": who, "parked_at": epoch}
        elif current is not None and kind == "uuid_br" and _UUID.match(rest.strip()):
            close(epoch, "picked_up", rest.strip())
        elif current is not None and kind == "bl_xfer":
            close(epoch, "timed_out")
    if current is not None:
        still_parked = str(g("last_app") or "").strip() == "valet_park"
        close(end_epoch, "abandoned" if still_parked else "ended")

    origin = str(g("park_origin_leg") or "").strip()
    if not _UUID.match(origin):
        # Before park_origin_leg existed: an outbound leg names the leg that
        # dialled it, which is the call's other original leg.
        origin = str(g("originating_leg_uuid") or g("originator") or "").strip()
    return {
        "origin": origin if _UUID.match(origin) else None,
        "caller_number": (str(g("park_caller_number") or "").strip() or None),
        "events": events,
    }


def summary(facts):
    """(park_count, park_seconds, park_outcome) for the call's own row. The
    outcome is the last park's: that is how the call ended up."""
    events = facts["events"]
    return len(events), sum(e["seconds"] for e in events), (events[-1]["outcome"] if events else None)


def _stamp(epoch):
    """The same wall clock the switch writes into start_stamp / end_stamp."""
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(epoch)) if epoch else None


_tables_checked = set()


def ensure_schema(conn, db):
    """The events table and the three summary columns. Once per run per tenant;
    never fatal, because a call must be recorded even if its park cannot be."""
    if db in _tables_checked:
        return
    _tables_checked.add(db)
    try:
        with conn.cursor() as cur:
            cur.execute(EVENTS_DDL.format(db=db))
            cur.execute("select column_name as column_name from information_schema.columns "
                        "where table_schema = %s and table_name = 'call_history'", (db,))
            have = {str(r["column_name"]).lower() for r in cur.fetchall()}
            for col, ddl in PARK_COLUMNS:
                if have and col not in have:
                    cur.execute(f"alter table `{db}`.`call_history` add column `{col}` {ddl}")
                    print(f"  [{db}] added call_history.{col}")
    except Exception as exc:
        print(f"  [{db}] could not prepare the park tables: {exc}")


def record(conn, db, call_uuid, facts, picker_extension):
    """Write one leg's parks. `picker_extension(leg_uuid)` names who picked a
    call up, or None when that leg's CDR has not arrived. Safe to repeat: a
    park is keyed by (call, sequence)."""
    ensure_schema(conn, db)
    with conn.cursor() as cur:
        for e in facts["events"]:
            picked_by = picker_extension(e["picked_up_leg"]) if e["picked_up_leg"] else None
            cur.execute(
                f"insert into `{db}`.`call_park_events` (call_uuid, origin_uuid, seq, slot, parked_by, "
                "caller_number, parked_at, ended_at, park_seconds, outcome, picked_up_by, picked_up_leg) "
                "values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) on duplicate key update "
                "slot=values(slot), parked_by=values(parked_by), caller_number=values(caller_number), "
                "ended_at=values(ended_at), park_seconds=values(park_seconds), outcome=values(outcome), "
                "picked_up_by=coalesce(values(picked_up_by), picked_up_by), picked_up_leg=values(picked_up_leg)",
                (call_uuid, facts["origin"], e["seq"], (e["slot"] or "")[:4] or None,
                 (e["parked_by"] or "")[:16] or None, (facts["caller_number"] or "")[:32] or None,
                 _stamp(e["parked_at"]), _stamp(e["ended_at"]), e["seconds"], e["outcome"],
                 (picked_by or "")[:16] or None, e["picked_up_leg"]),
            )


def stamp_call_row(conn, db, call_uuid, facts):
    """Put the park summary on the call's own row, whichever leg it is keyed by."""
    count, seconds, outcome = summary(facts)
    if not count:
        return 0
    origin = facts["origin"] or call_uuid
    with conn.cursor() as cur:
        cur.execute(
            f"select id, xml_cdr_uuid, is_voicemail from `{db}`.`call_history` "
            "where xml_cdr_uuid in (%s, %s) or b_leg_uuid in (%s, %s)",
            (call_uuid, origin, call_uuid, origin),
        )
        rows = cur.fetchall()
        if not rows:
            return 0
        # One call, one park summary. A parked call that timed out and went to
        # voicemail has TWO rows - the call and the message - and both were
        # being stamped, so every report would have counted that park twice.
        # The call's row is the one that is not a voicemail; among those, the
        # one keyed by the call's original leg.
        def rank(row):
            voicemail = str(row.get("is_voicemail") or "").upper() in ("Y", "1", "TRUE")
            return (voicemail, row["xml_cdr_uuid"] != origin, row["id"])
        rows.sort(key=rank)
        keep, others = rows[0], rows[1:]
        cur.execute(
            f"update `{db}`.`call_history` set park_count = %s, park_seconds = %s, park_outcome = %s where id = %s",
            (count, seconds, outcome, keep["id"]),
        )
        for row in others:
            cur.execute(
                f"update `{db}`.`call_history` set park_count = null, park_seconds = null, park_outcome = null "
                "where id = %s",
                (row["id"],),
            )
        return 1


def name_picker(conn, db, pickup_leg_uuid, extension):
    """A pickup leg arrived after the call it picked up: fill in who it was."""
    if not extension:
        return 0
    with conn.cursor() as cur:
        try:
            return cur.execute(
                f"update `{db}`.`call_park_events` set picked_up_by = %s "
                "where picked_up_leg = %s and picked_up_by is null",
                (extension[:16], pickup_leg_uuid),
            )
        except Exception:
            return 0  # the table does not exist yet: nothing was parked here


def find_cdr(leg_uuid, *directories):
    """The CDR file of a leg, waiting or already processed; None when absent."""
    for directory in directories:
        matches = glob.glob(os.path.join(directory, f"*{leg_uuid}*.cdr.xml"))
        if matches:
            return matches[0]
    return None


def extension_of(path):
    """The extension that made a leg (1000 for the login 1000_web); None when
    the file is missing or names nobody."""
    if not path:
        return None
    try:
        root = ET.parse(path).getroot()
    except Exception:
        return None
    for name in ("sip_from_user", "caller_id_number", "username"):
        el = root.find(f".//{name}")
        value = urllib.parse.unquote(el.text or "").strip() if el is not None else ""
        value = re.sub(r"_(web|hw|p\d+)$", "", value)
        if re.match(r"^\d{2,8}$", value):
            return value
    return None


def backfill(apply_):
    """Record the parks of calls that were loaded before this module existed.

        python3 /opt/cdr_park.py --backfill            # says what it would write
        python3 /opt/cdr_park.py --backfill --apply

    Reads the processed CDR files; writes park events and the park summary on
    each call's row. It does not re-merge rows: a call picked up before the
    loader was fixed keeps the row it was given.
    """
    import importlib.util
    spec = importlib.util.spec_from_file_location("cdr_ingest", "/opt/cdr-ingest.py")
    ingest = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ingest)
    env = ingest.load_env(ingest.ENV_FILE)
    with ingest.connect(env).cursor() as cur:
        cur.execute("select uuid, db_name from companies where db_name is not null and db_name <> ''")
        by_uuid = {r["uuid"]: r["db_name"] for r in cur.fetchall()}
    known = set(by_uuid.values())
    conns, found = {}, 0
    for path in sorted(glob.glob(os.path.join(ingest.DONE_DIR, "*.cdr.xml"))):
        try:
            row = ingest.parse(path)
        except Exception:
            continue
        if not row or not (row.get("_park") or row.get("_park_pickup")):
            continue
        db = by_uuid.get(row["accountcode"] or "")
        if not db and row["domain_name"]:
            candidate = "mcm_%s" % row["domain_name"].split(".")[0]
            db = candidate if candidate in known else None
        if not db:
            continue
        if row.get("_park_pickup"):
            # A pickup dial loaded before it was known for what it is: take it
            # out of the call list. Only its own solo row, never a merged call.
            print(f"  [{db}] {row['xml_cdr_uuid']}: pickup dial {row['destination_number']}, hidden")
            if apply_:
                if db not in conns:
                    conns[db] = ingest.connect(env, db)
                with conns[db].cursor() as cur:
                    cur.execute(
                        f"update `{db}`.`call_history` set is_deleted = 'Y' "
                        "where xml_cdr_uuid = %s and b_leg_uuid is null",
                        (row["xml_cdr_uuid"],),
                    )
            continue
        found += 1
        count, seconds, outcome = summary(row["_park"])
        print(f"  [{db}] {row['xml_cdr_uuid']}: {count} park(s), {seconds}s, {outcome}")
        if not apply_:
            continue
        if db not in conns:
            conns[db] = ingest.connect(env, db)
        record(conns[db], db, row["xml_cdr_uuid"], row["_park"],
               lambda leg: extension_of(find_cdr(leg, ingest.CDR_DIR, ingest.DONE_DIR)))
        stamp_call_row(conns[db], db, row["xml_cdr_uuid"], row["_park"])
    print(f"  parked calls found: {found}" + ("" if apply_ else "  (DRY RUN - nothing written)"))


if __name__ == "__main__":
    import sys
    if "--backfill" in sys.argv:
        backfill("--apply" in sys.argv)
    else:
        print(backfill.__doc__)
