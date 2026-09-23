#!/usr/bin/env python3
"""C2 - narrow recording and voicemail lists IN THE QUERY, and close the
single-call detail and delete endpoints, on tenant-api.

DRY RUN BY DEFAULT (--check says so out loud). Pass --apply to write,
--rollback to undo.

  utils/recordingScope.js         NEW  the pure decision module
  utils/tenantRecordingScope.js   NEW  the where-clause builder and row guard
  utils/recordingRowHandler.js    NEW  the binding lookup default-api asks for
  middlewares/TenantAuthMiddleware.js EDIT reads the queue reach headers
  repositories/CallListRepository.js  EDIT narrows the two call lists in the
                                           query; binds callHistoryById to the
                                           caller; makes delete admin-level
  routers/api.js                  EDIT registers report/recording-row

WHAT THE LIVE BYTES ALREADY HAD, that the git source does NOT.
The compiled call-history filter on 181 carries resolveCallLogScope and
ownCallsOnly. Neither exists in tenant-api's source tree. A rebuild from source
would silently delete a live scope control, which is why the source patch in
this package carries them forward and why this patcher verifies md5 first.
This patcher does not touch that file; it adds the queue tier beside it.

TWO ANCHOR SHAPES ON THE CALL-LIST BLOCK - re-cut 22 September 2026
-------------------------------------------------------------------
The call-list scope block occurs TWICE in CallListRepository.js. On
018c9bfc both copies read

    if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {

On c5ed107e - the bytes 181 has carried since 11:55:26 on 22 September - an
office developer put a self-only clause in front of the SECOND copy only:

    if ((request && request.self_only === true) || (0, callHistoryFilter_1...

So the anchor is now the invariant TAIL, inside an `if (` whose head is either
empty or that clause. Both shapes are matched, the TOTAL across both must be
exactly 2, and each occurrence is rewritten with its own head preserved
byte for byte - the peer's line comes out of this patcher unchanged.

THE PIN SETS, AND THE POST-MD5 MEASURED FOR EACH
------------------------------------------------
One entry per POSITION IN THE CHAIN, not one hash per file. Both bases are
named and no hash is deleted, because a dated read is never rewritten to make
a gate green. The "after" values below were MEASURED by running this patcher
against a copy of each base, never computed by hand:

  repositories/CallListRepository.js
    018c9bfc17970ce8bdbe86dd783aca03  ->  a9e890a5881c1315c8e3dd556f8ee7bb
    c5ed107eacb8cbc37483487ca08c39cb  ->  553a7345796bb2bb8bfd05d8f7615ee3
  middlewares/TenantAuthMiddleware.js
    c163590ec9ebda5265fe1082d3ba325c  ->  c705f6172fc8ebed4c8f09999d2977ad
  routers/api.js
    aeb73ddae0b79504cbbef0cb0e0af088  ->  edba087d14e253239ab75f565666dc10

a9e890a5 is the value the PRE-FIX patcher produced on 018c9bfc and the value
c10-voicemail-access already pins as "that same base after c2-recordings-scope".
The two-shape anchor therefore changes nothing on the old base; it only adds
the second one.

TWO PHASES, IN BOTH DIRECTIONS - RC2 phase 5
--------------------------------------------
Until this revision the patcher installed the three utils/ files and rewrote
TenantAuthMiddleware.js and routers/api.js BEFORE it ever looked at
CallListRepository.js's anchors, and then closed with "nothing was changed by
the failing step" - true of the step, false of the tree. Phase one now checks
every pin and every anchor count on every target and every utils destination
and writes nothing; phase two backs up and writes, all or nothing. Rollback
verifies every backup's md5 before restoring one.
"""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
sys.dont_write_bytecode = True

MARKER = "MCM_RECORDING_SCOPE_V1"
BACKUP_PREFIX = ".bak-recscope-"
MANIFEST = ".mcm-recording-scope-manifest.json"

DEFAULT_ROOT = "/var/www/prod/tenant-api/dist"

AUTH = "middlewares/TenantAuthMiddleware.js"
REPO = "repositories/CallListRepository.js"
ROUTES = "routers/api.js"
HELPER = "utils/recordingScope.js"
TENANT_HELPER = "utils/tenantRecordingScope.js"
ROW_HANDLER = "utils/recordingRowHandler.js"

EDITED = [AUTH, REPO, ROUTES]
INSTALLED = [HELPER, TENANT_HELPER, ROW_HANDLER]

EXPECTED = {
    AUTH: {
        "c163590ec9ebda5265fe1082d3ba325c": "live on 181, unchanged since 17 Sep",
    },
    REPO: {
        "018c9bfc17970ce8bdbe86dd783aca03": "live on 181 to 22 Sep 11:55, two plain"
                                            " call-list blocks - kept for the record;"
                                            " 181 is no longer on it",
        "c5ed107eacb8cbc37483487ca08c39cb": "live on 181 since 22 Sep 11:55:26 - one"
                                            " plain call-list block and one carrying"
                                            " the peer's self_only clause",
    },
    ROUTES: {
        "aeb73ddae0b79504cbbef0cb0e0af088": "live on 181, unchanged since 19 Sep",
    },
}

INSTALL = {
    HELPER: "install/recordingScope.js",
    TENANT_HELPER: "install/tenantRecordingScope.js",
    ROW_HANDLER: "install/recordingRowHandler.js",
}

AUTH_ANCHOR = """    globalReq.user = {
        companyUuid: companyUuid,
        userUuid: userUuid,
        roles: roles,
        extension: userExtension,
        userCallerId: userCallerId,
    };
"""

AUTH_NEW = """    globalReq.user = {
        companyUuid: companyUuid,
        userUuid: userUuid,
        roles: roles,
        extension: userExtension,
        userCallerId: userCallerId,
    };
    /*""" + MARKER + """*/
    /* The contact centres this caller may listen to, resolved in default-api
       from MongoDB membership. Absent reads as unresolved, never as "all". */
    globalReq.user.queueReach = require("../utils/tenantRecordingScope").reachFromHeaders(req.headers);
"""

# The call-list block, split at the seam the peer's edit sits in. LIST_HEADS are
# the two shapes of that seam; everything else is byte-identical in both copies.
LIST_OPEN = "            if ("
LIST_HEADS = [
    ("plain", ""),
    ("self_only", "(request && request.self_only === true) || "),
]
LIST_BODY = """(0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: (0, callHistoryFilter_1.ownCallsOnly)(authUser === null || authUser === void 0 ? void 0 : authUser.extension) });
            }
"""
LIST_FOLLOW = "            if (search) {"

LIST_INSERT = """            /*""" + MARKER + """*/
            /* The queue tier the two-value scope above cannot express: a
               supervisor reaches their contact centres' calls AND their own.
               Applied to the WHERE, not to the page that comes back. */
            {
                const mcmScope = require("../utils/tenantRecordingScope");
                const mcmCaller = mcmScope.callerFromUser(authUser);
                const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
                const mcmWhere = mcmScope.listWhereFor(mcmCaller, mcmReach, sequelize_1);
                const mcmEnforcing = mcmScope.scope.scopeMode(process.env) === "enforce";
                if (mcmWhere !== null) {
                    if (!mcmEnforcing) {
                        console.warn("recordingScope: report mode, would have narrowed " + JSON.stringify(mcmScope.listScopeSummary(mcmCaller, mcmReach)));
                    }
                    else if (mcmWhere === "none") {
                        where = { [sequelize_1.Op.and]: [where, (0, sequelize_1.literal)("1 = 0")] };
                    }
                    else {
                        where = { [sequelize_1.Op.and]: [where, { [sequelize_1.Op.or]: mcmWhere }] };
                    }
                }
            }
"""

# One (anchor, replacement) per shape. The head is inside BOTH sides, so the
# peer's clause is carried through verbatim rather than rebuilt.
LIST_VARIANTS = [
    (name,
     LIST_OPEN + head + LIST_BODY + LIST_FOLLOW,
     LIST_OPEN + head + LIST_BODY + LIST_INSERT + LIST_FOLLOW)
    for name, head in LIST_HEADS
]

# callHistoryById takes authUser and never once reads it.
BYID_ANCHOR = """    // const transformedData = [];
    data.forEach((dataVal) => {
        dataVal.setDataValue("via_did", dataVal.direction === "Inbound" || dataVal.direction === "Missed" ? dataVal.caller_destination : dataVal.caller_id_number);"""

BYID_NEW = """    /*""" + MARKER + """*/
    /* The row is fetched by sipcall_id alone, so before this any signed-in
       person could read any colleague's call - recording file name included -
       by putting its id in the path. Re-checked per row, not per page. */
    {
        const mcmScope = require("../utils/tenantRecordingScope");
        const mcmCaller = mcmScope.callerFromUser(authUser);
        const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
        for (const mcmRow of (data || [])) {
            const mcmValues = mcmRow.dataValues || mcmRow;
            const mcmDecision = mcmScope.guardRow(mcmCaller, mcmReach, mcmValues, "play");
            const mcmOutcome = mcmScope.applyMode(mcmDecision, {
                user: mcmCaller.uuid, company: mcmCaller.company_uuid,
                action: "recordings.detail", route: "report/history/" + uuid,
                call_uuid: mcmValues.sipcall_id,
            });
            if (mcmOutcome.refuse) {
                const mcmError = new Error(mcmDecision.message);
                mcmError.status = 403;
                throw mcmError;
            }
        }
    }
    // const transformedData = [];
    data.forEach((dataVal) => {
        dataVal.setDataValue("via_did", dataVal.direction === "Inbound" || dataVal.direction === "Missed" ? dataVal.caller_destination : dataVal.caller_id_number);"""

DELETE_ANCHOR = """    const data = await CallsHistory.findOne({ where: { sipcall_id: uuid } });
    if (data) {
        await data.update({ is_deleted: 'Y' });
    }"""

DELETE_NEW = """    const data = await CallsHistory.findOne({ where: { sipcall_id: uuid } });
    /*""" + MARKER + """*/
    /* Destroying a call record is account-owner or company-administrator only,
       and the refusal is written down. A person who may not hear a call may
       certainly not delete it. */
    {
        const mcmScope = require("../utils/tenantRecordingScope");
        const mcmCaller = mcmScope.callerFromUser(authUser);
        const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
        const mcmValues = data ? (data.dataValues || data) : null;
        const mcmDecision = mcmScope.guardRow(mcmCaller, mcmReach, mcmValues, "delete");
        const mcmOutcome = mcmScope.applyMode(mcmDecision, {
            user: mcmCaller.uuid, company: mcmCaller.company_uuid,
            action: "recordings.delete", route: "report/history/delete/" + uuid,
            call_uuid: mcmValues ? mcmValues.sipcall_id : null,
        });
        if (mcmOutcome.refuse) {
            const mcmError = new Error(mcmDecision.message);
            mcmError.status = 403;
            throw mcmError;
        }
    }
    if (data) {
        await data.update({ is_deleted: 'Y' });
    }"""

ROUTE_ANCHOR = """        this.router.post(`${this.path}/report/history/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callHistoryById);"""

ROUTE_NEW = ROUTE_ANCHOR + """
        /*""" + MARKER + """*/
        /* Which call does this media file belong to? default-api's media guard
           asks, because the call rows live in a per-company MySQL schema. */
        this.router.post(`${this.path}/report/recording-row`, TenantAuthMiddleware_1.TenantAuthMiddleware, require("../utils/recordingRowHandler"));"""


def one(name, anchor, replacement):
    """An edit with a single shape, wanted exactly once."""
    return {"name": name, "wanted": 1, "variants": [("only", anchor, replacement)]}


EDITS = {
    AUTH: [one("the identity object TenantAuthMiddleware builds", AUTH_ANCHOR, AUTH_NEW)],
    REPO: [
        {"name": "the two call-list scope blocks", "wanted": 2, "variants": LIST_VARIANTS},
        one("callHistoryById's row loop", BYID_ANCHOR, BYID_NEW),
        one("the call-history delete", DELETE_ANCHOR, DELETE_NEW),
    ],
    ROUTES: [one("the report/history/:uuid route", ROUTE_ANCHOR, ROUTE_NEW)],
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
    """`path` is inside the private staging tree, NEVER under the target root."""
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


def backup(path, stamp, log):
    target = "%s%s%s" % (path, BACKUP_PREFIX, stamp)
    log("    backup -> %s" % os.path.basename(target))
    shutil.copy2(path, target)
    return target


def is_our_tree(root, log):
    for rel in EDITED:
        if os.path.exists(os.path.join(root, rel)):
            return True
    log("REFUSED: %s holds none of %s, so it is not a tenant-api dist."
        % (root, ", ".join(EDITED)))
    return False


# ---------------------------------------------------------------------------
# PHASE ONE. Decide everything, write nothing under the target root.
# ---------------------------------------------------------------------------

def plan_file(root, rel, log, previous):
    path = os.path.join(root, rel)
    if not os.path.exists(path):
        log("  REFUSED %s: not present" % rel)
        return False
    text = read(path)
    if MARKER in text:
        log("  already patched %s (idempotent, no second backup)" % rel)
        carried = previous.get(rel)
        if carried:
            return [{"kind": "carry-edit", "path": rel, "entry": carried}]
        log("  WARNING %s carries the marker but no manifest entry records it;" % rel)
        log("          --rollback will SKIP it.")
        return []

    digest = md5(path)
    if digest not in EXPECTED[rel]:
        log("  REFUSED %s: md5 %s is in none of the positions this patcher knows:" % (rel, digest))
        for known, why in EXPECTED[rel].items():
            log("          %s  %s" % (known, why))
        return "foreign"

    log("  %s is at position: %s" % (rel, EXPECTED[rel][digest]))

    new = text
    markers = 0
    for edit in EDITS[rel]:
        counts = [(name, text.count(anchor)) for name, anchor, _ in edit["variants"]]
        total = sum(count for _, count in counts)
        if total != edit["wanted"]:
            log("  REFUSED %s: \"%s\" appears %d time(s) in total, wanted %d"
                % (rel, edit["name"], total, edit["wanted"]))
            for name, count in counts:
                log("          shape %-10s %d" % (name, count))
            return False
        if len(counts) > 1:
            log("    %s: %s" % (edit["name"],
                                ", ".join("%s x%d" % (n, c) for n, c in counts)))
        for _, anchor, replacement in edit["variants"]:
            new = new.replace(anchor, replacement)
        markers += edit["wanted"]

    # Every anchor the plan claimed to rewrite must have produced a marker.
    if new.count(MARKER) != markers:
        log("  REFUSED %s: %d marker(s) landed, %d were planned"
            % (rel, new.count(MARKER), markers))
        return False

    log("  would patch %s: %d edit block(s), %d marker(s)" % (rel, len(EDITS[rel]), markers))
    return [{"kind": "edit", "path": rel, "text": new, "was": digest, "backup": True}]


def plan_modules(root, package, log):
    staged = []
    ok = True
    bodies = {}
    for target, source in INSTALL.items():
        src = os.path.join(package, source)
        if not os.path.exists(src):
            log("  REFUSED %s: source %s missing from the package" % (target, source))
            ok = False
            continue
        bodies[target] = read(src)

    for target, body in bodies.items():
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
    there. Nothing under the target root has been touched when this returns."""
    stage = tempfile.mkdtemp(prefix="mcm-recscope-tenant-stage-")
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


def commit(root, staged, log, manifest):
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
            backup(path, STAMP, log)
        folder = os.path.dirname(path)
        if folder:
            os.makedirs(folder, exist_ok=True)
        shutil.copyfile(item["staged"], path)
        if item["kind"] == "edit":
            log("  PATCH %s  %s -> %s" % (rel, item["was"], md5(path)))
            manifest["edited"].append({"path": rel, "was": item["was"], "now": md5(path)})
        else:
            log("  INSTALL %s" % rel)
            manifest["installed"].append({"path": rel, "md5": item["md5"]})


def rollback(root, log):
    manifest_path = os.path.join(root, MANIFEST)
    if not os.path.exists(manifest_path):
        log("REFUSED: no %s in %s. This patcher only rolls back what it recorded" % (MANIFEST, root))
        log("         installing; guessing is how a rollback deletes somebody")
        log("         else's guard.")
        return False
    try:
        manifest = json.loads(read(manifest_path))
    except Exception as error:
        log("REFUSED: %s is unreadable (%s)" % (MANIFEST, error))
        return False

    # PHASE ONE. Verify every backup and every installed file before restoring one.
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
            log("  skip %s: does not carry %s" % (rel, MARKER))
            continue
        current = md5(path)
        if current != now:
            log("  REFUSED %s: it is md5 %s, not the %s this patcher installed." % (rel, current, now))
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

    for entry in manifest.get("installed", []):
        rel, want = entry.get("path"), entry.get("md5")
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            log("  skip %s: already gone" % rel)
            continue
        if md5(path) != want:
            log("  KEPT %s: not the copy this patcher installed" % rel)
            ok = False
            continue
        removals.append((rel, path))

    if not ok:
        log("  REFUSED - every backup is verified before ANY byte is restored, so")
        log("            nothing under %s has been changed." % root)
        return False

    # PHASE TWO.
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
    parser.add_argument("--root", default=DEFAULT_ROOT, help="the tenant-api dist directory")
    parser.add_argument("--check", action="store_true",
                        help="the default: decide everything, write nothing")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    # Needed when the patcher is fed over stdin, where __file__ is /dev/stdin and
    # install/ cannot be found beside it.
    parser.add_argument("--package", default=None,
                        help="the directory holding install/ (default: beside this script)")
    args = parser.parse_args()

    package = args.package or os.path.dirname(os.path.abspath(__file__))

    def log(message):
        print(message)

    log("tenant-api recording scope (%s) - root %s" % (MARKER, args.root))
    if args.check and args.apply:
        log("REFUSED: --check and --apply say opposite things.")
        return 2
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
    previous = {}
    manifest_path = os.path.join(args.root, MANIFEST)
    if os.path.exists(manifest_path):
        try:
            for entry in json.loads(read(manifest_path)).get("edited", []):
                previous[entry.get("path")] = entry
        except Exception as error:
            log("  WARNING existing %s is unreadable (%s)" % (MANIFEST, error))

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
        commit(args.root, staged, log, manifest)
    finally:
        shutil.rmtree(stage, ignore_errors=True)

    if manifest["installed"] or manifest["edited"]:
        write(manifest_path, json.dumps(manifest, indent=2) + "\n")
        log("  wrote %s (what --rollback is allowed to touch)" % MANIFEST)

    log("result: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
