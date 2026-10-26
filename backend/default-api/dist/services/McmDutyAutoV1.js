"use strict";
/* MCM_GATEWAY_DUTY_AGENTS_V1 / MCM_DUTY_STATE_V1 (24 Oct 2026, Analytics fix P6) - default-api's two automatic
 * duty writers go through the shared duty rule (services/McmDutyAutoCoreV1.js = analytics-kits
 * lib/mcm-duty-auto-v1.cjs, byte for byte; campaign-api runs the same file for presence connect/disconnect):
 *   presence(userUuid, socketStatus)  POST /api/user/update-status (the presence menu: online / away / busy / dnd / holiday)
 *   signedOut(userUuid)               sign-out of the last device (AuthController.logOutUser, PersonStateService.endAllSessions)
 * Each returns true when the rule handled it (rows written where the rule says, a history row for every change,
 * source "system"), false on a database error - the caller then does its old blanket write, as before, and the
 * error is logged. Raw collections: this service's Agent schema does not declare break_reason (strict mode
 * would drop it).
 */
var __importDefault = (this && this.__importDefault) || function (mod) { return (mod && mod.__esModule) ? mod : { "default": mod }; };
Object.defineProperty(exports, "__esModule", { value: true });
exports.signedOut = exports.presence = void 0;
const QueueAgentModel_1 = __importDefault(require("../models/QueueAgentModel"));
const Core = require("./McmDutyAutoCoreV1");
const run = async (userUuid, event, socketStatus) => {
    const uuid = String(userUuid || "").trim();
    if (!uuid)
        return false;
    try {
        const agents = QueueAgentModel_1.default.collection;
        const history = QueueAgentModel_1.default.db.collection("agent_status_history");
        const result = await Core.apply({ agents, history, userUuid: uuid, event, socketStatus });
        console.log(`[duty] MCM_DUTY_STATE_V1 ${event}${socketStatus ? " " + socketStatus : ""} ${uuid}: ${Core.describe(result)}`);
        return Boolean(result && result.handled);
    }
    catch (error) {
        console.error(`[duty] MCM_DUTY_STATE_V1 ${event} failed - the old write is used:`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return false;
    }
};
const presence = (userUuid, socketStatus) => run(userUuid, "presence", String(socketStatus || "").trim().toLowerCase());
exports.presence = presence;
const signedOut = (userUuid) => run(userUuid, "signout");
exports.signedOut = signedOut;
