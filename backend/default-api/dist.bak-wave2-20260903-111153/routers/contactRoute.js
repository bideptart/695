"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const ContactController_1 = __importDefault(require("../controllers/Contact/ContactController"));
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const upload_1 = require("../middlewares/upload");
const contactRoute = express_1.default.Router();
const { contactUpload, contactExport, info1, sync, updateTag, sourceUpdate, groupUpsert, groupList, groupContactLeadList, groupDelete, contactList, bulkUpsert, upsert, addAiContact, updateContact, deleteContact, contactDetails, contactDialerPhoneInfo, contactActivityList, contactActivityCallSave, searchContact, phoneInfo, contactFetch, getCallNotes, contactCampaignActivityList, contactActivityCallTranscriptionSave } = new ContactController_1.default();
// CONTACT GROUP 
contactRoute.post("/group/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupUpsert));
contactRoute.post("/group/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupList));
contactRoute.post("/group/contact-lead/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupContactLeadList));
contactRoute.post("/group/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(groupDelete));
contactRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactList));
contactRoute.post("/bulk/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(bulkUpsert));
contactRoute.post("/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(upsert));
contactRoute.delete("/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(deleteContact));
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
// contactRoute.post("/activity-note/save", auth, catchErrors(contactActivityNoteSave));
contactRoute.post("/activity/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactActivityList));
contactRoute.post("/activity-call/save", (0, responseHelper_1.catchErrors)(contactActivityCallSave));
contactRoute.get("/fetch", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactFetch));
contactRoute.post("/call-notes", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getCallNotes));
contactRoute.post("/campaign-activity/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactCampaignActivityList));
contactRoute.post("/activity-call-transcription/save", (0, responseHelper_1.catchErrors)(contactActivityCallTranscriptionSave));
// contactRoute.post("/call-activity-logs", auth, catchErrors(getCallActivityLogs));
exports.default = contactRoute;
