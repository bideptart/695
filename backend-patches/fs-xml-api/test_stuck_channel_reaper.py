#!/usr/bin/env python3
"""Tests for the stuck-channel detector and reaper.

The point of these is the CONTROLS, not the positive cases. Any rule that
selects something will pass a test that only ever shows it something it should
select. What matters here is that the rule refuses the six shapes it must never
touch, and that the test suite can actually fail - proved at the end by running
every fixture through a deliberately wrong rule and checking the wrong rule
gets caught.

The fixture at the top of POSITIVE is the real wedged call read from 181 on
2026-09-22: cee1a0a9-bcb3-4932-85ba-b77d1b9ba270, company dce7d7ea, created
2026-09-19 07:43:58 (epoch 1789803838), Answer-State early, current application
bridge to the carrier, 75 hours old and still up after its own four-hour
sched_hangup had fired.

    python3 test_stuck_channel_reaper.py
"""
import sys

from stuck_channel_report import classify
from stuck_channel_reaper import reap

# 2026-09-22 11:20:00 UTC, the moment the live readings in the docstrings were taken.
NOW = 1790075000

PASSED = []
FAILED = []


def check(name, got, want):
    if got == want:
        PASSED.append(name)
    else:
        FAILED.append("%s: got %r, wanted %r" % (name, got, want))


def row(uuid="u1", name="sofia/internal/1000@t.mycountrymobile.com",
        created=None, hours_old=75.0, application="bridge"):
    return {
        "uuid": uuid,
        "name": name,
        "direction": "inbound",
        "created_epoch": str(int(created if created is not None else NOW - hours_old * 3600)),
        "application": application,
        "dest": "+16469348292",
    }


def facts(answer_state="early", answered_time="0", application="bridge",
          company="dce7d7ea-d5d6-4c40-95e0-8cebd8d97081"):
    return {
        "Answer-State": answer_state,
        "Caller-Channel-Answered-Time": answered_time,
        "variable_current_application": application,
        "variable_company_uuid": company,
    }


# --------------------------------------------------------------------------
# POSITIVE - the rule must select these, or it does nothing useful at all.
# --------------------------------------------------------------------------
check("the real 181 wedge (75h, never answered, bridging)",
      classify(row(uuid="cee1a0a9-bcb3-4932-85ba-b77d1b9ba270", hours_old=75.0),
               True, facts(), NOW, 6)[0],
      "candidate")

check("never-answered leg just past the threshold (6.1h)",
      classify(row(hours_old=6.1), True, facts(), NOW, 6)[0],
      "candidate")

check("never-answered, ringing rather than early",
      classify(row(hours_old=20.0), True, facts(answer_state="ringing"), NOW, 6)[0],
      "candidate")

check("never-answered outbound carrier leg",
      classify(row(hours_old=30.0, name="sofia/external-carrier/777019@38.147.130.91"),
               True, facts(), NOW, 6)[0],
      "candidate")


# --------------------------------------------------------------------------
# CONTROLS - the rule must refuse every one of these. These are the tests that
# matter. Each is a way the reaper could drop a real customer call.
# --------------------------------------------------------------------------
check("CONTROL answered call, 200 hours old - never reaped at any age",
      classify(row(hours_old=200.0), True,
               facts(answer_state="answered", answered_time="1789803900"), NOW, 6)[0],
      "keep")

check("CONTROL answered call that still reports Answer-State early",
      classify(row(hours_old=200.0), True,
               facts(answer_state="early", answered_time="1789803900"), NOW, 6)[0],
      "keep")

check("CONTROL never-answered but only 1 hour old",
      classify(row(hours_old=1.0), True, facts(), NOW, 6)[0],
      "keep")

check("CONTROL never-answered at 3.9h - inside the dialplan's own 4h limit",
      classify(row(hours_old=3.9), True, facts(), NOW, 6)[0],
      "keep")

check("CONTROL orphan row - no session behind it, nothing to hang up",
      classify(row(hours_old=194.0), False, {}, NOW, 6)[0],
      "orphan")

check("CONTROL parked call, old and unanswered",
      classify(row(hours_old=100.0, application="park"), True,
               facts(application="park"), NOW, 6)[0],
      "keep")

check("CONTROL conference leg, old and unanswered",
      classify(row(hours_old=100.0, application="conference"), True,
               facts(application="conference"), NOW, 6)[0],
      "keep")

check("CONTROL attended transfer mid-consultation",
      classify(row(hours_old=100.0, application="att_xfer"), True,
               facts(application="att_xfer"), NOW, 6)[0],
      "keep")

check("CONTROL caller recording a voicemail",
      classify(row(hours_old=100.0, application="voicemail"), True,
               facts(application="voicemail"), NOW, 6)[0],
      "keep")

check("CONTROL loopback leg - the inside of an on-net call",
      classify(row(hours_old=100.0, name="loopback/16313091186-b"), True,
               facts(), NOW, 6)[0],
      "keep")

check("CONTROL unreadable channel (uuid_dump failed) is spared, not cut",
      classify(row(hours_old=100.0), True, {}, NOW, 6)[0],
      "keep")

check("CONTROL unreadable creation time is spared",
      classify({"uuid": "u", "name": "sofia/internal/x", "created_epoch": "",
                "application": "bridge"}, True, facts(), NOW, 6)[0],
      "keep")


# --------------------------------------------------------------------------
# RULE TWO - answered, old, bridge partner gone. Opt-in only.
# The fixture is 7a0a053f-3385-471d-8be5-aca2b452eac6 as read from 181 on
# 2026-09-22: an answered external-carrier leg stuck in playback of
# recording-announcement.wav for 75.8h, whose partner had already gone.
# --------------------------------------------------------------------------
_answered_old = facts(answer_state="answered", answered_time="1789803900",
                      application="playback")

check("RULE TWO OFF by default: answered orphaned-partner leg is spared",
      classify(row(hours_old=75.8, application="playback"), True, _answered_old, NOW, 6,
               allow_orphaned_bridge=False, partner_alive=False)[0],
      "keep")

check("RULE TWO ON: the real 181 orphaned carrier leg is selected",
      classify(row(uuid="7a0a053f-3385-471d-8be5-aca2b452eac6", hours_old=75.8,
                   name="sofia/external-carrier/7770116469348292@38.147.130.91",
                   application="playback"),
               True, _answered_old, NOW, 6,
               allow_orphaned_bridge=True, partner_alive=False)[0],
      "candidate")

check("CONTROL rule two ON but partner is ALIVE - spared",
      classify(row(hours_old=75.8, application="playback"), True, _answered_old, NOW, 6,
               allow_orphaned_bridge=True, partner_alive=True)[0],
      "keep")

check("CONTROL rule two ON but partner state UNKNOWN (None) - spared",
      classify(row(hours_old=75.8, application="playback"), True, _answered_old, NOW, 6,
               allow_orphaned_bridge=True, partner_alive=None)[0],
      "keep")

check("CONTROL rule two ON but only 2h old - spared",
      classify(row(hours_old=2.0, application="playback"), True, _answered_old, NOW, 6,
               allow_orphaned_bridge=True, partner_alive=False)[0],
      "keep")

check("CONTROL rule two never overrides a protected application (conference)",
      classify(row(hours_old=100.0, application="conference"), True,
               facts(answer_state="answered", answered_time="1", application="conference"),
               NOW, 6, allow_orphaned_bridge=True, partner_alive=False)[0],
      "keep")

check("CONTROL rule two never overrides a loopback leg",
      classify(row(hours_old=100.0, name="loopback/16313091186-b"), True, _answered_old,
               NOW, 6, allow_orphaned_bridge=True, partner_alive=False)[0],
      "keep")

check("CONTROL rule two does not resurrect orphan rows",
      classify(row(hours_old=194.0), False, {}, NOW, 6,
               allow_orphaned_bridge=True, partner_alive=False)[0],
      "orphan")


# --------------------------------------------------------------------------
# The reaper itself does nothing unless asked.
# --------------------------------------------------------------------------
_candidate = [{"uuid": "u1", "company_uuid": "c1", "name": "n", "age_hours": 75.0,
               "answer_state": "early", "application": "bridge", "reason": "r"}]


def _explode(*_args, **_kwargs):
    raise AssertionError("dry run must not call fs_cli at all")


check("dry run ends nothing and calls no fs_cli",
      reap(_candidate, fs_cli="/nonexistent", apply=False)[0]["result"],
      "would be ended (dry run)")

check("dry run records applied=False",
      reap(_candidate, fs_cli="/nonexistent", apply=False)[0]["applied"],
      False)

check("--max caps one run",
      len(reap(_candidate * 50, fs_cli="/nonexistent", apply=False, max_per_run=3)),
      3)


# --------------------------------------------------------------------------
# THE CONTROL ON THE TEST SUITE ITSELF.
#
# Everything above passes against the real rule. That proves nothing unless the
# same fixtures FAIL against a rule that is wrong. Here is a rule that reaps on
# age alone - the obvious, tempting, dangerous version - run over the same
# control fixtures. If the suite is worth anything, this wrong rule must be
# caught reaping things the real rule spared.
# --------------------------------------------------------------------------
def naive_age_only(_row, exists, _facts, now, min_age):
    """The wrong rule: old enough, therefore reap it."""
    if not exists:
        return "orphan", "orphan"
    age = (now - int(_row.get("created_epoch") or 0)) / 3600.0
    return ("candidate" if age >= min_age else "keep"), "age only"


_would_have_been_cut = []
for label, r, ex, f in [
    ("answered 200h", row(hours_old=200.0), True,
     facts(answer_state="answered", answered_time="1789803900")),
    ("parked 100h", row(hours_old=100.0, application="park"), True, facts(application="park")),
    ("conference 100h", row(hours_old=100.0, application="conference"), True,
     facts(application="conference")),
    ("voicemail 100h", row(hours_old=100.0, application="voicemail"), True,
     facts(application="voicemail")),
    ("loopback 100h", row(hours_old=100.0, name="loopback/16313091186-b"), True, facts()),
    ("unreadable 100h", row(hours_old=100.0), True, {}),
]:
    if classify(r, ex, f, NOW, 6)[0] == "keep" and naive_age_only(r, ex, f, NOW, 6)[0] == "candidate":
        _would_have_been_cut.append(label)

check("the age-only rule would have cut 6 calls the real rule spared "
      "(proves these controls can fail)",
      len(_would_have_been_cut), 6)


# --------------------------------------------------------------------------
print("%d passed, %d failed" % (len(PASSED), len(FAILED)))
if _would_have_been_cut:
    print("suite control: an age-only rule would have ended %s"
          % ", ".join(_would_have_been_cut))
for failure in FAILED:
    print("FAIL: %s" % failure)
sys.exit(1 if FAILED else 0)
