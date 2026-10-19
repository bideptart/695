"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const ContactApiService_1 = require("../services/ContactApiService");
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const ContactController_1 = __importDefault(require("../controllers/Contact/ContactController"));
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const upload_1 = require("../middlewares/upload");
const CampaignApiService_1 = require("../services/CampaignApiService");
const ResponseModel_1 = require("../base/ResponseModel");
const blockReach_1 = require("../lib/blockReach");
const PermissionGuard_1 = require("../middlewares/PermissionGuard");
/* Per-operation permissions (audit row 9.4), shadow mode - see didRoute. */
const CONTACTS = "contact.action";
const shadow = { mode: "report" };
const contactRoute = express_1.default.Router();
const { contactUpload, contactExport, info1, sync, updateTag, sourceUpdate, groupUpsert, groupList, groupContactLeadList, groupDelete, contactList, bulkUpsert, upsert, addAiContact, updateContact, deleteContact, contactDetails, contactDialerPhoneInfo, contactActivityList, contactActivityCallSave, searchContact, phoneInfo, contactFetch, getCallNotes, contactCampaignActivityList, contactActivityCallTranscriptionSave } = new ContactController_1.default();
// CONTACT GROUP 
contactRoute.post("/group/upsert", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.edit`, shadow), (0, responseHelper_1.catchErrors)(groupUpsert));
contactRoute.post("/group/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupList));
contactRoute.post("/group/contact-lead/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupContactLeadList));
contactRoute.post("/group/delete", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.delete`, shadow), (0, responseHelper_1.catchErrors)(groupDelete));
/* MCM_SMART_LISTS_V1: smart lists - preview a rule (read only) and refresh a list's members; contact-api owns both. */
contactRoute.post("/group/smart/preview", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/smart/preview", "POST", request.body, request.auth);
    return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);
})));
contactRoute.post("/group/smart/refresh", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.edit`, shadow), (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/group/smart/refresh", "POST", request.body, request.auth);
    return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);
})));
/* /MCM_SMART_LISTS_V1 */
contactRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactList));
contactRoute.post("/bulk/upsert", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.add`, shadow), (0, responseHelper_1.catchErrors)(bulkUpsert));
contactRoute.post("/upsert", AuthMiddleware_1.default, (req, res, next) => { var _a; return (0, PermissionGuard_1.RequirePermission)(((_a = req === null || req === void 0 ? void 0 : req.body) === null || _a === void 0 ? void 0 : _a.uuid) ? `${CONTACTS}.edit` : `${CONTACTS}.add`, shadow)(req, res, next); }, (0, responseHelper_1.catchErrors)(upsert));
contactRoute.delete("/delete", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)(`${CONTACTS}.delete`, shadow), (0, responseHelper_1.catchErrors)(deleteContact));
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
/* One more number on a saved contact, and taking one off again: the
   "add to existing contact" action on any unknown number. */
contactRoute.post("/phone/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/phone/add", "POST", request.body, request.auth);
    return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);
})));
contactRoute.post("/phone/remove", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/phone/remove", "POST", request.body, request.auth);
    return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);
})));
/* The block list (Directory > Blocked): numbers, prefixes and anonymous
   callers a company or a person has stopped hearing from. contact-api owns
   the records; the switch and the SMS gateway read them. */
for (const action of ["list", "update", "remove"]) {
    contactRoute.post(`/blocked/${action}`, AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
        const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi(`contact/blocked/${action}`, "POST", request.body, request.auth);
        return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);
    })));
}
/* Reach: which numbers this person may block a caller on (lib/blockReach.ts).
   The screen reads it to offer the right choices; add checks it again. */
contactRoute.post("/blocked/reach", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    return response.status(200).json({ success: true, data: yield (0, blockReach_1.blockReachFor)(request.auth) });
})));
contactRoute.post("/blocked/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const line = String(((_a = request.body) === null || _a === void 0 ? void 0 : _a.line) || "personal");
    if (line === "company" || line === "shared") {
        const verdict = (0, blockReach_1.reachAllows)(yield (0, blockReach_1.blockReachFor)(request.auth), line, (_b = request.body) === null || _b === void 0 ? void 0 : _b.dids);
        if (!verdict.ok)
            return response.status(403).json({ success: false, error: { message: verdict.message } });
    }
    const apiResponse = yield ContactApiService_1.ContactApiService.callContactApi("contact/blocked/add", "POST", request.body, request.auth);
    return response.status((apiResponse === null || apiResponse === void 0 ? void 0 : apiResponse.status) || 200).json(apiResponse.data);
})));
/* Re-enabled 6 Sep 2026. The running-campaign page and the dialpad's
   "Schedule callback" post here; the route had been commented out since the
   first commit, so both answered "Cannot POST". campaign-api owns the handler
   (call note, lead CALLBACK_SCHEDULED + date, reservation release). */
contactRoute.post("/activity-note/save", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)((request, response) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const apiResponse = yield CampaignApiService_1.CampaignApiService.callCampaignApi("contact/activity-note/save", "POST", request.body, request.auth);
        return response.status(200).json(apiResponse.data);
    }
    catch (error) {
        const isApiError = error instanceof CampaignApiService_1.CampaignApiError;
        const statusCode = isApiError ? error.statusCode : 500;
        return response.status(statusCode).send(new ResponseModel_1.ResponseModel({
            success: false,
            error: {
                message: error instanceof Error ? error.message : "Unknown error occurred",
                service: isApiError ? error.service : undefined,
            },
        }));
    }
})));
contactRoute.post("/activity/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactActivityList));
contactRoute.post("/activity-call/save", (0, responseHelper_1.catchErrors)(contactActivityCallSave));
contactRoute.get("/fetch", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactFetch));
contactRoute.post("/call-notes", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getCallNotes));
contactRoute.post("/campaign-activity/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactCampaignActivityList));
contactRoute.post("/activity-call-transcription/save", (0, responseHelper_1.catchErrors)(contactActivityCallTranscriptionSave));
// contactRoute.post("/call-activity-logs", auth, catchErrors(getCallActivityLogs));
exports.default = contactRoute;
