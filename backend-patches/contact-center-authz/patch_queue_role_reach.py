#!/usr/bin/env python3
"""Give SUB-ADMIN the contact-centre reach it already has everywhere else.

THE DEFECT
----------
`mcmEffectiveQueueScope` in the queue guard knows four roles: ADMIN,
SUPER-ADMIN, MANAGER (company-wide), CONTACT-CENTER-ADMIN (its stored queue
list) and SUPERVISOR (the queues it belongs to). Anything else falls through to
an EMPTY reach, which is the right default for an unknown role.

SUB-ADMIN is not an unknown role. It is one of this platform's three
administrator roles (`ADMIN_ROLES` in src/lib/role-model.ts), the live
`workdayColumnForRole` gives it the SAME column as MANAGER, and the users table
on 104.194.8.181 holds 75 of them beside 4,011 MANAGERs.

So since the guard went on (22 September 2026) a SUB-ADMIN passed the role half
- their column holds `queue.configure` - and was then refused every contact
centre by the queue half:

    editing a queue they administer -> 403 "That contact centre is not one of
                                       yours."
    creating one                    -> 403 (once creating was possible at all)

Driven against the guard file the live process loaded, by role:

    ADMIN      create: reaches the handler   edit: reaches the handler
    MANAGER    create: reaches the handler   edit: reaches the handler
    SUB-ADMIN  create: 403                   edit: 403      <- the defect
    AGENT      create: 403 (role)            edit: 403 (role)   <- the control

THE FIX, AND WHY IT IS A WIDENING
---------------------------------
SUB-ADMIN joins the company-wide branch, beside MANAGER, for exactly the reason
MANAGER is there: reach cannot be derived. A MANAGER's stored scope is a list of
LOCATIONS and a SUB-ADMIN's is a list of GROUPS (`adminScopeLevelFor`), while a
call queue record carries neither. "The queues in my groups" is not a question
the data can answer today.

That is a real widening and it is stated rather than hidden: a department admin
reaches every contact centre in their own company, not only the ones their
groups touch. It is the same stated gap `MANAGER_QUEUE_SCOPE_IS_UNRESOLVED`
already records, and closing it properly needs a queue to carry a location or a
group, which is a schema change and the owner's decision. Fail-closed was tried
by accident for a day and it refused the administrator, not an attacker.

Tenant scoping is untouched: every branch is already inside the caller's own
company, and an AGENT still reaches nothing.

The decision lives in the website repo, in `src/lib/contact-center-roles.ts`
(`effectiveQueueScope`), which is the tested half.

SAFETY
------
  * `--check` is the DEFAULT. Nothing is written unless `--apply` is passed.
  * A timestamped `.bak-queuereach-` copy is taken before the write.
  * `node --check` under a `.js` name before anything is replaced, and the
    anchor must match EXACTLY ONCE or the file is refused.
  * Re-running reports ALREADY APPLIED.
  * It restarts nothing. Loading the patched module is a separate step, and
    reloading the service is a deploy, which needs the owner.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
import time

MARKER = "MCM_QUEUE_REACH_V1"

# The marker this extension REQUIRES. Read, never written.
PREREQUISITE_MARKERS_READ_ONLY = {
    "middlewares/WorkdayPermissionGuard.js": [("MCM_QUEUE_SCOPE_V2", "patch_queue_scope_guard.py")],
}

GUARD = "middlewares/WorkdayPermissionGuard.js"
BASE_MARKER = PREREQUISITE_MARKERS_READ_ONLY[GUARD][0][0]

OLD = '''    if (key === "ADMIN" || key === "SUPER-ADMIN" || key === "MANAGER") {
        return { queue_uuids: null, companyWide: true };
    }'''

NEW = '''    /* ''' + MARKER + ''': SUB-ADMIN belongs here. It is one of this platform's
       three administrator roles, workdayColumnForRole gives it MANAGER's
       column, and its stored scope is a list of GROUPS - which a queue record
       carries no more than it carries a location. Without this line it fell
       through to the empty reach below and was refused every contact centre in
       its own company, including ones it administers. */
    if (key === "ADMIN" || key === "SUPER-ADMIN" || key === "MANAGER" || key === "SUB-ADMIN") {
        return { queue_uuids: null, companyWide: true };
    }'''


def say(message):
    print(message, flush=True)


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def node_check(source):
    handle, path = tempfile.mkstemp(suffix=".js")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(source)
        result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        return result.returncode == 0, (result.stderr or "").strip()
    finally:
        os.unlink(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="/var/www/prod/default-api/dist",
                        help="the dist tree to work on (a copy, for a rehearsal)")
    parser.add_argument("--apply", action="store_true", help="write the file (default: say what would happen)")
    args = parser.parse_args()

    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    say("=" * 70)
    say("SUB-ADMIN reaches its own company's contact centres")
    say("Root:   {0}".format(args.root))
    say("Marker: {0}".format(MARKER))
    say("Mode:   {0}".format("APPLY" if args.apply else "CHECK (nothing will be written)"))
    say("=" * 70)

    path = os.path.join(args.root, GUARD)
    if not os.path.exists(path):
        say("  REFUSED       {0} - not found".format(GUARD))
        return 1
    with open(path, encoding="utf-8") as handle:
        text = handle.read()
    if BASE_MARKER not in text:
        say("  REFUSED       {0} - ORDERING: it does not carry {1}. Run "
            "patch_queue_scope_guard.py first.".format(GUARD, BASE_MARKER))
        return 1
    if MARKER in text:
        say("  ALREADY       {0}".format(GUARD))
        say("")
        say("Nothing to do.")
        return 0
    if text.count(OLD) != 1:
        say("  REFUSED       {0} - the company-wide branch was found {1} times, "
            "wanted exactly 1".format(GUARD, text.count(OLD)))
        return 1

    candidate = text.replace(OLD, NEW, 1)
    parsed, error = node_check(candidate)
    if not parsed:
        say("  REFUSED       {0} - the patched file does not parse: {1}".format(GUARD, error))
        return 1

    say("  WOULD WRITE   {0}  (md5 {1} -> {2})".format(
        GUARD, md5(path), hashlib.md5(candidate.encode("utf-8")).hexdigest()))
    if not args.apply:
        say("")
        say("CHECK ONLY. Re-run with --apply to write it.")
        return 0

    backup = "{0}.bak-queuereach-{1}".format(path, stamp)
    shutil.copy2(path, backup)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(candidate)
    say("  WRITTEN       {0}  (backup {1})".format(GUARD, os.path.basename(backup)))
    say("")
    say("Written. NOTHING WAS RESTARTED, so the running process still has the old")
    say("code. Load every patched module from a copy of this tree, then ask the")
    say("owner before reloading default-api.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
