#!/usr/bin/env python3
"""Half two of two: end the wedged calls the detector found. OFF BY DEFAULT.

Read `stuck_channel_report.py` first. It explains why wedged calls exist on
181, why they matter far more once a channel limiter counts the path they sit
on, and what an orphan row is. This program does nothing that program does not
already show you.

The one thing to understand before running it
---------------------------------------------
**A reaped call cannot be restored.** There is no undo. That is why this is a
separate program from the detector, why it does nothing without `--reap`, and
why the rule below is narrower than it could be. Hanging up channels on a live
switch is itself a way to drop customer calls - the cure has the same shape as
the disease, and the only protection is being strict about what qualifies.

The rule, and why it is this rule
---------------------------------
A channel is reaped only when ALL of these hold (`classify()` in the detector
is the single implementation; this program imports it rather than restating it,
so what is reported and what is acted on can never drift):

  1. `uuid_exists` is true. A real, lockable session - not an orphan row.
     An orphan has no session to hang up, so reaping cannot help it.
  2. **It has never been answered.** `Answer-State` is early or ringing and
     `Caller-Channel-Answered-Time` is 0. This is the load-bearing condition.
  3. It is older than `--min-age-hours`, default 6. The dialplan's own declared
     maximum for an outbound call is `sched_hangup +14400 ALLOTTED_TIMEOUT` -
     four hours. Six is that limit plus half again, so nothing is ever touched
     until it has outlived the system's own timer with margin.
  4. Its current application is not park, conference, att_xfer or voicemail.
  5. It is not a `loopback/` leg.

Rule one only reaches part of the problem, and here is the measurement
----------------------------------------------------------------------
Run against 181 on 2026-09-22, the detector found 40 channel rows, 23 of them
orphans, 17 real sessions, and **nine** wedged. Rule one reached exactly one.

The other eight were all `sofia/external-carrier/` legs to 38.147.130.91, all
ANSWERED, all stuck in `playback` - seven of them playing
`/etc/freeswitch/sounds/mcm/recording-announcement.wav` - aged 6.4 to 75.8
hours. **Seven of the eight had a bridge partner that no longer existed.** They
are half a call whose other half died, holding a real carrier leg for days.

That is a root cause worth fixing properly: the recording-announcement playback
does not return. Reaping is the bandage, not the cure.

`--also-orphaned-bridge` (RULE TWO) - opt in, never default
------------------------------------------------------------
Ends answered legs that are older than the threshold AND whose `bridge_uuid`
names a session that no longer exists. The safety argument is different from
rule one but not weaker: a bridged leg whose partner is gone cannot be talking
to anybody on this platform. `partner_alive` must be explicitly False - merely
unknown is not enough.

It is a separate flag rather than a widening of rule one because "we also end
answered calls now" is a decision somebody should take deliberately, having
read this paragraph. Reaping the one rule-one candidate will in any case take
its live partner with it when the bridge tears down, so rule one alone clears
two of the nine.

What it deliberately will NOT touch, and why
--------------------------------------------
  * **Any answered call, however old** - unless rule two is switched on AND its
    bridge partner is known to be gone. This is the rule I would defend hardest.
    A 200-hour answered channel might be a conference, a monitored line, or a
    genuinely long call. An unanswered channel cannot be a conversation anybody
    is having, so "never answered" is the only condition under which ending a
    call is certainly not ending a conversation.
  * **An answered call whose partner state is unknown**, even under rule two.
  * **Anything it cannot read.** If `uuid_dump` fails, `_answered()` resolves
    to "answered", which means keep. Unreadable is spared, never cut.
  * **Orphan rows.** No session exists, so there is nothing to hang up. They
    still inflate `show channels` and `sofia status`; that needs channel-table
    cleanup, which is a different fix and not this one.
  * **Parked, conferenced, transferring and voicemail legs**, at any age. Each
    owns its own lifetime by design.
  * **Loopback legs.** Killing one half of an on-net pair leaves the other half
    in exactly the state this tool exists to clear.

Rollback
--------
Nothing is patched, so there is no file to restore. This script is standalone
and wired into nothing: **the rollback is to stop invoking it** - remove the
cron entry or timer that calls it, and it has no further effect. Confirm with
`crontab -l` and `systemctl list-timers`.

The effect on calls cannot be rolled back. What exists instead is an audit
trail: every reap appends one JSON line to `--journal` (default
/var/log/mcm-stuck-reaper.jsonl) recording the uuid, company, age, answer
state, application and the hangup result, before and independently of whether
the kill succeeded. Any call this program ended is identifiable from that file.

Hangup cause
------------
`ALLOTTED_TIMEOUT`, matching the cause the dialplan's own `sched_hangup`
already intends for this path, so a reaped call's CDR reads consistently with
the design rather than looking like a new kind of failure.

Usage
-----
    stuck_channel_reaper.py --check        # dry run: name every call it WOULD end
    stuck_channel_reaper.py                # same as --check; doing nothing is the default
    stuck_channel_reaper.py --reap         # actually end them
    stuck_channel_reaper.py --reap --max 5 # and never more than 5 in one run
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from stuck_channel_report import (  # noqa: E402
    DEFAULT_FS_CLI,
    DEFAULT_MIN_AGE_HOURS,
    run_fs,
    survey,
)

DEFAULT_JOURNAL = "/var/log/mcm-stuck-reaper.jsonl"
HANGUP_CAUSE = "ALLOTTED_TIMEOUT"

# A ceiling on one run. If the detector ever returns a large number of
# candidates, that is a fault worth a human looking at it, not a reason to hang
# up a large number of calls unattended.
DEFAULT_MAX_PER_RUN = 10


def journal(path, record):
    """Append one audit line. A journal that cannot be written never stops a
    run from being recorded on stdout, but it is reported as a failure."""
    record["at"] = int(time.time())
    try:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, sort_keys=True) + "\n")
        return True
    except OSError as error:
        print("WARNING: could not write journal %s: %s" % (path, error), file=sys.stderr)
        return False


def reap(candidates, fs_cli=DEFAULT_FS_CLI, journal_path=DEFAULT_JOURNAL, apply=False, max_per_run=DEFAULT_MAX_PER_RUN):
    """End each candidate, or with apply=False just say what would be ended.

    Returns the list of result records. Writes nothing and calls no fs_cli
    command that changes state unless apply is True.
    """
    results = []
    for entry in candidates[:max_per_run]:
        record = {
            "uuid": entry["uuid"],
            "company_uuid": entry.get("company_uuid"),
            "name": entry.get("name"),
            "age_hours": entry.get("age_hours"),
            "answer_state": entry.get("answer_state"),
            "application": entry.get("application"),
            "reason": entry.get("reason"),
            "cause": HANGUP_CAUSE,
            "applied": bool(apply),
        }
        if apply:
            # Re-check immediately before acting. The detector's survey may be
            # seconds old and the call may have ended on its own in between;
            # killing a uuid that has been reused would end the wrong call.
            still_there = run_fs(fs_cli, "uuid_exists %s" % entry["uuid"]) == "true"
            if not still_there:
                record["result"] = "skipped: gone before we acted"
            else:
                out = run_fs(fs_cli, "uuid_kill %s %s" % (entry["uuid"], HANGUP_CAUSE))
                record["result"] = out if out is not None else "fs_cli call failed"
            record["journalled"] = journal(journal_path, dict(record))
        else:
            record["result"] = "would be ended (dry run)"
        results.append(record)

    skipped = len(candidates) - len(results)
    if skipped > 0:
        print("NOTE: %d further candidate(s) left untouched by --max %d"
              % (skipped, max_per_run), file=sys.stderr)
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="End wedged, never-answered calls. Does nothing without --reap.")
    parser.add_argument("--fs-cli", default=DEFAULT_FS_CLI)
    parser.add_argument("--min-age-hours", type=float, default=DEFAULT_MIN_AGE_HOURS)
    parser.add_argument("--journal", default=DEFAULT_JOURNAL)
    parser.add_argument("--max", type=int, default=DEFAULT_MAX_PER_RUN)
    parser.add_argument("--check", action="store_true",
                        help="dry run (this is also what happens with no flags at all)")
    parser.add_argument("--reap", action="store_true",
                        help="actually end the calls. Without this nothing is ended.")
    parser.add_argument("--also-orphaned-bridge", action="store_true",
                        help="RULE TWO, off by default: also end answered legs whose "
                             "bridge partner no longer exists. Read the docstring first.")
    args = parser.parse_args(argv)

    if args.reap and args.check:
        parser.error("--check and --reap contradict each other; pick one")

    result = survey(args.fs_cli, args.min_age_hours,
                    allow_orphaned_bridge=args.also_orphaned_bridge)
    candidates = result["candidates"]

    print("Channel table rows %d / real sessions %d / orphan rows %d / candidates %d"
          % (result["rows_in_channel_table"], result["real_sessions"],
             result["orphan_rows"], len(candidates)))

    if not candidates:
        print("Nothing to do.")
        return 0

    if not args.reap:
        print("DRY RUN - nothing will be ended. Add --reap to act.")

    for record in reap(candidates, args.fs_cli, args.journal,
                       apply=args.reap, max_per_run=args.max):
        print("  %s  company=%-38s %sh  %s"
              % (record["uuid"], record["company_uuid"] or "unknown",
                 record["age_hours"], record["result"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
