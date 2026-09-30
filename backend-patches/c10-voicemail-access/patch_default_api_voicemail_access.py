#!/usr/bin/env python3
"""C10 piece 4 - bind every voicemail message to its mailbox, in default-api.

DRY RUN BY DEFAULT. Pass --apply to write, --rollback to undo.

What it does, on the compiled dist and nothing else:

  helpers/voicemailScope.js           NEW   the pure decision
  services/VoicemailScopeService.js   NEW   the server-side lookups
  middlewares/VoicemailScopeGuard.js  NEW   the express guard (report mode)
  routers/mediaRoute.js               EDIT  guard on voicemail play/download
                                            and on the media delete
  routers/tenantRoute.js              EDIT  guard on the three tenant routes
                                            that NAME a message
  controllers/SitePolicyController.js EDIT  advertise voicemail_listen_grant
                                            so the browser can stop lying

THE MD5 CHAIN - READ THIS BEFORE CHANGING A PIN
-----------------------------------------------
Several packages in this release patch the SAME live files, and each one pinned
that file's ORIGINAL md5, so the second to apply refuses. That is a real defect
and it is reproduced in tests/voicemail-access-test.cjs section 7.

This patcher therefore accepts a DOCUMENTED SET per file: the original bytes, or
the bytes a NAMED predecessor leaves behind. Every member of every set was
produced by actually running that predecessor against a local copy of the live
bytes - none of them is guessed, and none of them is a blanket override. An md5
that is in no set is still REFUSED with exit code 3.

The anchors are the handler calls themselves - `catchErrors)(getMediaFile));`
and friends - and the guard is inserted immediately BEFORE them. That is not a
convenience: `MediaController.js:261` redirects to a signed media URL, so a
check that runs after the handler has already lost. Anchoring on the handler
gets the ordering right in every chain position at once, because every
predecessor inserts its own guard before the same call.

TWO PHASES, IN BOTH DIRECTIONS - RC2 phase 4
--------------------------------------------
This patcher used to install three modules and then edit three files in a loop,
writing each one as it went. Refusing on the THIRD target therefore left the
first two rewritten, under a closing line that read "nothing was changed by the
failing step". That sentence was true of the step and false of the tree.

Now PHASE ONE checks every target - present, md5 in its ACCEPTED set, every
anchor exactly once - and builds every output file in a PRIVATE TEMPORARY TREE
outside the target, where each one is `node --check`ed. Nothing moves under the
target root until all of them have passed. PHASE TWO backs up and moves.
Rollback is the same shape: every backup's md5 is verified before a single byte
is restored.
"""

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile
import time

# A stray __pycache__ beside a live service is a file appearing under the target
# during what was promised to be a dry run. Set before anything imports.
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
sys.dont_write_bytecode = True

MARKER = "MCM_VOICEMAIL_SCOPE_V1"
BACKUP_PREFIX = ".bak-vmscope-"
MANIFEST = ".mcm-voicemail-access-manifest.json"

DEFAULT_ROOT = "/var/www/prod/default-api/dist"

ROUTER = "routers/mediaRoute.js"
TENANT_ROUTER = "routers/tenantRoute.js"
POLICY = "controllers/SitePolicyController.js"

HELPER = "helpers/voicemailScope.js"
SERVICE = "services/VoicemailScopeService.js"
GUARD = "middlewares/VoicemailScopeGuard.js"

INSTALL = {
    HELPER: "install/default-api/voicemailScope.js",
    SERVICE: "install/default-api/VoicemailScopeService.js",
    GUARD: "install/default-api/VoicemailScopeGuard.js",
}

# Every md5 below was MEASURED, by running the named package against a local
# copy of the real live bytes read from 104.194.8.181 on 21 September 2026.
#
# RE-CUT 22 September 2026, deploy day. An accepted md5 stands for a POSITION,
# and a position is the set of packages the ORDER has already put on this file
# when this patcher's turn comes. Two entries here stood for no position the
# ORDER can produce - they were photographs of trees somebody had built by hand
# - and both are removed, by name and with the reason:
#
#   mediaRoute.js  85e0829f  "after c10-voicemail-levels listen-grant" ALONE.
#     c2-recordings-scope is hop 1 on this file and listen-grant is hop 2, so
#     listen-grant-without-c2 cannot happen. DEPLOY-CHAINS-RC2 section "2. Pins
#     that were photographs" added c6c9abae and left this one behind.
#   tenantRoute.js 2d69373d  "after contact-center-authz queue-scope guard"
#     ALONE. cc-authz is hop 1 and c1-guard-dist e13 is hop 2, both at Step 3;
#     this patcher runs at Step 8, by which time e13 has always run.
#
# `backend-patches/default-api/tests/live-file-deploy-order.json` now carries
# both of these files and `pin-set-order-consistency.test.cjs` keeps the pre-fix
# sets as the control it must still report.
ACCEPTED = {
    ROUTER: {
        "460c4100ae346bbf650509a31f8d818e": "live on 181, no package applied",
        # THE STAGE 1 POSITION, and the bytes 181 is on today: c10-voicemail-
        # levels' listen-grant is SKIPPED-BY-DESIGN until the role-tree
        # migration mints voicemail.action.mailbox_listen (RC2 section 3 step 8).
        "b00e289384dc91dd1a5027e4e495b90c": "after c2-recordings-scope",
        # Measured in RC2 phase 3 by replaying the whole consolidated order on
        # one replica of 181's 21 Sep bytes. This is where the deploy order
        # puts this file once listen-grant is un-skipped: BOTH predecessors.
        "c6c9abae9ffea5d0fb2be0cb89cb4240":
            "after c2-recordings-scope AND c10-voicemail-levels listen-grant",
    },
    TENANT_ROUTER: {
        "37524bfa48a28e9d5a3dd9634c81bb16": "live on 181, no package applied",
        "2431c607fe3bce442e7f74ed44b1a235":
            "after contact-center-authz queue-scope guard AND c1-guard-dist step 13",
    },
    POLICY: {
        "e06238327f75d76063d294954c2acd57": "live on 181; no other package patches this file",
    },
}

# Positions that are REAL - somebody measured them on a real host - but that the
# ORDER cannot produce. They are refused like any other foreign md5; the only
# difference is that the refusal says which step was skipped and how to get back
# on the order, instead of inviting a re-cut that would bless the mistake.
OFF_ORDER = {
    TENANT_ROUTER: {
        "e1edd1756a337ddda26584b4972674b5": (
            "c1-guard-dist e13 tenant-report-permission applied to the PRISTINE file, "
            "without contact-center-authz's queue-scope guard. Measured on 181 on "
            "22 September 2026. The ORDER puts cc-authz FIRST on this file "
            "(DEPLOY-CHAINS-RC2 rows 12 and 13, and cc-authz's own "
            "SUCCESSOR_MARKERS_READ_ONLY names e13 as its successor), so cc-authz "
            "can no longer be applied over these bytes at all. Get back on the "
            "order: apply-tenant-report-permission.sh --rollback (back to "
            "37524bfa), patch_queue_scope_guard.py --apply (to 2d69373d), "
            "apply-tenant-report-permission.sh --apply (to 2431c607)."
        ),
    },
}

EDITED = [ROUTER, TENANT_ROUTER, POLICY]

# ---------------------------------------------------------------------------
# The edits. Each is (anchor, replacement) and each anchor must appear EXACTLY
# once, in whichever chain position this patcher finds the file.
# ---------------------------------------------------------------------------

ROUTER_REQUIRE_ANCHOR = 'const mediaRoute = express_1.default.Router();'
ROUTER_REQUIRE_ADD = (
    '\n/*' + MARKER + '*/const VoicemailScopeGuard_1 = require("../middlewares/VoicemailScopeGuard");'
)

# Inserted immediately before the handler, so it runs before the redirect.
ROUTER_EDITS = [
    (
        '(0, responseHelper_1.catchErrors)(getMediaFile));',
        '/*' + MARKER + '*/ (0, VoicemailScopeGuard_1.VoicemailScopeGuard)("listen", "file"),'
        ' (0, responseHelper_1.catchErrors)(getMediaFile));',
    ),
    (
        '(0, responseHelper_1.catchErrors)(deleteFile));',
        '/*' + MARKER + '*/ (0, VoicemailScopeGuard_1.VoicemailScopeGuard)("delete", "file"),'
        ' (0, responseHelper_1.catchErrors)(deleteFile));',
    ),
]

TENANT_REQUIRE_ANCHOR = 'const tenantRoute = express_1.default.Router();'
TENANT_REQUIRE_ADD = (
    '\n/*' + MARKER + '*/const VoicemailScopeGuard_1 = require("../middlewares/VoicemailScopeGuard");'
)

# Only the routes that NAME one message. The two list routes are narrowed in the
# QUERY by the tenant-api half; a guard here could only filter a page that had
# already been built, which counts wrong and pages wrong. Said out loud in the
# README rather than papered over with an inert guard.
TENANT_EDITS = [
    (
        '(0, responseHelper_1.catchErrors)(callListDelete));',
        '/*' + MARKER + '*/ (0, VoicemailScopeGuard_1.VoicemailScopeGuard)("delete", "call_uuid"),'
        ' (0, responseHelper_1.catchErrors)(callListDelete));',
    ),
    (
        '(0, responseHelper_1.catchErrors)(callHistoryById));',
        '/*' + MARKER + '*/ (0, VoicemailScopeGuard_1.VoicemailScopeGuard)("listen", "call_uuid"),'
        ' (0, responseHelper_1.catchErrors)(callHistoryById));',
    ),
    (
        '(0, responseHelper_1.catchErrors)(voicemailActionGet));',
        '/*' + MARKER + '*/ (0, VoicemailScopeGuard_1.VoicemailScopeGuard)("listen", "call_uuid"),'
        ' (0, responseHelper_1.catchErrors)(voicemailActionGet));',
    ),
    (
        '(0, responseHelper_1.catchErrors)(voicemailActionUpsert));',
        '/*' + MARKER + '*/ (0, VoicemailScopeGuard_1.VoicemailScopeGuard)("mark_read", "call_uuid"),'
        ' (0, responseHelper_1.catchErrors)(voicemailActionUpsert));',
    ),
]

# The capability is advertised ONLY when this module is installed AND the mode is
# enforce. A list that is merely logged about is not a list that is obeyed, and a
# screen that says "enforced" on the strength of report mode is a screen lying.
POLICY_ANCHOR = '''            return (0, responseHelper_1.sendSuccess)(res, "Success", {
                registry_version: policyRegistry_1.POLICY_REGISTRY_VERSION,
                precedence: policyRegistry_1.POLICY_PRECEDENCE,
                policies: (0, policyRegistry_1.policyRegistryCatalog)(),
                office_sections: (0, policyRegistry_1.officePolicySectionCatalog)(),
            });'''

POLICY_NEW = '''            /*''' + MARKER + '''*/
            const mcmCapabilities = [];
            try {
                const mcmScope = require("../helpers/voicemailScope");
                if (mcmScope && mcmScope.scopeMode(process.env) === "enforce") {
                    mcmCapabilities.push(mcmScope.CAPABILITY);
                }
            }
            catch (mcmError) { /* not installed: the capability is absent, which reads as false */ }
            return (0, responseHelper_1.sendSuccess)(res, "Success", {
                registry_version: policyRegistry_1.POLICY_REGISTRY_VERSION,
                precedence: policyRegistry_1.POLICY_PRECEDENCE,
                policies: (0, policyRegistry_1.policyRegistryCatalog)(),
                office_sections: (0, policyRegistry_1.officePolicySectionCatalog)(),
                capabilities: mcmCapabilities,
            });'''

PLAN = {
    ROUTER: (ROUTER_REQUIRE_ANCHOR, ROUTER_REQUIRE_ADD, ROUTER_EDITS),
    TENANT_ROUTER: (TENANT_REQUIRE_ANCHOR, TENANT_REQUIRE_ADD, TENANT_EDITS),
    POLICY: (None, None, [(POLICY_ANCHOR, POLICY_NEW)]),
}


# ---------------------------------------------------------------------------

def md5_bytes(data):
    return hashlib.md5(data).hexdigest()


def md5(path):
    with open(path, "rb") as handle:
        return md5_bytes(handle.read())


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def write(path, text):
    folder = os.path.dirname(path)
    if folder:
        os.makedirs(folder, exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)


def node_parses(path, label, log):
    """Never install something that will not load. `path` is inside the private
    staging tree, NEVER under the target root."""
    import subprocess
    try:
        result = subprocess.run(["node", "--check", path], capture_output=True)
    except FileNotFoundError:
        log("  NOTE %s: node is not on PATH, so the parse check was skipped" % label)
        return True
    if result.returncode != 0:
        log("  REFUSED %s: the patched file does not parse" % label)
        log("          %s" % result.stderr.decode("utf-8", "replace").strip().split("\n")[0])
        return False
    return True


def backup(path, stamp, apply_it, log):
    target = "%s%s%s" % (path, BACKUP_PREFIX, stamp)
    log("    backup -> %s" % os.path.basename(target))
    if apply_it:
        shutil.copy2(path, target)
    return target


def is_our_tree(root, log):
    """A foreign tree is refused rather than patched. The two files every
    default-api dist has are the proof; a directory with neither is not one."""
    for rel in (ROUTER, TENANT_ROUTER):
        if os.path.exists(os.path.join(root, rel)):
            return True
    log("REFUSED: %s holds neither %s nor %s, so it is not a default-api dist."
        % (root, ROUTER, TENANT_ROUTER))
    return False


# ---------------------------------------------------------------------------
# PHASE ONE. Decide everything, write nothing under the target root.
# Each planner returns a list of staged entries, or the string "foreign", or
# False. A staged entry is a dict; `carry` entries move no bytes at all.
# ---------------------------------------------------------------------------

def plan_file(root, rel, log, previous):
    path = os.path.join(root, rel)
    if not os.path.exists(path):
        log("  REFUSED %s: not present" % rel)
        return False
    text = read(path)
    if MARKER in text:
        log("  already patched %s (idempotent, no second backup)" % rel)
        # THE DEFECT THIS LINE EXISTS FOR: without it, a second --apply rewrote
        # the manifest with an empty `edited` list, and the rollback then
        # restored nothing while reporting success. An idempotent re-run must
        # carry the first run's record forward, or the second run quietly
        # destroys the way back.
        carried = previous.get(rel)
        if carried:
            return [{"kind": "carry-edit", "path": rel, "entry": carried}]
        log("  WARNING %s carries the marker but no manifest entry records it." % rel)
        log("          --rollback will SKIP this file. Restore it from its")
        log("          %s* backup by hand before relying on a rollback." % BACKUP_PREFIX)
        return []

    digest = md5(path)
    if digest not in ACCEPTED[rel]:
        off = OFF_ORDER.get(rel, {}).get(digest)
        if off:
            log("  REFUSED %s: md5 %s is a KNOWN OFF-ORDER position." % (rel, digest))
            for line in off.split(". "):
                log("          %s" % line.strip().rstrip(".") + ".")
            log("          This is an ORDERING mistake, not a stale patcher.")
            log("          Do NOT re-cut this pin.")
            return "foreign"
        log("  REFUSED %s: md5 %s is in none of the positions this patcher knows:" % (rel, digest))
        for known, why in ACCEPTED[rel].items():
            log("          %s  %s" % (known, why))
        log("          Re-read the live bytes, re-cut the anchors, and add the new")
        log("          position by NAME. Do not add an md5 you cannot account for.")
        return "foreign"

    log("  %s is at position: %s" % (rel, ACCEPTED[rel][digest]))

    require_anchor, require_add, edits = PLAN[rel]
    anchors = ([require_anchor] if require_anchor else []) + [a for a, _ in edits]
    for anchor in anchors:
        count = text.count(anchor)
        if count != 1:
            log("  REFUSED %s: an anchor appears %d times, wanted exactly 1" % (rel, count))
            log("          anchor: %s" % anchor.strip().split("\n")[0][:90])
            return False

    new = text
    if require_anchor:
        new = new.replace(require_anchor, require_anchor + require_add)
    for anchor, replacement in edits:
        new = new.replace(anchor, replacement)

    log("  would patch %s: %d guard(s) wired in, each BEFORE its handler" % (rel, len(edits)))
    return [{"kind": "edit", "path": rel, "text": new, "was": digest, "backup": True}]


def plan_modules(root, package, log):
    staged = []
    ok = True
    for target, source in INSTALL.items():
        src = os.path.join(package, source)
        if not os.path.exists(src):
            log("  REFUSED %s: source %s missing from the package" % (target, source))
            ok = False
            continue
        body = read(src)
        want = md5_bytes(body.encode("utf-8"))
        dst = os.path.join(root, target)
        if os.path.exists(dst) and md5(dst) == want:
            log("  already installed %s (idempotent)" % target)
            staged.append({"kind": "carry-install", "path": target,
                           "entry": {"path": target, "md5": want}})
            continue
        log("  would install %s" % target)
        staged.append({"kind": "install", "path": target, "text": body, "md5": want,
                       "backup": os.path.exists(dst)})
    return staged if ok else False


def stage_and_check(staged, log):
    """Write every planned output into a private temporary tree and parse it
    there. Returns the staging directory, or None if anything failed to parse.
    Nothing under the target root has been touched when this returns."""
    stage = tempfile.mkdtemp(prefix="mcm-vmaccess-stage-")
    for item in staged:
        if item["kind"].startswith("carry"):
            continue
        dst = os.path.join(stage, item["path"])
        write(dst, item["text"])
        item["staged"] = dst
        if dst.endswith(".js") and not node_parses(dst, item["path"], log):
            shutil.rmtree(stage, ignore_errors=True)
            return None
    return stage


def commit(root, staged, stage, log, manifest):
    """PHASE TWO. Every check has passed; back up and move."""
    for item in staged:
        rel = item["path"]
        if item["kind"] == "carry-edit":
            manifest["edited"].append(item["entry"])
            continue
        if item["kind"] == "carry-install":
            manifest["installed"].append(item["entry"])
            continue
        path = os.path.join(root, rel)
        if item.get("backup"):
            backup(path, STAMP, True, log)
        folder = os.path.dirname(path)
        if folder:
            os.makedirs(folder, exist_ok=True)
        shutil.copyfile(item["staged"], path)
        if item["kind"] == "edit":
            log("  PATCH %s" % rel)
            manifest["edited"].append({"path": rel, "was": item["was"], "now": md5(path)})
        else:
            log("  INSTALL %s" % rel)
            manifest["installed"].append({"path": rel, "md5": item["md5"]})


# ---------------------------------------------------------------------------
# Rollback: two phases, both checked, and it removes ONLY what it installed.
# ---------------------------------------------------------------------------

def rollback(root, log):
    manifest_path = os.path.join(root, MANIFEST)
    if not os.path.exists(manifest_path):
        log("REFUSED: no %s in %s. This patcher only rolls back what it recorded" % (MANIFEST, root))
        log("         installing. Without the manifest it cannot tell its own files")
        log("         from another package's, and guessing is how a rollback deletes")
        log("         somebody else's guard.")
        return False
    try:
        manifest = json.loads(read(manifest_path))
    except Exception as error:
        log("REFUSED: %s is unreadable (%s)" % (MANIFEST, error))
        return False

    # PHASE ONE. Verify EVERY backup and EVERY installed file first. One bad
    # backup used to be found after the earlier files had already been restored.
    ok = True
    restores = []
    removals = []

    for entry in manifest.get("edited", []):
        rel, was, now = entry.get("path"), entry.get("was"), entry.get("now")
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            log("  skip %s: not present" % rel)
            continue
        if MARKER not in read(path):
            log("  skip %s: does not carry %s, so this patcher did not leave it" % (rel, MARKER))
            continue
        current = md5(path)
        if current != now:
            log("  REFUSED %s: it is md5 %s, not the %s this patcher installed." % (rel, current, now))
            log("          Something changed it afterwards. Restoring would silently")
            log("          discard that change.")
            ok = False
            continue

        folder, base = os.path.dirname(path), os.path.basename(path)
        backups = sorted(n for n in os.listdir(folder) if n.startswith(base + BACKUP_PREFIX))
        if not backups:
            log("  REFUSED %s: no %s* backup to restore" % (rel, BACKUP_PREFIX))
            ok = False
            continue
        newest = os.path.join(folder, backups[-1])
        if md5(newest) != was:
            log("  REFUSED %s: backup md5 %s is not the %s this patcher replaced"
                % (rel, md5(newest), was))
            ok = False
            continue
        restores.append((rel, path, newest, backups[-1], was))

    # Only files this patcher recorded installing, and only if they are still the
    # bytes it installed. A file somebody else replaced is left alone.
    for entry in manifest.get("installed", []):
        rel, want = entry.get("path"), entry.get("md5")
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            log("  skip %s: already gone" % rel)
            continue
        if md5(path) != want:
            log("  KEPT %s: it is not the copy this patcher installed, so it is not" % rel)
            log("       this patcher's to remove.")
            ok = False
            continue
        removals.append((rel, path))

    if not ok:
        log("  REFUSED - every backup is verified before ANY byte is restored, so")
        log("            nothing under %s has been changed." % root)
        return False

    # PHASE TWO. Move, then re-check what landed.
    for rel, path, newest, name, was in restores:
        shutil.copy2(newest, path)
        if md5(path) != was:
            log("  FAILED %s: restored bytes are %s, not %s" % (rel, md5(path), was))
            ok = False
            continue
        if MARKER in read(path):
            log("  FAILED %s: %s is still in the file after restoring" % (rel, MARKER))
            ok = False
            continue
        log("  restored %s from %s (md5 %s, marker gone)" % (rel, name, was))
    for rel, path in removals:
        os.remove(path)
        log("  removed %s" % rel)

    if ok:
        os.remove(manifest_path)
        log("  removed %s" % MANIFEST)
    return ok


STAMP = time.strftime("%Y%m%d-%H%M%S")


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="the default-api dist directory")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    args = parser.parse_args()

    package = os.path.dirname(os.path.abspath(__file__))

    def log(message):
        print(message)

    log("default-api voicemail access (%s) - root %s" % (MARKER, args.root))
    if not os.path.isdir(args.root):
        log("REFUSED: %s is not a directory" % args.root)
        return 2
    if not is_our_tree(args.root, log):
        return 3

    if args.rollback:
        log("ROLLBACK - two phases, both checked")
        return 0 if rollback(args.root, log) else 1

    if not args.apply:
        log("DRY RUN - nothing will be written anywhere under the target root.")

    manifest = {"marker": MARKER, "stamp": STAMP, "installed": [], "edited": []}

    # What a previous --apply recorded, so an idempotent re-run keeps the way back.
    previous = {}
    manifest_path = os.path.join(args.root, MANIFEST)
    if os.path.exists(manifest_path):
        try:
            for entry in json.loads(read(manifest_path)).get("edited", []):
                previous[entry.get("path")] = entry
        except Exception as error:
            log("  WARNING existing %s is unreadable (%s); it will be replaced." % (MANIFEST, error))

    # PHASE ONE: plan every target before a single byte moves.
    ok = True
    foreign = False
    staged = []
    modules = plan_modules(args.root, package, log)
    if modules is False:
        ok = False
    else:
        staged.extend(modules)
    for rel in EDITED:
        result = plan_file(args.root, rel, log, previous)
        if result == "foreign":
            foreign = True
            ok = False
        elif result is False:
            ok = False
        else:
            staged.extend(result)

    if not ok:
        log("result: REFUSED - phase one failed, so NOTHING under %s was changed." % args.root)
        return 3 if foreign else 1

    stage = stage_and_check(staged, log)
    if stage is None:
        log("result: REFUSED - a planned file does not parse, so NOTHING under")
        log("        %s was changed." % args.root)
        return 1

    try:
        if not args.apply:
            log("  every target checked and every output parsed, in %s" % stage)
            log("result: ok (dry run - nothing was written under the target root)")
            return 0
        # PHASE TWO: all checks passed, so move.
        commit(args.root, staged, stage, log, manifest)
    finally:
        shutil.rmtree(stage, ignore_errors=True)

    if manifest["installed"] or manifest["edited"]:
        write(os.path.join(args.root, MANIFEST), json.dumps(manifest, indent=2) + "\n")
        log("  wrote %s (what --rollback is allowed to touch)" % MANIFEST)

    log("result: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
