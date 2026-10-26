"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiRoute = void 0;
const express_1 = require("express");
const TenantAuthMiddleware_1 = require("../middlewares/TenantAuthMiddleware");
const ReportController_1 = require("../controllers/ReportController");
const ReportScheduleController_1 = require("../controllers/ReportScheduleController");
const IvrFilesController_1 = require("../controllers/IvrFilesController");
const IvrController_1 = require("../controllers/IvrController");
const ContactController_1 = require("../controllers/ContactController");
const CallHandlingController_1 = require("../controllers/CallHandlingController");
const DepartmentController_1 = require("../controllers/DepartmentController");
const UserTemplateController_1 = require("../controllers/UserTemplateController");
const CompanySettingsController_1 = require("../controllers/CompanySettingsController");
const ForwardingActionController_1 = require("../controllers/ForwardingActionController");
const CallController_1 = __importDefault(require("../controllers/Call/CallController"));
const UserController_1 = require("../controllers/UserController");
const VoicemailController_1 = require("../controllers/VoicemailController");
const CoachingTeamController_1 = require("../controllers/CoachingTeamController");
const ScreenRecordingController_1 = require("../controllers/ScreenRecordingController");
const Calls_1 = require("../schemas/Calls");
const Ivr_1 = require("../schemas/Ivr");
const TenantValidator_1 = __importDefault(require("../middlewares/TenantValidator"));
const AiController_1 = require("../controllers/AiController");
const PrivateCallAuth_1 = require("../middlewares/PrivateCallAuth");
const RecordingAccessFilter_1 = require("../middlewares/RecordingAccessFilter");
const CallReportsController_1 = require("../controllers/CallReportsController"); /*MCM_TENANT_REPORTS_V1*/
// import { RingGroupController } from "@/controllers/RingGroupController";
// import { SmsController } from "@/controllers/SmsController";
class ApiRoute {
    // public sms = new SmsController();
    constructor() {
        this.path = "/api/v1";
        this.router = (0, express_1.Router)();
        this.ivrFiles = new IvrFilesController_1.IvrFilesController();
        this.ai = new AiController_1.AiController();
        // public ringGroup = new RingGroupController();
        this.ivr = new IvrController_1.IvrController();
        this.report = new ReportController_1.ReportController();
        this.report_schedule = new ReportScheduleController_1.ReportScheduleController();
        this.call_reports = new CallReportsController_1.CallReportsController(); /*MCM_TENANT_REPORTS_V1*/
        this.voicemail = new VoicemailController_1.VoicemailController();
        this.coaching = new CoachingTeamController_1.CoachingTeamController();
        this.screen = new ScreenRecordingController_1.ScreenRecordingController();
        this.contact = new ContactController_1.ContactController();
        this.call_handle = new CallHandlingController_1.CallHandlingController();
        this.department = new DepartmentController_1.DepartmentController();
        this.user = new UserController_1.UserController();
        this.user_template = new UserTemplateController_1.UserTemplateController();
        this.company_settings = new CompanySettingsController_1.CompanySettingsController();
        this.forwarding_action = new ForwardingActionController_1.ForwardingActionController();
        this.call_history = new CallController_1.default();
        this.initializeRoutes();
    }
    initializeRoutes() {
        /* The company's rule about who may hear a recorded call back.
         *
         * It sits in front of everything rather than on the dozen endpoints that
         * can carry a recording, because a rule added to a dozen places is a rule
         * somebody forgets on the thirteenth. When a company has not switched
         * anything off - which is all but a handful of them - this hands the
         * request straight on, untouched. See RecordingAccessFilter for what it
         * costs and, just as importantly, what it does not cover.
         *
         * Restored to source 9 Sep 2026: it had been living only in the deployed
         * dist, so any build from source silently deleted it. */
        this.router.use(RecordingAccessFilter_1.RecordingAccessFilter);
        // IVR Files
        this.router.post(`${this.path}/greeting/create`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivrFiles.createGreeting);
        this.router.post(`${this.path}/greeting/update`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivrFiles.updateGreeting);
        this.router.post(`${this.path}/greeting/listing`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivrFiles.greetingList);
        this.router.post(`${this.path}/greeting/tts`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivrFiles.textToSpeech);
        this.router.delete(`${this.path}/greeting/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivrFiles.deleteGreeting);
        this.router.post(`${this.path}/greeting/by-filename`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivrFiles.greetingByFilename);
        // AI
        this.router.post(`${this.path}/ai/agent/create`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.createAgent);
        this.router.post(`${this.path}/ai/agent/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.agentList);
        this.router.post(`${this.path}/ai/agent/analytics`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.agentAnalytics);
        this.router.post(`${this.path}/ai/get/agent/info`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.getAgentById);
        this.router.post(`${this.path}/ai/agent/info`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.agentById);
        this.router.post(`${this.path}/ai/agent/update`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.updateAiAgent);
        this.router.post(`${this.path}/ai/agent/add-did`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.updateDIDToAiAgent);
        this.router.post(`${this.path}/ai/agent/remove-did`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.removeDIDToAiAgent);
        this.router.post(`${this.path}/ai/agent/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.deleteAiAgent);
        this.router.post(`${this.path}/ai/knowledge-base/create`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.createKnowledgeBase);
        this.router.post(`${this.path}/ai/knowledge-base/update`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.updateKnowledgeBase);
        this.router.post(`${this.path}/ai/knowledge-base/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.knowledgeBaseList);
        this.router.post(`${this.path}/ai/knowledge-base/chunks`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.knowledgeChunks);
        this.router.post(`${this.path}/ai/knowledge-base/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.deleteKnowledgeBase);
        // Duplicate AI routes already registered above.
        // this.router.post(
        //     `${this.path}/ai/agent/create`,
        //     TenantAuthMiddleware,
        //     this.ai.createAgent,
        // );
        // this.router.post(
        //     `${this.path}/ai/agent/list`,
        //     TenantAuthMiddleware,
        //     this.ai.agentList,
        // );
        // this.router.post(
        //     `${this.path}/ai/agent/info`,
        //     TenantAuthMiddleware,
        //     this.ai.agentById,
        // );
        // this.router.post(
        //     `${this.path}/ai/agent/update`,
        //     TenantAuthMiddleware,
        //     this.ai.updateAiAgent,
        // );
        // this.router.post(
        //     `${this.path}/ai/agent/add-did`,
        //     TenantAuthMiddleware,
        //     this.ai.updateDIDToAiAgent,
        // );
        // this.router.post(
        //     `${this.path}/ai/agent/remove-did`,
        //     TenantAuthMiddleware,
        //     this.ai.removeDIDToAiAgent,
        // );
        // this.router.post(
        //     `${this.path}/ai/agent/delete`,
        //     TenantAuthMiddleware,
        //     this.ai.deleteAiAgent,
        // );
        this.router.post(`${this.path}/ai/chat-agent/create`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.createChatAgent);
        this.router.post(`${this.path}/ai/chat-agent/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.chatAgentList);
        this.router.post(`${this.path}/ai/chat-agent/info`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.chatAgentById);
        this.router.post(`${this.path}/ai/chat-agent/update`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.updateAiChatAgent);
        this.router.post(`${this.path}/ai/chat-agent/add-did`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.updateDIDToAiChatAgent);
        this.router.post(`${this.path}/ai/chat-agent/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.deleteAiChatAgent);
        this.router.post(`${this.path}/ai/agent/get-integrations-list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.agentIntegrationList);
        this.router.post(`${this.path}/ai/agent/add-integration`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.agentIntegrationAdd);
        this.router.post(`${this.path}/ai/agent/delete-integration`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.agentIntegrationDelete);
        this.router.post(`${this.path}/ai/agent-data`, this.ai.getAiAgentData);
        this.router.post(`${this.path}/ai/agent/status`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ai.updateAiAgentStatus);
        // this.router.post(`${this.path}/greeting/tts`, TenantAuthMiddleware, this.ivrFiles.textToSpeech);
        // this.router.delete(`${this.path}/greeting/delete`, TenantAuthMiddleware, this.ivrFiles.deleteGreeting);
        // IVR
        this.router.post(`${this.path}/ivr/upsert`, TenantAuthMiddleware_1.TenantAuthMiddleware, (0, TenantValidator_1.default)(Ivr_1.upsertIvr, "body"), this.ivr.upsertIvr);
        this.router.post(`${this.path}/ivr/listing`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivr.ivrList);
        this.router.delete(`${this.path}/ivr/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivr.ivrDelete);
        this.router.post(`${this.path}/ivr/info/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivr.ivrInfo);
        this.router.post(`${this.path}/ivr/delete-member-status`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.ivr.setDeleteMemberStatusIvr);
        // Reports Call
        this.router.post(`${this.path}/report/call-history`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callHistory);
        /*MCM_TENANT_REPORTS_V1 exact Analytics call reports over every call in the range,
          scoped to the caller (helpers/reportScope.js). See controllers/CallReportsController.js. */
        this.router.get(`${this.path}/report/capabilities`, this.call_reports.capabilities);
        this.router.post(`${this.path}/report/calls/summary`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.summary);
        this.router.post(`${this.path}/report/calls/repeat-callers`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.repeatCallers);
        this.router.post(`${this.path}/report/calls/dids`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.dids);
        this.router.post(`${this.path}/report/calls/quality`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.quality);
        this.router.post(`${this.path}/report/calls/cost`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.cost);
        this.router.post(`${this.path}/report/calls/users`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.users);
        /* Scheduled reports. The rows live here; default-api's cron reads them
           and does the sending, because it is the only service with a cron. */
        this.router.post(`${this.path}/report/schedules/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.list);
        this.router.post(`${this.path}/report/schedules/get`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.get);
        this.router.post(`${this.path}/report/schedules/create`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.create);
        this.router.post(`${this.path}/report/schedules/update`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.update);
        this.router.post(`${this.path}/report/schedules/toggle`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.toggle);
        this.router.post(`${this.path}/report/schedules/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.remove);
        this.router.post(`${this.path}/report/schedules/run-now`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report_schedule.runNow);
        this.router.post(`${this.path}/report/local-call-list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.localCallList);
        this.router.post(`${this.path}/report/call-list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callList);
        this.router.post(`${this.path}/report/phone-call-list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.phoneCallList);
        this.router.post(`${this.path}/report/call-analytics`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callAnalytics);
        this.router.post(`${this.path}/report/inbound-calls`, (0, TenantValidator_1.default)(Calls_1.inboundCalls, "body"), TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.inboundCalls);
        this.router.post(`${this.path}/report/call-volume`, (0, TenantValidator_1.default)(Calls_1.callVolume, "body"), TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callVolume);
        this.router.post(`${this.path}/report/agents`, (0, TenantValidator_1.default)(Calls_1.reportAgents, "body"), TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.reportAgents);
        this.router.post(`${this.path}/report/call-queue/list`, (0, TenantValidator_1.default)(Calls_1.callQueueList, "body"), TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callQueueList);
        this.router.post(`${this.path}/report/call-queue/series`, (0, TenantValidator_1.default)(Calls_1.callQueueSeries, "body"), TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callQueueSeries);
        this.router.post(`${this.path}/report/call-queue`, (0, TenantValidator_1.default)(Calls_1.callQueue, "body"), TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callQueue);
        /*MCM_TENANT_REPORTS_V2 the paged call list of exactly the calls report/calls/summary counts;
          its row ids open with report/history/:uuid below. helpers/callReports.js (list). */
        this.router.post(`${this.path}/report/calls/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.list);
        /*MCM_TENANT_REPORTS_V4 rings offered / answered per person and route; coaching notes
          (helpers/callReports.js rings, helpers/coachingNotes.js). */
        this.router.post(`${this.path}/report/calls/rings`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.rings);
        this.router.post(`${this.path}/coaching/notes/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.notesList);
        this.router.post(`${this.path}/coaching/notes/create`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.notesCreate);
        this.router.post(`${this.path}/coaching/notes/update`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.notesUpdate);
        this.router.post(`${this.path}/coaching/notes/delete`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_reports.notesDelete);
        this.router.post(`${this.path}/report/history/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callHistoryById);
        this.router.get(`${this.path}/report/history/delete/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callHistoryDelete);
        this.router.post(`${this.path}/report/call-list-stats`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callListStats);
        this.router.post(`${this.path}/calls/graph`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callGraph);
        // this.router.post(`${this.path}/report/live-dashboard`, TenantAuthMiddleware, this.report.reportLiveDashboard);
        this.router.post(`${this.path}/calls/contact/activity`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.report.callContactActivity);
        // Voicemail workflow: assign to a person, mark resolved, leave a note.
        // The state lives in voicemail_actions (created on first use), separate
        // from the call_history row the voicemail rides on.
        this.router.post(`${this.path}/voicemail/action`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.voicemail.upsertAction);
        this.router.get(`${this.path}/voicemail/action/:call_uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.voicemail.getAction);
        this.router.post(`${this.path}/voicemail/actions`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.voicemail.listActions);
        // Coaching teams: coaches, trainees and the trainees' recording rule.
        // Stored in coaching_teams (created on first use); the switch reads the
        // recording rule for a trainee's own calls.
        this.router.post(`${this.path}/coaching-team/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.list);
        this.router.get(`${this.path}/coaching-team/mine`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.mine);
        this.router.get(`${this.path}/coaching-team/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.get);
        this.router.post(`${this.path}/coaching-team/save`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.save);
        this.router.delete(`${this.path}/coaching-team/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.coaching.remove);
        // Agent screen recordings: linked after the browser uploads one; listed for a page of calls.
        this.router.post(`${this.path}/screen-recording/save`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.screen.save);
        this.router.post(`${this.path}/screen-recording/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.screen.list);
        // Voicemail Webhook
        this.router.post(`${this.path}/webhook/send-voicemail`, this.report.sendVoicemail);
        this.router.post(`${this.path}/webhook/voicemail/send-email`, this.report.sendEmailWebhook);
        //COntacts
        this.router.post(`${this.path}/contact/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.contact.list);
        this.router.post(`${this.path}/contact/bulk/upsert`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.contact.bulkUpsert);
        this.router.post(`${this.path}/contact/upsert`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.contact.upsert);
        this.router.delete(`${this.path}/contact/delete/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.contact.remove);
        this.router.get(`${this.path}/contact/favourite/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.contact.markFav);
        this.router.get(`${this.path}/contact/info/:phone`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.contact.info);
        this.router.post(`${this.path}/call-handling/template/listing`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_handle.list);
        this.router.post(`${this.path}/call-handling/template/upsert`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_handle.upsert);
        this.router.delete(`${this.path}/call-handling/template/delete/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_handle.remove);
        this.router.get(`${this.path}/call-handling/template/info/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_handle.info);
        this.router.post(`${this.path}/department/listing`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.list);
        this.router.post(`${this.path}/department/upsert`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.upsert);
        this.router.delete(`${this.path}/department/delete/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.remove);
        this.router.get(`${this.path}/department/info/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.info);
        this.router.get(`${this.path}/department/role-based-list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.roleBasedDepartment);
        this.router.post(`${this.path}/department/delete-member-status/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.setDeleteMemberStatusGroup);
        this.router.post(`${this.path}/department/profile-update-call`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.department.profileUpdateCall);
        this.router.post(`${this.path}/user/template/listing`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.user_template.list);
        this.router.post(`${this.path}/user/template/upsert`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.user_template.upsert);
        this.router.delete(`${this.path}/user/template/delete/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.user_template.remove);
        this.router.get(`${this.path}/user/template/info/:uuid`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.user_template.info);
        // Company settings: one row per section, versioned, with a change log.
        this.router.post(`${this.path}/user/company-settings/list`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.company_settings.list);
        this.router.post(`${this.path}/user/company-settings/get`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.company_settings.get);
        this.router.post(`${this.path}/user/company-settings/save`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.company_settings.save);
        this.router.post(`${this.path}/user/company-settings/history`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.company_settings.history);
        this.router.post(`${this.path}/user/company-settings/policy`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.company_settings.policy);
        this.router.post(`${this.path}/forwarding-action/type`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.forwarding_action.forwardingActionList);
        this.router.post(`${this.path}/company/:uuid/call-history`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_history.list); //admin api
        this.router.post(`${this.path}/dashboard/call-history-graph`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_history.callHistoryGraph); //without company_uuid global
        this.router.post(`${this.path}/internal/live-call-today-summary`, PrivateCallAuth_1.PrivateCallAuth, this.call_history.liveCallTodaySummary);
        this.router.post(`${this.path}/internal/agent-calls`, PrivateCallAuth_1.PrivateCallAuth, require("../controllers/McmAgentCallsInternalV1").agentCalls); /*MCM_TENANT_AGENT_CALLS_V1 (24 Oct 2026): connected non-campaign calls per person for campaign-api's agent-day (AHT, occupancy) - controllers/McmAgentCallsInternalV1.js */
        this.router.post(`${this.path}/xml/call-logs`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_history.xmlBasedCallLogs);
        this.router.post(`${this.path}/update/contact-data`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.call_history.updateContactDataInCallHistory);
        this.router.post(`${this.path}/user/involvement`, TenantAuthMiddleware_1.TenantAuthMiddleware, this.user.userInvolvement);
        this.router.post(`${this.path}/tenant/company-list`, this.user.tenantCompanyList);
    }
}
exports.ApiRoute = ApiRoute;
//# sourceMappingURL=api.js.map