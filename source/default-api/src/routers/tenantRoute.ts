import express from "express";
import { catchErrors } from "../helpers/responseHelper";
import TenantController from "../controllers/Tenant/TenantController";
import auth from "@/middlewares/AuthMiddleware";
import tenantCallHandlingRoute from "./TenantRouter/tenantCallHandling";
import tenantDepartmentRoute from "./TenantRouter/tenantDepartment";
import tenantUserTemplateRoute from "./TenantRouter/tenantUserTemplate";
import tenantForwardingActionRoute from "./TenantRouter/tenantForwardingAction";
import tenantCompanySettingsRoute from "./TenantRouter/tenantCompanySettings";
import tenantReportScheduleRoute from "./TenantRouter/tenantReportSchedules";
import tenantQueueAlertsRoute from "./TenantRouter/tenantQueueAlerts";
import tenantCoachingRoute from "./TenantRouter/tenantCoaching";
import { updateGreeting, xmlCallLog } from "@/validators/TenantValidator";
import { validate } from "@/middlewares/validator";
import { PrivateCallAuth } from "@/middlewares/PrivateCallAuth";
import { RateLimit } from "@/middlewares/RateLimit";
const tenantRoute = express.Router();

// const { fetchApi } = new TenantController() as { fetchApi: Function };
const { localCallList, callHistory, callList, phoneCallList, callAnalytics, inboundCalls, callVolume, reportAgents, agentCallAnalytics, callQueueList, callQueue, callHistoryById, createIvrFile, updateIvrFile, greetingList, greetingVoiceList, greetingUploadV2, greetingVoiceBase64Upload, greetingDelete, upsertIvr, ivrList, ivrDelete, ivrInfo, contactList, contactUpsert, contactDelete, contactFav, callListDelete, smsList, callListStats, callContactActivity, voicemailActionUpsert, voicemailActionGet, voicemailActionList, xmlBasedCallLogs, userInvolvement, getAiAgentData, runCallHistorySentimentMigrationAllTenant } = new TenantController();

// tenantRoute.post("/:action", auth, catchErrors(fetchApi));
// Calls
tenantRoute.post("/run-call-history-sentiment-migration", RateLimit, PrivateCallAuth, catchErrors(runCallHistorySentimentMigrationAllTenant));
tenantRoute.post("/call-history", auth, catchErrors(callHistory));
tenantRoute.post("/local-call-list", auth, catchErrors(localCallList));
tenantRoute.post("/report/call-list", auth, catchErrors(callList));
tenantRoute.post("/report/phone-call-list", auth, catchErrors(phoneCallList));
tenantRoute.post("/report/call-analytics", auth, catchErrors(callAnalytics));
tenantRoute.post("/report/inbound-calls", auth, catchErrors(inboundCalls));
tenantRoute.post("/report/call-volume", auth, catchErrors(callVolume));
tenantRoute.post("/report/agents", auth, catchErrors(reportAgents));
tenantRoute.post("/report/agent/analytics", auth, catchErrors(agentCallAnalytics));
tenantRoute.post("/report/call-queue", auth, catchErrors(callQueue));
tenantRoute.post("/report/call-queue/list", auth, catchErrors(callQueueList));
tenantRoute.post("/calls/graph", auth, catchErrors(callListStats));
tenantRoute.delete("/report/call-list/delete/:uuid", auth, catchErrors(callListDelete));
tenantRoute.post("/report/history/:uuid", auth, catchErrors(callHistoryById));
tenantRoute.post("/ai/agent-data", PrivateCallAuth, catchErrors(getAiAgentData));

//sms
tenantRoute.post("/report/sms-list", auth, catchErrors(smsList));

// Greeting (IVR Files)
tenantRoute.post("/greeting/create", auth, catchErrors(createIvrFile));
tenantRoute.post("/greeting/update", auth, validate(updateGreeting), catchErrors(updateIvrFile));
tenantRoute.post("/greeting/list", auth, catchErrors(greetingList));
tenantRoute.post("/greeting/voice-list", auth, catchErrors(greetingVoiceList));
tenantRoute.post("/greeting/upload-v2", auth, catchErrors(greetingUploadV2));
tenantRoute.post("/greeting/voice-upload-base64", auth, catchErrors(greetingVoiceBase64Upload));
tenantRoute.delete("/greeting/delete", auth, catchErrors(greetingDelete));

// IVR
tenantRoute.post("/ivr/upsert", auth, catchErrors(upsertIvr));
tenantRoute.post("/ivr/list", auth, catchErrors(ivrList));
tenantRoute.delete("/ivr/delete", auth, catchErrors(ivrDelete));
tenantRoute.post("/ivr/info/:uuid", auth, catchErrors(ivrInfo));

// Contact
tenantRoute.post("/contact/list", auth, catchErrors(contactList));
tenantRoute.post("/contact/upsert/:uuid?", auth, catchErrors(contactUpsert));
tenantRoute.delete("/contact/delete/:uuid", auth, catchErrors(contactDelete));
tenantRoute.get("/contact/favourite/:uuid", auth, catchErrors(contactFav));
tenantRoute.post("/calls/contact/activity", auth, catchErrors(callContactActivity));
// Voicemail workflow (assign / resolve / note) - forwarded to tenant-api
tenantRoute.post("/voicemail/action", auth, catchErrors(voicemailActionUpsert));
tenantRoute.get("/voicemail/action/:call_uuid", auth, catchErrors(voicemailActionGet));
tenantRoute.post("/voicemail/actions", auth, catchErrors(voicemailActionList));
tenantRoute.post("/xml/call-logs", validate(xmlCallLog), auth, catchErrors(xmlBasedCallLogs));
tenantRoute.post("/user/involvement", auth, catchErrors(userInvolvement));

// Call Handling Template
tenantRoute.use(tenantCallHandlingRoute);
tenantRoute.use(tenantDepartmentRoute);
tenantRoute.use(tenantUserTemplateRoute);
tenantRoute.use(tenantQueueAlertsRoute);
tenantRoute.use(tenantForwardingActionRoute);
tenantRoute.use(tenantCompanySettingsRoute);
tenantRoute.use(tenantReportScheduleRoute);
tenantRoute.use(tenantCoachingRoute);

export default tenantRoute;
