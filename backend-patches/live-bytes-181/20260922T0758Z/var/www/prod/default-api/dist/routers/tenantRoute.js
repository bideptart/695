"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const TenantController_1 = __importDefault(require("../controllers/Tenant/TenantController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
/*MCM_SCOPE_LISTS_V1*/const ScopeListFilter_1 = require("../middlewares/ScopeListFilter");
/*MCM_PERM_SHADOW_V2*/const PermissionGuard_1 = require("../middlewares/PermissionGuard");
const mcmShadow = { mode: "report" };
const mcmAddOrEdit = (base, has) => (req, res, next) => (0, PermissionGuard_1.RequirePermission)(has(req) ? `${base}.edit` : `${base}.add`, mcmShadow)(req, res, next);
const tenantCallHandling_1 = __importDefault(require("./TenantRouter/tenantCallHandling"));
const tenantDepartment_1 = __importDefault(require("./TenantRouter/tenantDepartment"));
const tenantUserTemplate_1 = __importDefault(require("./TenantRouter/tenantUserTemplate"));
const tenantForwardingAction_1 = __importDefault(require("./TenantRouter/tenantForwardingAction"));
const tenantCompanySettings_1 = __importDefault(require("./TenantRouter/tenantCompanySettings"));
const tenantQueueAlerts_1 = __importDefault(require("./TenantRouter/tenantQueueAlerts"));
const tenantCoaching_1 = __importDefault(require("./TenantRouter/tenantCoaching"));
const tenantReportSchedules_1 = __importDefault(require("./TenantRouter/tenantReportSchedules"));
const TenantValidator_1 = require("../validators/TenantValidator");
const validator_1 = require("../middlewares/validator");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const RateLimit_1 = require("../middlewares/RateLimit");
const tenantRoute = express_1.default.Router();
// const { fetchApi } = new TenantController() as { fetchApi: Function };
const { localCallList, callHistory, callList, phoneCallList, callAnalytics, inboundCalls, callVolume, reportAgents, agentCallAnalytics, callQueueList, callQueueSeries, callQueue, callHistoryById, createIvrFile, updateIvrFile, greetingList, greetingVoiceList, greetingUploadV2, greetingVoiceBase64Upload, greetingDelete, upsertIvr, ivrList, ivrDelete, ivrInfo, contactList, contactUpsert, contactDelete, contactFav, callListDelete, smsList, callListStats, callContactActivity, voicemailActionUpsert, voicemailActionGet, voicemailActionList, xmlBasedCallLogs, userInvolvement, getAiAgentData, runCallHistorySentimentMigrationAllTenant } = new TenantController_1.default();
// tenantRoute.post("/:action", auth, catchErrors(fetchApi));
// Calls
tenantRoute.post("/run-call-history-sentiment-migration", RateLimit_1.RateLimit, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(runCallHistorySentimentMigrationAllTenant));
tenantRoute.post("/call-history", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callHistory));
tenantRoute.post("/local-call-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(localCallList));
tenantRoute.post("/report/call-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callList));
tenantRoute.post("/report/phone-call-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(phoneCallList));
tenantRoute.post("/report/call-analytics", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callAnalytics));
tenantRoute.post("/report/inbound-calls", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(inboundCalls));
tenantRoute.post("/report/call-volume", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callVolume));
tenantRoute.post("/report/agents", AuthMiddleware_1.default, (0, ScopeListFilter_1.ScopeListFilter)({ label: "report-agents", mode: "report" }), (0, responseHelper_1.catchErrors)(reportAgents));
tenantRoute.post("/report/agent/analytics", AuthMiddleware_1.default, (0, ScopeListFilter_1.ScopeListFilter)({ label: "report-agent-analytics", mode: "report" }), (0, responseHelper_1.catchErrors)(agentCallAnalytics));
tenantRoute.post("/report/call-queue", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueue));
tenantRoute.post("/report/call-queue/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callQueueList));
tenantRoute.post("/report/call-queue/series", AuthMiddleware_1.default, (0, validator_1.validate)(TenantValidator_1.callQueueSeries), (0, responseHelper_1.catchErrors)(callQueueSeries));
tenantRoute.post("/calls/graph", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callListStats));
tenantRoute.delete("/report/call-list/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callListDelete));
tenantRoute.post("/report/history/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callHistoryById));
tenantRoute.post("/ai/agent-data", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(getAiAgentData));
//sms
tenantRoute.post("/report/sms-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(smsList));
// Greeting (IVR Files)
tenantRoute.post("/greeting/create", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("settings.action.greeting.add", mcmShadow), (0, responseHelper_1.catchErrors)(createIvrFile));
tenantRoute.post("/greeting/update", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("settings.action.greeting.edit", mcmShadow), (0, validator_1.validate)(TenantValidator_1.updateGreeting), (0, responseHelper_1.catchErrors)(updateIvrFile));
tenantRoute.post("/greeting/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingList));
tenantRoute.post("/greeting/voice-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingVoiceList));
tenantRoute.post("/greeting/upload-v2", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("settings.action.greeting.add", mcmShadow), (0, responseHelper_1.catchErrors)(greetingUploadV2));
tenantRoute.post("/greeting/voice-upload-base64", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("settings.action.greeting.add", mcmShadow), (0, responseHelper_1.catchErrors)(greetingVoiceBase64Upload));
tenantRoute.delete("/greeting/delete", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("settings.action.greeting.delete", mcmShadow), (0, responseHelper_1.catchErrors)(greetingDelete));
// IVR
tenantRoute.post("/ivr/upsert", AuthMiddleware_1.default, mcmAddOrEdit("phone_system_action.action", (req) => !!(req.body && (req.body.uuid || req.body.id || req.body._id))), (0, responseHelper_1.catchErrors)(upsertIvr));
tenantRoute.post("/ivr/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(ivrList));
tenantRoute.delete("/ivr/delete", AuthMiddleware_1.default, (0, PermissionGuard_1.RequirePermission)("phone_system_action.action.delete", mcmShadow), (0, responseHelper_1.catchErrors)(ivrDelete));
tenantRoute.post("/ivr/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(ivrInfo));
// Contact
tenantRoute.post("/contact/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactList));
tenantRoute.post("/contact/upsert/:uuid?", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactUpsert));
tenantRoute.delete("/contact/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactDelete));
tenantRoute.get("/contact/favourite/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactFav));
tenantRoute.post("/calls/contact/activity", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(callContactActivity));
// Voicemail workflow (assign / resolve / note) - forwarded to tenant-api
tenantRoute.post("/voicemail/action", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionUpsert));
tenantRoute.get("/voicemail/action/:call_uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionGet));
tenantRoute.post("/voicemail/actions", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionList));
tenantRoute.post("/xml/call-logs", (0, validator_1.validate)(TenantValidator_1.xmlCallLog), AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(xmlBasedCallLogs));
tenantRoute.post("/user/involvement", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(userInvolvement));
// Call Handling Template
tenantRoute.use(tenantCallHandling_1.default);
tenantRoute.use(tenantDepartment_1.default);
tenantRoute.use(tenantUserTemplate_1.default);
tenantRoute.use(tenantForwardingAction_1.default);
tenantRoute.use(tenantCompanySettings_1.default);
tenantRoute.use(tenantQueueAlerts_1.default);
tenantRoute.use(tenantCoaching_1.default);
/* Scheduled reports, mounted 13 Sep 2026. The sub-router and its controller
   were written on 9-10 Sep but never mounted here, so /api/tenant/report/
   schedules/* answered 404 on every call. tenant-api was unregistered the
   same way and is wired in the same change. */
tenantRoute.use(tenantReportSchedules_1.default);
exports.default = tenantRoute;
