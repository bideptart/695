#!/usr/bin/env python3
"""C5 — the endpoint behind "who does this apply to?".

WHAT IT ADDS

  dist/controllers/CompanyApplyScopeController.js   a NEW file
  POST /api/company/apply-scope                     one line in companySelfRoute.js

The route file is 18 lines and gains one route and two requires. The controller
is new, so nothing existing can break on it.

The endpoint is transactional, idempotent by content (no new table, no
migration), re-decides for itself which rules a run may touch, refuses to move a
person a lock at another level holds, records one audit entry per run, and
supports a dry run that writes nothing and returns the same counts.

It REQUIRES dist/services/settingsResolver.js, which
../c5-settings-resolver/patch_c5_settings_resolver.py installs. Apply that one
first; this patcher checks for it and refuses without it.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing.
  --apply     writes the backup in the same operation as the change.
  --rollback  restores the newest backup and verifies its md5 first.

Idempotent: a second --apply finds the marker and does nothing.

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "C5_APPLY_SCOPE"

DEFAULT_ROOT = "/var/www/prod/default-api"
ROUTE = "dist/routers/companySelfRoute.js"
CONTROLLER = "dist/controllers/CompanyApplyScopeController.js"
RESOLVER = "dist/services/settingsResolver.js"

# md5 of companySelfRoute.js as deployed, read from 181 on 21 September 2026
# (18 lines).
KNOWN_MD5 = "2a2fee1fdacf2898bbbe708ed4006ed2"

HERE = os.path.dirname(os.path.abspath(__file__))
CONTROLLER_SOURCE = os.path.join(HERE, "src", "controllers", "CompanyApplyScopeController.js")


OLD_REQUIRE = 'const RoleGuard_1 = require("../middlewares/RoleGuard");'
NEW_REQUIRE = OLD_REQUIRE + '''
/* ''' + MARKER + ''' */
const CompanyApplyScopeController_1 = __importDefault(require("../controllers/CompanyApplyScopeController"));'''

OLD_ROUTES = 'companySelfRoute.post("/self/update", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(updateSelf));'
NEW_ROUTES = OLD_ROUTES + '''
/* ''' + MARKER + ''': "who does this apply to?" — everyone, or only new people.
   Admin-only, like every other route on this router: it writes other people's
   settings. The middle answer needs no endpoint and this one says so rather
   than pretending to work. */
const { run: applyScope } = new CompanyApplyScopeController_1.default();
companySelfRoute.post("/apply-scope", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, responseHelper_1.catchErrors)(applyScope));'''

EDITS = [
    ("require the controller", OLD_REQUIRE, NEW_REQUIRE),
    ("mount POST /api/company/apply-scope", OLD_ROUTES, NEW_ROUTES),
]


def md5_of(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def node_check(path):
    result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    return result.returncode == 0, (result.stderr or result.stdout).strip()


def patched_text(original):
    out = original
    for name, old, new in EDITS:
        if old not in out:
            raise SystemExit(
                "REFUSING: anchor not found for '%s'.\n"
                "This patcher was written for the bytes deployed on 181 on 21 Sep 2026\n"
                "(md5 %s). Re-read the file and re-cut the anchors." % (name, KNOWN_MD5)
            )
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor for '%s' appears %d times, expected once."
                             % (name, out.count(old)))
        out = out.replace(old, new, 1)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="default-api install root")
    parser.add_argument("--apply", action="store_true", help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    args = parser.parse_args()

    route = os.path.join(args.root, ROUTE)
    controller = os.path.join(args.root, CONTROLLER)
    resolver = os.path.join(args.root, RESOLVER)

    if not os.path.isfile(route):
        raise SystemExit("REFUSING: %s does not exist." % route)

    if args.rollback:
        return rollback(route, controller)

    current = read(route)
    current_md5 = md5_of(route)
    already = MARKER in current

    print("file    %s" % route)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    if current_md5 != KNOWN_MD5:
        raise SystemExit(
            "REFUSING: this file's md5 is %s, not the %s this patcher was written\n"
            "for. Read the live bytes again and re-cut the anchors."
            % (current_md5, KNOWN_MD5)
        )

    if not os.path.isfile(CONTROLLER_SOURCE):
        raise SystemExit("REFUSING: %s is missing from this package." % CONTROLLER_SOURCE)

    if not os.path.isfile(resolver):
        raise SystemExit(
            "REFUSING: %s is not installed. The controller requires it.\n"
            "Apply ../c5-settings-resolver/patch_c5_settings_resolver.py first." % resolver
        )

    new_text = patched_text(current)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)
    print("new file %s" % controller)

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c5-apply-scope-%s" % (route, stamp)
    shutil.copy2(route, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    tmp = route[: -len(".js")] + ".c5-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched route does not parse.\n%s" % message)
    os.replace(tmp, route)

    shutil.copy2(CONTROLLER_SOURCE, controller)
    ok, message = node_check(controller)
    if not ok:
        shutil.copy2(backup, route)
        os.remove(controller)
        raise SystemExit("REFUSING: the controller does not parse; the route was put back.\n%s" % message)

    print("patched %s  (md5 %s)" % (route, md5_of(route)))
    print("wrote   %s  (md5 %s)" % (controller, md5_of(controller)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    return 0


def rollback(route, controller):
    directory = os.path.dirname(route)
    prefix = os.path.basename(route) + ".bak-c5-apply-scope-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    print("restoring %s" % newest)

    probe = newest + ".probe.js"
    shutil.copy2(newest, probe)
    ok, message = node_check(probe)
    backup_md5 = md5_of(probe)
    os.remove(probe)
    if not ok:
        raise SystemExit("REFUSING: the backup does not parse.\n%s" % message)

    shutil.copy2(newest, route)
    restored_md5 = md5_of(route)
    if restored_md5 != backup_md5:
        raise SystemExit("REFUSING: restored md5 %s does not match the backup's %s."
                         % (restored_md5, backup_md5))
    print("restored md5 %s — matches the backup" % restored_md5)

    if os.path.isfile(controller):
        os.remove(controller)
        print("removed %s" % controller)
    print("\nNOT RELOADED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
