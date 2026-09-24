"use strict";
/* Shared setup for the audit-write-failclosed tests. Builds a real dist-tree
 * root from the pristine fixtures (byte-identical to the live 181 read this
 * package was written against - see EXPECTED_PRE in the patcher), runs the
 * REAL patcher against it (--apply), and wires Module._resolveFilename so the
 * patched file's own requires (uuid, sequelize, ../config/database, the
 * model, the helpers, ./auditWriteCoverage) resolve to controllable fixtures
 * instead of the real npm packages or a real database.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const Module = require("module");
const { execFileSync } = require("child_process");

const PKG = path.resolve(__dirname, "..", "..");
const FIX = path.join(__dirname, "..", "fixtures");
const PRISTINE = path.join(FIX, "pristine");
const PATCHER = path.join(PKG, "patch_audit_write_failclosed.py");

function buildRoot(prefix) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix + "-"));
    for (const rel of [
        "services/AuditLogService.js",
        "controllers/CompanyApplyScopeController.js",
        "controllers/IncallAuditController.js",
        "middlewares/AuditTrail.js",
        "services/inviteRevoke.js",
        "middlewares/AiRecapScopeGuard.js",
        "middlewares/RecordingScopeGuard.js",
        "middlewares/VoicemailScopeGuard.js",
    ]) {
        const dest = path.join(root, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(PRISTINE, rel), dest);
    }
    return root;
}

function applyPatcher(root) {
    execFileSync("python3", [PATCHER, root, "--apply"], { stdio: "pipe" });
}

/* Redirects the bare/relative requires AuditLogService.js makes to fixtures.
 * `coverageOverride`, if given, replaces services/auditWriteCoverage.js's
 * content in ROOT before anything requires it (used for the uncovered-
 * manifest scenario) - a real file on disk, not a resolver trick, so a
 * require("./auditWriteCoverage") from the patched file finds it exactly the
 * way the live service would. */
function wireResolver(root, coverageOverrideFixture) {
    if (coverageOverrideFixture) {
        fs.copyFileSync(
            path.join(FIX, "services", coverageOverrideFixture),
            path.join(root, "services", "auditWriteCoverage.js"),
        );
    }
    const original = Module._resolveFilename;
    Module._resolveFilename = function (request, parent, ...rest) {
        if (request === "uuid") return path.join(FIX, "uuid.js");
        if (request === "sequelize") return path.join(FIX, "sequelize.js");
        if (request === "../config/database") return path.join(FIX, "config", "database.js");
        if (request === "../models/CompanyAuditLog") return path.join(FIX, "models", "CompanyAuditLog.js");
        if (request === "../helpers/auditDiff") return path.join(FIX, "helpers", "auditDiff.js");
        if (request === "../helpers/auditRedaction") return path.join(FIX, "helpers", "auditRedaction.js");
        if (request === "../helpers/auditOutcome") return path.join(FIX, "helpers", "auditOutcome.js");
        // "./auditWriteCoverage" is intentionally NOT redirected - it must
        // resolve to the real (or overridden) file the patcher put in ROOT,
        // exactly as it would in the live dist tree.
        return original.call(this, request, parent, ...rest);
    };
    return () => { Module._resolveFilename = original; };
}

function loadPatchedAuditLogService(root, coverageOverrideFixture) {
    const restore = wireResolver(root, coverageOverrideFixture);
    try {
        const modPath = path.join(root, "services", "AuditLogService.js");
        delete require.cache[require.resolve(modPath)];
        return require(modPath);
    } finally {
        restore();
    }
}

module.exports = { buildRoot, applyPatcher, wireResolver, loadPatchedAuditLogService, PKG, FIX, PRISTINE };
