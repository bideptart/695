#!/usr/bin/env python3
"""Half one of two: find wedged calls and orphan rows. CHANGES NOTHING.

Why this exists
---------------
`show channels` on 181 does not tell the truth. On 22 Sep 2026 it listed 20
inbound A-legs; only 4 of them passed `uuid_exists`. The other 16 were orphan
rows left in FreeSWITCH's channel table by sessions that had already gone,
aged from 6 hours to 194 hours. `sofia status` agreed with the orphans, not
with reality. Anything that sizes capacity, bills, or shows "lines in use"
from a raw channel count is reading a number that was 5x too high.

Underneath the orphans there is a smaller and more serious problem: a few of
those sessions are REAL and wedged. Channel cee1a0a9-bcb3-4932-85ba-b77d1b9ba270
(company dce7d7ea, "Unified 1") was created 2026-09-19 07:43:58 and was still
`Answer-State: early`, `current_application: bridge` to the carrier, 75 hours
later. The live dialplan sets `sched_hangup +14400 ALLOTTED_TIMEOUT` on exactly
that path. It fired about 71 hours before that reading and the channel survived
it. Nothing on the box reaps these: no cron, no watchdog.

Why it matters more than it looks
---------------------------------
Today a wedged outbound leg costs nothing but a session slot, because nothing
counts outbound calls. `hash_dump limit` contained dce7d7ea zero times, against
a positive control where an active company appeared once - the wedge holds no
token because no limiter has ever been applied to it.

That changes the moment a limiter IS applied to that path. mod_hash releases a
token when the session is destroyed, and a session that never destroys never
releases. FreeSWITCH offers no way to release one company's token: `limit_reset`
takes a whole backend and `limit_status hash` answers
"-ERR not supported yet (locking problems)". So a wedged leg under a limiter is
a permanent loss of one channel for that company until FreeSWITCH restarts.

This already applies to the INBOUND limiter that is live today
(`channel_limit.LIMIT_REALM = company_channels`, allowance licences + 1). Most
tenants on 181 have `companies.licenses = 1`, so their inbound allowance is 2.
One wedged inbound leg costs such a company half its ability to receive calls,
silently and permanently.

What this program does
----------------------
Reads. That is all. It runs `show channels`, separates real sessions from
orphan rows with `uuid_exists`, asks `uuid_dump` about each old real session,
and prints what it found. It never hangs anything up and has no flag that
would let it. Hanging up is `stuck_channel_reaper.py`, which is a separate
program, is off unless asked, and reuses the `classify()` below so that what
is reported and what could be acted on can never drift apart.

Safe to run at any time, on a live switch, including during a call storm.

Usage
-----
    stuck_channel_report.py                      # human-readable
    stuck_channel_report.py --json               # one JSON object
    stuck_channel_report.py --min-age-hours 6    # candidate threshold
    stuck_channel_report.py --fs-cli 'docker exec mcm-freeswitch fs_cli -x'
"""
import argparse
import csv
import io
import json
import shlex
import subprocess
import sys
import time

DEFAULT_FS_CLI = "docker exec mcm-freeswitch fs_cli -x"

# The dialplan's own declared maximum for an outbound call is
# `sched_hangup +14400 ALLOTTED_TIMEOUT` - four hours. The default threshold
# here is six, so nothing is ever a candidate until it has outlived the
# system's own limit by half again. See classify() for the full rule.
DEFAULT_MIN_AGE_HOURS = 6

# Applications that own their channel's lifetime deliberately. A call sitting
# in one of these is not wedged, it is waiting, and how long it waits is
# somebody else's decision. Never a candidate, at any age.
PROTECTED_APPLICATIONS = frozenset({
    "park",          # parked for retrieval; the whole point is that it waits
    "conference",    # a conference leg can legitimately run for days
    "att_xfer",      # an attended transfer mid-consultation
    "voicemail",     # a caller recording a long message
})

# The inside of an on-net call. Killing one half of a loopback pair leaves the
# other half in exactly the state this tool exists to clean up, so loopback
# legs are left for their outer leg to end.
PROTECTED_NAME_PREFIXES = ("loopback/",)


def run_fs(fs_cli, command):
    """One fs_cli call. Returns stripped stdout, or None if the call failed."""
    try:
        out = subprocess.run(
            shlex.split(fs_cli) + [command],
            capture_output=True, text=True, timeout=30,
        )
    except (subprocess.SubprocessError, OSError):
        return None
    if out.returncode != 0:
        return None
    return out.stdout.strip()


def show_channels(fs_cli):
    """Every row FreeSWITCH's channel table holds, as a list of dicts."""
    raw = run_fs(fs_cli, "show channels")
    if not raw:
        return []
    # `show channels` ends with a "N total." line that is not CSV.
    lines = [ln for ln in raw.splitlines() if ln.strip() and not ln.strip().endswith("total.")]
    if len(lines) < 2:
        return []
    return list(csv.DictReader(io.StringIO("\n".join(lines))))


def uuid_exists(fs_cli, uuid):
    """True only when a real, lockable session is behind this row.

    This is the test that separates a wedged call from an orphan row. An orphan
    returns false here while still appearing in `show channels` and still being
    counted by `sofia status`.
    """
    return run_fs(fs_cli, "uuid_exists %s" % uuid) == "true"


def uuid_facts(fs_cli, uuid):
    """The fields classify() needs, read from `uuid_dump`. {} if unreadable."""
    raw = run_fs(fs_cli, "uuid_dump %s" % uuid)
    if not raw or raw.startswith("-ERR"):
        return {}
    facts = {}
    for line in raw.splitlines():
        if ": " not in line:
            continue
        key, _, value = line.partition(": ")
        facts[key.strip()] = value.strip()
    return facts


def _answered(facts):
    """Has this call ever been answered? Unreadable counts as answered.

    Deliberately pessimistic. `classify()` refuses to reap an answered call, so
    resolving "I cannot tell" to answered means an unreadable channel is left
    alone rather than cut. The failure direction matters more than the field.
    """
    state = str(facts.get("Answer-State", "")).strip().lower()
    if state in ("early", "ringing"):
        answered_time = str(facts.get("Caller-Channel-Answered-Time", "0")).strip()
        try:
            return int(answered_time or 0) != 0
        except ValueError:
            return True
    return True


def classify(row, exists, facts, now_epoch, min_age_hours,
             allow_orphaned_bridge=False, partner_alive=None):
    """Decide what one channel row is. The whole rule lives here.

    Returns (verdict, reason). Verdicts:
      "orphan"     - a row with no session behind it. Nothing to hang up.
      "candidate"  - a real session this tool is willing to end.
      "keep"       - everything else, with the reason it was spared.

    RULE ONE, always on: never answered, and older than min_age_hours.
    A call that was never answered cannot be a conversation somebody is having.
    An answered call is left alone however old it is - a 200-hour answered
    channel might be a conference, a monitored line or a genuinely long call,
    and cutting one of those is exactly the harm this tool exists to prevent.

    RULE TWO, OFF unless allow_orphaned_bridge is True: answered, old, and its
    bridge partner no longer exists. This exists because of what the live
    switch actually showed on 2026-09-22. Of nine wedged real sessions, rule
    one reached one. The other eight were all `sofia/external-carrier/` legs,
    all ANSWERED, all stuck in `playback` of the recording announcement - and
    seven of the eight had a bridge partner that was already gone. They are
    half a call whose other half died, holding a real carrier leg to
    38.147.130.91 for up to 73 hours.

    The safety argument for rule two is different from rule one but not weaker:
    a bridged leg whose partner no longer exists cannot be talking to anybody
    on this platform. It is deliberately a separate, opt-in rule rather than a
    widening of rule one, because "we also end answered calls now" is a
    decision somebody should take on purpose.

    `partner_alive` must be explicitly False for rule two to fire. None means
    "not checked" and is treated as "leave it alone".

    Parked, conferenced, transferring, voicemail and loopback legs are excluded
    outright under both rules, at any age.
    """
    if not exists:
        return "orphan", "no session behind this row (uuid_exists=false)"

    name = str(row.get("name", ""))
    for prefix in PROTECTED_NAME_PREFIXES:
        if name.startswith(prefix):
            return "keep", "protected channel type (%s)" % prefix.rstrip("/")

    application = str(
        facts.get("variable_current_application", row.get("application", "")) or ""
    ).strip().lower()
    if application in PROTECTED_APPLICATIONS:
        return "keep", "protected application (%s)" % application

    try:
        created = int(row.get("created_epoch") or 0)
    except ValueError:
        return "keep", "unreadable creation time"
    if created <= 0:
        return "keep", "unreadable creation time"

    age_hours = (now_epoch - created) / 3600.0

    if _answered(facts):
        # Rule two. Off unless asked for, and it needs the partner to be known
        # gone - not merely unknown.
        if allow_orphaned_bridge and partner_alive is False and age_hours >= min_age_hours:
            return "candidate", (
                "answered but its bridge partner is gone, and %.1fh old "
                "(threshold %.1fh) [rule two]" % (age_hours, min_age_hours))
        return "keep", "answered - never reaped at any age under rule one"

    if age_hours < min_age_hours:
        return "keep", "only %.1fh old (threshold %.1fh)" % (age_hours, min_age_hours)

    return "candidate", "never answered and %.1fh old (threshold %.1fh)" % (
        age_hours, min_age_hours)


def survey(fs_cli=DEFAULT_FS_CLI, min_age_hours=DEFAULT_MIN_AGE_HOURS, now_epoch=None,
           allow_orphaned_bridge=False):
    """Walk every channel row once and classify it. Reads only."""
    now_epoch = int(now_epoch if now_epoch is not None else time.time())
    rows = show_channels(fs_cli)
    orphans, candidates, kept = [], [], []

    for row in rows:
        uuid = str(row.get("uuid") or "").strip()
        if not uuid:
            continue
        exists = uuid_exists(fs_cli, uuid)
        # uuid_dump is only asked of sessions that are real and old enough to
        # matter, so a busy switch is not walked field by field for nothing.
        facts = {}
        partner_alive = None
        if exists:
            try:
                created = int(row.get("created_epoch") or 0)
            except ValueError:
                created = 0
            if created and (now_epoch - created) / 3600.0 >= min_age_hours:
                facts = uuid_facts(fs_cli, uuid)
                partner = str(facts.get("variable_bridge_uuid") or "").strip()
                if partner and not partner.startswith("-ERR"):
                    partner_alive = uuid_exists(fs_cli, partner)

        verdict, reason = classify(row, exists, facts, now_epoch, min_age_hours,
                                   allow_orphaned_bridge, partner_alive)
        try:
            age_hours = round((now_epoch - int(row.get("created_epoch") or 0)) / 3600.0, 1)
        except ValueError:
            age_hours = None
        entry = {
            "uuid": uuid,
            "name": row.get("name"),
            "direction": row.get("direction"),
            "created": row.get("created"),
            "age_hours": age_hours,
            "dest": row.get("dest"),
            "company_uuid": facts.get("variable_company_uuid"),
            "answer_state": facts.get("Answer-State"),
            "application": facts.get("variable_current_application", row.get("application")),
            "bridge_uuid": facts.get("variable_bridge_uuid"),
            "partner_alive": partner_alive,
            "reason": reason,
        }
        {"orphan": orphans, "candidate": candidates, "keep": kept}[verdict].append(entry)

    return {
        "checked_at": now_epoch,
        "min_age_hours": min_age_hours,
        "rows_in_channel_table": len(rows),
        "real_sessions": len(rows) - len(orphans),
        "orphan_rows": len(orphans),
        "candidates": candidates,
        "orphans": orphans,
        "kept": kept,
    }


def _print_human(result):
    print("Channel table rows : %d" % result["rows_in_channel_table"])
    print("Real sessions      : %d" % result["real_sessions"])
    print("Orphan rows        : %d   <- inflate `show channels` and `sofia status`; "
          "no session to hang up" % result["orphan_rows"])
    print("Wedged candidates  : %d   <- never answered, older than %.1fh"
          % (len(result["candidates"]), result["min_age_hours"]))
    print()

    if result["candidates"]:
        print("WEDGED (a limiter applied to these legs would hold their tokens for ever):")
        for entry in result["candidates"]:
            print("  %s  %-6sh  company=%-38s %s"
                  % (entry["uuid"], entry["age_hours"],
                     entry["company_uuid"] or "unknown", entry["name"]))
            print("      %s" % entry["reason"])
        by_company = {}
        for entry in result["candidates"]:
            by_company[entry["company_uuid"] or "unknown"] = \
                by_company.get(entry["company_uuid"] or "unknown", 0) + 1
        print()
        print("  Tokens that would be held permanently, per company:")
        for company, count in sorted(by_company.items(), key=lambda kv: -kv[1]):
            print("    %-38s %d" % (company, count))
    else:
        print("No wedged candidates.")

    if result["orphans"]:
        print()
        print("ORPHAN ROWS (nothing to hang up - these need channel-table cleanup, "
              "a different fix):")
        for entry in result["orphans"][:20]:
            print("  %s  %-6sh  %s" % (entry["uuid"], entry["age_hours"], entry["name"]))
        if len(result["orphans"]) > 20:
            print("  ... and %d more" % (len(result["orphans"]) - 20))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Report wedged calls and orphan channel rows. Changes nothing.")
    parser.add_argument("--fs-cli", default=DEFAULT_FS_CLI)
    parser.add_argument("--min-age-hours", type=float, default=DEFAULT_MIN_AGE_HOURS)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--also-orphaned-bridge", action="store_true",
                        help="rule two: also list answered legs whose bridge partner is gone")
    args = parser.parse_args(argv)

    result = survey(args.fs_cli, args.min_age_hours,
                    allow_orphaned_bridge=args.also_orphaned_bridge)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        _print_human(result)
    return 0


if __name__ == "__main__":
    sys.exit(main())
