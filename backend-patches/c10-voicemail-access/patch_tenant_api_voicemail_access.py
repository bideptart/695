#!/usr/bin/env python3
"""C10 piece 4 - the tenant-api half: narrow voicemail lists IN THE QUERY, and
check the row on the routes that reach one message.

DRY RUN BY DEFAULT. Pass --apply to write, --rollback to undo.

  utils/tenantVoicemailScope.js       NEW   the filter and the row check
  repositories/CallListRepository.js  EDIT  the two voicemail lists are narrowed
                                            before findAndCountAll, and the
                                            call-log delete checks the row
  controllers/VoicemailController.js  EDIT  the three workflow routes check the
                                            row before reading or writing it

WHY THE FILTER IS HERE AND NOT IN default-api
---------------------------------------------
A list has to be narrowed in the WHERE. A page filtered after it comes back
counts wrong, pages wrong, and has already put the rows on the wire. The WHERE
is built in this repository, so this is where it goes.

The per-message routes are enforced in BOTH services: here, and again in
default-api, which is the internet-facing one. tenant-api trusts identity
headers and is protected by one iptables rule, so this half is the second lock,
never the only one.

THE MD5 CHAIN
-------------
c2-recordings-scope patches two of these three files and pins their ORIGINAL
md5s. This patcher accepts the original bytes OR the bytes c2 leaves behind -
both MEASURED by running c2 against a local copy of the live bytes, neither
guessed. Anything else is refused with exit code 3.

TWO PHASES, IN BOTH DIRECTIONS - RC2 phase 4
--------------------------------------------
Phase one checks every target and builds every output in a PRIVATE TEMPORARY
TREE outside the target, where each one is `node --check`ed. Nothing moves under
the target root until all of them pass, so a refusal on the LAST target leaves
the first ones alone. Rollback verifies every backup's md5 before restoring one.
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

MARKER = "MCM_VOICEMAIL_SCOPE_V1"
BACKUP_PREFIX = ".bak-vmscope-"
MANIFEST = ".mcm-voicemail-access-manifest.json"

DEFAULT_ROOT = "/var/www/prod/tenant-api/dist"

REPO = "repositories/CallListRepository.js"
VOICEMAIL = "controllers/VoicemailController.js"
HELPER = "utils/tenantVoicemailScope.js"

INSTALL = {HELPER: "install/tenant-api/tenantVoicemailScope.js"}

ACCEPTED = {
    REPO: {
        "018c9bfc17970ce8bdbe86dd783aca03": "live on 181 to 22 Sep 11:55, no package applied"
                                            " - kept for the record; 181 is no longer on it",
        "a9e890a5881c1315c8e3dd556f8ee7bb": "that same base after c2-recordings-scope"
                                            " - kept for the record",
        # Re-cut 22 Sep 2026. Another session added one line at 655, a self_only
        # clause on the call-list filter, and restarted tenant-api. All three REPO
        # anchors still match exactly once; only the whole-file md5 moved.
        "c5ed107eacb8cbc37483487ca08c39cb": "live on 181 since 22 Sep 11:55:26"
                                            " - the peer's self_only filter, no package applied",
        # MEASURED 22 Sep 2026 by running c2's fixed tenant half against a copy
        # of the c5ed107e read. This is the position the deploy log said could
        # not be computed yet, because c2 refused on that base; it can now.
        "553a7345796bb2bb8bfd05d8f7615ee3": "that same c5ed107e base after"
                                            " c2-recordings-scope - the ORDER position",
    },
    VOICEMAIL: {
        "47e337e9b256a24105a6a78e4f5a6f18": "live on 181; no other package patches this file",
    },
}

EDITED = [REPO, VOICEMAIL]

# ---------------------------------------------------------------------------
# The narrowing, inserted immediately before findAndCountAll so it is IN the
# query. It only fires when the query is already asking for voicemail, so a
# recording list is byte-for-byte unaffected.
# ---------------------------------------------------------------------------

NARROW = '''            /*''' + MARKER + '''*/
            /* Voicemail lists are narrowed to the mailboxes this caller may
               hear. In the WHERE, before the query runs - a page filtered
               afterwards counts wrong and has already been sent. */
            try {
                const mcmVm = require("../utils/tenantVoicemailScope");
                const mcmVmWhere = callHistoryQuery && callHistoryQuery.where;
                const mcmIsVm = mcmVmWhere && String(mcmVmWhere.is_voicemail) === "1";
                if (mcmIsVm) {
                    const mcmVmCaller = mcmVm.callerFrom(authUser);
                    const mcmVmGroups = await sequelizeInstance.query("SELECT uuid, extension, members, manager FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT }).catch(() => null);
                    const mcmVmReach = mcmVm.reachFromGroups(mcmVmGroups, mcmVmCaller);
                    const mcmVmNarrow = mcmVm.listWhereFor(mcmVmCaller, mcmVmReach, sequelize_1.Op);
                    const mcmVmEnforce = String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce";
                    if (mcmVmNarrow !== null) {
                        if (!mcmVmEnforce) {
                            console.warn("voicemailScope: report mode, would have narrowed " + JSON.stringify({ user: mcmVmCaller.uuid, reach: mcmVmReach.unresolved ? "unresolved" : mcmVmReach.mailboxes.length }));
                        }
                        else if (mcmVmNarrow === "none") {
                            callHistoryQuery.where = { [sequelize_1.Op.and]: [mcmVmWhere, (0, sequelize_1.literal)("1 = 0")] };
                        }
                        else {
                            callHistoryQuery.where = { [sequelize_1.Op.and]: [mcmVmWhere, mcmVmNarrow] };
                        }
                    }
                }
            }
            catch (mcmVmError) {
                /* A narrowing that cannot be built must not widen the list. In
                   report mode it is only written down, exactly as above. */
                if (String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce") {
                    callHistoryQuery.where = { [sequelize_1.Op.and]: [callHistoryQuery.where, (0, sequelize_1.literal)("1 = 0")] };
                }
                console.warn("voicemailScope: narrowing failed: " + (mcmVmError && mcmVmError.message));
            }
'''

REPO_A_ANCHOR = ('            const { rows, count } = await CallsHistory.findAndCountAll(callHistoryQuery);\n'
                 '            delete callHistoryQuery.limit;')
REPO_B_ANCHOR = ('            const callDetailWhereSql = phoneQueryGenerator.getWhereConditions(where) || "1=1";\n'
                 '            const { rows, count } = await CallsHistory.findAndCountAll(callHistoryQuery);')
REPO_C_ANCHOR = '    const data = await CallsHistory.findOne({ where: { sipcall_id: uuid } });'

REPO_C_NEW = '''    const data = await CallsHistory.findOne({ where: { sipcall_id: uuid } });
    /*''' + MARKER + '''*/
    /* The live delete reads the row and destroys it without ever looking at
       authUser. A voicemail message is only this caller's to delete if the
       mailbox is one they may hear. */
    if (data && Number(data.is_voicemail) === 1) {
        const mcmVm = require("../utils/tenantVoicemailScope");
        const mcmVmCaller = mcmVm.callerFrom(authUser);
        const mcmVmGroups = await sequelizeInstance.query("SELECT uuid, extension, members, manager FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT }).catch(() => null);
        const mcmVmAllowed = mcmVm.rowAllowed({ caller: mcmVmCaller, row: data.get ? data.get({ plain: true }) : data, reach: mcmVm.reachFromGroups(mcmVmGroups, mcmVmCaller) });
        if (!mcmVmAllowed.ok) {
            const mcmVmLine = JSON.stringify({ guard: "voicemailScope", outcome: "failure", user: mcmVmCaller.uuid, action: "voicemail.delete", reason: mcmVmAllowed.reason, call_uuid: uuid });
            if (String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() !== "enforce") {
                console.warn("voicemailScope: report mode, would have refused " + mcmVmLine);
            }
            else {
                console.error("voicemailScope: " + mcmVmLine);
                const mcmVmError = new Error("You can only delete messages in a mailbox you are named on.");
                mcmVmError.status = 403;
                throw mcmVmError;
            }
        }
    }'''

VOICEMAIL_GET_ANCHOR = '                const result = await VoicemailActionRepository_1.VoicemailActionRepository.get(globalReq.tenantDbName, callUuid);'
VOICEMAIL_GET_NEW = '''                /*''' + MARKER + '''*/
                await require("../utils/voicemailRowCheck").assertMayReach(globalReq, callUuid, "voicemail.action_get");
                const result = await VoicemailActionRepository_1.VoicemailActionRepository.get(globalReq.tenantDbName, callUuid);'''

VOICEMAIL_UPSERT_ANCHOR = '                const result = await VoicemailActionRepository_1.VoicemailActionRepository.upsert(globalReq.tenantDbName, callUuid, actorUuid, changes);'
VOICEMAIL_UPSERT_NEW = '''                /*''' + MARKER + '''*/
                await require("../utils/voicemailRowCheck").assertMayReach(globalReq, callUuid, "voicemail.action_upsert");
                const result = await VoicemailActionRepository_1.VoicemailActionRepository.upsert(globalReq.tenantDbName, callUuid, actorUuid, changes);'''

PLAN = {
    REPO: [
        (REPO_A_ANCHOR, NARROW + REPO_A_ANCHOR),
        (REPO_B_ANCHOR, NARROW + REPO_B_ANCHOR),
        (REPO_C_ANCHOR, REPO_C_NEW),
    ],
    VOICEMAIL: [
        (VOICEMAIL_GET_ANCHOR, VOICEMAIL_GET_NEW),
        (VOICEMAIL_UPSERT_ANCHOR, VOICEMAIL_UPSERT_NEW),
    ],
}

# The one-row check the workflow routes call. Installed as its own file so the
# controller edit stays a single line per route.
ROW_CHECK = "utils/voicemailRowCheck.js"
ROW_CHECK_BODY = '''"use strict";
/* ''' + MARKER + ''' - one voicemail row, one answer, for the workflow routes.
   Report mode writes the line and returns; enforce throws a 403 the controller's
   existing error handling turns into a response. */
Object.defineProperty(exports, "__esModule", { value: true });

const scope = require("./tenantVoicemailScope");
const database_1 = require("../config/database");
const sequelize_1 = require("sequelize");

const enforcing = () => String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce";

exports.assertMayReach = async (globalReq, callUuid, action) => {
    const caller = scope.callerFrom(globalReq && globalReq.user);
    let allowed = { ok: false, reason: "lookup_failed" };
    try {
        const db = (0, database_1.default)(globalReq.tenantDbName);
        const rows = await db.query("SELECT sipcall_id, extension, forward_value, vm_target_extension, is_voicemail FROM call_history WHERE sipcall_id = :uuid LIMIT 1", { replacements: { uuid: callUuid }, type: sequelize_1.QueryTypes.SELECT });
        const groups = await db.query("SELECT uuid, extension, members, manager FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT }).catch(() => null);
        allowed = scope.rowAllowed({ caller, row: (rows && rows[0]) || null, reach: scope.reachFromGroups(groups, caller) });
    }
    catch (error) {
        allowed = { ok: false, reason: "lookup_failed" };
    }
    if (allowed.ok) return;
    const line = JSON.stringify({ guard: "voicemailScope", outcome: "failure", user: caller.uuid, action, reason: allowed.reason, call_uuid: callUuid });
    if (!enforcing()) {
        console.warn("voicemailScope: report mode, would have refused " + line);
        return;
    }
    console.error("voicemailScope: " + line);
    const refusal = new Error("You can only open messages in a mailbox you are named on.");
    refusal.status = 403;
    throw refusal;
};
'''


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


def backup(path, stamp, apply_it, log):
    target = "%s%s%s" % (path, BACKUP_PREFIX, stamp)
    log("    backup -> %s" % os.path.basename(target))
    if apply_it:
        shutil.copy2(path, target)
    return target


def is_our_tree(root, log):
    for rel in (REPO, VOICEMAIL):
        if os.path.exists(os.path.join(root, rel)):
            return True
    log("REFUSED: %s holds neither %s nor %s, so it is not a tenant-api dist."
        % (root, REPO, VOICEMAIL))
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
    if digest not in ACCEPTED[rel]:
        log("  REFUSED %s: md5 %s is in none of the positions this patcher knows:" % (rel, digest))
        for known, why in ACCEPTED[rel].items():
            log("          %s  %s" % (known, why))
        return "foreign"

    log("  %s is at position: %s" % (rel, ACCEPTED[rel][digest]))

    edits = PLAN[rel]
    for anchor, _ in edits:
        count = text.count(anchor)
        if count != 1:
            log("  REFUSED %s: an anchor appears %d times, wanted exactly 1" % (rel, count))
            log("          anchor: %s" % anchor.strip().split("\n")[0][:90])
            return False

    new = text
    for anchor, replacement in edits:
        new = new.replace(anchor, replacement)

    log("  would patch %s: %d edit block(s)" % (rel, len(edits)))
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
    bodies[ROW_CHECK] = ROW_CHECK_BODY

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
    stage = tempfile.mkdtemp(prefix="mcm-vmaccess-tenant-stage-")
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
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    args = parser.parse_args()

    package = os.path.dirname(os.path.abspath(__file__))

    def log(message):
        print(message)

    log("tenant-api voicemail access (%s) - root %s" % (MARKER, args.root))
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
        commit(args.root, staged, stage, log, manifest)
    finally:
        shutil.rmtree(stage, ignore_errors=True)

    if manifest["installed"] or manifest["edited"]:
        write(manifest_path, json.dumps(manifest, indent=2) + "\n")
        log("  wrote %s (what --rollback is allowed to touch)" % MANIFEST)

    log("result: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
