#!/usr/bin/env python3
"""N-4 - the AI call recap routes, behind the SAME decision as the recording.

DRY RUN BY DEFAULT. Pass --apply to write, --rollback to undo.

What it does, on the compiled dist and nothing else:

  middlewares/AiRecapScopeGuard.js  NEW  the express guard (report mode default)
  routers/aiRoute.js                EDIT wires the guard onto the three
                                         /call/recap* routes, before the handler

WHAT IT DEPENDS ON, AND ITS PLACE IN THE CHAIN. This patcher installs no
decision module and no lookup service of its own. It requires
`helpers/recordingScope.js` and `services/RecordingScopeService.js`, which
`backend-patches/c2-recordings-scope/patch_default_api_recording_scope.py`
installs, and it uses tenant-api's `report/recording-row` answering by
`call_uuid`, which
`backend-patches/c2-recordings-scope/patch_tenant_api_recording_scope.py`
installs. So the order is:

    1. c2-recordings-scope default-api   (installs the decision + the service)
    2. c2-recordings-scope tenant-api    (installs the row lookup)
    3. THIS                              (wires the recap routes onto both)

Applied before step 1 the guard would throw at module load, so this patcher
REFUSES unless both modules are already present under --root, and says so.

routers/aiRoute.js is patched by no other package in this repository. Measured
on this tree, 21 Sep 2026:

    grep -rl "routers/aiRoute" backend-patches/ -> this package only
    POS CTRL grep -rl "routers/mediaRoute" -> c2-recordings-scope (a file two
             packages do name)

so this patcher pins the ORIGINAL live md5 and nothing else. If a future
package patches aiRoute.js first, this one refuses rather than guessing.

The live dist on 181 is hand-patched and ahead of the git source, so the
anchors were taken from the real bytes read off that host on 21 Sep 2026
(md5 2b4e83785191f67eaf06fa801e739f50) and are verified before anything is
written.
"""

import argparse
import hashlib
import os
import shutil
import sys
import time

MARKER = "MCM_AI_RECAP_SCOPE_V1"

DEFAULT_ROOT = "/var/www/prod/default-api/dist"

ROUTER = "routers/aiRoute.js"
GUARD = "middlewares/AiRecapScopeGuard.js"

# Installed by c2-recordings-scope, NOT by this patcher. Written without the
# extension so no tool reads them as files this package writes and would need a
# rollback for: rolling these back is c2-recordings-scope's job, not ours.
NEEDS = ("helpers/recordingScope", "services/RecordingScopeService")
NEEDS_FILES = tuple(rel + ".js" for rel in NEEDS)

# md5 of the live bytes read from 104.194.8.181 on 21 Sep 2026.
EXPECTED = {ROUTER: "2b4e83785191f67eaf06fa801e739f50"}

INSTALL = {GUARD: "install/AiRecapScopeGuard.js"}

REQUIRE_ANCHOR = 'const AiCallRecapService_1 = require("../services/ai/AiCallRecapService");'
REQUIRE_ADD = (
    '\n/*' + MARKER + '*/const AiRecapScopeGuard_1 = require("../middlewares/AiRecapScopeGuard");'
)

# One entry per route: the exact live line head, and the audit verb.
ROUTES = (
    ('aiRoute.post("/call/recap", AuthMiddleware_1.default, ', "recap.generate"),
    ('aiRoute.post("/call/recap/get", AuthMiddleware_1.default, ', "recap.read"),
    ('aiRoute.post("/call/recap/update", AuthMiddleware_1.default, ', "recap.update"),
)


def guarded(anchor, verb):
    return anchor + '/*' + MARKER + '*/ (0, AiRecapScopeGuard_1.AiRecapScopeGuard)("' + verb + '"), '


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
    target = "%s.bak-airecap-%s" % (path, stamp)
    log("    backup -> %s" % os.path.basename(target))
    if apply_it:
        shutil.copy2(path, target)
    return target


def dependencies_present(root, log):
    missing = [rel for rel in NEEDS_FILES if not os.path.exists(os.path.join(root, rel))]
    if not missing:
        log("  dependencies present: %s" % ", ".join(NEEDS_FILES))
        return True
    log("  REFUSED: this guard reuses c2-recordings-scope's decision and lookup,")
    log("           and they are not installed under this root: %s" % ", ".join(missing))
    log("           Run patch_default_api_recording_scope.py --apply first.")
    return False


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
        log("           Another package may be on top of it. Re-read the live file.")
        return False
    anchors = [REQUIRE_ANCHOR] + [a for a, _ in ROUTES]
    for anchor in anchors:
        if text.count(anchor) != 1:
            log("  REFUSED %s: anchor %r appears %d times, wanted 1"
                % (ROUTER, anchor[:52], text.count(anchor)))
            return False
    new = text.replace(REQUIRE_ANCHOR, REQUIRE_ANCHOR + REQUIRE_ADD)
    for anchor, verb in ROUTES:
        new = new.replace(anchor, guarded(anchor, verb))
    if new.count(MARKER) != 1 + len(ROUTES):
        log("  REFUSED %s: expected %d markers after the edit, got %d"
            % (ROUTER, 1 + len(ROUTES), new.count(MARKER)))
        return False
    backup(path, stamp, apply_it, log)
    log("  %s %s: the guard runs before all three /call/recap* handlers"
        % ("PATCH" if apply_it else "would patch", ROUTER))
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
    """Undo: restore the newest backup of the router, remove the guard."""
    ok = True
    path = os.path.join(root, ROUTER)
    if not os.path.exists(path):
        log("  skip %s: not present" % ROUTER)
    elif MARKER not in read(path):
        log("  skip %s: does not carry %s" % (ROUTER, MARKER))
    else:
        folder = os.path.dirname(path)
        base = os.path.basename(path)
        backups = sorted(n for n in os.listdir(folder) if n.startswith(base + ".bak-airecap-"))
        if not backups:
            log("  REFUSED %s: no .bak-airecap-* backup to restore" % ROUTER)
            ok = False
        else:
            newest = os.path.join(folder, backups[-1])
            if md5(newest) != EXPECTED[ROUTER]:
                log("  REFUSED %s: backup md5 %s is not the expected original %s"
                    % (ROUTER, md5(newest), EXPECTED[ROUTER]))
                ok = False
            else:
                shutil.copy2(newest, path)
                log("  restored %s from %s" % (ROUTER, backups[-1]))
    guard = os.path.join(root, GUARD)
    if os.path.exists(guard):
        os.remove(guard)
        log("  removed %s" % GUARD)
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="the default-api dist directory")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    args = parser.parse_args()

    package = os.path.dirname(os.path.abspath(__file__))
    stamp = time.strftime("%Y%m%d-%H%M%S")

    def log(message):
        print(message)

    log("default-api AI recap scope · root %s" % args.root)
    if not os.path.isdir(args.root):
        log("REFUSED: %s is not a directory" % args.root)
        return 2

    if args.rollback:
        log("ROLLBACK")
        return 0 if rollback(args.root, log) else 1

    log("DRY RUN (nothing is written)" if not args.apply else "APPLY")
    if not dependencies_present(args.root, log):
        return 1
    # Validate the router BEFORE installing anything, so a refusal never
    # leaves a guard module behind that nothing requires.
    if not patch_router(args.root, stamp, False, log):
        log("FAILED: the router was refused, so nothing was installed")
        return 1
    ok = install_modules(args.root, package, stamp, args.apply, log)
    ok = patch_router(args.root, stamp, args.apply, log) and ok
    if not ok:
        log("FAILED: nothing further was attempted")
        return 1
    log("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
