#!/usr/bin/env python3
"""C14 - the live call router, brought level with the settings engine.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py on 181, AFTER the C10, C4 and
C13 switch patches. The full chain, with the md5 each step produces, is in
README.md; this patcher refuses anything but the last link.

FOUR EDITS

  1  resolve_policy_node(): a lock asserts NO value. When the level that locked
     applied none of its own, the person's own value stands and is frozen -
     whatever a level ABOVE the lock applied as a default. This is correction 2
     of the C5 audit, made on the switch, and src/lib/settings-resolver.ts says
     in its own header that the switch needs it.

  2  the *97 mailbox: PIN strength is judged against the person's OFFICE rule
     where there is one, and the company's otherwise. Nearest wins, not
     strictest, per C10's decision 1. verify-voicemail-pin.lua is untouched.

  3  department_record(): the group's own mailbox block is carried into the
     record, so C10's group_mailbox can see one at all. Today it cannot: the
     SELECT never produced a `voicemail` key, so group_mailbox_enabled() was
     False for every department on the platform.

  4  the AI branch moves BELOW C13's open/closed decision, so an AI-routed
     number is gated by business hours like the other five route types.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing anywhere under the
              target root - no candidate file, no __pycache__.
  --apply     writes the backup in the same operation as the change, before it.
  --rollback  two phases, both md5-verified.

Refuses a foreign file with exit code 3. Idempotent. NOTHING HERE HAS BEEN RUN
ON ANY LIVE HOST. Deploy is not approved.
"""

import argparse
import hashlib
import os
import py_compile
import shutil
import tempfile
import time

# --check promises no write, so no interpreter this script starts writes
# bytecode either.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_C14_SWITCH_POLICY_PARITY"

DEFAULT_ROOT = "/opt/fs-xml-api-1.2.5"
ROUTER = "dialplan_service.py"

# The markers this patch REQUIRES, checked by name, because an md5 says WHICH
# file and a marker says WHICH CHANGE.
#
#   C4   edit 2 reads the office through the policy path C4 makes work, and
#        edit 4's holiday judgement rides on the office clock C4 installs.
#   C13  edit 4 MOVES the AI branch below C13's decision. Without that decision
#        in the file there is nothing to move it below and the edit is a no-op
#        dressed up as a change.
REQUIRED_MARKERS = (
    ("MCM_C4_OFFICE_HOURS", "backend-patches/switch/c4-office-hours-resolved"),
    ("MCM_C13_ROUTING_OPTIONS", "backend-patches/switch/c13-open-closed-routing"),
)

# ADVISORY, not required. Edit 3 puts a `voicemail` key on the department record
# and nothing reads it until C10's group_mailbox lands, so with C10 absent the
# edit is byte-identical to today's behaviour rather than wrong. C10's own
# patcher pins a dialplan md5 that no longer exists on 181 and has no
# --accept-md5, so it CANNOT be applied today at all; gating this package on it
# would block a change that does not depend on it.
ADVISORY_MARKERS = (
    ("MCM_C10_GROUP_MAILBOX", "backend-patches/c10-voicemail-levels (group mailbox)"),
)

# dialplan_service.py with C4 then C13 applied, computed on 215 from the live
# bytes read off 181 at 14:14 UTC on 21 September 2026
# (22be917025c0fb7b5d84f815a3f76630, 310,231 bytes, mtime 14:02:59).
#
# ONE md5, not a set: there is exactly one reachable predecessor state today.
# **It is expected to be re-cut.** Another session patched this file three times
# on 21 September alone, so the live bytes move faster than any pin. Re-read the
# file on the day of deploy, re-run the chain in README.md §1, and name the hash
# the previous step PRINTED with --accept-md5.
KNOWN_MD5 = "4fee636692391c4be50af1f1d128ca4d"

# The md5s a rollback may restore: the file this patcher replaced.
KNOWN_GOOD_MD5S = (KNOWN_MD5,)


# --------------------------------------------------------------------------
# Edit 1 - a lock asserts no value
# --------------------------------------------------------------------------

OLD_1 = '''        elif user_node is not None:
            value, source = user_node, "user"
    return value, source, locked_by'''

NEW_1 = '''        elif user_node is not None:
            value, source = user_node, "user"
    # ''' + MARKER + ''': a lock asserts NO value. Where the level that locked
    # applied none of its own, the person's own value stands and is frozen.
    if locked_by is not None and source != locked_by and user_node is not None:
        value, source = user_node, "user"
    return value, source, locked_by'''


# --------------------------------------------------------------------------
# Edit 2a - the resolved PIN rule, and a digest that can judge it
# --------------------------------------------------------------------------

OLD_2A = '''def voicemail_pin_digest(company_uuid, user_uuid, minimum_length=4):'''

NEW_2A = '''# ''' + MARKER + ''': the PIN rule resolved the way the server resolves it.
# The twin of resolvePinPolicy in backend-patches/c10-voicemail-levels/src/
# voicemailPinRules.js: the office's rule wins outright where there is one, the
# company's otherwise, and the rule is never optional - there is no apply flag
# and no lock flag on it, because a PIN rule that a person could switch off is
# not a rule. NEAREST wins, not strictest: an office may except itself
# downwards, which is C10's acceptance test 1.
PIN_LENGTH_FLOOR = 4
PIN_LENGTH_CEILING = 10
PIN_POLICY_KEYS = ("min_length", "no_repeats", "no_sequences",
                   "expiry_days", "lockout_attempts")
DEFAULT_PIN_RULE = {"min_length": PIN_LENGTH_FLOOR,
                    "no_repeats": False, "no_sequences": False}


def _c14_clamped_int(value, low, high):
    """`clampedInt` from voicemailPinRules.js, exactly: None for anything that
    is not a finite number, otherwise floored into the window."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    floored = int(math.floor(number))
    if floored < low:
        return low
    if floored > high:
        return high
    return floored


def _c14_pin_rule_from(node):
    """One stored pin_policy node as a rule, or None when the level states no
    rule. `readPinPolicy`'s own test: a node with none of the five keys is not
    a rule, and a rule with no usable min_length falls to the floor."""
    node = _as_object(node)
    if not any(key in node for key in PIN_POLICY_KEYS):
        return None
    minimum = _c14_clamped_int(node.get("min_length"),
                              PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING)
    return {
        "min_length": minimum if minimum else PIN_LENGTH_FLOOR,
        "no_repeats": node.get("no_repeats") is True,
        "no_sequences": node.get("no_sequences") is True,
    }


def effective_voicemail_pin_rule(company_uuid, db_name=None, site_uuid=None):
    """(rule, source) for this person. source is "office", "company" or
    "default".

    Every lookup failure falls back to exactly today's answer - the company
    minimum - and says so once. A PIN rule must never raise into a call.
    """
    try:
        office = _c14_pin_rule_from(
            _as_object(site_policy_section(company_uuid, site_uuid, "voicemail_pin")
                       ).get("pin_policy"))
        if office:
            return office, "office"
        if db_name:
            stored = _c14_pin_rule_from(
                _as_object(company_section(db_name, "voicemail_pin")).get("pin_policy"))
            if stored:
                return stored, "company"
    except Exception as e:
        log("error", "voicemail PIN rule lookup failed, using the company minimum: %s" % e,
            company=company_uuid, site=site_uuid)
    rule = dict(DEFAULT_PIN_RULE)
    rule["min_length"] = company_voicemail_pin_min_length(company_uuid)
    return rule, "company"


def _c14_pin_repeated(pin):
    return len(pin) > 1 and len(set(pin)) == 1


def _c14_pin_sequence(pin):
    if len(pin) < 3:
        return False
    steps = [ord(pin[i]) - ord(pin[i - 1]) for i in range(1, len(pin))]
    return all(s == 1 for s in steps) or all(s == -1 for s in steps)


def voicemail_pin_weak(pin, rule=None, minimum_length=PIN_LENGTH_FLOOR):
    """True when this configured PIN does not satisfy the rule in force. The
    same order of refusals as `checkPin` on the server, minus the digits and
    ceiling tests, which voicemail_pin_digest has already made."""
    rule = rule if isinstance(rule, dict) else {}
    minimum = _c14_clamped_int(rule.get("min_length", minimum_length),
                               PIN_LENGTH_FLOOR, PIN_LENGTH_CEILING) or PIN_LENGTH_FLOOR
    if len(pin) < minimum:
        return True
    if rule.get("no_repeats") is True and _c14_pin_repeated(pin):
        return True
    if rule.get("no_sequences") is True and _c14_pin_sequence(pin):
        return True
    return False


def voicemail_pin_digest(company_uuid, user_uuid, minimum_length=4, rule=None):'''


OLD_2B = '''    state = "configured" if len(pin) >= minimum_length else "configured-weak"'''

NEW_2B = '''    # ''' + MARKER + ''': length, and the rest of the rule in force with it.
    state = "configured-weak" if voicemail_pin_weak(pin, rule, minimum_length) else "configured"'''


OLD_2C = '''        rollout = voicemail_pin_rollout(company_uuid)
        minimum_pin_length = company_voicemail_pin_min_length(company_uuid)
        pin_hash, pin_state = voicemail_pin_digest(company_uuid, user_uuid, minimum_pin_length)'''

NEW_2C = '''        rollout = voicemail_pin_rollout(company_uuid)
        # ''' + MARKER + ''': the person's own office rule, where the office has
        # one. A company with no office row and no stored rule reads exactly the
        # company minimum it reads today.
        pin_rule, pin_rule_source = effective_voicemail_pin_rule(
            company_uuid, db_name, user.get("site_uuid"))
        minimum_pin_length = pin_rule["min_length"]
        pin_hash, pin_state = voicemail_pin_digest(
            company_uuid, user_uuid, minimum_pin_length, pin_rule)'''


OLD_2D = '''            pin_minimum=minimum_pin_length, pin_policy_version=rollout["version"],'''

NEW_2D = '''            pin_minimum=minimum_pin_length, pin_rule_source=pin_rule_source,
            pin_policy_version=rollout["version"],'''


# --------------------------------------------------------------------------
# Edit 3 - a department's own mailbox block reaches group_mailbox at all
# --------------------------------------------------------------------------

OLD_3 = '''        "call_waiting": handling.get("call_waiting") not in (False, 0, "false", "FALSE", "0", "NO", "no", "off"),
    }'''

NEW_3 = '''        "call_waiting": handling.get("call_waiting") not in (False, 0, "false", "FALSE", "0", "NO", "no", "off"),
        # ''' + MARKER + ''': the group's OWN mailbox block. Without this key
        # C10's group_mailbox_enabled() is False for every department that has
        # ever existed, because the record it is handed has never carried one.
        # Two homes are read because `forward_call_actions` is where this table
        # keeps call_handling and ring_strategy both; neither home is populated
        # on any tenant today, so an empty dict here is exactly today's route.
        "voicemail": (_as_object(settings.get("voicemail"))
                      or _as_object(handling.get("voicemail"))),
    }'''


# --------------------------------------------------------------------------
# Edit 4 - the AI branch moves below C13's open/closed decision
# --------------------------------------------------------------------------

AI_BRANCH = '''    # ─────────────────────────────────────────────────────────────────────────────
    # Captain AI voice routing — add inside build_inbound_dialplan(), ALONGSIDE the
    # other terminal route_type handlers (where `context` is already in scope, e.g.
    # right before the main `if route_type == "QUEUE":` dispatch). An AI-flagged DID
    # sends the caller to the Captain voice agent over LiveKit Cloud SIP.
    #
    # How it fits what already exists:
    #  • enable-ai-routing (default-api) writes forward_call_actions =
    #    {"call_handling":{"business_hours":{"type":"AI","value":"<assistant>"}}}
    #  • we dial the LiveKit SIP host the same way carriers are dialled here —
    #    directly on the external-carrier profile by host — so NO gateway/rescan.
    #  • the called DID is the SIP To user; the LiveKit inbound trunk (allowed from
    #    104.194.8.181) opens a room and dispatches the `captain-voice` agent, which
    #    resolves the assistant FROM that number via captain-api. No X- headers needed.
    #
    # Placing it after the blocked-caller / hours guards means a blocked caller and
    # closed-hours still apply first (recommended). Placing it right after
    # route_type/route_value is read makes AI unconditional. Pick deliberately.
    if route_type == "AI":
        livekit_sip_host = os.environ.get("CAPTAIN_AI_SIP_URL", "").strip() or "mcm-unified-ucaas-e5gjzymw.sip.livekit.cloud"
        did_user = re.sub(r\'^\\+\', \'\', str(dest))
        caller_user = re.sub(r"\\D", "", str(params.get("Caller-Caller-ID-Number") or "")) or did_user
        if livekit_sip_host.startswith(("127.", "localhost", SERVER_IP)):
            # Self-hosted LiveKit SIP on this box: dial it directly, like 254.
            ai_bridge = ("{leg_timeout=45,absolute_codec_string=\'PCMU,PCMA\',sip_from_uri=sip:%s@%s}"
                         "sofia/internal/%s@%s" % (caller_user, SERVER_IP, did_user, livekit_sip_host))
        else:
            ai_bridge = ("{sip_h_X-Outbound=Y,absolute_codec_string=\'PCMU,PCMA\',rtcp_mux=false,"
                         "sip_route_uri=sip:127.0.0.1:5060,sip_from_uri=sip:%s@%s}"
                         "sofia/external-carrier/%s@%s" % (caller_user, SERVER_IP, did_user, livekit_sip_host))
        actions = [
            {"application": "set",    "data": "hangup_after_bridge=true"},
            {"application": "set",    "data": "continue_on_fail=false"},
            # carry the FreeSWITCH channel uuid so a transcript/session can correlate
            {"application": "set",    "data": "sip_h_X-AiSessionId=${uuid}"},
            {"application": "answer", "data": ""},
            {"application": "bridge", "data": ai_bridge},
        ]
        log("info", "captain AI voice route", did=dest, company=company_uuid)
        return build_internal_xml("public", "captain-ai-%s" % did_user, actions)
    # ─────────────────────────────────────────────────────────────────────────────
'''

OLD_4A = AI_BRANCH

NEW_4A = '''    # ''' + MARKER + ''': the AI branch used to sit here and now sits below
    # C13's open/closed decision, so an AI-routed number is gated by business
    # hours like the other five route types. Nothing else about it changed.
'''

OLD_4B = '''    if route_type == "QUEUE":
        queue_closed_type, queue_closed_value = queue_closed_route(
            route_value,
            lambda hours: business_hours_state(hours) == OPERATIONAL_HOURS_CLOSED,
            log=log,
        )'''

NEW_4B = AI_BRANCH + '''
''' + OLD_4B


EDITS = [
    ("a lock asserts no value", OLD_1, NEW_1),
    ("the resolved PIN rule", OLD_2A, NEW_2A),
    ("judge the PIN against the whole rule", OLD_2B, NEW_2B),
    ("read the office rule at the *97 inbox", OLD_2C, NEW_2C),
    ("name the level in the inbox log line", OLD_2D, NEW_2D),
    ("carry the group's own mailbox block", OLD_3, NEW_3),
    ("lift the AI branch out", OLD_4A, NEW_4A),
    ("put the AI branch below the hours decision", OLD_4B, NEW_4B),
]

# `math` is used by the new clamp and is not imported by the live router.
OLD_IMPORT = '''import hashlib'''
NEW_IMPORT = '''import hashlib
import math  # ''' + MARKER + ''': the PIN clamp floors a float the way the server does.'''

EDITS.insert(0, ("import math", OLD_IMPORT, NEW_IMPORT))


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def py_check(path):
    """`py_compile` on the exact bytes, with the output written where we say so
    no __pycache__ can appear beside a live service."""
    with tempfile.TemporaryDirectory() as scratch:
        try:
            py_compile.compile(path, cfile=os.path.join(scratch, "check.pyc"), doraise=True)
        except py_compile.PyCompileError as error:
            return False, str(error)
    return True, ""


def patched_text(original):
    """The patched source, or SystemExit naming the anchor that moved."""
    out = original
    for name, old, new in EDITS:
        if old not in out:
            raise SystemExit(
                "REFUSING: anchor not found for '%s'.\n"
                "This patcher was written for the C10+C4+C13 stack (md5 %s).\n"
                "Re-read the file and re-cut the anchors." % (name, KNOWN_MD5))
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor for '%s' appears %d times, expected once."
                             % (name, out.count(old)))
        out = out.replace(old, new, 1)
    return out


def missing_markers(text):
    return [(marker, package) for marker, package in REQUIRED_MARKERS if marker not in text]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="fs-xml-api install root")
    parser.add_argument("--apply", action="store_true", help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    parser.add_argument("--accept-md5", dest="accept_md5", default=None,
                        help="authorise one drifted md5 by naming it")
    args = parser.parse_args(argv)

    router = os.path.join(args.root, ROUTER)
    if not os.path.isfile(router):
        raise SystemExit("REFUSING: %s does not exist." % router)

    if args.rollback:
        return rollback(router, args.accept_md5)

    current = read(router)
    current_md5 = md5_of(router)
    already = MARKER in current

    print("file    %s" % router)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present - already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    absent = missing_markers(current)
    if absent:
        """Exit 3: a stack this patch was not written to sit on is the same
        class of answer as a foreign file, and a deploy script must be able to
        tell it from a crash without reading English."""
        print("\nREFUSING: this patch stacks on others and they are not all here.")
        for marker, package in absent:
            print("  missing %-24s from %s" % (marker, package))
        print("Apply them in the order in README.md, then run this again.")
        return 3

    for marker, package in ADVISORY_MARKERS:
        if marker not in current:
            print("\nnote: %s is absent (%s)." % (marker, package))
            print("      Edit 3 still applies and is byte-identical to today's routing\n"
                  "      without it — nothing reads the key it adds until C10 lands.")

    if current_md5 != KNOWN_MD5 and current_md5 != (args.accept_md5 or ""):
        print(
            "\nREFUSING: this file's md5 is %s, not the %s this patcher was\n"
            "written for. Read the file, then re-run with --accept-md5 %s if the\n"
            "difference is understood." % (current_md5, KNOWN_MD5, current_md5))
        return 3

    new_text = patched_text(current)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)

    # --check must leave nothing under the target root, so the candidate is
    # compiled in a temporary directory of our own and never beside the router.
    with tempfile.TemporaryDirectory() as scratch:
        candidate = os.path.join(scratch, ROUTER)
        with open(candidate, "w", encoding="utf-8") as handle:
            handle.write(new_text)
        ok, message = py_check(candidate)
    if not ok:
        raise SystemExit("REFUSING: the patched router does not parse.\n%s" % message)
    print("the patched router compiles.")

    if not args.apply:
        print("\n--check only. Nothing was written, anywhere. Re-run with --apply.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c14-policy-parity-%s" % (router, stamp)

    # The backup is written in the same operation as the change, before it.
    shutil.copy2(router, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    # `.py`, not `.c14-tmp`: py_compile decides by extension too.
    tmp = router[: -len(".py")] + ".c14-tmp.py"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = py_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched router does not parse.\n%s" % message)
    os.replace(tmp, router)

    print("patched %s  (md5 %s)" % (router, md5_of(router)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(router, accept_md5=None):
    directory = os.path.dirname(router) or "."
    prefix = os.path.basename(router) + ".bak-c14-policy-parity-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    backup_md5 = md5_of(newest)
    print("restoring %s" % newest)
    print("md5       %s" % backup_md5)

    # Same --accept-md5 escape hatch as c4/c13/c10: a hop applied on a
    # re-cut base leaves a backup whose md5 is not KNOWN_MD5, and only the
    # operator who named that base at --apply time may name it again here.
    allowed = KNOWN_GOOD_MD5S + ((accept_md5,) if accept_md5 else ())
    """PHASE ONE: the backup is the file this patcher replaced, or nothing
    moves. Checked before a single byte is written."""
    if backup_md5 not in allowed:
        print("REFUSING: that backup's md5 is not one this patcher replaced (%s).\n"
              "Restoring it would install bytes nobody has looked at.\n"
              "If this patch was applied on a re-cut base with --accept-md5, roll\n"
              "back with the same --accept-md5 %s."
              % (", ".join(KNOWN_GOOD_MD5S), backup_md5))
        return 3

    # CA-Q13: the LIVE file must still be what this patcher left behind. A
    # foreign edit made after --apply is refused, never silently overwritten;
    # --accept-md5 naming the live md5 is the deliberate override.
    live_md5 = md5_of(router)
    if live_md5 == backup_md5:
        print("already rolled back: the live file is the backup (md5 %s). Nothing written." % live_md5)
        return 0
    try:
        expected_live = hashlib.md5(patched_text(read(newest)).encode("utf-8")).hexdigest()
    except SystemExit:
        expected_live = None
    if live_md5 != expected_live and live_md5 != (accept_md5 or ""):
        print("REFUSING: the live file is %s, not the %s this patch produced from that backup.\n"
              "Something else changed it after --apply; rolling back now would destroy that\n"
              "change. Read the file, then re-run with --accept-md5 %s if the difference is\n"
              "understood." % (live_md5, expected_live, live_md5))
        return 3

    shutil.copy2(newest, router)

    """PHASE TWO: what is on disk now is what the backup held, the marker this
    patch wrote is gone, and the result compiles."""
    restored_md5 = md5_of(router)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if MARKER in read(router):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % MARKER)
        return 3
    ok, message = py_check(router)
    if not ok:
        print("REFUSING TO CLAIM SUCCESS: the restored file does not compile.\n%s" % message)
        return 3
    print("restored  %s  (md5 %s)" % (router, restored_md5))
    print("\nNOT RELOADED. The process is still running the patched code until\n"
          "somebody restarts it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
