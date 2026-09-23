"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VoicemailController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const VoicemailActionRepository_1 = require("../repositories/VoicemailActionRepository");
/**
 * The workflow on a voicemail: who owns it, whether it is dealt with, and the
 * note left on it. A voicemail is a call_history row; this controller manages
 * the separate voicemail_actions row that carries the team's handling of it.
 */
class VoicemailController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        /** Current assignee / resolved / note for one voicemail (null if untouched). */
        this.getAction = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const callUuid = String(((_a = request.params) === null || _a === void 0 ? void 0 : _a.call_uuid) || "").trim();
                if (!callUuid) {
                    return super.handleError(ApiErrors_1.ApiErrors.Unexpected, new Error("call_uuid is required"), response);
                }
                const result = await VoicemailActionRepository_1.VoicemailActionRepository.get(globalReq.tenantDbName, callUuid);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        /** Assignee / resolved / note for a page of voicemails, keyed by call_uuid,
         *  so the inbox badges a whole list in one round trip. */
        this.listActions = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const callUuids = Array.isArray((_a = request.body) === null || _a === void 0 ? void 0 : _a.call_uuids)
                    ? request.body.call_uuids.map((v) => String(v)).filter(Boolean)
                    : [];
                const result = callUuids.length
                    ? await VoicemailActionRepository_1.VoicemailActionRepository.map(globalReq.tenantDbName, callUuids)
                    : {};
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Success.", result } }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        /**
         * Assign / resolve / note a voicemail. Body carries only the fields being
         * changed; the actor and timestamp are taken from the authenticated user and
         * the server clock, never the body.
         */
        this.upsertAction = async (request, response) => {
            var _a;
            try {
                const globalReq = request;
                const actorUuid = String(((_a = globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid) || "").trim();
                const body = request.body || {};
                const callUuid = String(body.call_uuid || "").trim();
                if (!callUuid) {
                    return super.handleError(ApiErrors_1.ApiErrors.Unexpected, new Error("call_uuid is required"), response);
                }
                const changes = {};
                if (Object.prototype.hasOwnProperty.call(body, "assigned_to")) {
                    changes.assigned_to = body.assigned_to ? String(body.assigned_to).slice(0, 36) : null;
                }
                if (Object.prototype.hasOwnProperty.call(body, "resolved")) {
                    changes.resolved = !!body.resolved;
                }
                if (Object.prototype.hasOwnProperty.call(body, "note")) {
                    // Notes are read aloud in a handover; keep them plain text and bounded.
                    changes.note = body.note ? String(body.note).slice(0, 2000) : null;
                }
                if (!Object.keys(changes).length) {
                    return super.handleError(ApiErrors_1.ApiErrors.Unexpected, new Error("Nothing to update"), response);
                }
                const result = await VoicemailActionRepository_1.VoicemailActionRepository.upsert(globalReq.tenantDbName, callUuid, actorUuid, changes);
                return response.status(200).send(new ResponseModel_1.ResponseModel({ success: true, data: { message: "Voicemail updated.", result } }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
    }
}
exports.VoicemailController = VoicemailController;
exports.default = VoicemailController;
//# sourceMappingURL=VoicemailController.js.map