"use strict";
/* Where a C12 refusal is written down, and what happens when there is nowhere
 * to write it.
 *
 * WHY A SEAM AND NOT A DIRECT IMPORT
 *
 * The C9 lane (build/c7-c9-c14-20260921) delivers `services/AuditLogService`
 * and the `company_audit_logs.outcome` / `.status_code` columns that make a
 * refusal distinguishable from a success. Neither is on 181 today: the live
 * table has 13 columns and neither of those two is among them, and
 * `dist/helpers/auditOutcome.js` does not exist there. C9 is packaged, not
 * deployed.
 *
 * So this file resolves AuditLogService at run time instead of importing it.
 * Where C9 has landed, every C12 refusal is recorded through the same service
 * and the same table as everything else. Where it has not, the refusal still
 * happens and still reaches the admin; only the row is missing, and
 * `auditAvailable()` says so out loud rather than pretending.
 *
 * A DIRECT IMPORT WOULD BE WORSE THAN THIS. default-api is deployed as compiled
 * dist. A module that `require`s a file the live tree has not got throws at load
 * time, and the route it sits behind stops existing - so the extension guard
 * would be uninstallable until C9 shipped, for no reason but a log line.
 *
 * NOTHING HERE MAY THROW. AuditLogService.record() does not throw either, by
 * its own design: a failed audit write logs and the action it was recording
 * still succeeds. This keeps that property across the seam.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.__resetAuditSeam = exports.c12Actor = exports.auditAvailable = void 0;
exports.recordC12 = recordC12;
let resolved = false;
let recorder = null;
/* Resolved once and remembered, including the failure: a service that is not
   in the tree will not appear in it while the process runs, and retrying the
   require on every refusal would put a stack trace in the log for each one. */
const resolveRecorder = () => {
    var _a;
    if (resolved)
        return recorder;
    resolved = true;
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const loaded = require("../../services/AuditLogService");
        const service = (_a = loaded === null || loaded === void 0 ? void 0 : loaded.default) !== null && _a !== void 0 ? _a : loaded;
        if (service && typeof service.record === "function") {
            recorder = (actor, event) => service.record(actor, event);
        }
    }
    catch (error) {
        recorder = null;
    }
    return recorder;
};
/** Is there somewhere to write? The READMEs and the screens read this rather
    than claiming a trail that may not exist. */
const auditAvailable = () => resolveRecorder() !== null;
exports.auditAvailable = auditAvailable;
/**
 * Record one C12 decision. Never throws, never blocks the answer the admin is
 * waiting for, and never turns a refusal into a success.
 */
function recordC12(actor, event) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        try {
            const record = resolveRecorder();
            if (!record) {
                /* Said once per process, not once per refusal. */
                if (!warned) {
                    warned = true;
                    console.warn("[C12] no audit service in this build, so refusals are not being recorded. "
                        + "This is the C9 package (build/c7-c9-c14-20260921); it is not deployed on 181.");
                }
                return;
            }
            yield record(actor, event);
        }
        catch (error) {
            console.error(`[C12] failed to record ${event.action}: ${(_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : error}`);
        }
    });
}
let warned = false;
/** The actor, from the request, in the shape AuditLogService wants. */
const c12Actor = (auth, client_ip) => {
    var _a, _b, _c;
    return ({
        company_uuid: String((_a = auth === null || auth === void 0 ? void 0 : auth.company_uuid) !== null && _a !== void 0 ? _a : ""),
        actor_uuid: (_b = auth === null || auth === void 0 ? void 0 : auth.uuid) !== null && _b !== void 0 ? _b : null,
        actor_role: (_c = auth === null || auth === void 0 ? void 0 : auth.role) !== null && _c !== void 0 ? _c : null,
        client_ip: client_ip !== null && client_ip !== void 0 ? client_ip : null,
    });
};
exports.c12Actor = c12Actor;
/** For tests, and for nothing else. */
const __resetAuditSeam = () => {
    resolved = false;
    recorder = null;
    warned = false;
};
exports.__resetAuditSeam = __resetAuditSeam;
