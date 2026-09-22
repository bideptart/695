#!/usr/bin/env python3
"""C2 - narrow recording and voicemail lists IN THE QUERY, and close the
single-call detail and delete endpoints, on tenant-api.

DRY RUN BY DEFAULT. Pass --apply to write, --rollback to undo.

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
"""

import argparse
import hashlib
import os
import shutil
import sys
import time

MARKER = "MCM_RECORDING_SCOPE_V1"

DEFAULT_ROOT = "/var/www/prod/tenant-api/dist"

AUTH = "middlewares/TenantAuthMiddleware.js"
REPO = "repositories/CallListRepository.js"
ROUTES = "routers/api.js"
HELPER = "utils/recordingScope.js"
TENANT_HELPER = "utils/tenantRecordingScope.js"
ROW_HANDLER = "utils/recordingRowHandler.js"

# One entry per POSITION IN THE CHAIN, not one hash per file. Re-cut 22 Sep
# 2026: another session added a self_only clause at CallListRepository.js:655
# and restarted tenant-api, so 181 left 018c9bfc. Both bases are named; no hash
# is deleted, because a dated read is never rewritten to make a gate green.
EXPECTED = {
    AUTH: {
        "c163590ec9ebda5265fe1082d3ba325c": "live on 181, unchanged since 17 Sep",
    },
    REPO: {
        "018c9bfc17970ce8bdbe86dd783aca03": "live on 181 to 22 Sep 11:55"
                                            " - kept for the record; 181 is no longer on it",
        "c5ed107eacb8cbc37483487ca08c39cb": "live on 181 since 22 Sep 11:55:26"
                                            " - the peer's self_only filter at line 655",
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

# The two recording/voicemail list sites. Byte-identical, both patched.
LIST_ANCHOR = """            if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: (0, callHistoryFilter_1.ownCallsOnly)(authUser === null || authUser === void 0 ? void 0 : authUser.extension) });
            }
            if (search) {"""

LIST_NEW = """            if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: (0, callHistoryFilter_1.ownCallsOnly)(authUser === null || authUser === void 0 ? void 0 : authUser.extension) });
            }
            /*""" + MARKER + """*/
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
            if (search) {"""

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

EDITS = {
    AUTH: [(AUTH_ANCHOR, AUTH_NEW, 1)],
    REPO: [(LIST_ANCHOR, LIST_NEW, 2), (BYID_ANCHOR, BYID_NEW, 1), (DELETE_ANCHOR, DELETE_NEW, 1)],
    ROUTES: [(ROUTE_ANCHOR, ROUTE_NEW, 1)],
}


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


def patch_file(root, rel, stamp, apply_it, log):
    path = os.path.join(root, rel)
    if not os.path.exists(path):
        log("  REFUSED %s: not present" % rel)
        return False
    text = read(path)
    if MARKER in text:
        log("  already patched %s (idempotent, nothing to do)" % rel)
        return True
    digest = md5(path)
    if digest not in EXPECTED[rel]:
        log("  REFUSED %s: md5 %s is in none of the positions this patcher knows:" % (rel, digest))
        for known, why in EXPECTED[rel].items():
            log("    %s  %s" % (known, why))
        return False
    log("  %s is at position: %s" % (rel, EXPECTED[rel][digest]))
    for anchor, replacement, wanted in EDITS[rel]:
        found = text.count(anchor)
        if found != wanted:
            log("  REFUSED %s: an anchor appears %d times, wanted %d" % (rel, found, wanted))
            return False
        text = text.replace(anchor, replacement)
    backup(path, stamp, apply_it, log)
    log("  %s %s (%d edit block(s))" % ("PATCH" if apply_it else "would patch", rel, len(EDITS[rel])))
    if apply_it:
        write(path, text)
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
    ok = True
    for rel in (AUTH, REPO, ROUTES):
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
        if md5(newest) not in EXPECTED[rel]:
            log("  REFUSED %s: backup md5 %s is none of the originals this patcher knows:"
                % (rel, md5(newest)))
            for known, why in EXPECTED[rel].items():
                log("    %s  %s" % (known, why))
            ok = False
            continue
        shutil.copy2(newest, path)
        log("  restored %s from %s" % (rel, backups[-1]))
    for rel in (HELPER, TENANT_HELPER, ROW_HANDLER):
        path = os.path.join(root, rel)
        if os.path.exists(path):
            os.remove(path)
            log("  removed %s" % rel)
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="the tenant-api dist directory")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    args = parser.parse_args()

    package = os.path.dirname(os.path.abspath(__file__))
    stamp = time.strftime("%Y%m%d-%H%M%S")

    def log(message):
        print(message)

    log("tenant-api recording scope · root %s" % args.root)
    if not os.path.isdir(args.root):
        log("REFUSED: %s is not a directory" % args.root)
        return 2

    if args.rollback:
        log("ROLLBACK")
        return 0 if rollback(args.root, log) else 1

    if not args.apply:
        log("DRY RUN - nothing will be written. Pass --apply to write.")

    ok = install_modules(args.root, package, stamp, args.apply, log)
    for rel in (AUTH, REPO, ROUTES):
        ok = patch_file(args.root, rel, stamp, args.apply, log) and ok

    log("result: %s" % ("ok" if ok else "REFUSED - nothing was changed by the failing step"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
