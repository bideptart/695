#!/usr/bin/env python3
"""default-api dist - the receiving half of the in-call audit hop. STEP 2 of
the pair socket-api's e31 (backend-patches/c1-guard-dist/edits/
e31_socket_incall_audit.py) is STEP 1 of - apply THIS one first, or every
write from socket-api fails until it lands (report mode: warns and proceeds;
enforce mode: refuses). Contract: docs/INCALL-AUDIT-CONTRACT-2026-09-24.md.

Run `apply-audit-outcome.sh --apply` (backend-patches/default-api/audit-outcome/)
and the entity_uuid-width migration BEFORE this - the C9 writer this reuses
(services/AuditLogService.js `record()`, models/CompanyAuditLog.js) must
already carry `outcome`/`status_code` or this patcher's own anchors will not
match (checked below by EXPECTED_PRE, which pins the POST-audit-outcome md5,
not the pristine one).

WHAT THIS INSTALLS AND EDITS

  middlewares/InternalAuditAuth.js   NEW. The gate: constant-time compare
                                      against PRIVATE_CALL_SECRET /
                                      PRIVATE_CALL_SECRET_NEXT, 500 when
                                      NEITHER is configured (fail closed and
                                      loud, tenant-api's requirer shape - see
                                      the file's own header for why this is
                                      not simply PrivateCallAuth reused).

  controllers/IncallAuditController.js  NEW. POST /api/internal/audit/incall:
                                      strict allowlist of the contract's S4
                                      columns, 400 on anything else, inserts
                                      through AuditLogService.record() -
                                      never a second INSERT - returns
                                      {audit_id}.

  routers/internalRoute.js           EDITED. One require pair and one route
                                      line, mounted the same way every other
                                      /api/internal/* route in this file
                                      already is.

  services/AuditLogService.js        EDITED. `record()` gains four optional
                                      fields (actor_extension, domain, meta,
                                      refusal_code - the contract's S4 columns
                                      this table did not have) and an optional
                                      caller-supplied `audit_uuid` (record-
                                      control's `pause` mints its own id and
                                      the row must land under that SAME id,
                                      contract S3a). It now RETURNS
                                      { audit_id } on success, null on
                                      failure, where before it returned
                                      nothing - additive: a caller that does
                                      not read the return value is unaffected,
                                      and it still never throws.
                                      `CREATE_TABLE_SQL` gains the same four
                                      columns, so a table created fresh has
                                      them too.

  models/CompanyAuditLog.js          EDITED. Declares the four new columns.
                                      WITHOUT THIS Sequelize silently drops
                                      them and every in-call audit row is
                                      missing its own identity - the exact
                                      failure mode MCM_AUDIT_OUTCOME_V1's own
                                      comment already warns about for its two
                                      columns.

The migration that actually adds the four columns on the real database is
migrations/20260924120000-company-audit-logs-incall-columns.js - a Sequelize
migration, NOT run by this script and NOT run against 181 by anyone building
this package. It is idempotent (reads information_schema first) and its
`down` only drops a column it can prove it is the one that added, by column
comment.

DEFAULT MODE IS --check. It reads and writes nothing.

IDEMPOTENT. Every edit and every installed file is guarded by the marker
MCM_INCALL_AUDIT_V1. A second run prints ALREADY APPLIED and leaves every
file byte-identical.

REFUSES rather than guesses: if an edited file's md5 is not the one this
patch was written against, it stops and says so (EXPECTED_PRE).

ROLLBACK
    python3 patch_incall_audit.py <root> --rollback            # report only
    python3 patch_incall_audit.py <root> --rollback --apply    # restore

Restores each edited file from the newest backup this script wrote beside it
(md5-verified against EXPECTED_PRE before it is trusted) and removes the two
installed files. Refuses a backup it did not write.
"""

import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_INCALL_AUDIT_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

# The md5 of each edited file as measured live on 104.194.8.181 24 Sep 2026 -
# i.e. AFTER audit-outcome (C9) is already applied. A pristine pre-C9 file is
# refused: apply audit-outcome first.
EXPECTED_PRE = {
    # internalRoute.js re-verified twice (ssh md5sum + a separate download-and-
    # diff) 24 Sep 2026 shortly before this file was written; it had moved
    # since an earlier read the same session - this host has concurrent
    # builders, see backend-patches/c1-guard-dist/live-bytes/DEPENDENCIES-ON-181.txt.
    "routers/internalRoute.js": "445756d91923c5be5a6c9c8c31c54ca9",
    "services/AuditLogService.js": "7572e41723cf3e20966e52e664db4442",
    "models/CompanyAuditLog.js": "5d84bd305e7b77d1646f06c48e242030",
}

INSTALL = {
    "middlewares/InternalAuditAuth.js": os.path.join(HERE, "install", "middlewares", "InternalAuditAuth.js"),
    "controllers/IncallAuditController.js": os.path.join(HERE, "install", "controllers", "IncallAuditController.js"),
}

# ---------------------------------------------------------------- edits

ROUTE_EDITS = [
    (
        'const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");\n',

        'const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");\n'
        '/*MCM_INCALL_AUDIT_V1*/\n'
        'const InternalAuditAuth_1 = require("../middlewares/InternalAuditAuth");\n'
        'const IncallAuditController_1 = require("../controllers/IncallAuditController");\n',
    ),
    (
        'exports.default = internalRoute;\n',

        '/*MCM_INCALL_AUDIT_V1 -- contract docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4.\n'
        '   Own gate, not PrivateCallAuth: see middlewares/InternalAuditAuth.js. */\n'
        'internalRoute.post("/audit/incall", InternalAuditAuth_1.InternalAuditAuth, IncallAuditController_1.recordIncallAudit);\n'
        'exports.default = internalRoute;\n',
    ),
]

AUDIT_LOG_RECORD_OLD = (
    "    static record(actor, event) {\n"
    "        return __awaiter(this, void 0, void 0, function* () {\n"
    "            var _a, _b, _c, _d, _e, _f, _g;\n"
    "            try {\n"
    "                yield AuditLogService.ensureTable();\n"
    "                yield CompanyAuditLog_1.default.create({\n"
    "                    uuid: (0, uuid_1.v4)(),\n"
    "                    company_uuid: actor.company_uuid,\n"
    "                    actor_uuid: (_a = actor.actor_uuid) !== null && _a !== void 0 ? _a : null,\n"
    "                    actor_role: (_b = actor.actor_role) !== null && _b !== void 0 ? _b : null,\n"
    "                    acting_for_uuid: (_c = actor.acting_for_uuid) !== null && _c !== void 0 ? _c : null,\n"
    "                    action: event.action,\n"
    "                    entity_type: (_d = event.entity_type) !== null && _d !== void 0 ? _d : null,\n"
    "                    entity_uuid: (_e = event.entity_uuid) !== null && _e !== void 0 ? _e : null,\n"
    "                    summary: event.summary ? String(event.summary).slice(0, 255) : null,\n"
    "                    changes: event.changes ? JSON.stringify(redactAuditValue(event.changes)) : null,\n"
    "                    client_ip: (_f = actor.client_ip) !== null && _f !== void 0 ? _f : null,\n"
    "                    /*MCM_AUDIT_OUTCOME_V1: normalised rather than trusted.\n"
    "                       outcome is NOT NULL VARCHAR(12) and status_code is\n"
    "                       SMALLINT UNSIGNED; a caller that hands over neither\n"
    "                       gets \"succeeded\" and NULL, which is what every row\n"
    "                       written before this change meant. */\n"
    "                    outcome: normaliseOutcome(event.outcome),\n"
    "                    status_code: normaliseStatusCode(event.status_code),\n"
    "                });\n"
    "            }\n"
    "            catch (error) {\n"
    "                /* Loud, but not fatal to the caller. */\n"
    "                console.error(`[AUDIT] failed to record ${event.action} for company ${actor.company_uuid}: ${(_g = error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : error}`);\n"
    "            }\n"
    "        });\n"
    "    }\n"
)

AUDIT_LOG_RECORD_NEW = (
    "    static record(actor, event) {\n"
    "        return __awaiter(this, void 0, void 0, function* () {\n"
    "            var _a, _b, _c, _d, _e, _f, _g;\n"
    "            try {\n"
    "                yield AuditLogService.ensureTable();\n"
    "                /*MCM_INCALL_AUDIT_V1 -- contract docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4.\n"
    "                   audit_uuid: an optional caller-minted id (record-control's `pause`\n"
    "                   dispatches before this write completes and needs the row under the\n"
    "                   SAME id it already published, contract S3a). actor_extension/domain/meta/\n"
    "                   refusal_code: the four columns this table gained for the in-call audit row -\n"
    "                   see migrations/20260924120000-company-audit-logs-incall-columns.js. */\n"
    "                const mcmRow = yield CompanyAuditLog_1.default.create({\n"
    "                    uuid: (event && event.audit_uuid) ? String(event.audit_uuid) : (0, uuid_1.v4)(),\n"
    "                    company_uuid: actor.company_uuid,\n"
    "                    actor_uuid: (_a = actor.actor_uuid) !== null && _a !== void 0 ? _a : null,\n"
    "                    actor_role: (_b = actor.actor_role) !== null && _b !== void 0 ? _b : null,\n"
    "                    acting_for_uuid: (_c = actor.acting_for_uuid) !== null && _c !== void 0 ? _c : null,\n"
    "                    action: event.action,\n"
    "                    entity_type: (_d = event.entity_type) !== null && _d !== void 0 ? _d : null,\n"
    "                    entity_uuid: (_e = event.entity_uuid) !== null && _e !== void 0 ? _e : null,\n"
    "                    summary: event.summary ? String(event.summary).slice(0, 255) : null,\n"
    "                    changes: event.changes ? JSON.stringify(redactAuditValue(event.changes)) : null,\n"
    "                    client_ip: (_f = actor.client_ip) !== null && _f !== void 0 ? _f : null,\n"
    "                    /*MCM_AUDIT_OUTCOME_V1: normalised rather than trusted.\n"
    "                       outcome is NOT NULL VARCHAR(12) and status_code is\n"
    "                       SMALLINT UNSIGNED; a caller that hands over neither\n"
    "                       gets \"succeeded\" and NULL, which is what every row\n"
    "                       written before this change meant. */\n"
    "                    outcome: normaliseOutcome(event.outcome),\n"
    "                    status_code: normaliseStatusCode(event.status_code),\n"
    "                    /*MCM_INCALL_AUDIT_V1*/\n"
    "                    actor_extension: (actor && actor.actor_extension) ? String(actor.actor_extension) : null,\n"
    "                    domain: (actor && actor.domain) ? String(actor.domain) : null,\n"
    "                    meta: (event && event.meta) ? JSON.stringify(event.meta) : null,\n"
    "                    refusal_code: (event && event.refusal_code) ? String(event.refusal_code).slice(0, 40) : null,\n"
    "                });\n"
    "                return { audit_id: mcmRow.uuid };\n"
    "            }\n"
    "            catch (error) {\n"
    "                /* Loud, but not fatal to the caller. */\n"
    "                console.error(`[AUDIT] failed to record ${event.action} for company ${actor.company_uuid}: ${(_g = error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : error}`);\n"
    "                /*MCM_INCALL_AUDIT_V1*/\n"
    "                return null;\n"
    "            }\n"
    "        });\n"
    "    }\n"
)

# CREATE_TABLE_SQL is a JS template literal holding SQL with backtick-quoted
# identifiers, so the inner backticks are escaped \` in the compiled file -
# this is default-api's own CommonJS output, not a webpack bundle, and this
# is the one place in it that needs that escaping.
CREATE_TABLE_OLD = (
    "  \\`outcome\\` VARCHAR(12) NOT NULL DEFAULT 'succeeded',\n"
    "  \\`status_code\\` SMALLINT UNSIGNED NULL,\n"
    "  \\`created_at\\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n"
)
CREATE_TABLE_NEW = (
    "  \\`outcome\\` VARCHAR(12) NOT NULL DEFAULT 'succeeded',\n"
    "  \\`status_code\\` SMALLINT UNSIGNED NULL,\n"
    "  /*MCM_INCALL_AUDIT_V1*/\n"
    "  \\`actor_extension\\` VARCHAR(20) NULL,\n"
    "  \\`domain\\` VARCHAR(120) NULL,\n"
    "  \\`meta\\` JSON NULL,\n"
    "  \\`refusal_code\\` VARCHAR(40) NULL,\n"
    "  \\`created_at\\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n"
)

MODEL_OLD = (
    "    /*MCM_AUDIT_OUTCOME_V1: without these two the service's extra fields\n"
    "       are silently dropped and every denial is stored as a success. */\n"
    "    outcome: { type: sequelize_1.DataTypes.STRING(12), allowNull: false, defaultValue: \"succeeded\" },\n"
    "    status_code: { type: sequelize_1.DataTypes.SMALLINT.UNSIGNED, allowNull: true },\n"
    "    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },\n"
)
MODEL_NEW = (
    "    /*MCM_AUDIT_OUTCOME_V1: without these two the service's extra fields\n"
    "       are silently dropped and every denial is stored as a success. */\n"
    "    outcome: { type: sequelize_1.DataTypes.STRING(12), allowNull: false, defaultValue: \"succeeded\" },\n"
    "    status_code: { type: sequelize_1.DataTypes.SMALLINT.UNSIGNED, allowNull: true },\n"
    "    /*MCM_INCALL_AUDIT_V1: without these four the service's extra fields are\n"
    "       silently dropped, the same bug MCM_AUDIT_OUTCOME_V1 already fixed once\n"
    "       for outcome/status_code. See docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4. */\n"
    "    actor_extension: { type: sequelize_1.DataTypes.STRING(20), allowNull: true },\n"
    "    domain: { type: sequelize_1.DataTypes.STRING(120), allowNull: true },\n"
    "    meta: { type: sequelize_1.DataTypes.JSON, allowNull: true },\n"
    "    refusal_code: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },\n"
    "    created_at: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },\n"
)

EDITS = {
    "routers/internalRoute.js": ROUTE_EDITS,
    "services/AuditLogService.js": [
        (CREATE_TABLE_OLD, CREATE_TABLE_NEW),
        (AUDIT_LOG_RECORD_OLD, AUDIT_LOG_RECORD_NEW),
    ],
    "models/CompanyAuditLog.js": [(MODEL_OLD, MODEL_NEW)],
}

# --------------------------------------------------------------- mechanics


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def node_check(path):
    if not path.endswith(".js"):
        return True, "not JavaScript"
    try:
        done = subprocess.run(["node", "--check", path], capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        return False, "node is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def do_check(root):
    ok = True
    for rel, pre in EXPECTED_PRE.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            say("REFUSED", rel, "does not exist under", root)
            ok = False
            continue
        now = md5(path)
        text = open(path, encoding="utf8").read()
        if MARKER in text:
            say("OK", "ALREADY APPLIED:", rel, "carries", MARKER)
            continue
        if now != pre:
            say("REFUSED", rel, "is md5", now, "expected", pre,
                "- apply audit-outcome (C9) first, or this is not the file this patch was written for")
            ok = False
            continue
        for old, new in EDITS[rel]:
            if text.count(old) != 1:
                say("REFUSED", rel, "anchor not found exactly once (found %d)" % text.count(old))
                ok = False
        say("WOULD EDIT", rel, "  md5", now)
    for rel, src in INSTALL.items():
        if not os.path.isfile(src):
            say("REFUSED", "install source missing:", src)
            ok = False
            continue
        dest = os.path.join(root, rel)
        if os.path.isfile(dest):
            if MARKER in open(dest, encoding="utf8", errors="replace").read():
                say("OK", "ALREADY INSTALLED:", rel)
            else:
                say("REFUSED", rel, "exists and is not ours. Not overwriting.")
                ok = False
        else:
            say("WOULD INSTALL", rel)
    if ok:
        say("CHECK ONLY: nothing written.")
    return 0 if ok else 3


def do_apply(root):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    # Verify everything BEFORE writing anything.
    for rel, pre in EXPECTED_PRE.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            say("REFUSED", rel, "does not exist under", root)
            return 3
        text = open(path, encoding="utf8").read()
        if MARKER in text:
            continue
        now = md5(path)
        if now != pre:
            say("REFUSED", rel, "is md5", now, "expected", pre)
            return 3
        for old, new in EDITS[rel]:
            if text.count(old) != 1:
                say("REFUSED", rel, "anchor not found exactly once (found %d)" % text.count(old))
                return 3
    for rel, src in INSTALL.items():
        if not os.path.isfile(src):
            say("REFUSED", "install source missing:", src)
            return 3
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER not in open(dest, encoding="utf8", errors="replace").read():
            say("REFUSED", rel, "exists and is not ours. Not overwriting.")
            return 3

    # ---- install ----------------------------------------------------------
    for rel, src in INSTALL.items():
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER in open(dest, encoding="utf8", errors="replace").read():
            say("OK", "ALREADY INSTALLED:", rel)
            continue
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        shutil.copy2(src, dest)
        ok, why = node_check(dest)
        if not ok:
            os.remove(dest)
            say("FAILED", "node --check refused", rel, "- removed:", why)
            return 4
        say("INSTALLED", rel, " md5", md5(dest), "(%s)" % why)

    # ---- edit ---------------------------------------------------------------
    for rel in EXPECTED_PRE:
        path = os.path.join(root, rel)
        text = open(path, encoding="utf8").read()
        if MARKER in text:
            say("OK", "ALREADY APPLIED:", rel)
            continue
        before = md5(path)
        backup = "%s.bak-%s-%s" % (path, MARKER, stamp)
        shutil.copy2(path, backup)
        if md5(backup) != before:
            os.remove(backup)
            say("FAILED", "backup of", rel, "did not come back byte-identical")
            return 4
        out = text
        for old, new in EDITS[rel]:
            if out.count(old) != 1:
                shutil.copy2(backup, path)
                say("FAILED", rel, "anchor moved mid-run. Restored.")
                return 4
            out = out.replace(old, new)
        with open(path, "w", encoding="utf8") as fh:
            fh.write(out)
        ok, why = node_check(path)
        if not ok or MARKER not in out:
            shutil.copy2(backup, path)
            say("FAILED", rel, "refused, restored:", why)
            return 4
        say("APPLIED", rel, " ", before, "->", md5(path), "(%s)" % why)
        say("BACKUP", os.path.basename(backup))
    return 0


def do_rollback(root, apply_it):
    problems = []
    plan_edit = {}
    for rel, pre in EXPECTED_PRE.items():
        path = os.path.join(root, rel)
        backups = sorted(glob.glob("%s.bak-%s-*" % (path, MARKER)))
        if not backups:
            continue
        backup = backups[-1]
        if md5(backup) != pre:
            problems.append("%s: backup %s is md5 %s, expected the pre-image %s"
                             % (rel, os.path.basename(backup), md5(backup), pre))
            continue
        if os.path.isfile(path) and MARKER not in open(path, encoding="utf8", errors="replace").read():
            problems.append("%s does not carry %s - nothing to roll back" % (rel, MARKER))
            continue
        plan_edit[rel] = backup
    plan_install = []
    for rel in INSTALL:
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER in open(dest, encoding="utf8", errors="replace").read():
            plan_install.append(dest)
    if problems:
        say("REFUSED", "phase one failed. Nothing touched:")
        for p in problems:
            say("REFUSED", " ", p)
        return 3
    if not plan_edit and not plan_install:
        say("OK", "nothing to roll back under", root)
        return 0
    for rel, backup in plan_edit.items():
        say("PHASE 1", rel, "verifies against backup", os.path.basename(backup))
    for dest in plan_install:
        say("PHASE 1", dest, "was installed by this marker")
    if not apply_it:
        say("REPORT ONLY. Re-run with --apply to restore.")
        return 0
    for rel, backup in plan_edit.items():
        path = os.path.join(root, rel)
        shutil.copy2(backup, path)
        ok, why = node_check(path)
        if not ok:
            say("FAILED", "restored", rel, "does not parse:", why)
            return 4
        say("ROLLED BACK", rel, "-> md5", md5(path))
    for dest in plan_install:
        os.remove(dest)
        say("REMOVED", dest)
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_incall_audit.py <default-api/dist> [--apply] [--rollback]")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root)
    return do_check(root)


if __name__ == "__main__":
    sys.exit(main())
