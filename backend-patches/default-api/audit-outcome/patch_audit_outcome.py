#!/usr/bin/env python3
"""The dist half of the audit-outcome change. STEP 2 OF 2.

Run apply-audit-outcome-columns.sh --apply FIRST. This script is normally
driven by apply-audit-outcome.sh, which checks that ordering for you.

WHAT IT CHANGES, AND WHY EACH ONE IS NEEDED

  helpers/auditOutcome.js      NEW. The pure decision: given the status the
                               response finished with, is there something to
                               record and what happened. No imports, so it can
                               be tested without a database.

  middlewares/AuditTrail.js    Drops the `statusCode < 200 || >= 300` early
                               return and asks auditOutcome instead, after the
                               rule is found (a rule may opt in to recording
                               ordinary rejections). Passes the outcome and the
                               status code to the service.

  services/AuditLogService.js  Writes those two new fields, and adds the two
                               columns to CREATE_TABLE_SQL so a table created
                               on first use has them too.

  models/CompanyAuditLog.js    Declares the two columns. WITHOUT THIS the
                               service's extra fields are silently dropped by
                               Sequelize and every denial is recorded as a
                               success - which is the one outcome worse than
                               recording nothing.

DEFAULT MODE IS --check. It reads and writes nothing.

IDEMPOTENT. Every edit is guarded by the marker MCM_AUDIT_OUTCOME_V1. A second
run prints ALREADY APPLIED and leaves every file byte-identical.

REFUSES rather than guesses: if a file's md5 is not the one this patch was
written against, it stops and says so. `--expect-current` re-states the md5s it
wants, so a later dist build can be checked against them deliberately.

ROLLBACK
    python3 patch_audit_outcome.py --rollback            # report only
    python3 patch_audit_outcome.py --rollback --apply    # restore

Restores each file from the newest backup this script wrote beside it, and
removes the helper it created. Every restore is md5-verified twice: the backup
must equal the pre-image in EXPECTED_PRE before it is used, and the restored
file must equal it afterwards. It refuses a backup it did not write, a file it
was not written for, and a helper somebody has since edited.
"""

import argparse
import glob
import hashlib
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_AUDIT_OUTCOME_V1"

HERE = os.path.dirname(os.path.abspath(__file__))
# The file to install, kept OUTSIDE a directory called dist/ because this
# repo gitignores dist/ and a patch whose payload is not in git is the
# source-loss this project has already had once.
NEW_HELPER_SOURCE = os.path.join(HERE, "install", "helpers", "auditOutcome.js")

# The md5 of each file as it stood on 104.194.8.181 on 20 Sep 2026, which is
# also the md5 of the copy kept in this repo at
# backend-patches/default-api/audit-trail/. The two were compared and matched.
EXPECTED_PRE = {
    "dist/middlewares/AuditTrail.js": "3fec0fc696f721ec319a2ce3bcb9ed72",
    "dist/services/AuditLogService.js": "231e993b12c58621633f4112f9c7c21e",
    "dist/models/CompanyAuditLog.js": "16d4d32d20af327106281fd0289f95f2",
}

# ---------------------------------------------------------------- the edits

AUDIT_TRAIL_EDITS = [
    (
        'const { redactBody } = require("../helpers/auditRedaction");\n'
        'exports.redactBody = redactBody;\n',

        'const { redactBody } = require("../helpers/auditRedaction");\n'
        '/*MCM_AUDIT_OUTCOME_V1*/\n'
        'const { auditDecision } = require("../helpers/auditOutcome");\n'
        'exports.redactBody = redactBody;\n',
    ),
    (
        '        try {\n'
        '            if (res.statusCode < 200 || res.statusCode >= 300)\n'
        '                return;\n'
        '            const auth = req.auth;\n'
        '            if (!auth || !auth.company_uuid)\n'
        '                return;\n',

        '        try {\n'
        '            /*MCM_AUDIT_OUTCOME_V1: the status is judged further down,\n'
        '               after the rule is found, because a rule may opt in to\n'
        '               recording ordinary rejections. The old early return here\n'
        '               was `res.statusCode < 200 || res.statusCode >= 300`, which\n'
        '               kept successes and nothing else. */\n'
        '            const auth = req.auth;\n'
        '            /* An unauthenticated 401 still leaves nothing to record HERE:\n'
        '               company_audit_logs.company_uuid is NOT NULL and there is no\n'
        '               authenticated company on the request. Taking the company\n'
        '               from the URL instead would let anyone who knows a company\n'
        '               uuid write rows into that company\'s audit log. A refused\n'
        '               sign-in belongs in company_security_audit_logs, which is\n'
        '               the sign-in-decision log. 403 IS recorded: the caller is\n'
        '               authenticated, so the company is known. */\n'
        '            if (!auth || !auth.company_uuid)\n'
        '                return;\n',
    ),
    (
        '            if (rule.when && !rule.when(req))\n'
        '                return;\n'
        '            const entityUuid = (0, exports.entityOf)(rule, req);\n',

        '            if (rule.when && !rule.when(req))\n'
        '                return;\n'
        '            /*MCM_AUDIT_OUTCOME_V1*/\n'
        '            const decision = auditDecision(res.statusCode, { recordRejections: rule.record_rejections === true });\n'
        '            if (!decision.record)\n'
        '                return;\n'
        '            const entityUuid = (0, exports.entityOf)(rule, req);\n',
    ),
    (
        '                    summary: String(summary).slice(0, 255),\n'
        '                    changes: Object.keys(changes).length ? changes : null,\n'
        '                });\n',

        '                    summary: String(summary).slice(0, 255),\n'
        '                    changes: Object.keys(changes).length ? changes : null,\n'
        '                    /*MCM_AUDIT_OUTCOME_V1*/\n'
        '                    outcome: decision.outcome,\n'
        '                    status_code: res.statusCode,\n'
        '                });\n',
    ),
    # ---- MCM_AUDIT_REASON_V1 (21 Sep 2026): the reason the guard gave.
    # "Refused" without a reason tells an administrator that something was
    # stopped and nothing about why, which is half an audit trail. Only the
    # server's own message is read - { message } or { error: { message } },
    # which is what sendError and the guards answer with - never the request
    # body, and only on a 4xx or 5xx.
    (
        '    if (!["POST", "PUT", "PATCH", "DELETE", "GET"].includes(req.method))\n'
        '        return next();\n'
        '    res.on("finish", () => {\n',

        '    if (!["POST", "PUT", "PATCH", "DELETE", "GET"].includes(req.method))\n'
        '        return next();\n'
        '    /*MCM_AUDIT_OUTCOME_V1 / MCM_AUDIT_REASON_V1: the refusal message,\n'
        '       kept for the log. Server words only, never the request body, and\n'
        '       only on 4xx or 5xx. Clipped: summary is VARCHAR(255). */\n'
        '    let __mcmRefusalReason = null;\n'
        '    /*MCM_AUDIT_REASON_REDACT_V1: a validator message can carry the value\n'
        '       it rejected -- Joi answers `"password" with value "hunter2-secret"\n'
        '       fails to match the required pattern: ...` and validator.ts returns\n'
        '       it verbatim. `changes` is redacted and `summary` was not. Three\n'
        '       rules: any `with value "..."` loses its value; a message naming a\n'
        '       protected field is reduced to the field and the refusal; a message\n'
        '       repeating any value submitted under a protected key is dropped. */\n'
        '    /* The same list redactBody uses for the `changes` column. Written\n'
        '       out here because auditRedaction.js does not export it. */\n'
        '    const __mcmSecretKey = /pass|secret|token|otp|pin\\b|cvv|card|stripe|authorization|cookie|signature/i;\n'
        '    const __mcmWithValue = /\\bwith value\\s+(?:"[^"]*"|\\u0027[^\\u0027]*\\u0027|\\S+)/gi;\n'
        '    /*N7: every value submitted under a protected key, at ANY depth. The\n'
        '       top-level-only version let { user: { pin: "4821" } } through a\n'
        '       message that neither quoted the field nor said "with value". */\n'
        '    const __mcmSubmittedSecrets = (body) => {\n'
        '        const found = [];\n'
        '        let budget = 500;\n'
        '        const walk = (value, depth, underSecret) => {\n'
        '            if (budget <= 0 || depth > 6 || value === undefined || value === null) return;\n'
        '            budget -= 1;\n'
        '            if (typeof value !== "object") {\n'
        '                if (underSecret) found.push(String(value));\n'
        '                return;\n'
        '            }\n'
        '            if (Array.isArray(value)) {\n'
        '                for (const item of value) walk(item, depth + 1, underSecret);\n'
        '                return;\n'
        '            }\n'
        '            for (const key of Object.keys(value)) {\n'
        '                walk(value[key], depth + 1, underSecret || __mcmSecretKey.test(key));\n'
        '            }\n'
        '        };\n'
        '        walk(body, 0, false);\n'
        '        return found;\n'
        '    };\n'
        '    const __mcmRedactReason = (message, body) => {\n'
        '        if (!message) return "";\n'
        '        let out = message.replace(__mcmWithValue, "with value [hidden]");\n'
        '        const named = out.match(/"([^"]{1,64})"|\\u0027([^\\u0027]{1,64})\\u0027/g) || [];\n'
        '        for (const quoted of named) {\n'
        '            const field = quoted.slice(1, -1);\n'
        '            if (__mcmSecretKey.test(field)) {\n'
        '                return `"${field}" was refused. The reason is not recorded, because it names a protected field.`;\n'
        '            }\n'
        '        }\n'
        '        for (const submitted of __mcmSubmittedSecrets(body)) {\n'
        '            if (submitted.length >= 3 && out.indexOf(submitted) >= 0) {\n'
        '                return "Refused. The reason is not recorded, because it repeated a protected value.";\n'
        '            }\n'
        '        }\n'
        '        return out;\n'
        '    };\n'
        '    const __mcmCaptureReason = (body) => {\n'
        '        if (__mcmRefusalReason !== null || res.statusCode < 400) return;\n'
        '        if (!body || typeof body !== "object") return;\n'
        '        const found = body.message !== undefined && body.message !== null\n'
        '            ? body.message\n'
        '            : (body.error && body.error.message);\n'
        '        const text = __mcmRedactReason(String(found === undefined || found === null ? "" : found).trim(), req.body);\n'
        '        if (text) __mcmRefusalReason = text.length > 160 ? `${text.slice(0, 159)}\\u2026` : text;\n'
        '    };\n'
        '    if (typeof res.json === "function") {\n'
        '        const __mcmJson = res.json.bind(res);\n'
        '        res.json = (body) => { __mcmCaptureReason(body); return __mcmJson(body); };\n'
        '    }\n'
        '    if (typeof res.send === "function") {\n'
        '        const __mcmSend = res.send.bind(res);\n'
        '        res.send = (body) => { __mcmCaptureReason(body); return __mcmSend(body); };\n'
        '    }\n'
        '    res.on("finish", () => {\n',
    ),
    (
        '            const entityUuid = (0, exports.entityOf)(rule, req);\n'
        '            const summary = typeof rule.summary === "function"\n'
        '                ? rule.summary(req)\n'
        '                : rule.summary || `${req.method} ${req.baseUrl || ""}${routePath}`;\n',

        '            const entityUuid = (0, exports.entityOf)(rule, req);\n'
        '            /*MCM_AUDIT_REASON_V1: what was attempted, then why it was\n'
        '               refused, so a refused row reads as one sentence. */\n'
        '            const __mcmAttempted = typeof rule.summary === "function"\n'
        '                ? rule.summary(req)\n'
        '                : rule.summary || `${req.method} ${req.baseUrl || ""}${routePath}`;\n'
        '            const summary = (decision.outcome === "succeeded" || !__mcmRefusalReason)\n'
        '                ? __mcmAttempted\n'
        '                : `${__mcmAttempted} \\u2014 refused: ${__mcmRefusalReason}`;\n',
    ),
    # ---- MCM_AUDIT_REJECTIONS_V1 (21 Sep 2026): record ordinary 4xx too.
    # 401 and 403 were already always recorded. 422 was not, and 422 is what
    # the guards this platform refuses with answer - decideRoleChange,
    # decidePersonDelete, the admin-scope check, the plan ceiling and the
    # reserved role names all return 422 through sendError. Off for buying
    # numbers and licences (a payment flow rejects a lot and none of it is an
    # access decision) and off for MEDIA_RULES (a 404 on a file name is not a
    # refusal; its 401 and 403 are recorded without this).
    (
        '        summary: (r) => { var _a; return `Opened recording ${((_a = r.params) === null || _a === void 0 ? void 0 : _a.file_name) || ""}`.trim(); },\n'
        '    },\n'
        '];\n',

        '        summary: (r) => { var _a; return `Opened recording ${((_a = r.params) === null || _a === void 0 ? void 0 : _a.file_name) || ""}`.trim(); },\n'
        '    },\n'
        '];\n'
        '/*MCM_AUDIT_OUTCOME_V1 / MCM_AUDIT_REJECTIONS_V1*/\n'
        'const __mcmNoisyActions = ["numbers.buy", "numbers.buy.trial", "numbers.buy.complete", "people.license.buy"];\n'
        'const __mcmRecordRejections = (rules) => rules.map((rule) => (__mcmNoisyActions.indexOf(rule.action) >= 0\n'
        '    ? rule\n'
        '    : Object.assign({}, rule, { record_rejections: true })));\n'
        'for (const __mcmName of ["PEOPLE_RULES", "ROLE_RULES", "NUMBER_RULES", "NUMBER_RELEASE_RULES", "SITE_RULES", "DESK_PHONE_RULES"]) {\n'
        '    exports[__mcmName] = __mcmRecordRejections(exports[__mcmName]);\n'
        '}\n',
    ),
]

AUDIT_LOG_SERVICE_EDITS = [
    (
        'const { redactAuditValue } = require("../helpers/auditRedaction");\n',

        'const { redactAuditValue } = require("../helpers/auditRedaction");\n'
        '/*MCM_AUDIT_OUTCOME_V1*/\n'
        'const { normaliseOutcome, normaliseStatusCode } = require("../helpers/auditOutcome");\n',
    ),
    (
        '  \\`client_ip\\` VARCHAR(45) NULL,\n'
        '  \\`created_at\\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n',

        # MCM_AUDIT_OUTCOME_V1 - mirrors
        # migrations/20260920120000-company-audit-logs-outcome.js, so a table
        # created here on first use has the columns the migration adds.
        '  \\`client_ip\\` VARCHAR(45) NULL,\n'
        '  \\`outcome\\` VARCHAR(12) NOT NULL DEFAULT \'succeeded\',\n'
        '  \\`status_code\\` SMALLINT UNSIGNED NULL,\n'
        '  \\`created_at\\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n',
    ),
    (
        '  KEY \\`company_audit_logs_actor\\` (\\`company_uuid\\`, \\`actor_uuid\\`)\n',

        '  KEY \\`company_audit_logs_actor\\` (\\`company_uuid\\`, \\`actor_uuid\\`),\n'
        '  KEY \\`company_audit_logs_company_outcome_time\\` (\\`company_uuid\\`, \\`outcome\\`, \\`created_at\\`)\n',
    ),
    (
        '                    client_ip: (_f = actor.client_ip) !== null && _f !== void 0 ? _f : null,\n'
        '                });\n',

        '                    client_ip: (_f = actor.client_ip) !== null && _f !== void 0 ? _f : null,\n'
        '                    /*MCM_AUDIT_OUTCOME_V1: normalised rather than trusted.\n'
        '                       outcome is NOT NULL VARCHAR(12) and status_code is\n'
        '                       SMALLINT UNSIGNED; a caller that hands over neither\n'
        '                       gets "succeeded" and NULL, which is what every row\n'
        '                       written before this change meant. */\n'
        '                    outcome: normaliseOutcome(event.outcome),\n'
        '                    status_code: normaliseStatusCode(event.status_code),\n'
        '                });\n',
    ),
]

COMPANY_AUDIT_LOG_EDITS = [
    (
        '    client_ip: { type: sequelize_1.DataTypes.STRING(45), allowNull: true },\n'
        '    created_at:',

        '    client_ip: { type: sequelize_1.DataTypes.STRING(45), allowNull: true },\n'
        '    /*MCM_AUDIT_OUTCOME_V1: without these two the service\'s extra fields\n'
        '       are silently dropped and every denial is stored as a success. */\n'
        '    outcome: { type: sequelize_1.DataTypes.STRING(12), allowNull: false, defaultValue: "succeeded" },\n'
        '    status_code: { type: sequelize_1.DataTypes.SMALLINT.UNSIGNED, allowNull: true },\n'
        '    created_at:',
    ),
]

TARGETS = [
    ("dist/middlewares/AuditTrail.js", AUDIT_TRAIL_EDITS),
    ("dist/services/AuditLogService.js", AUDIT_LOG_SERVICE_EDITS),
    ("dist/models/CompanyAuditLog.js", COMPANY_AUDIT_LOG_EDITS),
]

NEW_FILE = "dist/helpers/auditOutcome.js"


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def md5_bytes(data):
    return hashlib.md5(data).hexdigest()


def say(*parts):
    print(*parts, flush=True)


def node_check(path):
    """A file that does not parse must never be left where node will load it."""
    result = subprocess.run(
        ["node", "--check", path], capture_output=True, text=True
    )
    return result.returncode == 0, (result.stderr or result.stdout).strip()


def rollback(root, apply_it, helper_bytes, helper_md5):
    """Undo what --apply did, or say exactly why it will not.

    Audit defect D-2: this was the one patcher in the candidate with no way
    back. The md5 checks are the whole point - a rollback that restores
    something it cannot identify is a second outage, not a remedy."""
    helper_path = os.path.join(root, NEW_FILE)
    plan = []

    for rel, _edits in TARGETS:
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            say("REFUSING:", rel, "is not there at all.")
            return 10

        current = md5(path)
        if current == EXPECTED_PRE[rel]:
            say("%-34s already at the pre-image - nothing to undo" % rel)
            continue

        text = open(path, encoding="utf-8").read()
        if MARKER not in text:
            say("REFUSING:", rel, "carries neither", MARKER, "nor the expected")
            say("          pre-image md5. This is not a file this patch wrote.")
            return 11

        backups = sorted(glob.glob(path + ".bak.*"))
        if not backups:
            say("REFUSING:", rel, "is patched but has no .bak. beside it.")
            return 12

        backup = backups[-1]
        backup_md5 = md5(backup)
        if backup_md5 != EXPECTED_PRE[rel]:
            say("REFUSING:", os.path.basename(backup), "is", backup_md5)
            say("          expected", EXPECTED_PRE[rel], "- not a backup this patch wrote.")
            return 13

        plan.append((rel, path, backup))
        say("%-34s <- %s (md5 verified)" % (rel, os.path.basename(backup)))

    helper_action = None
    if os.path.isfile(helper_path):
        if md5(helper_path) == helper_md5:
            helper_action = helper_path
            say("%-34s would be removed" % NEW_FILE)
        else:
            say("REFUSING:", NEW_FILE, "has been edited since this patch created it.")
            say("          Leaving it alone; move it aside by hand if you mean to.")
            return 14

    if not plan and helper_action is None:
        say("-" * 63)
        say("Nothing to roll back. Every file is already at its pre-image.")
        return 0

    say("-" * 63)
    if not apply_it:
        say("--rollback only. NOTHING was written. Add --apply to restore.")
        return 0

    for rel, path, backup in plan:
        shutil.copy2(backup, path)
        after = md5(path)
        if after != EXPECTED_PRE[rel]:
            say("FAILED:", rel, "restored to", after, "- expected", EXPECTED_PRE[rel])
            return 15
        ok, detail = node_check(path)
        say("restored %-30s md5 %s  node --check %s" % (rel, after, "ok" if ok else "FAILED"))
        if not ok:
            say("   ", detail)
            return 16

    if helper_action:
        os.remove(helper_action)
        say("removed ", NEW_FILE)

    say("-" * 63)
    say("ROLLED BACK. Every restored file matches the pre-image md5 and parses.")
    say("THE SERVICE HAS NOT BEEN RESTARTED. It is still running whatever it")
    say("loaded at start-up. Restarting it is the owner's developer's call.")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", default="/var/www/prod/default-api",
                        help="the service directory that holds dist/ (default: the live one)")
    parser.add_argument("--apply", action="store_true",
                        help="actually write. Without it nothing is touched.")
    parser.add_argument("--expect-current", action="store_true",
                        help="print the md5s this patch was written against and exit")
    parser.add_argument("--rollback", action="store_true",
                        help="restore from the backups this script wrote. Needs --apply to write.")
    args = parser.parse_args()

    if args.expect_current:
        for name, digest in EXPECTED_PRE.items():
            say(digest, name)
        say(md5(NEW_HELPER_SOURCE), NEW_FILE, "(new file)")
        return 0

    root = os.path.abspath(args.root)
    say("root  :", root)
    if args.rollback:
        say("mode  :", "--rollback --apply" if args.apply else "--rollback (nothing is written)")
    else:
        say("mode  :", "--apply" if args.apply else "--check (nothing is written)")
    say("-" * 63)

    if not os.path.isdir(os.path.join(root, "dist")):
        say("REFUSING:", root, "has no dist/ directory.")
        return 3

    helper_bytes = open(NEW_HELPER_SOURCE, "rb").read()
    helper_md5 = md5_bytes(helper_bytes)
    helper_path = os.path.join(root, NEW_FILE)

    if args.rollback:
        return rollback(root, args.apply, helper_bytes, helper_md5)

    # ---------------------------------------------------------- read state
    state = {}
    for rel, _edits in TARGETS:
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            say("REFUSING:", rel, "is missing.")
            return 3
        digest = md5(path)
        text = open(path, encoding="utf-8").read()
        state[rel] = {
            "path": path,
            "md5": digest,
            "text": text,
            "applied": MARKER in text,
            "pre_ok": digest == EXPECTED_PRE[rel],
        }

    helper_state = "absent"
    if os.path.isfile(helper_path):
        helper_state = "present, matching" if md5(helper_path) == helper_md5 else "present, DIFFERENT"

    say("%-34s %-34s %s" % ("file", "md5 now", "state"))
    say("%-34s %-34s %s" % (NEW_FILE, md5(helper_path) if os.path.isfile(helper_path) else "-", helper_state))
    for rel, _edits in TARGETS:
        info = state[rel]
        if info["applied"]:
            what = "already patched"
        elif info["pre_ok"]:
            what = "matches the expected pre-image"
        else:
            what = "UNEXPECTED md5 - refusing"
        say("%-34s %-34s %s" % (rel, info["md5"], what))
    say("-" * 63)

    all_applied = all(state[rel]["applied"] for rel, _ in TARGETS) and helper_state == "present, matching"
    none_applied = not any(state[rel]["applied"] for rel, _ in TARGETS)

    if all_applied:
        say("ALREADY APPLIED - all four files carry", MARKER, "and nothing changed.")
        return 0

    if not none_applied:
        say("REFUSING: this is half applied. Some files carry", MARKER, "and some do not.")
        say("Look at the list above and at the .bak files beside them before going on.")
        return 4

    if helper_state == "present, DIFFERENT":
        say("REFUSING:", NEW_FILE, "already exists and is not the file this patch installs.")
        return 4

    bad = [rel for rel, _ in TARGETS if not state[rel]["pre_ok"]]
    if bad:
        say("REFUSING: these files are not what this patch was written against:")
        for rel in bad:
            say("   ", rel, "is", state[rel]["md5"], "- expected", EXPECTED_PRE[rel])
        say("A dist rebuild has happened since 20 Sep 2026. Re-derive the edits")
        say("against the new file rather than forcing this one on.")
        return 5

    # --------------------------------------------------------- plan the edits
    planned = {}
    for rel, edits in TARGETS:
        text = state[rel]["text"]
        for index, (old, new) in enumerate(edits, start=1):
            count = text.count(old)
            if count != 1:
                say("REFUSING:", rel, "edit", index, "matched", count, "times, expected exactly 1.")
                return 6
            text = text.replace(old, new, 1)
        planned[rel] = text
        say("%s: %d edit(s) ready, %d -> %d bytes"
            % (rel, len(edits), len(state[rel]["text"].encode()), len(text.encode())))
    say("%s: would be created, %d bytes" % (NEW_FILE, len(helper_bytes)))
    say("-" * 63)

    if not args.apply:
        say("--check only. NOTHING was written.")
        say("Nothing restarts either: installing the files does not reload the")
        say("service. The developer restarts it deliberately, afterwards.")
        return 0

    # ----------------------------------------------------------------- write
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    written = []
    try:
        os.makedirs(os.path.dirname(helper_path), exist_ok=True)
        with open(helper_path, "wb") as handle:
            handle.write(helper_bytes)
        written.append((helper_path, None))
        say("created", NEW_FILE)

        for rel, _edits in TARGETS:
            path = state[rel]["path"]
            backup = "%s.bak.%s" % (path, stamp)
            # The backup is written here, in the same run, immediately before
            # the file it protects is overwritten. A backup taken in a separate
            # command is a backup somebody can forget.
            shutil.copy2(path, backup)
            with open(path, "w", encoding="utf-8") as handle:
                handle.write(planned[rel])
            written.append((path, backup))
            say("patched", rel, "(backup:", os.path.basename(backup) + ")")
    except Exception as error:  # noqa: BLE001 - report and roll back, whatever it was
        say("FAILED while writing:", error)
        for path, backup in reversed(written):
            if backup:
                shutil.copy2(backup, path)
                say("restored", path)
            else:
                os.remove(path)
                say("removed", path)
        return 7

    # ------------------------------------------------- prove it still parses
    say("-" * 63)
    failures = []
    for path, _backup in written:
        ok, detail = node_check(path)
        say("node --check %-45s %s" % (os.path.relpath(path, root), "ok" if ok else "FAILED"))
        if not ok:
            failures.append((path, detail))

    if failures:
        say("")
        say("node --check FAILED. Rolling every file back; nothing is left broken.")
        for path, detail in failures:
            say("   ", path, ":", detail)
        for path, backup in reversed(written):
            if backup:
                shutil.copy2(backup, path)
            else:
                os.remove(path)
        say("Rolled back. The service is exactly as it was.")
        return 8

    say("-" * 63)
    say("APPLIED. Every file parses.")
    say("")
    say("THE SERVICE HAS NOT BEEN RESTARTED AND IS STILL RUNNING THE OLD CODE.")
    say("Restarting it is a deploy, and a deploy is the owner's developer's to")
    say("perform, per item and per occasion.")
    say("")
    say("Rollback:")
    for path, backup in written:
        if backup:
            say("  cp -p %s %s" % (backup, path))
        else:
            say("  rm %s" % path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
