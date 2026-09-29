"use strict";
/* Runs ONE named scenario, in its own fresh process (env vars and this
 * package's module-load-time consts - MCM_AUDIT_WRITE_ENFORCE - are read once
 * at require() time, so each scenario needs a clean process, not a cache-clear
 * inside a shared one). Prints "PASS name" / "FAIL name: why" lines and exits
 * 0 if everything in the scenario held, 1 otherwise. Driven by
 * audit-write-failclosed.test.cjs, which spawns each of these and aggregates.
 */
const path = require("path");
const {
    buildRoot, applyPatcher, wireResolver, loadPatchedAuditLogService, PRISTINE,
} = require("./lib/harness.cjs");

let pass = 0, fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log("PASS  " + name); }
    else { fail++; console.log("FAIL  " + name + (detail ? "  -- " + detail : "")); }
}

function mkRes() {
    const res = { statusCode: null, body: null, headersSent: false };
    res.status = function (s) {
        res.statusCode = s;
        return { json: function (b) { res.body = b; res.headersSent = true; return res; } };
    };
    return res;
}

const actor = { company_uuid: "company-1", actor_uuid: "user-1", actor_role: "ADMIN", client_ip: "127.0.0.1" };
const event = { action: "people.update", entity_type: "person", entity_uuid: "person-1", summary: "test row" };

async function scenario(name) {
    if (name === "report-fail") {
        const root = buildRoot("mcm-audit-report");
        applyPatcher(root);
        process.env.MCM_TEST_MODEL_FAIL = "1";
        process.env.MCM_TEST_MODEL_ERROR_CODE = "ER_DATA_TOO_LONG";
        delete process.env.AUDIT_WRITE_FAILCLOSED;
        let warnLine = null, errorLine = null;
        const origWarn = console.warn, origError = console.error;
        console.warn = (...a) => { warnLine = a.join(" "); };
        console.error = (...a) => { errorLine = a.join(" "); };
        const mod = loadPatchedAuditLogService(root);
        const result = await mod.default.record(actor, event);
        console.warn = origWarn; console.error = origError;
        check("report-fail: returns null", result === null);
        check("report-fail: [AUDIT] failed line present", !!errorLine && errorLine.indexOf("[AUDIT] failed to record people.update") === 0, errorLine);
        check("report-fail: structured warn line present", !!warnLine && warnLine.indexOf("audit-write: report mode, would have refused ") === 0, warnLine);
        if (warnLine) {
            const payload = JSON.parse(warnLine.slice("audit-write: report mode, would have refused ".length));
            check("report-fail: warn payload has action", payload.action === "people.update");
            check("report-fail: warn payload has company_uuid", payload.company_uuid === "company-1");
            check("report-fail: warn payload has entity_type", payload.entity_type === "person");
            check("report-fail: warn payload has entity_uuid_len", payload.entity_uuid_len === String(event.entity_uuid).length);
            check("report-fail: warn payload has error_code", payload.error_code === "ER_DATA_TOO_LONG");
            check("report-fail: warn payload error_message present and capped", typeof payload.error_message === "string" && payload.error_message.length <= 200);
            check("report-fail: warn payload has no unawaited flag (this call was awaited)", payload.unawaited === undefined);
        }
        return;
    }

    if (name === "enforce-throw") {
        const root = buildRoot("mcm-audit-enforce");
        applyPatcher(root);
        process.env.MCM_TEST_MODEL_FAIL = "1";
        process.env.AUDIT_WRITE_FAILCLOSED = "enforce";
        const mod = loadPatchedAuditLogService(root); // real installed coverage -> UNCOVERED_COUNT 0
        let threw = null;
        try {
            await mod.default.record(actor, event);
        } catch (error) {
            threw = error;
        }
        check("enforce-throw: record() rejects", !!threw);
        check("enforce-throw: error.name === AuditWriteFailed", threw && threw.name === "AuditWriteFailed", threw && threw.name);
        check("enforce-throw: error.code === audit-unavailable", threw && threw.code === "audit-unavailable", threw && threw.code);
        check("enforce-throw: error is instanceof exported AuditWriteFailed", threw instanceof mod.AuditWriteFailed);
        check("enforce-throw: error.details.action carried through", threw && threw.details && threw.details.action === "people.update");
        return;
    }

    if (name === "recordOrRefuse-enforce-503") {
        const root = buildRoot("mcm-audit-ror-enforce");
        applyPatcher(root);
        process.env.MCM_TEST_MODEL_FAIL = "1";
        process.env.AUDIT_WRITE_FAILCLOSED = "enforce";
        const mod = loadPatchedAuditLogService(root);
        const res = mkRes();
        const result = await mod.default.recordOrRefuse(actor, event, res);
        check("recordOrRefuse-enforce: resolves undefined (sentinel)", result === undefined);
        check("recordOrRefuse-enforce: res.status(503) called", res.statusCode === 503, String(res.statusCode));
        check("recordOrRefuse-enforce: body shape", res.body && res.body.message === "audit unavailable" && res.body.code === "audit-unavailable", JSON.stringify(res.body));
        return;
    }

    if (name === "recordOrRefuse-report-passthrough") {
        const root = buildRoot("mcm-audit-ror-report");
        applyPatcher(root);
        process.env.MCM_TEST_MODEL_FAIL = "1";
        delete process.env.AUDIT_WRITE_FAILCLOSED;
        const mod = loadPatchedAuditLogService(root);
        const res = mkRes();
        const result = await mod.default.recordOrRefuse(actor, event, res);
        check("recordOrRefuse-report: returns null exactly like record()", result === null);
        check("recordOrRefuse-report: res untouched (no premature 503)", res.statusCode === null);
        return;
    }

    if (name === "fire-and-forget-no-crash") {
        const root = buildRoot("mcm-audit-faf");
        applyPatcher(root);
        process.env.MCM_TEST_MODEL_FAIL = "1";
        process.env.AUDIT_WRITE_FAILCLOSED = "enforce";
        const mod = loadPatchedAuditLogService(root);
        let unhandled = null;
        process.on("unhandledRejection", (error) => { unhandled = error; });
        let warnLine = null;
        const origWarn = console.warn;
        console.warn = (...a) => { warnLine = a.join(" "); };
        // Exactly the pattern every patched fire-and-forget call site now uses:
        // NOT awaited, NOT returned - just .catch()'d, same as
        // middlewares/AuditTrail.js / services/inviteRevoke.js / the three
        // scope guards after this package's edit.
        mod.default.record(actor, event).catch((error) => {
            console.warn("audit-write: report mode, would have refused " + JSON.stringify(Object.assign({}, (error && error.details) || {}, { unawaited: true })));
        });
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setImmediate(resolve));
        console.warn = origWarn;
        check("fire-and-forget: no unhandledRejection", unhandled === null, unhandled && unhandled.message);
        check("fire-and-forget: warn line fired with unawaited:true", !!warnLine && warnLine.indexOf("audit-write: report mode, would have refused ") === 0 && JSON.parse(warnLine.slice("audit-write: report mode, would have refused ".length)).unawaited === true, warnLine);
        return;
    }

    if (name === "success-path-unchanged") {
        const root = buildRoot("mcm-audit-success");
        applyPatcher(root);
        delete process.env.MCM_TEST_MODEL_FAIL;
        delete process.env.AUDIT_WRITE_FAILCLOSED;
        let warned = false;
        const origWarn = console.warn;
        console.warn = () => { warned = true; };
        const mod = loadPatchedAuditLogService(root);
        const result = await mod.default.record(actor, event);
        console.warn = origWarn;
        check("success: returns {audit_id}", !!result && typeof result.audit_id === "string", JSON.stringify(result));
        check("success: no warn line", warned === false);
        return;
    }

    if (name === "coverage-uncovered-guard") {
        const root = buildRoot("mcm-audit-uncovered");
        applyPatcher(root);
        process.env.MCM_TEST_MODEL_FAIL = "1";
        process.env.AUDIT_WRITE_FAILCLOSED = "enforce";
        let loadLine = null;
        const origError = console.error;
        console.error = (...a) => { loadLine = (loadLine || "") + a.join(" ") + "\n"; };
        const mod = loadPatchedAuditLogService(root, "auditWriteCoverage-uncovered.js");
        console.error = origError;
        check("uncovered: module-load logs the staying-in-report-mode line",
            !!loadLine && /enforce requested but 1 awaited sites uncovered - staying in report mode/.test(loadLine), loadLine);
        const result = await mod.default.record(actor, event);
        check("uncovered: enforce requested but record() still returns null (did not throw)", result === null);
        return;
    }

    if (name === "control-unpatched") {
        // No patch applied at all - the pristine files, straight from 181.
        // Proves the new behaviour comes from the patch, not from something
        // already present: enforce mode is requested but the pristine file
        // has no idea what AUDIT_WRITE_FAILCLOSED means, and recordOrRefuse
        // does not exist yet.
        process.env.MCM_TEST_MODEL_FAIL = "1";
        process.env.AUDIT_WRITE_FAILCLOSED = "enforce";
        const restore = wireResolver(PRISTINE);
        let mod;
        try {
            const modPath = path.join(PRISTINE, "services", "AuditLogService.js");
            delete require.cache[require.resolve(modPath)];
            mod = require(modPath);
        } finally {
            restore();
        }
        let threw = null, result;
        try {
            result = await mod.default.record(actor, event);
        } catch (error) {
            threw = error;
        }
        check("control (unpatched): enforce request is a no-op - record() still returns null, does not throw", threw === null && result === null, threw && threw.message);
        check("control (unpatched): recordOrRefuse does not exist yet", typeof mod.default.recordOrRefuse !== "function");
        check("control (unpatched): AuditWriteFailed is not exported yet", mod.AuditWriteFailed === undefined);
        return;
    }

    throw new Error("unknown scenario: " + name);
}

(async () => {
    const name = process.argv[2];
    if (!name) {
        console.error("usage: node scenario-runner.cjs <scenario-name>");
        process.exit(2);
    }
    try {
        await scenario(name);
    } catch (error) {
        fail++;
        console.log("FAIL  " + name + " threw: " + (error && error.stack || error));
    }
    console.log(fail === 0 ? "SCENARIO PASS (" + pass + ")" : "SCENARIO FAIL (" + fail + " of " + (pass + fail) + ")");
    process.exit(fail === 0 ? 0 : 1);
})();
