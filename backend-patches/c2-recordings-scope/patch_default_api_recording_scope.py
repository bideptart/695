#!/usr/bin/env python3
"""C2 - bind a call recording to its call row on the default-api media route.

DRY RUN BY DEFAULT. Pass --apply to write, --rollback to undo.

What it does, on the compiled dist and nothing else:

  helpers/recordingScope.js          NEW  the pure decision module
  services/RecordingScopeService.js  NEW  server-side reach + call-row lookup
  middlewares/RecordingScopeGuard.js NEW  the express guard (report mode default)
  routers/mediaRoute.js              EDIT wires the guard into the play route
                                          and the delete route
  services/TenantApiService.js       EDIT sends the resolved queue reach to
                                          tenant-api for the list endpoints

The live dist on 181 is hand-patched and ahead of the git source, so every
anchor below was taken from the real bytes read off that host on 21 Sep 2026
and is verified by md5 before anything is written. A file whose md5 is neither
the expected original nor an already-patched copy is REFUSED, not patched.
"""

import argparse
import hashlib
import os
import shutil
import sys
import time

MARKER = "MCM_RECORDING_SCOPE_V1"

DEFAULT_ROOT = "/var/www/prod/default-api/dist"

ROUTER = "routers/mediaRoute.js"
TENANT_SERVICE = "services/TenantApiService.js"
GUARD = "middlewares/RecordingScopeGuard.js"
SERVICE = "services/RecordingScopeService.js"
HELPER = "helpers/recordingScope.js"

# md5 of the live bytes read from 104.194.8.181 on 21 Sep 2026.
EXPECTED = {
    ROUTER: "460c4100ae346bbf650509a31f8d818e",
    TENANT_SERVICE: "4e12491549d4f16622cdbd3f34e25424",
}

INSTALL = {
    HELPER: "install/recordingScope.js",
    SERVICE: "install/RecordingScopeService.js",
    GUARD: "install/RecordingScopeGuard.js",
}

# Anchored on the require alone, not on the audit lane's marker beside it: a
# marker in this file reads as one this patcher writes, and its rollback would
# then have to key on another lane's marker to satisfy the marker test.
ROUTER_REQUIRE_ANCHOR = 'const AuditTrail_1 = require("../middlewares/AuditTrail");'
ROUTER_REQUIRE_ADD = (
    '\n/*' + MARKER + '*/const RecordingScopeGuard_1 = require("../middlewares/RecordingScopeGuard");'
)

ROUTER_PLAY_ANCHOR = '}), (0, responseHelper_1.catchErrors)(getMediaFile));'
ROUTER_PLAY_NEW = (
    '}), /*' + MARKER + '*/ (0, RecordingScopeGuard_1.RecordingScopeGuard)("play"),'
    ' (0, responseHelper_1.catchErrors)(getMediaFile));'
)

ROUTER_DELETE_ANCHOR = 'mediaRoute.delete("/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteFile));'
ROUTER_DELETE_NEW = (
    'mediaRoute.delete("/delete", AuthMiddleware_1.default, /*' + MARKER + '*/'
    ' (0, RecordingScopeGuard_1.RecordingScopeGuard)("delete"),'
    ' (0, responseHelper_1.catchErrors)(deleteFile));'
)

TENANT_ANCHOR = '''        const headers = {
            "X-DB-Name": tenantDbName,
            "X-User-uuid": user === null || user === void 0 ? void 0 : user.uuid,
            "X-User-company_uuid": user === null || user === void 0 ? void 0 : user.company_uuid,
            "X-User-extension": user === null || user === void 0 ? void 0 : user.extension,
            "X-User-role": user === null || user === void 0 ? void 0 : user.role,
            "X-User-caller_id": user === null || user === void 0 ? void 0 : user.caller_id,
            "X-User-name": (user === null || user === void 0 ? void 0 : user.first_name) + " " + (user === null || user === void 0 ? void 0 : user.last_name),
        };
'''

# Only the call-list endpoints pay for the Mongo lookup. Every other proxied
# call keeps exactly the headers it has today.
TENANT_NEW = TENANT_ANCHOR.rstrip("\n") + '''
        /*''' + MARKER + '''*/
        try {
            const mcmScoped = ["report/call-list", "report/phone-call-list", "report/local-call-list", "report/call-history", "report/history", "report/recording-row"];
            if (mcmScoped.some((p) => String(endpoint || "").indexOf(p) === 0)) {
                const mcmReach = yield require("./RecordingScopeService").RecordingScopeService.listenReachOf(user);
                headers["X-User-queue-reach-state"] = mcmReach && mcmReach.unresolved ? "unresolved" : "resolved";
                headers["X-User-queue-reach"] = (mcmReach && mcmReach.queues ? mcmReach.queues : []).join(",");
            }
        }
        catch (mcmError) {
            headers["X-User-queue-reach-state"] = "unresolved";
            headers["X-User-queue-reach"] = "";
        }
'''


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)


def backup(path, stamp, apply_it, log):
    target = "%s.bak-recscope-%s" % (path, stamp)
    log("    backup -> %s" % os.path.basename(target))
    if apply_it:
        shutil.copy2(path, target)
    return target


def patch_router(root, stamp, apply_it, log):
    path = os.path.join(root, ROUTER)
    if not os.path.exists(path):
        log("  REFUSED %s: not present" % ROUTER)
        return False
    text = read(path)
    if MARKER in text:
        log("  already patched %s (idempotent, nothing to do)" % ROUTER)
        return True
    digest = md5(path)
    if digest != EXPECTED[ROUTER]:
        log("  REFUSED %s: md5 %s is not the file this patcher was written for (%s)"
            % (ROUTER, digest, EXPECTED[ROUTER]))
        return False
    for anchor in (ROUTER_REQUIRE_ANCHOR, ROUTER_PLAY_ANCHOR, ROUTER_DELETE_ANCHOR):
        if text.count(anchor) != 1:
            log("  REFUSED %s: anchor appears %d times, wanted 1" % (ROUTER, text.count(anchor)))
            return False
    new = text.replace(ROUTER_REQUIRE_ANCHOR, ROUTER_REQUIRE_ANCHOR + ROUTER_REQUIRE_ADD)
    new = new.replace(ROUTER_PLAY_ANCHOR, ROUTER_PLAY_NEW)
    new = new.replace(ROUTER_DELETE_ANCHOR, ROUTER_DELETE_NEW)
    backup(path, stamp, apply_it, log)
    log("  %s %s: guard wired into the play route and the delete route"
        % ("PATCH" if apply_it else "would patch", ROUTER))
    if apply_it:
        write(path, new)
    return True


def patch_tenant_service(root, stamp, apply_it, log):
    path = os.path.join(root, TENANT_SERVICE)
    if not os.path.exists(path):
        log("  REFUSED %s: not present" % TENANT_SERVICE)
        return False
    text = read(path)
    if MARKER in text:
        log("  already patched %s (idempotent, nothing to do)" % TENANT_SERVICE)
        return True
    digest = md5(path)
    if digest != EXPECTED[TENANT_SERVICE]:
        log("  REFUSED %s: md5 %s is not the file this patcher was written for (%s)"
            % (TENANT_SERVICE, digest, EXPECTED[TENANT_SERVICE]))
        return False
    if text.count(TENANT_ANCHOR) != 1:
        log("  REFUSED %s: header block appears %d times, wanted 1"
            % (TENANT_SERVICE, text.count(TENANT_ANCHOR)))
        return False
    new = text.replace(TENANT_ANCHOR, TENANT_NEW)
    backup(path, stamp, apply_it, log)
    log("  %s %s: queue reach sent to tenant-api for the call-list endpoints"
        % ("PATCH" if apply_it else "would patch", TENANT_SERVICE))
    if apply_it:
        write(path, new)
    return True


def install_modules(root, package, stamp, apply_it, log):
    ok = True
    for target, source in INSTALL.items():
        src = os.path.join(package, source)
        if not os.path.exists(src):
            log("  REFUSED %s: source %s missing from the package" % (target, source))
            ok = False
            continue
        dst = os.path.join(root, target)
        body = read(src)
        if os.path.exists(dst):
            if md5(dst) == hashlib.md5(body.encode("utf-8")).hexdigest():
                log("  already installed %s (idempotent)" % target)
                continue
            backup(dst, stamp, apply_it, log)
        log("  %s %s" % ("INSTALL" if apply_it else "would install", target))
        if apply_it:
            write(dst, body)
    return ok


def rollback(root, log):
    """Undo: restore the newest backup of each edited file, remove the new ones."""
    ok = True
    for rel in (ROUTER, TENANT_SERVICE):
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            log("  skip %s: not present" % rel)
            continue
        if MARKER not in read(path):
            log("  skip %s: does not carry %s" % (rel, MARKER))
            continue
        folder = os.path.dirname(path)
        base = os.path.basename(path)
        backups = sorted(n for n in os.listdir(folder) if n.startswith(base + ".bak-recscope-"))
        if not backups:
            log("  REFUSED %s: no .bak-recscope-* backup to restore" % rel)
            ok = False
            continue
        newest = os.path.join(folder, backups[-1])
        if md5(newest) != EXPECTED[rel]:
            log("  REFUSED %s: backup md5 %s is not the expected original %s"
                % (rel, md5(newest), EXPECTED[rel]))
            ok = False
            continue
        shutil.copy2(newest, path)
        log("  restored %s from %s" % (rel, backups[-1]))
    for rel in (HELPER, SERVICE, GUARD):
        path = os.path.join(root, rel)
        if os.path.exists(path):
            os.remove(path)
            log("  removed %s" % rel)
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="the default-api dist directory")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    args = parser.parse_args()

    package = os.path.dirname(os.path.abspath(__file__))
    stamp = time.strftime("%Y%m%d-%H%M%S")
    lines = []

    def log(message):
        lines.append(message)
        print(message)

    log("default-api recording scope · root %s" % args.root)
    if not os.path.isdir(args.root):
        log("REFUSED: %s is not a directory" % args.root)
        return 2

    if args.rollback:
        log("ROLLBACK")
        return 0 if rollback(args.root, log) else 1

    if not args.apply:
        log("DRY RUN - nothing will be written. Pass --apply to write.")

    ok = install_modules(args.root, package, stamp, args.apply, log)
    ok = patch_router(args.root, stamp, args.apply, log) and ok
    ok = patch_tenant_service(args.root, stamp, args.apply, log) and ok

    log("result: %s" % ("ok" if ok else "REFUSED - nothing was changed by the failing step"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
