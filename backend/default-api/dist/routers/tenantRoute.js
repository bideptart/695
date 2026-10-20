"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const TenantController_1 = __importDefault(require("../controllers/Tenant/TenantController"));
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const tenantCallHandling_1 = __importDefault(require("./TenantRouter/tenantCallHandling"));
const tenantDepartment_1 = __importDefault(require("./TenantRouter/tenantDepartment"));
const tenantUserTemplate_1 = __importDefault(require("./TenantRouter/tenantUserTemplate"));
const tenantForwardingAction_1 = __importDefault(require("./TenantRouter/tenantForwardingAction"));
const tenantCompanySettings_1 = __importDefault(require("./TenantRouter/tenantCompanySettings"));
const tenantReportSchedules_1 = __importDefault(require("./TenantRouter/tenantReportSchedules"));
const tenantQueueAlerts_1 = __importDefault(require("./TenantRouter/tenantQueueAlerts"));
const tenantCoaching_1 = __importDefault(require("./TenantRouter/tenantCoaching"));
const TenantValidator_1 = require("../validators/TenantValidator");
const validator_1 = require("../middlewares/validator");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const RateLimit_1 = require("../middlewares/RateLimit");
const tenantRoute = express_1.default.Router();
/*MCM_GATEWAY_ANALYTICS_V2 (19 Oct 2026): call-log / report / history routes send tenant-api the RESOLVED
   system role, not the free-text users.role - controllers/Tenant/AnalyticsGatewayController.js */
const MCM_RESOLVED_ROLE = require("../controllers/Tenant/AnalyticsGatewayController").resolvedRoleForTenant;
// const { fetchApi } = new TenantController() as { fetchApi: Function };
const { localCallList, callHistory, callList, phoneCallList, callAnalytics, inboundCalls, callVolume, reportAgents, agentCallAnalytics, callQueueList, callQueue, callHistoryById, createIvrFile, updateIvrFile, greetingList, greetingVoiceList, greetingUploadV2, greetingVoiceBase64Upload, greetingDelete, upsertIvr, ivrList, ivrDelete, ivrInfo, contactList, contactUpsert, contactDelete, contactFav, callListDelete, smsList, callListStats, callContactActivity, voicemailActionUpsert, voicemailActionGet, voicemailActionList, xmlBasedCallLogs, userInvolvement, getAiAgentData, runCallHistorySentimentMigrationAllTenant } = new TenantController_1.default();
// tenantRoute.post("/:action", auth, catchErrors(fetchApi));
// Calls
tenantRoute.post("/run-call-history-sentiment-migration", RateLimit_1.RateLimit, PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(runCallHistorySentimentMigrationAllTenant));
tenantRoute.post("/call-history", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callHistory)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/local-call-list", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(localCallList)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/call-list", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callList)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/phone-call-list", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(phoneCallList)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/call-analytics", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callAnalytics)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/inbound-calls", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(inboundCalls)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/call-volume", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callVolume)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/agents", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(reportAgents)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/agent/analytics", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(agentCallAnalytics)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/call-queue", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callQueue)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/call-queue/list", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callQueueList)); /*MCM_GATEWAY_ANALYTICS_V2*/
/*MCM_GATEWAY_ANALYTICS_V1 (17 Oct 2026): queue service level by hour/day, and the
   call reports, forwarded to tenant-api - controllers/Tenant/AnalyticsGatewayController.js */
const AnalyticsGatewayController_1 = __importDefault(require("../controllers/Tenant/AnalyticsGatewayController"));
const analyticsGateway = new AnalyticsGatewayController_1.default();
tenantRoute.post("/report/call-queue/series", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callQueueSeries));
tenantRoute.post("/report/calls/summary", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("summary")));
tenantRoute.post("/report/calls/repeat-callers", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("repeat-callers")));
tenantRoute.post("/report/calls/dids", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("dids")));
tenantRoute.post("/report/calls/quality", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("quality")));
tenantRoute.post("/report/calls/cost", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("cost")));
tenantRoute.post("/report/calls/users", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("users")));
/*MCM_GATEWAY_ANALYTICS_V2 (19 Oct 2026): the paged call list, forwarded like the reports above */
tenantRoute.post("/report/calls/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("list")));
/*MCM_GATEWAY_ANALYTICS_V4 (20 Oct 2026): rings per person and route, coaching notes, texts per person */
tenantRoute.post("/report/calls/rings", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.callReport("rings")));
tenantRoute.post("/coaching/notes/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.coachingNote("list")));
tenantRoute.post("/coaching/notes/create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.coachingNote("create")));
tenantRoute.post("/coaching/notes/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.coachingNote("update")));
tenantRoute.post("/coaching/notes/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.coachingNote("delete")));
tenantRoute.post("/report/sms/by-person", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(analyticsGateway.smsByPerson));
tenantRoute.post("/calls/graph", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callListStats)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.delete("/report/call-list/delete/:uuid", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callListDelete)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/report/history/:uuid", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callHistoryById)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/ai/agent-data", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(getAiAgentData));
//sms
tenantRoute.post("/report/sms-list", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(smsList)); /*MCM_GATEWAY_ANALYTICS_V2*/
// Greeting (IVR Files)
tenantRoute.post("/greeting/create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(createIvrFile));
tenantRoute.post("/greeting/update", AuthMiddleware_1.default, (0, validator_1.validate)(TenantValidator_1.updateGreeting), (0, responseHelper_1.catchErrors)(updateIvrFile));
tenantRoute.post("/greeting/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingList));
tenantRoute.post("/greeting/voice-list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingVoiceList));
tenantRoute.post("/greeting/upload-v2", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingUploadV2));
tenantRoute.post("/greeting/voice-upload-base64", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingVoiceBase64Upload));
tenantRoute.delete("/greeting/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(greetingDelete));
// IVR
tenantRoute.post("/ivr/upsert", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(upsertIvr));
tenantRoute.post("/ivr/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(ivrList));
tenantRoute.delete("/ivr/delete", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(ivrDelete));
tenantRoute.post("/ivr/info/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(ivrInfo));
// Contact
tenantRoute.post("/contact/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactList));
tenantRoute.post("/contact/upsert/:uuid?", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactUpsert));
tenantRoute.delete("/contact/delete/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactDelete));
tenantRoute.get("/contact/favourite/:uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(contactFav));
tenantRoute.post("/calls/contact/activity", AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(callContactActivity)); /*MCM_GATEWAY_ANALYTICS_V2*/
// Voicemail workflow (assign / resolve / note) - forwarded to tenant-api
tenantRoute.post("/voicemail/action", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionUpsert));
tenantRoute.get("/voicemail/action/:call_uuid", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionGet));
tenantRoute.post("/voicemail/actions", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(voicemailActionList));
tenantRoute.post("/xml/call-logs", (0, validator_1.validate)(TenantValidator_1.xmlCallLog), AuthMiddleware_1.default, MCM_RESOLVED_ROLE, (0, responseHelper_1.catchErrors)(xmlBasedCallLogs)); /*MCM_GATEWAY_ANALYTICS_V2*/
tenantRoute.post("/user/involvement", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(userInvolvement));
// Call Handling Template
tenantRoute.use(tenantCallHandling_1.default);
tenantRoute.use(tenantDepartment_1.default);
tenantRoute.use(tenantUserTemplate_1.default);
tenantRoute.use(tenantQueueAlerts_1.default);
tenantRoute.use(tenantForwardingAction_1.default);
tenantRoute.use(tenantCompanySettings_1.default);
tenantRoute.use(tenantReportSchedules_1.default);
tenantRoute.use(tenantCoaching_1.default);
exports.default = tenantRoute;
