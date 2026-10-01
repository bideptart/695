/* Runs the REAL install/ files - IncallAuditController.js and
 * InternalAuditAuth.js, the ones the patcher copies onto default-api
 * verbatim - against a stubbed AuditLogService (fixtures/) and a real
 * responseHelper shape, so the strict allowlist, the outcome/refusal_code
 * rule and the internal-auth gate are exercised as code, not re-described.
 *
 * Contract: ../../../../docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4.
 *
 * Run: node incall-audit-controller.test.cjs
 */
"use strict";
const path = require("path");
const Module = require("module");

const PKG = path.resolve(__dirname, "..");
const FIX = path.join(__dirname, "fixtures");

// Redirect the controller/middleware's own relative requires
// ("../services/AuditLogService", "../helpers/responseHelper") to the
// fixtures, without touching or copying the real install/ files.
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
    if (request === "../services/AuditLogService") {
        return path.join(FIX, "services", "AuditLogService.js");
    }
    if (request === "../helpers/responseHelper") {
        return path.join(FIX, "helpers", "responseHelper.js");
    }
    return originalResolve.call(this, request, parent, ...rest);
};

const { recordIncallAudit } = require(path.join(PKG, "install", "controllers", "IncallAuditController.js"));
const { InternalAuditAuth } = require(path.join(PKG, "install", "middlewares", "InternalAuditAuth.js"));
const audit = require(path.join(FIX, "services", "AuditLogService.js"));

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log("    PASS  " + name); } else { fail++; console.log("    FAIL  " + name); } };

function mkRes() {
    const res = {};
    res._end = (status, body) => { res.statusCode = status; res.body = body; return res; };
    res.status = (s) => { res.statusCode = s; return { json: (b) => res._end(s, b) }; };
    return res;
}

(async () => {
    // ---- allowlist and shape ----
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.transfer", outcome: "succeeded", entity_uuid: "u1", company_uuid: "c1", bogus: "x" } }, res);
        check("unknown field -> 400", res.statusCode === 400 && /unexpected field/.test(res.body.error.message));
    }
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.nope", outcome: "succeeded", entity_uuid: "u1", company_uuid: "c1" } }, res);
        check("unrecognised action -> 400", res.statusCode === 400);
    }
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.transfer", outcome: "maybe", entity_uuid: "u1", company_uuid: "c1" } }, res);
        check("unrecognised outcome -> 400", res.statusCode === 400);
    }
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.transfer", outcome: "succeeded", company_uuid: "c1" } }, res);
        check("missing entity_uuid -> 400", res.statusCode === 400);
    }
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.transfer", outcome: "succeeded", entity_uuid: "u1" } }, res);
        check("missing company_uuid -> 400", res.statusCode === 400);
    }
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.transfer", outcome: "rejected", entity_uuid: "u1", company_uuid: "c1" } }, res);
        check("rejected without refusal_code -> 400", res.statusCode === 400);
    }
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.transfer", outcome: "rejected", entity_uuid: "u1", company_uuid: "c1", refusal_code: "identity" } }, res);
        check("rejected with refusal_code -> 200", res.statusCode === 200);
    }

    // ---- the insert reuses AuditLogService.record, once, with the right fields ----
    {
        audit.calls.length = 0;
        const res = mkRes();
        await recordIncallAudit({ body: {
            action: "call.record.pause", outcome: "succeeded", entity_uuid: "call-1", company_uuid: "c1",
            actor_uuid: "a1", actor_extension: "100", domain: "d1.example",
            meta: { reason_code: "PCI_CARD_ENTRY", permission: "not-modelled", enforce_mode: "report" },
        } }, res);
        check("valid row -> 200 with audit_id", res.statusCode === 200 && !!res.body.data.audit_id);
        check("AuditLogService.record called exactly once", audit.calls.length === 1);
        check("actor_extension reaches the actor arg", audit.calls[0].actor.actor_extension === "100");
        check("domain reaches the actor arg", audit.calls[0].actor.domain === "d1.example");
        check("meta reaches the event arg intact", audit.calls[0].event.meta.reason_code === "PCI_CARD_ENTRY");
    }
    // ---- client-supplied audit_id (record-control pause, contract S3a) is used and echoed ----
    {
        audit.calls.length = 0;
        const res = mkRes();
        await recordIncallAudit({ body: { audit_id: "fixed-uuid-999", action: "call.record.pause", outcome: "succeeded", entity_uuid: "call-2", company_uuid: "c1" } }, res);
        check("client-supplied audit_id is echoed back", res.body.data.audit_id === "fixed-uuid-999");
        check("audit_uuid forwarded to record()", audit.calls[0].event.audit_uuid === "fixed-uuid-999");
    }
    // ---- AuditLogService.record() failing -> 500, never a second insert attempt ----
    {
        const res = mkRes();
        await recordIncallAudit({ body: { action: "call.record.pause", outcome: "succeeded", entity_uuid: "fail-me", company_uuid: "c1" } }, res);
        check("AuditLogService.record() returning null -> 500", res.statusCode === 500);
    }

    // ---- InternalAuditAuth: constant-time compare, dual secret, 500 fail-closed ----
    const savedEnv = { ...process.env };
    const req = (bearer) => ({ method: "POST", originalUrl: "/api/internal/audit/incall", headers: bearer ? { authorization: "Bearer " + bearer } : {} });
    {
        delete process.env.PRIVATE_CALL_SECRET; delete process.env.PRIVATE_CALL_SECRET_NEXT;
        const res = mkRes(); let called = false;
        InternalAuditAuth(req("anything"), res, () => { called = true; });
        check("neither secret configured -> 500, fail closed", res.statusCode === 500 && !called);
    }
    {
        process.env.PRIVATE_CALL_SECRET = "primary-secret-value-aaaaaaaaaa";
        const res = mkRes(); let called = false;
        InternalAuditAuth(req("wrong"), res, () => { called = true; });
        check("wrong bearer -> 401", res.statusCode === 401 && !called);
    }
    {
        const res = mkRes(); let called = false;
        InternalAuditAuth(req(), res, () => { called = true; });
        check("no bearer at all, secret configured -> 401 (not 500)", res.statusCode === 401 && !called);
    }
    {
        const res = mkRes(); let called = false;
        InternalAuditAuth(req("primary-secret-value-aaaaaaaaaa"), res, () => { called = true; });
        check("correct primary secret -> next()", called === true);
    }
    {
        process.env.PRIVATE_CALL_SECRET_NEXT = "rotated-secret-value-bbbbbbbbbb";
        const res = mkRes(); let called = false;
        InternalAuditAuth(req("rotated-secret-value-bbbbbbbbbb"), res, () => { called = true; });
        check("correct rotated (second) secret -> next()", called === true);
    }
    process.env = savedEnv;

    console.log("");
    console.log(fail === 0 ? "ALL PASS (" + pass + ")" : "FAIL (" + fail + " of " + (pass + fail) + ")");
    process.exit(fail === 0 ? 0 : 1);
})();
