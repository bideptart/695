#!/usr/bin/env python3
"""Caller-ID policy — the two Company Calling Permissions caller-ID controls,
enforced on the switch, beside the transfer flags it already enforces.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py on 181, AFTER the C4, C13,
C14, C10-group-mailbox, C12-caller-id-name and C12-room-operators switch
patches (rung 7 of the router ladder; README.md has the chain and the md5 at
each step). This patcher refuses anything but that state.

CA-Q10: `company_calling_permissions.caller_id.allow_hidden` and
`.allow_office_or_group_number` (Company Calling Permissions screen: "Allow
hidden caller ID", "Allow office/group number as caller ID") have ZERO
readers anywhere in the live router, socket-api, esl-manager or the
default-api dist. The settings page is their only reader and writer. A
company that switched the second one off believes users cannot present an
office/group number they are not assigned; today they can.

TWO EDITS

  1  hidden_caller_id_allowed() and office_or_group_caller_id_allowed(): two
     new company_calling_permissions readers, the same shape as
     external_transfer_allowed() and its siblings a few lines above them —
     fail-OPEN when the key is unset or the section cannot be read, exactly
     the same direction as every other calling-rule read in this file.

  2  build_user_dialplan(), the outbound leg: the site rule that decides
     MAIN/CUSTOM/BLANK presentation is read ONCE and passed through
     caller_id_policy_gate() before it reaches site_caller_id_actions() and
     the C12 caller-ID-name override, so both act on the same, possibly
     policy-filtered rule and number:
       (a) BLANK (withheld) + allow_hidden=false -> the BLANK rule is
           dropped, which leaves the number exactly as it was already
           resolved (the caller's own DID when they have one, the company
           default otherwise) rather than hidden.
       (b) the resolved number is a DID this company owns
           (company_owns_did, the same ownership test display_number's "R"
           rule and the campaign override already use) and is NOT the
           caller's own assigned DID (users.caller_id, read at the very top
           of build_user_dialplan as `user.get("caller_id")`) +
           allow_office_or_group_number=false -> the caller's own DID is
           substituted, when they have one. No personal DID to substitute
           means nothing to enforce, and (b) is skipped.
     Never refuses the call. Emergency destinations are excluded outright
     (see EMERGENCY_DESTINATIONS below — the router has no emergency-routing
     branch of its own to hook into, so this is a standalone, conservative
     destination allowlist, not a reuse of an existing path).

     Behind CALLER_ID_POLICY_ENFORCE, report mode by default (unset or
     anything but the literal "enforce"): logs "would have replaced" and
     changes nothing, the same convention PlanEntitlementGuard.js's
     PLAN_ENFORCE uses on the API side.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing anywhere under the
              target root - no candidate file, no __pycache__.
  --apply     writes the backup in the same operation as the change, before it.
  --rollback  two phases, both md5-verified, --accept-md5 escape hatch.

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

MARKER = "MCM_CALLER_ID_POLICY_V1"

DEFAULT_ROOT = "/opt/fs-xml-api-1.2.5"
ROUTER = "dialplan_service.py"

# The one marker this patch REQUIRES, checked by name: c12_caller_id_name's
# own import is what puts `c12_caller_id_name.caller_id_name_actions(...)`
# in the file at all, and this patch's anchor includes that call. Without it
# there is nothing for edit 2 to sit beside.
REQUIRED_MARKERS = (
    ("c12_caller_id_name", "backend-patches/fs-xml-api/c12-caller-id-name"),
)

# dialplan_service.py with C4, C13, C14, C10-group-mailbox, C12-caller-id-name
# and C12-room-operators applied, i.e. rung 6 of the router ladder — the
# state live on 181 today. Read read-only from 104.194.8.181 (ssh
# mcm-api-new) on 24 September 2026: md5 matches, file mtime 14:12:40 UTC,
# process pid 4052165 started 14:13:18 UTC (NEWER than the file, so this is
# what the running process serves). A byte-exact copy is checked in at
# live/dialplan_service.py.
#
# ONE md5, not a set: there is exactly one reachable predecessor state today.
# **It is expected to be re-cut.** Re-read the file on the day of deploy,
# re-run the chain, and name the hash the previous step PRINTED with
# --accept-md5.
KNOWN_MD5 = "17ebc9121fc1a6817864fb111f89fbb5"

# The md5s a rollback may restore: the file this patcher replaced.
KNOWN_GOOD_MD5S = (KNOWN_MD5,)


# --------------------------------------------------------------------------
# Edit 1 - the two policy readers, the enforce switch and the emergency list
# --------------------------------------------------------------------------

OLD_1 = '''        return True
    except Exception:
        return True


def build_user_dialplan(params, user, domain, transfer=False, transfer_dialled=False):'''

NEW_1 = '''        return True
    except Exception:
        return True


# ''' + MARKER + ''': report mode unless CALLER_ID_POLICY_ENFORCE=enforce, the
# same convention PlanEntitlementGuard.js's PLAN_ENFORCE uses on the API
# side. Unset or anything but "enforce": would-have-replaced is logged and
# nothing about the call changes.
CALLER_ID_POLICY_ENFORCE = str(os.environ.get("CALLER_ID_POLICY_ENFORCE", "")).strip().lower() == "enforce"

# ''' + MARKER + ''': destinations this policy must never touch. The router
# has no emergency-routing branch of its own to hook into - grepping this
# file for "emergency" or "911" finds nothing but a phone number that
# happens to contain the digits - so this is a standalone, conservative
# allowlist rather than a reuse of an existing path.
EMERGENCY_DESTINATIONS = ("911", "933", "112", "999", "000", "111", "110", "108", "100")


def is_emergency_destination(dest_clean):
    return str(dest_clean or "").strip() in EMERGENCY_DESTINATIONS


def hidden_caller_id_allowed(db_name):
    """Whether this company allows a user's outbound calls to present a
    withheld caller ID. Stored at company_calling_permissions.caller_id.
    allow_hidden (Company Calling Permissions screen: "Allow hidden caller
    ID"). Fail-open when unset or unreadable, the same direction as
    external_transfer_allowed and its siblings above."""
    try:
        caller_id_rules = _as_object(_as_object(
            company_section(db_name, "company_calling_permissions")).get("caller_id"))
        if "allow_hidden" in caller_id_rules:
            return bool(caller_id_rules.get("allow_hidden"))
        return True
    except Exception:
        return True


def office_or_group_caller_id_allowed(db_name):
    """Whether this company allows a user's outbound calls to present an
    office/group number they are not personally assigned. Stored at
    company_calling_permissions.caller_id.allow_office_or_group_number
    (Company Calling Permissions screen: "Allow office/group number as
    caller ID"). Fail-open when unset or unreadable, the same direction as
    external_transfer_allowed and its siblings above."""
    try:
        caller_id_rules = _as_object(_as_object(
            company_section(db_name, "company_calling_permissions")).get("caller_id"))
        if "allow_office_or_group_number" in caller_id_rules:
            return bool(caller_id_rules.get("allow_office_or_group_number"))
        return True
    except Exception:
        return True


def caller_id_policy_gate(site_rule, caller_id, own_did, company_uuid, db_name,
                          caller_ext, dest, domain):
    """(site_rule, caller_id), filtered for the two caller-ID controls.

    site_rule is site_caller_id_rule()'s own return value, read once by the
    caller and passed in here so this function, site_caller_id_actions() and
    the C12 caller-ID-name override all act on the SAME decision - reading
    it twice could see two different rows on two different requests.

    Two refusals, both a presentation swap, never a hangup, and never for an
    emergency destination:

      hidden   site_rule's type is BLANK (the only place in this router that
               withholds a caller ID - see WITHHELD_CALLER_NAME above) and
               hidden_caller_id_allowed() is False. The BLANK rule is
               dropped; the number is whatever it was already resolved to
               before this rule - the caller's own DID when they have one,
               the company default otherwise - which is exactly "not
               hidden", with no separate substitution needed.

      office   caller_id is a DID this company owns (company_owns_did - the
               same ownership test display_number's "R" rule and the
               campaign override already use) and is NOT own_did
               (users.caller_id, the column build_user_dialplan reads at its
               own top before any fallback), and
               office_or_group_caller_id_allowed() is False. own_did is
               substituted. No own_did means nothing to substitute, so this
               check is skipped rather than forced.
    """
    if is_emergency_destination(dest):
        return site_rule, caller_id

    would_be_hidden = bool(site_rule) and site_rule.get("type") == "BLANK"
    if would_be_hidden and not hidden_caller_id_allowed(db_name):
        if CALLER_ID_POLICY_ENFORCE:
            log("warn", "hidden caller id refused by company policy",
                src=caller_ext, dst=dest, domain=domain)
            site_rule = None
        else:
            log("info", "caller-id policy report mode: would have replaced "
                        "(hidden caller id refused by company policy)",
                src=caller_ext, dst=dest, domain=domain)

    is_office_or_group = (bool(own_did) and caller_id != own_did
                          and company_owns_did(company_uuid, caller_id))
    if is_office_or_group and not office_or_group_caller_id_allowed(db_name):
        if CALLER_ID_POLICY_ENFORCE:
            log("warn", "office/group caller id refused by company policy",
                src=caller_ext, dst=dest, domain=domain, was=caller_id, now=own_did)
            caller_id = own_did
        else:
            log("info", "caller-id policy report mode: would have replaced "
                        "(office/group caller id refused by company policy)",
                src=caller_ext, dst=dest, domain=domain, number=caller_id)

    return site_rule, caller_id


def build_user_dialplan(params, user, domain, transfer=False, transfer_dialled=False):'''


# --------------------------------------------------------------------------
# Edit 2 - the outbound leg reads the rule once and filters it before use
# --------------------------------------------------------------------------

OLD_2 = '''    site_actions, caller_id = site_caller_id_actions(
        site_caller_id_rule(user.get("site_uuid"), company_uuid), caller_id, company_uuid)
    # C12: the company default, and this number's override of it. Appended
    # after the location rule and returning [] whenever that rule already
    # set a name or withheld caller ID, so an explicit instruction about
    # this office always wins and "neither set" is exactly today.
    site_actions = site_actions + c12_caller_id_name.caller_id_name_actions(
        site_caller_id_rule(user.get("site_uuid"), company_uuid),
        c12_caller_id_name.number_caller_id_name(get_db, log, company_uuid, caller_id),
        c12_caller_id_name.company_caller_id_name(get_db, log, company_uuid))'''

NEW_2 = '''    # ''' + MARKER + ''': the two Company Calling Permissions caller-ID
    # controls, applied to the SAME rule and number that site_caller_id_actions
    # and the C12 name override use below - read once here rather than twice.
    site_rule, caller_id = caller_id_policy_gate(
        site_caller_id_rule(user.get("site_uuid"), company_uuid), caller_id,
        user.get("caller_id"), company_uuid, domain_to_dbname(domain),
        caller_ext, dest, domain)
    site_actions, caller_id = site_caller_id_actions(site_rule, caller_id, company_uuid)
    # C12: the company default, and this number's override of it. Appended
    # after the location rule and returning [] whenever that rule already
    # set a name or withheld caller ID, so an explicit instruction about
    # this office always wins and "neither set" is exactly today.
    site_actions = site_actions + c12_caller_id_name.caller_id_name_actions(
        site_rule,
        c12_caller_id_name.number_caller_id_name(get_db, log, company_uuid, caller_id),
        c12_caller_id_name.company_caller_id_name(get_db, log, company_uuid))'''


EDITS = [
    ("the two policy readers, the enforce switch and the emergency list", OLD_1, NEW_1),
    ("read and filter the site rule once, before its own actions and the C12 name override", OLD_2, NEW_2),
]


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
                "This patcher was written for rung 6 of the router ladder (md5 %s).\n"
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
        print("\nREFUSING: this patch stacks on rung 6 of the router ladder and it is not here.")
        for marker, package in absent:
            print("  missing %-24s from %s" % (marker, package))
        print("Apply the router ladder in README.md, then run this again.")
        return 3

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
    backup = "%s.bak-caller-id-policy-%s" % (router, stamp)

    # The backup is written in the same operation as the change, before it.
    shutil.copy2(router, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    # `.py`, not `.cip-tmp`: py_compile decides by extension too.
    tmp = router[: -len(".py")] + ".cip-tmp.py"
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
    prefix = os.path.basename(router) + ".bak-caller-id-policy-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    backup_md5 = md5_of(newest)
    print("restoring %s" % newest)
    print("md5       %s" % backup_md5)

    # Same --accept-md5 escape hatch as c4/c13/c14/c10: a hop applied on a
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
