"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
/*MCM_PERM_SHADOW_V1*/const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const ContactController_1 = __importDefault(require("../controllers/Contact/ContactController"));
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const upload_1 = require("../middlewares/upload");
const contactRoute = express_1.default.Router();
const { contactUpload, contactExport, info1, sync, updateTag, sourceUpdate, groupUpsert, groupList, groupContactLeadList, groupDelete, contactList, bulkUpsert, upsert, addAiContact, updateContact, deleteContact, contactDetails, contactDialerPhoneInfo, contactActivityList, contactActivityCallSave, searchContact, phoneInfo, contactFetch, getCallNotes, contactCampaignActivityList, contactActivityCallTranscriptionSave } = new ContactController_1.default();
// CONTACT GROUP 
contactRoute.post("/group/upsert", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("contact.action.edit", { mode: "report" }), (0, responseHelper_1.catchErrors)(groupUpsert));
contactRoute.post("/group/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupList));
contactRoute.post("/group/contact-lead/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupContactLeadList));
contactRoute.post("/group/delete", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("contact.action.delete", { mode: "report" }), (0, responseHelper_1.catchErrors)(groupDelete));
contactRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactList));
contactRoute.post("/bulk/upsert", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("contact.action.add", { mode: "report" }), (0, responseHelper_1.catchErrors)(bulkUpsert));
contactRoute.post("/upsert", AuthMiddleware_1.default, (req, res, next) => (0, PermissionGuard_1.RequirePermission)(req && req.body && req.body.uuid ? "contact.action.edit" : "contact.action.add", { mode: "report" })(req, res, next), (0, responseHelper_1.catchErrors)(upsert));
contactRoute.delete("/delete", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("contact.action.delete", { mode: "report" }), (0, responseHelper_1.catchErrors)(deleteContact));
contactRoute.post("/search", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(searchContact));
contactRoute.post("/info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(phoneInfo));
contactRoute.post("/info/1", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(info1));
// New Routes 
contactRoute.post("/sync", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sync));
contactRoute.post("/tag", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(updateTag));
contactRoute.post("/source/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(sourceUpdate));
contactRoute.post("/upload", AuthMiddleware_1.default, upload_1.upload.single("file"), (0, responseHelper_1.catchErrors)(contactUpload));
contactRoute.get("/export", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactExport));
// OLD ROUTES 
contactRoute.post("/add/ai", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(addAiContact));
contactRoute.post("/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(updateContact));
contactRoute.post("/detail", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactDetails));
contactRoute.post("/dialer-phone-info", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactDialerPhoneInfo));
/* phone/add + phone/remove: one more number on a saved contact (2026-09-06) */
const ContactApiService_phones = require("../services/ContactApiService");
contactRoute.post("/phone/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi("contact/phone/add", "POST", request.body, request.auth);
    return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
}));
contactRoute.post("/phone/remove", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi("contact/phone/remove", "POST", request.body, request.auth);
    return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
}));
/* blocked list reach, 2026-09-10 v2 */
const blockReach_1 = require("../lib/blockReach");
for (const action of ["list", "update", "remove"]) {
    contactRoute.post(`/blocked/${action}`, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
        const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi(`contact/blocked/${action}`, "POST", request.body, request.auth);
        return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
    }));
}
contactRoute.post("/blocked/reach", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    return response.status(200).json({ success: true, data: await (0, blockReach_1.blockReachFor)(request.auth) });
}));
contactRoute.post("/blocked/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    const line = String((request.body && request.body.line) || "personal");
    if (line === "company" || line === "shared") {
        const verdict = (0, blockReach_1.reachAllows)(await (0, blockReach_1.blockReachFor)(request.auth), line, request.body && request.body.dids);
        if (!verdict.ok)
            return response.status(403).json({ success: false, error: { message: verdict.message } });
    }
    const apiResponse = await ContactApiService_phones.ContactApiService.callContactApi("contact/blocked/add", "POST", request.body, request.auth);
    return response.status((apiResponse && apiResponse.status) || 200).json(apiResponse.data);
}));
// contactRoute.post("/activity-note/save", auth, catchErrors(contactActivityNoteSave));
contactRoute.post("/activity/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactActivityList));
contactRoute.post("/activity-call/save", (0, responseHelper_1.catchErrors)(contactActivityCallSave));
contactRoute.get("/fetch", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactFetch));
contactRoute.post("/call-notes", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getCallNotes));
contactRoute.post("/campaign-activity/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactCampaignActivityList));
contactRoute.post("/activity-call-transcription/save", (0, responseHelper_1.catchErrors)(contactActivityCallTranscriptionSave));
// contactRoute.post("/call-activity-logs", auth, catchErrors(getCallActivityLogs));
/* activity-note/save re-enabled 2026-09-06 */
const CampaignApiService_1 = require("../services/CampaignApiService");
const ResponseModel_2 = require("../base/ResponseModel");
contactRoute.post("/activity-note/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (request, response) => {
    try {
        const apiResponse = await CampaignApiService_1.CampaignApiService.callCampaignApi("contact/activity-note/save", "POST", request.body, request.auth);
        return response.status(200).json(apiResponse.data);
    }
    catch (error) {
        const isApiError = error instanceof CampaignApiService_1.CampaignApiError;
        const statusCode = isApiError ? error.statusCode : 500;
        return response.status(statusCode).send(new ResponseModel_2.ResponseModel({
            success: false,
            error: {
                message: error && error.message ? error.message : "Unknown error occurred",
                service: isApiError ? error.service : undefined,
            },
        }));
    }
}));
exports.default = contactRoute;
