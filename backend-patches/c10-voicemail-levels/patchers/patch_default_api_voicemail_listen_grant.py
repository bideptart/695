#!/usr/bin/env python3
"""C10 — listening to a mailbox becomes a grant of its own.

WHAT IT CHANGES, AND WHY

`dist/routers/mediaRoute.js:27-29` on 181 (read 21 September 2026):

    mediaRoute.get("/:uuid/:type/:file_name", AuthMiddleware,
        RequirePermission("reports.action.call_recording_listen", {
            when: (req) => ...type... === "recording",
        }), catchErrors(getMediaFile));

`voicemail` is a first-class media type (`dist/helpers/mediaOwnership.js:32`),
so a voicemail request takes the `options.when` short-circuit at
`PermissionGuard.js:129-130` and NO key is evaluated. `MediaController.js:244`
then checks only that the company uuid in the path is the caller's. Same
company, same audio — including a department's mailbox, for anybody who can
configure it.

This patch:
  1. installs `dist/lib/voicemailGrants.js` (a new file, nothing to break);
  2. adds ONE more guard to that one route, gated on `type === "voicemail"`,
     asking for `voicemail.action.mailbox_listen`.

The existing recording guard is not touched: it keeps its key, its `when` and
its position. A recording request behaves exactly as it does today, and so does
every other media type.

WHAT THIS DOES NOT CLOSE, AND WHERE IT IS

This package deliberately does not rebuild the route wiring being built on
`origin/security/c2-recordings-wiring-20260921`, nor the decision layer on
`origin/security/c1-c2-c3-role-scope-20260921`. It mints one key on the one
route that serves voicemail AUDIO. These are open, measured on 181, and named
here so nobody reads this patch as more than it is:

  tenantRoute.js:34   POST /api/tenant/report/call-list      no key at all
  tenantRoute.js:33   POST /api/tenant/local-call-list       no key, and no
                                                             ownership test
  tenantRoute.js:46   POST /api/tenant/report/history/:uuid  no key; the
                                                             where-clause is
                                                             `{sipcall_id, is_deleted}`
                                                             and it returns
                                                             `recording_file_url`
  tenantRoute.js:45   DELETE .../call-list/delete/:uuid      no key, no
                                                             ownership test
  tenantRoute.js:70-72 the voicemail workflow routes         no key

THE PER-MAILBOX LIST IS NOT ENFORCED HERE EITHER. `mayListen` in
`voicemailGrants.js` requires the key AND the mailbox's own list, and this
route has a file name rather than a mailbox — resolving one to the other needs
a tenant-DB lookup this guard does not do. So the key half is enforced and the
list half is recorded and advisory. The browser says exactly that, through
`LISTEN_GRANT_PENDING_NOTE`.

SAFETY

  --check     THE DEFAULT. Reads, reports, writes nothing.
  --apply     writes the backup in the same operation as the change.
  --rollback  restores the newest backup and verifies its md5 first.

Idempotent. Refuses any file it was not written for.

NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import time

# Nothing this script runs may leave a file under the target, so no
# interpreter it starts writes bytecode either. --check promises no write.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

MARKER = "MCM_C10_VOICEMAIL_LISTEN"

DEFAULT_ROOT = "/var/www/prod/default-api"
ROUTER = "dist/routers/mediaRoute.js"
GRANTS = "dist/lib/voicemailGrants.js"

# The md5s mediaRoute.js may be on when this patcher runs, as a SET, one entry
# per POSITION IN THE CHAIN. c2-recordings-scope goes FIRST on this file
# (docs/DEPLOY-CHAINS-RC2-2026-09-21.md section 4), and until RC2 phase 3 this
# patcher pinned only the pristine bytes, so the documented order refused at
# hop 2. Re-cut on deploy day: scripts/recut-pins-for-deploy-day.md.
KNOWN_MD5 = "460c4100ae346bbf650509a31f8d818e"
KNOWN_MD5S = {
    "460c4100ae346bbf650509a31f8d818e":
        "181 on 21 Sep 2026 - nothing from this programme applied",
    "b00e289384dc91dd1a5027e4e495b90c":
        "the same bytes after c2-recordings-scope, which is hop 1 on this file",
}


def accepted_md5s(argv):
    """The md5s this run may write to. `--accept-md5 <hex>` ADDS one for a
    single run; it never replaces the set and there is no blanket override."""
    extra = {}
    for index, arg in enumerate(argv):
        if arg == "--accept-md5" and index + 1 < len(argv):
            extra[argv[index + 1].strip().lower()] = "named on the command line for this run"
        elif arg.startswith("--accept-md5="):
            extra[arg.split("=", 1)[1].strip().lower()] = "named on the command line for this run"
    out = dict(KNOWN_MD5S)
    out.update(extra)
    return out

HERE = os.path.dirname(os.path.abspath(__file__))
GRANTS_SOURCE = os.path.join(HERE, "..", "src", "voicemailGrants.js")


OLD_REQUIRE = 'const PermissionGuard_1 = require("../middlewares/PermissionGuard");'
NEW_REQUIRE = (
    OLD_REQUIRE
    + '\n/* ' + MARKER + ' */\nconst voicemailGrants_1 = require("../lib/voicemailGrants");'
)

OLD_ROUTE = '''mediaRoute.get("/:uuid/:type/:file_name", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("reports.action.call_recording_listen", {
    when: (req) => { var _a, _b; return String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "").trim().toLowerCase() === "recording"; },
}), (0, responseHelper_1.catchErrors)(getMediaFile));'''

NEW_ROUTE = '''/* ''' + MARKER + ''': listening to a mailbox is its own grant. The recording
   guard below is unchanged - same key, same `when`, same place - and this one
   sits beside it asking a different question about a different media type.
   Configuring a mailbox and hearing what is in it are not the same right. */
mediaRoute.get("/:uuid/:type/:file_name", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("reports.action.call_recording_listen", {
    when: (req) => { var _a, _b; return String((_b = (_a = req.params) === null || _a === void 0 ? void 0 : _a.type) !== null && _b !== void 0 ? _b : "").trim().toLowerCase() === "recording"; },
}), (0, PermissionGuard_1.RequirePermission)(voicemailGrants_1.VOICEMAIL_LISTEN_KEY, {
    when: (req) => voicemailGrants_1.isVoicemailMedia(req),
}), (0, responseHelper_1.catchErrors)(getMediaFile));'''

# THE ANCHOR COLLISION, found while replaying the chains for RC2 phase 3.
# c2-recordings-scope goes FIRST on this file and edits the SAME line this
# patch anchors on: it splices its recording-scope guard in between the
# recording guard's closing `})` and `catchErrors(getMediaFile)`. So the route
# anchor exists in two shapes, one per POSITION IN THE CHAIN. Exactly one must
# match: zero means the file moved for some other reason, and more than one
# would mean the route is duplicated.
C2_GUARD = '/*MCM_RECORDING_SCOPE_V1*/ (0, RecordingScopeGuard_1.RecordingScopeGuard)("play"), '

OLD_ROUTE_AFTER_C2 = OLD_ROUTE.replace(
    '}), (0, responseHelper_1.catchErrors)(getMediaFile));',
    '}), ' + C2_GUARD + '(0, responseHelper_1.catchErrors)(getMediaFile));')

NEW_ROUTE_AFTER_C2 = NEW_ROUTE.replace(
    '}), (0, PermissionGuard_1.RequirePermission)(voicemailGrants_1.VOICEMAIL_LISTEN_KEY, {',
    '}), ' + C2_GUARD + '(0, PermissionGuard_1.RequirePermission)(voicemailGrants_1.VOICEMAIL_LISTEN_KEY, {'
).replace(
    'guard below is unchanged - same key, same `when`, same place - and this one',
    'guard below is unchanged, C2\'s recording-scope guard still sits between it\n   and the handler, and this one')

ROUTE_SHAPES = [
    ("mediaRoute.js as 181 has it, nothing applied", OLD_ROUTE, NEW_ROUTE),
    ("mediaRoute.js after c2-recordings-scope", OLD_ROUTE_AFTER_C2, NEW_ROUTE_AFTER_C2),
]

EDITS = [
    ("require the voicemail grants", OLD_REQUIRE, NEW_REQUIRE),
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
                "(md5 %s). The file has moved on; re-read it and re-cut the anchors."
                % (name, KNOWN_MD5)
            )
        if out.count(old) != 1:
            raise SystemExit("REFUSING: anchor for '%s' appears %d times, expected once."
                             % (name, out.count(old)))
        out = out.replace(old, new, 1)

    matched = [(why, old, new) for why, old, new in ROUTE_SHAPES if out.count(old) == 1]
    if len(matched) != 1:
        lines = ["REFUSING: the media route is in none of the shapes this patcher knows"
                 if not matched else
                 "REFUSING: the media route matched %d shapes, expected exactly one" % len(matched)]
        for why, old, _ in ROUTE_SHAPES:
            lines.append("  %d x  %s" % (out.count(old), why))
        lines.append("Re-read the live bytes and add the new shape by NAME beside the")
        lines.append("others. Do not widen an anchor you cannot account for.")
        raise SystemExit("\n".join(lines))
    why, old, new = matched[0]
    print("route shape: %s" % why)
    return out.replace(old, new, 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="default-api install root")
    parser.add_argument("--apply", action="store_true",
                        help="write the change (default is --check)")
    parser.add_argument("--rollback", action="store_true", help="restore the newest backup")
    args = parser.parse_args()

    router = os.path.join(args.root, ROUTER)
    grants = os.path.join(args.root, GRANTS)

    if not os.path.isfile(router):
        raise SystemExit("REFUSING: %s does not exist." % router)

    if args.rollback:
        return rollback(router, grants)

    current = read(router)
    current_md5 = md5_of(router)
    already = MARKER in current

    print("file    %s" % router)
    print("md5     %s" % current_md5)
    print("marker  %s" % ("present — already patched" if already else "absent"))

    if already:
        print("\nNothing to do. A second run is a no-op, which is the point.")
        return 0

    allowed = accepted_md5s(sys.argv[1:])
    if current_md5 not in allowed:
        """Exit 3, not 1: "this is not the file I was written for" is a
        different answer from "I broke", and a deploy script has to be able to
        tell them apart without reading English."""
        print("REFUSING: this file's md5 is %s. This patcher accepts:" % current_md5)
        for known, why in allowed.items():
            print("  %s  %s" % (known, why))
        print(
            "Read the live bytes again and re-cut the pin as a SET, or pass\n"
            "--accept-md5 <hex> for one run if the difference is understood."
        )
        return 3

    if not os.path.isfile(GRANTS_SOURCE):
        raise SystemExit("REFUSING: %s is missing from this package." % GRANTS_SOURCE)

    new_text = patched_text(current)

    print("\n%d edits resolve cleanly." % len(EDITS))
    for name, _, _ in EDITS:
        print("  - %s" % name)
    print("new file %s" % grants)

    if not args.apply:
        print("\n--check only. Nothing was written. Re-run with --apply to change the file.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-c10-voicemail-listen-%s" % (router, stamp)

    shutil.copy2(router, backup)
    print("\nbackup  %s  (md5 %s)" % (backup, md5_of(backup)))

    tmp = router[: -len(".js")] + ".c10-tmp.js"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(new_text)
    ok, message = node_check(tmp)
    if not ok:
        os.remove(tmp)
        raise SystemExit("REFUSING: the patched router does not parse.\n%s" % message)
    os.replace(tmp, router)

    os.makedirs(os.path.dirname(grants), exist_ok=True)
    shutil.copy2(GRANTS_SOURCE, grants)
    ok, message = node_check(grants)
    if not ok:
        shutil.copy2(backup, router)
        os.remove(grants)
        raise SystemExit("REFUSING: voicemailGrants.js does not parse; the router was put back.\n%s"
                         % message)

    print("patched %s  (md5 %s)" % (router, md5_of(router)))
    print("wrote   %s  (md5 %s)" % (grants, md5_of(grants)))
    print("\nNOT RELOADED. The process is still running the old code until somebody\n"
          "restarts it, and that is a separate, approved step.")
    print("AND NOT YET GRANTED. Until the key exists in a role tree, this refuses\n"
          "every voicemail playback. The role-tree half is the C1 package.")
    return 0


def rollback(router, grants):
    directory = os.path.dirname(router)
    prefix = os.path.basename(router) + ".bak-c10-voicemail-listen-"
    backups = sorted(name for name in os.listdir(directory) if name.startswith(prefix))
    if not backups:
        raise SystemExit("REFUSING: no backup of this patch exists in %s." % directory)

    newest = os.path.join(directory, backups[-1])
    print("restoring %s" % newest)
    print("md5       %s" % md5_of(newest))

    """PHASE ONE: the backup is the file this patcher replaced, or nothing is
    restored. Checked before a single byte moves."""
    backup_md5 = md5_of(newest)
    allowed = accepted_md5s(sys.argv[1:])
    if backup_md5 not in allowed:
        print("REFUSING: that backup's md5 is %s, which is not a position this" % backup_md5)
        print("patcher was written to restore. It accepts:")
        for known, why in allowed.items():
            print("  %s  %s" % (known, why))
        print("Restoring it would install bytes nobody checked.")
        return 3

    if MARKER not in read(router):
        print("note: the live file does not carry %s — it may already be rolled back." % MARKER)

    shutil.copy2(newest, router)
    if os.path.isfile(grants):
        os.remove(grants)
        print("removed   %s" % grants)
    print("restored  %s  (md5 %s)" % (router, md5_of(router)))
    """PHASE TWO: what is on disk now is what the backup held, and the
    marker this patch wrote is gone. A rollback that leaves the marker
    behind makes the next --apply a silent no-op."""
    restored_md5 = md5_of(router)
    if restored_md5 != backup_md5:
        print("REFUSING TO CLAIM SUCCESS: the restored file is %s, not the backup's %s."
              % (restored_md5, backup_md5))
        return 3
    if MARKER in read(router):
        print("REFUSING TO CLAIM SUCCESS: %s is still in the file." % MARKER)
        return 3
    print("\nNOT RELOADED. The process is still running the patched code until\n"
          "somebody restarts it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
